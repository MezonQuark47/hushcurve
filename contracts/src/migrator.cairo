//! Seeds an Ekubo pool when a curve sells out and locks the liquidity for good.
//!
//! The migrator is also the pool's Ekubo extension. Ekubo skips extension hooks when the
//! extension itself is the caller, so `before_initialize_pool` only ever runs for someone
//! else, and it always refuses. Nobody can open the pool early at a bad price and then
//! skim the graduation deposit.

use ekubo::types::keys::PoolKey;
use starknet::ContractAddress;

#[derive(Copy, Drop, Serde, PartialEq, Debug, starknet::Store)]
pub struct Graduation {
    pub position_id: u64,
    pub liquidity: u128,
}

#[starknet::interface]
pub trait IEkuboMigrator<TState> {
    fn graduation(self: @TState, token: ContractAddress) -> Graduation;
    fn pool_key(self: @TState, token: ContractAddress, quote_token: ContractAddress) -> PoolKey;
    /// Sends the position's trading fees to the treasury. Anyone may call it; the
    /// liquidity itself can never be withdrawn.
    fn collect_fees(
        ref self: TState, token: ContractAddress, quote_token: ContractAddress,
    ) -> (u128, u128);
}

#[starknet::contract]
pub mod EkuboMigrator {
    use core::num::traits::Sqrt;
    use ekubo::interfaces::core::{
        ICoreDispatcher, ICoreDispatcherTrait, IExtension, SwapParameters, UpdatePositionParameters,
    };
    use ekubo::interfaces::positions::{IPositionsDispatcher, IPositionsDispatcherTrait};
    use ekubo::math::ticks::sqrt_ratio_to_tick;
    use ekubo::types::bounds::{Bounds, max_bounds};
    use ekubo::types::call_points::CallPoints;
    use ekubo::types::delta::Delta;
    use ekubo::types::i129::i129;
    use ekubo::types::keys::PoolKey;
    use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address, get_contract_address};
    use crate::launchpad::IMigrator;
    use super::{Graduation, IEkuboMigrator};

    const TWO_POW_64: u256 = 0x10000000000000000;
    const TWO_POW_128: u256 = 0x100000000000000000000000000000000;

    #[storage]
    struct Storage {
        launchpad: ContractAddress,
        core: ContractAddress,
        positions: ContractAddress,
        fee: u128,
        tick_spacing: u128,
        treasury: ContractAddress,
        graduations: Map<ContractAddress, Graduation>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        Migrated: Migrated,
        FeesCollected: FeesCollected,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Migrated {
        #[key]
        pub token: ContractAddress,
        pub pool_key: PoolKey,
        pub initial_tick: i129,
        pub position_id: u64,
        pub liquidity: u128,
        pub leftover0: u256,
        pub leftover1: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct FeesCollected {
        #[key]
        pub token: ContractAddress,
        pub amount0: u128,
        pub amount1: u128,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        launchpad: ContractAddress,
        core: ContractAddress,
        positions: ContractAddress,
        fee: u128,
        tick_spacing: u128,
        treasury: ContractAddress,
    ) {
        self.launchpad.write(launchpad);
        self.core.write(core);
        self.positions.write(positions);
        self.fee.write(fee);
        self.tick_spacing.write(tick_spacing);
        self.treasury.write(treasury);
        ICoreDispatcher { contract_address: core }
            .set_call_points(
                CallPoints {
                    before_initialize_pool: true,
                    after_initialize_pool: false,
                    before_swap: false,
                    after_swap: false,
                    before_update_position: false,
                    after_update_position: false,
                    before_collect_fees: false,
                    after_collect_fees: false,
                },
            );
    }

    #[abi(embed_v0)]
    impl MigratorImpl of IMigrator<ContractState> {
        fn migrate(
            ref self: ContractState,
            token: ContractAddress,
            quote_token: ContractAddress,
            token_amount: u128,
            quote_amount: u128,
        ) {
            assert(get_caller_address() == self.launchpad.read(), 'ONLY_LAUNCHPAD');
            assert(self.graduations.read(token).position_id == 0, 'ALREADY_MIGRATED');

            let pool_key = self.key_for(token, quote_token);
            let (amount0, amount1) = if pool_key.token0 == token {
                (token_amount, quote_amount)
            } else {
                (quote_amount, token_amount)
            };

            // The pool opens at the ratio of what is deposited, so the whole deposit fits
            // into one full-range position and nothing is left on the table.
            let initial_tick = sqrt_ratio_to_tick(sqrt_ratio_of(amount0, amount1));
            ICoreDispatcher { contract_address: self.core.read() }
                .initialize_pool(pool_key, initial_tick);

            let positions = self.positions.read();
            IERC20Dispatcher { contract_address: pool_key.token0 }
                .transfer(positions, amount0.into());
            IERC20Dispatcher { contract_address: pool_key.token1 }
                .transfer(positions, amount1.into());
            let (position_id, liquidity, leftover0, leftover1) = IPositionsDispatcher {
                contract_address: positions,
            }
                .mint_and_deposit_and_clear_both(pool_key, max_bounds(pool_key.tick_spacing), 0);

            self.graduations.write(token, Graduation { position_id, liquidity });
            self
                .emit(
                    Migrated {
                        token, pool_key, initial_tick, position_id, liquidity, leftover0, leftover1,
                    },
                );
        }
    }

    #[abi(embed_v0)]
    impl EkuboMigratorImpl of IEkuboMigrator<ContractState> {
        fn graduation(self: @ContractState, token: ContractAddress) -> Graduation {
            self.graduations.read(token)
        }

        fn pool_key(
            self: @ContractState, token: ContractAddress, quote_token: ContractAddress,
        ) -> PoolKey {
            self.key_for(token, quote_token)
        }

        fn collect_fees(
            ref self: ContractState, token: ContractAddress, quote_token: ContractAddress,
        ) -> (u128, u128) {
            let graduation = self.graduations.read(token);
            assert(graduation.position_id != 0, 'NOT_MIGRATED');
            let pool_key = self.key_for(token, quote_token);
            let (amount0, amount1) = IPositionsDispatcher {
                contract_address: self.positions.read(),
            }
                .collect_fees(graduation.position_id, pool_key, max_bounds(pool_key.tick_spacing));

            let treasury = self.treasury.read();
            if amount0 > 0 {
                IERC20Dispatcher { contract_address: pool_key.token0 }
                    .transfer(treasury, amount0.into());
            }
            if amount1 > 0 {
                IERC20Dispatcher { contract_address: pool_key.token1 }
                    .transfer(treasury, amount1.into());
            }
            self.emit(FeesCollected { token, amount0, amount1 });
            (amount0, amount1)
        }
    }

    /// Only `before_initialize_pool` is registered. It runs whenever anyone other than
    /// this contract tries to open one of our pools, and turns them away.
    #[abi(embed_v0)]
    impl ExtensionImpl of IExtension<ContractState> {
        fn before_initialize_pool(
            ref self: ContractState, caller: ContractAddress, pool_key: PoolKey, initial_tick: i129,
        ) {
            assert(caller == get_contract_address(), 'POOL_OPENS_AT_GRADUATION');
        }

        fn after_initialize_pool(
            ref self: ContractState, caller: ContractAddress, pool_key: PoolKey, initial_tick: i129,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn before_swap(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            params: SwapParameters,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn after_swap(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            params: SwapParameters,
            delta: Delta,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn before_update_position(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            params: UpdatePositionParameters,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn after_update_position(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            params: UpdatePositionParameters,
            delta: Delta,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn before_collect_fees(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            salt: felt252,
            bounds: Bounds,
        ) {
            core::panic_with_felt252('NOT_USED');
        }

        fn after_collect_fees(
            ref self: ContractState,
            caller: ContractAddress,
            pool_key: PoolKey,
            salt: felt252,
            bounds: Bounds,
            delta: Delta,
        ) {
            core::panic_with_felt252('NOT_USED');
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn key_for(
            self: @ContractState, token: ContractAddress, quote_token: ContractAddress,
        ) -> PoolKey {
            let (token0, token1) = if token < quote_token {
                (token, quote_token)
            } else {
                (quote_token, token)
            };
            PoolKey {
                token0,
                token1,
                fee: self.fee.read(),
                tick_spacing: self.tick_spacing.read(),
                extension: get_contract_address(),
            }
        }
    }

    /// Ekubo prices are sqrt(token1 / token0) as a 128.128 fixed-point number.
    /// sqrt(amount1 * 2^128 / amount0) * 2^64 gets there without a 512-bit intermediate.
    fn sqrt_ratio_of(amount0: u128, amount1: u128) -> u256 {
        let amount0: u256 = amount0.into();
        let amount1: u256 = amount1.into();
        let ratio = amount1 * TWO_POW_128 / amount0;
        let root: u128 = ratio.sqrt();
        root.into() * TWO_POW_64
    }
}
