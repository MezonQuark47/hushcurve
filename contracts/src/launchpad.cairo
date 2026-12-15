use starknet::ContractAddress;
use crate::types::{BuyFill, Config, Curve, OpenNoteDeposit, PoolAction, SellFill};

#[starknet::interface]
pub trait ILaunchpad<TState> {
    fn launch(
        ref self: TState,
        name: ByteArray,
        symbol: ByteArray,
        image: ByteArray,
        salt: felt252,
        quote_in: u128,
        min_tokens_out: u128,
    ) -> ContractAddress;
    fn buy(ref self: TState, token: ContractAddress, quote_in: u128, min_tokens_out: u128) -> u128;
    fn sell(ref self: TState, token: ContractAddress, tokens_in: u128, min_quote_out: u128) -> u128;
    fn graduate(ref self: TState, token: ContractAddress);
    /// Entry point the STRK20 pool calls during `InvokeExternal`. Input funds have already
    /// been withdrawn to this contract; the returned deposits tell the pool which open
    /// notes to fill and with what.
    fn privacy_invoke(ref self: TState, action: PoolAction) -> Span<OpenNoteDeposit>;
    /// Pays a public creator what their token has earned.
    fn claim_creator_fees(ref self: TState, token: ContractAddress) -> u128;
    /// The migrator's share of a graduated pool's trading fees for the creator. The quote
    /// is transferred first.
    fn add_creator_fees(ref self: TState, token: ContractAddress, amount: u128);

    fn curve(self: @TState, token: ContractAddress) -> Curve;
    fn image(self: @TState, token: ContractAddress) -> ByteArray;
    fn token_count(self: @TState) -> u64;
    fn token_at(self: @TState, index: u64) -> ContractAddress;
    fn quote_buy(self: @TState, token: ContractAddress, quote_in: u128) -> BuyFill;
    fn quote_sell(self: @TState, token: ContractAddress, tokens_in: u128) -> SellFill;
    fn token_address(
        self: @TState, name: ByteArray, symbol: ByteArray, salt: felt252,
    ) -> ContractAddress;
    /// The fee a trade on this curve pays right now, including the opening tax.
    fn current_fee_bps(self: @TState, token: ContractAddress) -> u128;
    /// Quote waiting for this token's creator.
    fn creator_fees(self: @TState, token: ContractAddress) -> u128;
    /// How many private claims this token's creator has made; their next key depends on it.
    fn creator_claims(self: @TState, token: ContractAddress) -> u32;
    fn config(self: @TState) -> Config;
}

#[starknet::interface]
pub trait ILaunchpadAdmin<TState> {
    fn set_fee_bps(ref self: TState, fee_bps: u128);
    fn set_initial_virtual_quote(ref self: TState, virtual_quote: u128);
    /// Can be called once. After that, graduated liquidity can only ever go where it was
    /// announced to go.
    fn set_migrator(ref self: TState, migrator: ContractAddress);
    fn set_anti_snipe(ref self: TState, window: u64, start_bps: u128);
    fn withdraw_fees(ref self: TState, to: ContractAddress) -> u128;
}

/// Seeds a DEX pool with a graduated curve's liquidity. The launchpad transfers the
/// tokens and the quote first, then calls `migrate`.
#[starknet::interface]
pub trait IMigrator<TState> {
    fn migrate(
        ref self: TState,
        token: ContractAddress,
        quote_token: ContractAddress,
        token_amount: u128,
        quote_amount: u128,
    );
}

pub const MAX_FEE_BPS: u128 = 300;
pub const MAX_SNIPE_BPS: u128 = 9900;
pub const MAX_SNIPE_WINDOW: u64 = 3600;
pub const MAX_VIRTUAL_QUOTE: u128 = 1_000_000_000_000_000_000_000_000_000_000;
/// The creator's share of the trading fee, as on Pons: 70% to the creator, 30% to the
/// platform. Fixed in the contract, so the owner can never cut it.
pub const CREATOR_SHARE_BPS: u128 = 7000;

#[starknet::contract]
pub mod Launchpad {
    use core::num::traits::Zero;
    use core::poseidon::poseidon_hash_span;
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use openzeppelin_utils::deployments::calculate_contract_address_from_deploy_syscall;
    use starknet::storage::{
        Map, MutableVecTrait, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess, Vec, VecTrait,
    };
    use starknet::syscalls::deploy_syscall;
    use starknet::{
        ClassHash, ContractAddress, SyscallResultTrait, get_block_timestamp, get_caller_address,
        get_contract_address,
    };
    use crate::curve;
    use crate::types::{
        BuyFill, ClaimParams, Config, Curve, LaunchParams, OpenNoteDeposit, Phase, PoolAction,
        SellFill,
    };
    use super::{
        CREATOR_SHARE_BPS, ILaunchpad, ILaunchpadAdmin, IMigratorDispatcher,
        IMigratorDispatcherTrait, MAX_FEE_BPS, MAX_SNIPE_BPS, MAX_SNIPE_WINDOW, MAX_VIRTUAL_QUOTE,
    };

    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl OwnableTwoStepMixinImpl =
        OwnableComponent::OwnableTwoStepMixinImpl<ContractState>;
    impl OwnableInternalImpl = OwnableComponent::InternalImpl<ContractState>;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        ownable: OwnableComponent::Storage,
        pool: ContractAddress,
        quote_token: ContractAddress,
        token_class: ClassHash,
        fee_bps: u128,
        initial_virtual_quote: u128,
        migrator: ContractAddress,
        // Opening tax: trades right after launch start at `snipe_start_bps` and the fee
        // falls linearly to `fee_bps` over `snipe_window` seconds.
        snipe_window: u64,
        snipe_start_bps: u128,
        // The platform's fees.
        fees: u128,
        creator_fees: Map<ContractAddress, u128>,
        // Private creators: hash of the key that unlocks the next claim, and the claim count.
        creator_commits: Map<ContractAddress, felt252>,
        creator_claims: Map<ContractAddress, u32>,
        // Every unit of quote this contract is accounted for: curve reserves, platform fees
        // and creator fees. Anything above it on the balance was just sent to us.
        quote_held: u128,
        curves: Map<ContractAddress, Curve>,
        images: Map<ContractAddress, ByteArray>,
        tokens: Vec<ContractAddress>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        #[flat]
        OwnableEvent: OwnableComponent::Event,
        Launched: Launched,
        Trade: Trade,
        Completed: Completed,
        Graduated: Graduated,
        FeesWithdrawn: FeesWithdrawn,
        MigratorSet: MigratorSet,
        FeeSet: FeeSet,
        VirtualQuoteSet: VirtualQuoteSet,
        AntiSnipeSet: AntiSnipeSet,
        CreatorFeesAdded: CreatorFeesAdded,
        CreatorFeesClaimed: CreatorFeesClaimed,
    }

    #[derive(Drop, starknet::Event)]
    pub struct MigratorSet {
        pub migrator: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct FeeSet {
        pub fee_bps: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct VirtualQuoteSet {
        pub virtual_quote: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct AntiSnipeSet {
        pub window: u64,
        pub start_bps: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Launched {
        #[key]
        pub token: ContractAddress,
        pub creator: ContractAddress,
        pub private: bool,
        pub name: ByteArray,
        pub symbol: ByteArray,
        pub image: ByteArray,
        pub virtual_quote: u128,
        pub virtual_tokens: u128,
        pub timestamp: u64,
    }

    /// `quote_amount` is what the trader paid on a buy (after any refund) or received on
    /// a sell. `trader` is zero for trades that came through the pool. `fee` is the whole
    /// fee; `creator_fee` is the part of it that went to the token's creator.
    #[derive(Drop, starknet::Event)]
    pub struct Trade {
        #[key]
        pub token: ContractAddress,
        pub trader: ContractAddress,
        pub private: bool,
        pub is_buy: bool,
        pub quote_amount: u128,
        pub token_amount: u128,
        pub fee: u128,
        pub virtual_quote: u128,
        pub virtual_tokens: u128,
        pub tokens_left: u128,
        pub timestamp: u64,
        pub creator_fee: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Completed {
        #[key]
        pub token: ContractAddress,
        pub real_quote: u128,
    }

    /// `quote_amount` went into the pool at the curve's last price; `remainder` is what
    /// the curve raised beyond that, split like a fee.
    #[derive(Drop, starknet::Event)]
    pub struct Graduated {
        #[key]
        pub token: ContractAddress,
        pub migrator: ContractAddress,
        pub token_amount: u128,
        pub quote_amount: u128,
        pub remainder: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct FeesWithdrawn {
        pub to: ContractAddress,
        pub amount: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct CreatorFeesAdded {
        #[key]
        pub token: ContractAddress,
        pub amount: u128,
    }

    /// A private claim lands in a note, so the event carries no recipient.
    #[derive(Drop, starknet::Event)]
    pub struct CreatorFeesClaimed {
        #[key]
        pub token: ContractAddress,
        pub amount: u128,
        pub private: bool,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        pool: ContractAddress,
        quote_token: ContractAddress,
        token_class: ClassHash,
        fee_bps: u128,
        initial_virtual_quote: u128,
        snipe_window: u64,
        snipe_start_bps: u128,
    ) {
        assert(fee_bps <= MAX_FEE_BPS, 'FEE_TOO_HIGH');
        assert(
            initial_virtual_quote > 0 && initial_virtual_quote <= MAX_VIRTUAL_QUOTE,
            'BAD_VIRTUAL_QUOTE',
        );
        assert(snipe_window <= MAX_SNIPE_WINDOW, 'SNIPE_WINDOW_TOO_LONG');
        assert(snipe_start_bps <= MAX_SNIPE_BPS, 'SNIPE_FEE_TOO_HIGH');
        self.ownable.initializer(owner);
        self.pool.write(pool);
        self.quote_token.write(quote_token);
        self.token_class.write(token_class);
        self.fee_bps.write(fee_bps);
        self.initial_virtual_quote.write(initial_virtual_quote);
        self.snipe_window.write(snipe_window);
        self.snipe_start_bps.write(snipe_start_bps);
    }

    #[abi(embed_v0)]
    impl LaunchpadImpl of ILaunchpad<ContractState> {
        fn launch(
            ref self: ContractState,
            name: ByteArray,
            symbol: ByteArray,
            image: ByteArray,
            salt: felt252,
            quote_in: u128,
            min_tokens_out: u128,
        ) -> ContractAddress {
            let caller = get_caller_address();
            let token = self.deploy_token(name, symbol, image, salt, caller, false);
            if quote_in > 0 {
                self.pull_quote(caller, quote_in);
                let fill = self.fill_buy(token, quote_in, min_tokens_out, caller, false, true);
                erc20(token).transfer(caller, fill.tokens_out.into());
            }
            token
        }

        fn buy(
            ref self: ContractState, token: ContractAddress, quote_in: u128, min_tokens_out: u128,
        ) -> u128 {
            let caller = get_caller_address();
            self.pull_quote(caller, quote_in);
            let fill = self.fill_buy(token, quote_in, min_tokens_out, caller, false, false);
            erc20(token).transfer(caller, fill.tokens_out.into());
            if fill.refund > 0 {
                erc20(self.quote_token.read()).transfer(caller, fill.refund.into());
            }
            fill.tokens_out
        }

        fn sell(
            ref self: ContractState, token: ContractAddress, tokens_in: u128, min_quote_out: u128,
        ) -> u128 {
            let caller = get_caller_address();
            erc20(token).transfer_from(caller, get_contract_address(), tokens_in.into());
            let fill = self.fill_sell(token, tokens_in, min_quote_out, caller, false);
            erc20(self.quote_token.read()).transfer(caller, fill.quote_out.into());
            fill.quote_out
        }

        fn graduate(ref self: ContractState, token: ContractAddress) {
            let mut c = self.curves.read(token);
            assert(c.phase == Phase::Complete, 'NOT_COMPLETE');
            let migrator = self.migrator.read();
            assert(migrator.is_non_zero(), 'NO_MIGRATOR');

            // The pool opens at the curve's last price, so nobody gets a cheaper token on
            // one side of graduation than on the other. With this split the curve raises a
            // hair less than that takes (0.007%), so all of it goes in and the pool opens
            // that much lower. Any surplus a different split leaves is shared like a fee.
            let at_last_price = curve::mul_div(
                curve::LP_RESERVE, c.virtual_quote, c.virtual_tokens,
            );
            let quote_amount = if at_last_price < c.real_quote {
                at_last_price
            } else {
                c.real_quote
            };
            let remainder = c.real_quote - quote_amount;
            let creator_part = curve::mul_div(remainder, CREATOR_SHARE_BPS, curve::BPS);
            self.creator_fees.write(token, self.creator_fees.read(token) + creator_part);
            self.fees.write(self.fees.read() + remainder - creator_part);

            let quote_token = self.quote_token.read();
            c.phase = Phase::Graduated;
            self.curves.write(token, c);
            self.quote_held.write(self.quote_held.read() - quote_amount);

            erc20(token).transfer(migrator, curve::LP_RESERVE.into());
            erc20(quote_token).transfer(migrator, quote_amount.into());
            IMigratorDispatcher { contract_address: migrator }
                .migrate(token, quote_token, curve::LP_RESERVE, quote_amount);
            self
                .emit(
                    Graduated {
                        token, migrator, token_amount: curve::LP_RESERVE, quote_amount, remainder,
                    },
                );
        }

        fn privacy_invoke(ref self: ContractState, action: PoolAction) -> Span<OpenNoteDeposit> {
            let pool = get_caller_address();
            assert(pool == self.pool.read(), 'ONLY_POOL');
            let quote_token = self.quote_token.read();
            let nobody: ContractAddress = Zero::zero();

            match action {
                PoolAction::Launch(params) => {
                    let LaunchParams {
                        name,
                        symbol,
                        image,
                        salt,
                        quote_in,
                        min_tokens_out,
                        note_id,
                        creator_commit,
                    } = params;
                    // Without a first buy there is nothing to deliver to the creator's note,
                    // and a public launch would do the same job.
                    assert(quote_in > 0, 'DEV_BUY_REQUIRED');
                    // Without a key the creator's fees could never be claimed.
                    assert(creator_commit != 0, 'NO_CREATOR_KEY');
                    self.expect_received(quote_token, self.quote_held.read(), quote_in);
                    let token = self.deploy_token(name, symbol, image, salt, nobody, true);
                    self.creator_commits.write(token, creator_commit);
                    let fill = self.fill_buy(token, quote_in, min_tokens_out, nobody, true, true);
                    release_to(pool, token, fill.tokens_out);
                    array![OpenNoteDeposit { note_id, token, amount: fill.tokens_out }].span()
                },
                PoolAction::Buy(params) => {
                    self.expect_received(quote_token, self.quote_held.read(), params.quote_in);
                    let fill = self
                        .fill_buy(
                            params.token,
                            params.quote_in,
                            params.min_tokens_out,
                            nobody,
                            true,
                            false,
                        );
                    release_to(pool, params.token, fill.tokens_out);
                    let mut deposits = array![
                        OpenNoteDeposit {
                            note_id: params.note_id, token: params.token, amount: fill.tokens_out,
                        },
                    ];
                    if fill.refund > 0 {
                        assert(params.refund_note_id != 0, 'REFUND_NOTE_REQUIRED');
                        release_to(pool, quote_token, fill.refund);
                        deposits
                            .append(
                                OpenNoteDeposit {
                                    note_id: params.refund_note_id,
                                    token: quote_token,
                                    amount: fill.refund,
                                },
                            );
                    }
                    deposits.span()
                },
                PoolAction::Sell(params) => {
                    self
                        .expect_received(
                            params.token, self.tokens_held(params.token), params.tokens_in,
                        );
                    let fill = self
                        .fill_sell(
                            params.token, params.tokens_in, params.min_quote_out, nobody, true,
                        );
                    release_to(pool, quote_token, fill.quote_out);
                    array![
                        OpenNoteDeposit {
                            note_id: params.note_id, token: quote_token, amount: fill.quote_out,
                        },
                    ]
                        .span()
                },
                PoolAction::Claim(params) => {
                    let amount = self.claim_privately(params);
                    release_to(pool, quote_token, amount);
                    array![OpenNoteDeposit { note_id: params.note_id, token: quote_token, amount },]
                        .span()
                },
            }
        }

        fn claim_creator_fees(ref self: ContractState, token: ContractAddress) -> u128 {
            let creator = self.curves.read(token).creator;
            assert(creator.is_non_zero() && get_caller_address() == creator, 'ONLY_CREATOR');
            let amount = self.take_creator_fees(token);
            erc20(self.quote_token.read()).transfer(creator, amount.into());
            self.emit(CreatorFeesClaimed { token, amount, private: false });
            amount
        }

        fn add_creator_fees(ref self: ContractState, token: ContractAddress, amount: u128) {
            assert(get_caller_address() == self.migrator.read(), 'ONLY_MIGRATOR');
            assert(self.curves.read(token).phase == Phase::Graduated, 'NOT_GRADUATED');
            let held = self.quote_held.read();
            self.expect_received(self.quote_token.read(), held, amount);
            self.quote_held.write(held + amount);
            self.creator_fees.write(token, self.creator_fees.read(token) + amount);
            self.emit(CreatorFeesAdded { token, amount });
        }

        fn curve(self: @ContractState, token: ContractAddress) -> Curve {
            self.curves.read(token)
        }

        fn image(self: @ContractState, token: ContractAddress) -> ByteArray {
            self.images.read(token)
        }

        fn token_count(self: @ContractState) -> u64 {
            self.tokens.len()
        }

        fn token_at(self: @ContractState, index: u64) -> ContractAddress {
            self.tokens.at(index).read()
        }

        fn quote_buy(self: @ContractState, token: ContractAddress, quote_in: u128) -> BuyFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            let (_, fill) = curve::buy(c, quote_in, self.fee_now(c.launched_at));
            fill
        }

        fn quote_sell(self: @ContractState, token: ContractAddress, tokens_in: u128) -> SellFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            let (_, fill) = curve::sell(c, tokens_in, self.fee_now(c.launched_at));
            fill
        }

        fn token_address(
            self: @ContractState, name: ByteArray, symbol: ByteArray, salt: felt252,
        ) -> ContractAddress {
            let calldata = token_calldata(@name, @symbol, get_contract_address());
            calculate_contract_address_from_deploy_syscall(
                salt, self.token_class.read(), calldata.span(), get_contract_address(),
            )
        }

        fn current_fee_bps(self: @ContractState, token: ContractAddress) -> u128 {
            self.fee_now(self.curves.read(token).launched_at)
        }

        fn creator_fees(self: @ContractState, token: ContractAddress) -> u128 {
            self.creator_fees.read(token)
        }

        fn creator_claims(self: @ContractState, token: ContractAddress) -> u32 {
            self.creator_claims.read(token)
        }

        fn config(self: @ContractState) -> Config {
            Config {
                pool: self.pool.read(),
                quote_token: self.quote_token.read(),
                token_class: self.token_class.read(),
                fee_bps: self.fee_bps.read(),
                initial_virtual_quote: self.initial_virtual_quote.read(),
                migrator: self.migrator.read(),
                fees: self.fees.read(),
                snipe_window: self.snipe_window.read(),
                snipe_start_bps: self.snipe_start_bps.read(),
                creator_share_bps: CREATOR_SHARE_BPS,
            }
        }
    }

    #[abi(embed_v0)]
    impl LaunchpadAdminImpl of ILaunchpadAdmin<ContractState> {
        fn set_fee_bps(ref self: ContractState, fee_bps: u128) {
            self.ownable.assert_only_owner();
            assert(fee_bps <= MAX_FEE_BPS, 'FEE_TOO_HIGH');
            self.fee_bps.write(fee_bps);
            self.emit(FeeSet { fee_bps });
        }

        fn set_initial_virtual_quote(ref self: ContractState, virtual_quote: u128) {
            self.ownable.assert_only_owner();
            assert(virtual_quote > 0 && virtual_quote <= MAX_VIRTUAL_QUOTE, 'BAD_VIRTUAL_QUOTE');
            self.initial_virtual_quote.write(virtual_quote);
            self.emit(VirtualQuoteSet { virtual_quote });
        }

        fn set_migrator(ref self: ContractState, migrator: ContractAddress) {
            self.ownable.assert_only_owner();
            assert(self.migrator.read().is_zero(), 'MIGRATOR_LOCKED');
            assert(migrator.is_non_zero(), 'ZERO_MIGRATOR');
            self.migrator.write(migrator);
            self.emit(MigratorSet { migrator });
        }

        fn set_anti_snipe(ref self: ContractState, window: u64, start_bps: u128) {
            self.ownable.assert_only_owner();
            assert(window <= MAX_SNIPE_WINDOW, 'SNIPE_WINDOW_TOO_LONG');
            assert(start_bps <= MAX_SNIPE_BPS, 'SNIPE_FEE_TOO_HIGH');
            self.snipe_window.write(window);
            self.snipe_start_bps.write(start_bps);
            self.emit(AntiSnipeSet { window, start_bps });
        }

        fn withdraw_fees(ref self: ContractState, to: ContractAddress) -> u128 {
            self.ownable.assert_only_owner();
            assert(to.is_non_zero(), 'ZERO_RECIPIENT');
            let amount = self.fees.read();
            self.fees.write(0);
            self.quote_held.write(self.quote_held.read() - amount);
            erc20(self.quote_token.read()).transfer(to, amount.into());
            self.emit(FeesWithdrawn { to, amount });
            amount
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn fee_now(self: @ContractState, launched_at: u64) -> u128 {
            let base = self.fee_bps.read();
            let start = self.snipe_start_bps.read();
            let window = self.snipe_window.read();
            let now = get_block_timestamp();
            if window == 0 || start <= base || now >= launched_at + window {
                return base;
            }
            let elapsed: u128 = (now - launched_at).into();
            start - (start - base) * elapsed / window.into()
        }

        fn in_opening(self: @ContractState, launched_at: u64) -> bool {
            get_block_timestamp() < launched_at + self.snipe_window.read()
        }

        /// The creator's part of a fee charged at `fee_bps`: their share of the base fee
        /// only. The opening tax above the base goes to the platform, or a creator could
        /// snipe their own launch and pay the tax to themselves.
        fn creator_part(self: @ContractState, fee: u128, fee_bps: u128) -> u128 {
            if fee == 0 || fee_bps == 0 {
                return 0;
            }
            let base = self.fee_bps.read();
            let base_part = if fee_bps <= base {
                fee
            } else {
                curve::mul_div(fee, base, fee_bps)
            };
            curve::mul_div(base_part, CREATOR_SHARE_BPS, curve::BPS)
        }

        fn book_fee(
            ref self: ContractState, token: ContractAddress, fee: u128, fee_bps: u128,
        ) -> u128 {
            let creator = self.creator_part(fee, fee_bps);
            self.creator_fees.write(token, self.creator_fees.read(token) + creator);
            self.fees.write(self.fees.read() + fee - creator);
            creator
        }

        fn take_creator_fees(ref self: ContractState, token: ContractAddress) -> u128 {
            let amount = self.creator_fees.read(token);
            assert(amount > 0, 'NOTHING_TO_CLAIM');
            self.creator_fees.write(token, 0);
            self.quote_held.write(self.quote_held.read() - amount);
            amount
        }

        /// The key is spent by this claim and the next one has to match `next_commit`.
        /// The key travels in the clear, so it is good for exactly one claim.
        fn claim_privately(ref self: ContractState, params: ClaimParams) -> u128 {
            let ClaimParams { token, key, next_commit, note_id: _ } = params;
            let commit = self.creator_commits.read(token);
            assert(commit != 0, 'NO_CREATOR_KEY');
            assert(poseidon_hash_span(array![key].span()) == commit, 'WRONG_CREATOR_KEY');
            assert(next_commit != 0, 'NO_NEXT_KEY');
            self.creator_commits.write(token, next_commit);
            self.creator_claims.write(token, self.creator_claims.read(token) + 1);
            let amount = self.take_creator_fees(token);
            self.emit(CreatorFeesClaimed { token, amount, private: true });
            amount
        }

        fn deploy_token(
            ref self: ContractState,
            name: ByteArray,
            symbol: ByteArray,
            image: ByteArray,
            salt: felt252,
            creator: ContractAddress,
            private: bool,
        ) -> ContractAddress {
            assert(name.len() > 0 && name.len() <= 32, 'BAD_NAME');
            assert(symbol.len() > 0 && symbol.len() <= 12, 'BAD_SYMBOL');
            assert(image.len() <= 256, 'BAD_IMAGE');

            let calldata = token_calldata(@name, @symbol, get_contract_address());
            let (token, _) = deploy_syscall(self.token_class.read(), salt, calldata.span(), false)
                .unwrap_syscall();

            let c = curve::new_curve(
                creator, get_block_timestamp(), self.initial_virtual_quote.read(),
            );
            self.curves.write(token, c);
            self.images.write(token, image.clone());
            self.tokens.push(token);
            self
                .emit(
                    Launched {
                        token,
                        creator,
                        private,
                        name,
                        symbol,
                        image,
                        virtual_quote: c.virtual_quote,
                        virtual_tokens: c.virtual_tokens,
                        timestamp: c.launched_at,
                    },
                );
            token
        }

        fn fill_buy(
            ref self: ContractState,
            token: ContractAddress,
            quote_in: u128,
            min_tokens_out: u128,
            trader: ContractAddress,
            private: bool,
            opening: bool,
        ) -> BuyFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            // The creator's first buy lands in the same transaction as the launch, so it
            // cannot be a sniper and pays the normal fee, but it stops at 5% of supply.
            let fee_bps = if opening {
                self.fee_bps.read()
            } else {
                self.fee_now(c.launched_at)
            };
            let (next, fill) = curve::buy(c, quote_in, fee_bps);
            assert(fill.tokens_out >= min_tokens_out, 'SLIPPAGE');
            if opening {
                assert(fill.tokens_out <= curve::MAX_DEV_BUY, 'DEV_BUY_TOO_LARGE');
            } else if self.in_opening(c.launched_at) {
                assert(fill.tokens_out <= curve::MAX_EARLY_BUY, 'EARLY_BUY_TOO_LARGE');
            }

            self.curves.write(token, next);
            self.quote_held.write(self.quote_held.read() + fill.quote_net + fill.fee);
            let creator_fee = self.book_fee(token, fill.fee, fee_bps);
            self
                .emit(
                    Trade {
                        token,
                        trader,
                        private,
                        is_buy: true,
                        quote_amount: quote_in - fill.refund,
                        token_amount: fill.tokens_out,
                        fee: fill.fee,
                        virtual_quote: next.virtual_quote,
                        virtual_tokens: next.virtual_tokens,
                        tokens_left: next.tokens_left,
                        timestamp: get_block_timestamp(),
                        creator_fee,
                    },
                );
            if next.phase == Phase::Complete {
                self.emit(Completed { token, real_quote: next.real_quote });
            }
            fill
        }

        fn fill_sell(
            ref self: ContractState,
            token: ContractAddress,
            tokens_in: u128,
            min_quote_out: u128,
            trader: ContractAddress,
            private: bool,
        ) -> SellFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            let fee_bps = self.fee_now(c.launched_at);
            let (next, fill) = curve::sell(c, tokens_in, fee_bps);
            assert(fill.quote_out >= min_quote_out, 'SLIPPAGE');

            self.curves.write(token, next);
            self.quote_held.write(self.quote_held.read() - fill.quote_out);
            let creator_fee = self.book_fee(token, fill.fee, fee_bps);
            self
                .emit(
                    Trade {
                        token,
                        trader,
                        private,
                        is_buy: false,
                        quote_amount: fill.quote_out,
                        token_amount: tokens_in,
                        fee: fill.fee,
                        virtual_quote: next.virtual_quote,
                        virtual_tokens: next.virtual_tokens,
                        tokens_left: next.tokens_left,
                        timestamp: get_block_timestamp(),
                        creator_fee,
                    },
                );
            fill
        }

        fn pull_quote(ref self: ContractState, from: ContractAddress, amount: u128) {
            erc20(self.quote_token.read())
                .transfer_from(from, get_contract_address(), amount.into());
        }

        /// Funds sent here before a call (by the pool, or the migrator's creator share)
        /// show up as balance we have not accounted for yet.
        fn expect_received(
            self: @ContractState, token: ContractAddress, accounted: u128, amount: u128,
        ) {
            let balance = erc20(token).balance_of(get_contract_address());
            let needed: u256 = accounted.into() + amount.into();
            assert(balance >= needed, 'POOL_FUNDS_MISSING');
        }

        fn tokens_held(self: @ContractState, token: ContractAddress) -> u128 {
            let c = self.curves.read(token);
            match c.phase {
                Phase::Graduated => c.tokens_left,
                _ => c.tokens_left + curve::LP_RESERVE,
            }
        }
    }

    fn erc20(token: ContractAddress) -> IERC20Dispatcher {
        IERC20Dispatcher { contract_address: token }
    }

    /// The pool pulls the output itself after `privacy_invoke` returns.
    fn release_to(pool: ContractAddress, token: ContractAddress, amount: u128) {
        erc20(token).approve(pool, amount.into());
    }

    fn token_calldata(
        name: @ByteArray, symbol: @ByteArray, launchpad: ContractAddress,
    ) -> Array<felt252> {
        let mut calldata = array![];
        name.serialize(ref calldata);
        symbol.serialize(ref calldata);
        let supply: u256 = curve::TOTAL_SUPPLY.into();
        supply.serialize(ref calldata);
        launchpad.serialize(ref calldata);
        calldata
    }
}
