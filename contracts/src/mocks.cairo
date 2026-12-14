//! Test doubles. `MockPool` reproduces the part of the STRK20 pool that matters to an
//! anonymizer: withdraw to the helper, call `privacy_invoke`, then pull every returned
//! deposit back with `transfer_from`.

use starknet::ContractAddress;
use crate::types::OpenNoteDeposit;

#[starknet::interface]
pub trait IMockPool<TState> {
    fn run(
        ref self: TState,
        helper: ContractAddress,
        input_token: ContractAddress,
        input_amount: u128,
        calldata: Span<felt252>,
    ) -> Span<OpenNoteDeposit>;
}

#[starknet::interface]
pub trait IMockQuote<TState> {
    fn mint(ref self: TState, to: ContractAddress, amount: u256);
}

#[starknet::interface]
pub trait IMockMigrator<TState> {
    fn last(self: @TState) -> (ContractAddress, ContractAddress, u128, u128);
}

#[starknet::contract]
pub mod MockPool {
    use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use starknet::syscalls::call_contract_syscall;
    use starknet::{ContractAddress, SyscallResultTrait, get_contract_address};
    use crate::types::OpenNoteDeposit;

    #[storage]
    struct Storage {}

    #[abi(embed_v0)]
    impl MockPoolImpl of super::IMockPool<ContractState> {
        fn run(
            ref self: ContractState,
            helper: ContractAddress,
            input_token: ContractAddress,
            input_amount: u128,
            calldata: Span<felt252>,
        ) -> Span<OpenNoteDeposit> {
            if input_amount > 0 {
                IERC20Dispatcher { contract_address: input_token }
                    .transfer(helper, input_amount.into());
            }
            let mut ret = call_contract_syscall(helper, selector!("privacy_invoke"), calldata)
                .unwrap_syscall();
            let deposits: Array<OpenNoteDeposit> = Serde::deserialize(ref ret)
                .expect('BAD_RETURN');
            assert(ret.is_empty(), 'TRAILING_RETURN_DATA');

            let me = get_contract_address();
            for deposit in deposits.span() {
                IERC20Dispatcher { contract_address: *deposit.token }
                    .transfer_from(helper, me, (*deposit.amount).into());
            }
            deposits.span()
        }
    }
}

#[starknet::contract]
pub mod MockQuote {
    use openzeppelin_token::erc20::{DefaultConfig, ERC20Component, ERC20HooksEmptyImpl};
    use starknet::ContractAddress;

    component!(path: ERC20Component, storage: erc20, event: ERC20Event);

    #[abi(embed_v0)]
    impl ERC20MixinImpl = ERC20Component::ERC20MixinImpl<ContractState>;
    impl ERC20InternalImpl = ERC20Component::InternalImpl<ContractState>;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        erc20: ERC20Component::Storage,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    enum Event {
        #[flat]
        ERC20Event: ERC20Component::Event,
    }

    #[constructor]
    fn constructor(ref self: ContractState) {
        self.erc20.initializer("Starknet Token", "STRK");
    }

    #[abi(embed_v0)]
    impl MintImpl of super::IMockQuote<ContractState> {
        fn mint(ref self: ContractState, to: ContractAddress, amount: u256) {
            self.erc20.mint(to, amount);
        }
    }
}

#[starknet::contract]
pub mod MockMigrator {
    use starknet::ContractAddress;
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};

    #[storage]
    struct Storage {
        token: ContractAddress,
        quote_token: ContractAddress,
        token_amount: u128,
        quote_amount: u128,
    }

    #[abi(embed_v0)]
    impl MigratorImpl of crate::launchpad::IMigrator<ContractState> {
        fn migrate(
            ref self: ContractState,
            token: ContractAddress,
            quote_token: ContractAddress,
            token_amount: u128,
            quote_amount: u128,
        ) {
            self.token.write(token);
            self.quote_token.write(quote_token);
            self.token_amount.write(token_amount);
            self.quote_amount.write(quote_amount);
        }
    }

    #[abi(embed_v0)]
    impl LastImpl of super::IMockMigrator<ContractState> {
        fn last(self: @ContractState) -> (ContractAddress, ContractAddress, u128, u128) {
            (
                self.token.read(),
                self.quote_token.read(),
                self.token_amount.read(),
                self.quote_amount.read(),
            )
        }
    }
}
