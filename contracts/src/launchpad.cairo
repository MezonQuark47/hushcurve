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

    fn curve(self: @TState, token: ContractAddress) -> Curve;
    fn image(self: @TState, token: ContractAddress) -> ByteArray;
    fn token_count(self: @TState) -> u64;
    fn token_at(self: @TState, index: u64) -> ContractAddress;
    fn quote_buy(self: @TState, token: ContractAddress, quote_in: u128) -> BuyFill;
    fn quote_sell(self: @TState, token: ContractAddress, tokens_in: u128) -> SellFill;
    fn token_address(
        self: @TState, name: ByteArray, symbol: ByteArray, salt: felt252,
    ) -> ContractAddress;
    fn config(self: @TState) -> Config;
}

#[starknet::interface]
pub trait ILaunchpadAdmin<TState> {
    fn set_fee_bps(ref self: TState, fee_bps: u128);
    fn set_initial_virtual_quote(ref self: TState, virtual_quote: u128);
    fn set_migrator(ref self: TState, migrator: ContractAddress);
    fn withdraw_fees(ref self: TState, to: ContractAddress) -> u128;
}

/// Seeds a DEX pool with a graduated curve's liquidity. The launchpad transfers the
/// tokens and the raised quote first, then calls `migrate`.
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

#[starknet::contract]
pub mod Launchpad {
    use core::num::traits::Zero;
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use openzeppelin_utils::deployments::calculate_contract_address_from_deploy_syscall;
    use starknet::storage::{
        Map, MutableVecTrait, StorageMapReadAccess, StorageMapWriteAccess,
        StoragePointerReadAccess, StoragePointerWriteAccess, Vec, VecTrait,
    };
    use starknet::syscalls::deploy_syscall;
    use starknet::{
        ClassHash, ContractAddress, SyscallResultTrait, get_block_timestamp, get_caller_address,
        get_contract_address,
    };
    use crate::curve;
    use crate::types::{
        BuyFill, Config, Curve, LaunchParams, OpenNoteDeposit, Phase, PoolAction, SellFill,
    };
    use super::{
        ILaunchpad, ILaunchpadAdmin, IMigratorDispatcher, IMigratorDispatcherTrait, MAX_FEE_BPS,
    };

    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl OwnableMixinImpl = OwnableComponent::OwnableMixinImpl<ContractState>;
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
        fees: u128,
        // Every unit of quote this contract is accounted for: curve reserves plus fees.
        // Anything above it on the balance was just withdrawn to us by the pool.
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
    /// a sell. `trader` is zero for trades that came through the pool.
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
    }

    #[derive(Drop, starknet::Event)]
    pub struct Completed {
        #[key]
        pub token: ContractAddress,
        pub real_quote: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Graduated {
        #[key]
        pub token: ContractAddress,
        pub migrator: ContractAddress,
        pub token_amount: u128,
        pub quote_amount: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct FeesWithdrawn {
        pub to: ContractAddress,
        pub amount: u128,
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
    ) {
        assert(fee_bps <= MAX_FEE_BPS, 'FEE_TOO_HIGH');
        assert(initial_virtual_quote > 0, 'BAD_VIRTUAL_QUOTE');
        self.ownable.initializer(owner);
        self.pool.write(pool);
        self.quote_token.write(quote_token);
        self.token_class.write(token_class);
        self.fee_bps.write(fee_bps);
        self.initial_virtual_quote.write(initial_virtual_quote);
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
                let fill = self.fill_buy(token, quote_in, min_tokens_out, caller, false);
                assert(fill.refund == 0, 'DEV_BUY_TOO_LARGE');
                erc20(token).transfer(caller, fill.tokens_out.into());
            }
            token
        }

        fn buy(
            ref self: ContractState, token: ContractAddress, quote_in: u128, min_tokens_out: u128,
        ) -> u128 {
            let caller = get_caller_address();
            self.pull_quote(caller, quote_in);
            let fill = self.fill_buy(token, quote_in, min_tokens_out, caller, false);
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

            let quote_token = self.quote_token.read();
            let quote_amount = c.real_quote;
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
                        token, migrator, token_amount: curve::LP_RESERVE, quote_amount,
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
                        name, symbol, image, salt, quote_in, min_tokens_out, note_id,
                    } = params;
                    // Without a first buy there is nothing to deliver to the creator's note,
                    // and a public launch would do the same job.
                    assert(quote_in > 0, 'DEV_BUY_REQUIRED');
                    self.expect_from_pool(quote_token, self.quote_held.read(), quote_in);
                    let token = self.deploy_token(name, symbol, image, salt, nobody, true);
                    let fill = self.fill_buy(token, quote_in, min_tokens_out, nobody, true);
                    assert(fill.refund == 0, 'DEV_BUY_TOO_LARGE');
                    release_to(pool, token, fill.tokens_out);
                    array![OpenNoteDeposit { note_id, token, amount: fill.tokens_out }].span()
                },
                PoolAction::Buy(params) => {
                    self.expect_from_pool(quote_token, self.quote_held.read(), params.quote_in);
                    let fill = self
                        .fill_buy(params.token, params.quote_in, params.min_tokens_out, nobody, true);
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
                        .expect_from_pool(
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
            }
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
            let (_, fill) = curve::buy(c, quote_in, self.fee_bps.read());
            fill
        }

        fn quote_sell(self: @ContractState, token: ContractAddress, tokens_in: u128) -> SellFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            let (_, fill) = curve::sell(c, tokens_in, self.fee_bps.read());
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

        fn config(self: @ContractState) -> Config {
            Config {
                pool: self.pool.read(),
                quote_token: self.quote_token.read(),
                token_class: self.token_class.read(),
                fee_bps: self.fee_bps.read(),
                initial_virtual_quote: self.initial_virtual_quote.read(),
                migrator: self.migrator.read(),
                fees: self.fees.read(),
            }
        }
    }

    #[abi(embed_v0)]
    impl LaunchpadAdminImpl of ILaunchpadAdmin<ContractState> {
        fn set_fee_bps(ref self: ContractState, fee_bps: u128) {
            self.ownable.assert_only_owner();
            assert(fee_bps <= MAX_FEE_BPS, 'FEE_TOO_HIGH');
            self.fee_bps.write(fee_bps);
        }

        fn set_initial_virtual_quote(ref self: ContractState, virtual_quote: u128) {
            self.ownable.assert_only_owner();
            assert(virtual_quote > 0, 'BAD_VIRTUAL_QUOTE');
            self.initial_virtual_quote.write(virtual_quote);
        }

        fn set_migrator(ref self: ContractState, migrator: ContractAddress) {
            self.ownable.assert_only_owner();
            self.migrator.write(migrator);
        }

        fn withdraw_fees(ref self: ContractState, to: ContractAddress) -> u128 {
            self.ownable.assert_only_owner();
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
        ) -> BuyFill {
            let c = self.curves.read(token);
            assert(c.phase == Phase::Trading, 'NOT_TRADING');
            let (next, fill) = curve::buy(c, quote_in, self.fee_bps.read());
            assert(fill.tokens_out >= min_tokens_out, 'SLIPPAGE');

            self.curves.write(token, next);
            self.quote_held.write(self.quote_held.read() + fill.quote_net + fill.fee);
            self.fees.write(self.fees.read() + fill.fee);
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
            let (next, fill) = curve::sell(c, tokens_in, self.fee_bps.read());
            assert(fill.quote_out >= min_quote_out, 'SLIPPAGE');

            self.curves.write(token, next);
            self.quote_held.write(self.quote_held.read() - fill.quote_out);
            self.fees.write(self.fees.read() + fill.fee);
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
                    },
                );
            fill
        }

        fn pull_quote(ref self: ContractState, from: ContractAddress, amount: u128) {
            erc20(self.quote_token.read())
                .transfer_from(from, get_contract_address(), amount.into());
        }

        /// The pool moves funds here before calling `privacy_invoke`, so they show up as
        /// balance we have not accounted for yet.
        fn expect_from_pool(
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
