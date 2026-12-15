//! Private trading after graduation. The STRK20 pool withdraws the input to this
//! contract, `privacy_invoke` swaps it through Ekubo's router, and the output goes back
//! into an open note, so a graduated token keeps trading without a wallet on the tape.
//!
//! Only pools opened by a Hushcurve migrator are served: the pool key's extension must be
//! one of the migrators fixed at deployment. That keeps the helper to launchpad tokens
//! paired with the quote token, with no owner who could widen it later.

use ekubo::types::delta::Delta;
use ekubo::types::i129::i129;
use ekubo::types::keys::PoolKey;
use starknet::ContractAddress;
use crate::types::OpenNoteDeposit;

/// Same layout as the router's `RouteNode`.
#[derive(Copy, Drop, Serde)]
pub struct RouteNode {
    pub pool_key: PoolKey,
    pub sqrt_ratio_limit: u256,
    pub skip_ahead: u128,
}

/// Same layout as the router's `TokenAmount`. A positive amount is an exact input.
#[derive(Copy, Drop, Serde)]
pub struct TokenAmount {
    pub token: ContractAddress,
    pub amount: i129,
}

/// The part of Ekubo's router this helper uses.
#[starknet::interface]
pub trait IEkuboRouter<TState> {
    fn swap(ref self: TState, node: RouteNode, token_amount: TokenAmount) -> Delta;
    fn clear_minimum(ref self: TState, token: ContractAddress, minimum: u256) -> u256;
}

/// The single argument of `privacy_invoke`. The wallet sends it as raw calldata.
#[derive(Copy, Drop, Serde)]
pub struct SwapRequest {
    pub pool_key: PoolKey,
    pub token_in: ContractAddress,
    pub amount_in: u128,
    pub min_out: u128,
    pub note_id: felt252,
}

#[starknet::interface]
pub trait IPrivateSwap<TState> {
    fn privacy_invoke(ref self: TState, request: SwapRequest) -> Span<OpenNoteDeposit>;
    /// Whether pools with this extension are served.
    fn serves(self: @TState, extension: ContractAddress) -> bool;
}

// Ekubo's price bounds: an exact-input swap with these limits never stops on price.
pub const MIN_SQRT_RATIO: u256 = 18446748437148339061;
pub const MAX_SQRT_RATIO: u256 = 6277100250585753475930931601400621808602321654880405518632;

#[starknet::contract]
pub mod PrivateSwap {
    use ekubo::types::i129::i129;
    use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address, get_contract_address};
    use crate::types::OpenNoteDeposit;
    use super::{
        IEkuboRouterDispatcher, IEkuboRouterDispatcherTrait, IPrivateSwap, MAX_SQRT_RATIO,
        MIN_SQRT_RATIO, RouteNode, SwapRequest, TokenAmount,
    };

    #[storage]
    struct Storage {
        pool: ContractAddress,
        router: ContractAddress,
        extensions: Map<ContractAddress, bool>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        Swapped: Swapped,
    }

    /// No trader field: the pool is always the caller.
    #[derive(Drop, starknet::Event)]
    pub struct Swapped {
        #[key]
        pub token_in: ContractAddress,
        #[key]
        pub token_out: ContractAddress,
        pub amount_in: u128,
        pub amount_out: u128,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        pool: ContractAddress,
        router: ContractAddress,
        extensions: Span<ContractAddress>,
    ) {
        self.pool.write(pool);
        self.router.write(router);
        for extension in extensions {
            self.extensions.write(*extension, true);
        }
    }

    #[abi(embed_v0)]
    impl PrivateSwapImpl of IPrivateSwap<ContractState> {
        fn privacy_invoke(ref self: ContractState, request: SwapRequest) -> Span<OpenNoteDeposit> {
            let pool = get_caller_address();
            assert(pool == self.pool.read(), 'ONLY_POOL');
            let key = request.pool_key;
            assert(self.extensions.read(key.extension), 'UNKNOWN_POOL');
            assert(request.amount_in > 0, 'ZERO_AMOUNT');
            let selling_token0 = request.token_in == key.token0;
            assert(selling_token0 || request.token_in == key.token1, 'TOKEN_NOT_IN_POOL');
            let token_out = if selling_token0 {
                key.token1
            } else {
                key.token0
            };

            // The pool has just moved the input here; between orders this contract holds nothing.
            let input = IERC20Dispatcher { contract_address: request.token_in };
            assert(
                input.balance_of(get_contract_address()) >= request.amount_in.into(),
                'POOL_FUNDS_MISSING',
            );

            let router = IEkuboRouterDispatcher { contract_address: self.router.read() };
            input.transfer(router.contract_address, request.amount_in.into());
            let delta = router
                .swap(
                    RouteNode {
                        pool_key: key,
                        sqrt_ratio_limit: if selling_token0 {
                            MIN_SQRT_RATIO
                        } else {
                            MAX_SQRT_RATIO
                        },
                        skip_ahead: 0,
                    },
                    TokenAmount {
                        token: request.token_in,
                        amount: i129 { mag: request.amount_in, sign: false },
                    },
                );
            // Unused input would have no note to go back to, so a partial fill is refused.
            let spent = if selling_token0 {
                delta.amount0
            } else {
                delta.amount1
            };
            assert(spent == i129 { mag: request.amount_in, sign: false }, 'PARTIAL_FILL');

            let out: u128 = router
                .clear_minimum(token_out, request.min_out.into())
                .try_into()
                .expect('OUTPUT_TOO_LARGE');
            // The pool pulls the output itself after this returns.
            IERC20Dispatcher { contract_address: token_out }.approve(pool, out.into());
            self
                .emit(
                    Swapped {
                        token_in: request.token_in,
                        token_out,
                        amount_in: request.amount_in,
                        amount_out: out,
                    },
                );
            array![OpenNoteDeposit { note_id: request.note_id, token: token_out, amount: out }]
                .span()
        }

        fn serves(self: @ContractState, extension: ContractAddress) -> bool {
            self.extensions.read(extension)
        }
    }
}
