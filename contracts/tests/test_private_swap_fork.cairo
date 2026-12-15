//! Private trading after graduation, against the real Ekubo core and router on a
//! Sepolia fork. A curve is sold out and graduated first, so the pool is one of ours.

use ekubo::types::keys::PoolKey;
use hushcurve::launchpad::{
    ILaunchpadAdminDispatcher, ILaunchpadAdminDispatcherTrait, ILaunchpadDispatcher,
    ILaunchpadDispatcherTrait,
};
use hushcurve::migrator::{IEkuboMigratorDispatcher, IEkuboMigratorDispatcherTrait};
use hushcurve::mocks::{
    IMockPoolDispatcher, IMockPoolDispatcherTrait, IMockPoolSafeDispatcher,
    IMockPoolSafeDispatcherTrait, IMockQuoteDispatcher, IMockQuoteDispatcherTrait,
};
use hushcurve::swap::{
    IPrivateSwapDispatcher, IPrivateSwapDispatcherTrait, IPrivateSwapSafeDispatcher,
    IPrivateSwapSafeDispatcherTrait, SwapRequest,
};
use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_caller_address,
    stop_cheat_caller_address,
};
use starknet::ContractAddress;

const STRK: u128 = 1_000_000_000_000_000_000;
const EKUBO_CORE: felt252 = 0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384;
const EKUBO_POSITIONS: felt252 = 0x06a2aee84bb0ed5dded4384ddd0e40e9c1372b818668375ab8e3ec08807417e5;
const EKUBO_ROUTER: felt252 = 0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763;
const POOL_FEE: u128 = 3402823669209384634633746074317682114;
const TICK_SPACING: u128 = 19802;

#[derive(Drop, Copy)]
struct Env {
    quote: ContractAddress,
    token: ContractAddress,
    key: PoolKey,
    pool: ContractAddress,
    helper: ContractAddress,
}

fn addr(name: felt252) -> ContractAddress {
    name.try_into().unwrap()
}

fn balance(token: ContractAddress, who: ContractAddress) -> u128 {
    IERC20Dispatcher { contract_address: token }.balance_of(who).try_into().unwrap()
}

/// Launchpad and migrator on a mock quote token, one curve sold out and graduated,
/// then a mock STRK20 pool and the helper pointed at that migrator.
fn setup() -> Env {
    let owner = addr('owner');
    let (quote, _) = declare("MockQuote").unwrap().contract_class().deploy(@array![]).unwrap();
    let token_class = declare("LaunchToken").unwrap().contract_class();
    let mut calldata = array![];
    owner.serialize(ref calldata);
    addr('unused-pool').serialize(ref calldata);
    quote.serialize(ref calldata);
    (*token_class.class_hash).serialize(ref calldata);
    100_u128.serialize(ref calldata);
    (30 * STRK).serialize(ref calldata);
    0_u64.serialize(ref calldata);
    0_u128.serialize(ref calldata);
    let (pad, _) = declare("Launchpad").unwrap().contract_class().deploy(@calldata).unwrap();

    let mut args = array![];
    pad.serialize(ref args);
    EKUBO_CORE.serialize(ref args);
    EKUBO_POSITIONS.serialize(ref args);
    POOL_FEE.serialize(ref args);
    TICK_SPACING.serialize(ref args);
    addr('treasury').serialize(ref args);
    let (migrator, _) = declare("EkuboMigrator").unwrap().contract_class().deploy(@args).unwrap();
    start_cheat_caller_address(pad, owner);
    ILaunchpadAdminDispatcher { contract_address: pad }.set_migrator(migrator);
    stop_cheat_caller_address(pad);

    let buyer = addr('buyer');
    IMockQuoteDispatcher { contract_address: quote }.mint(buyer, (200 * STRK).into());
    start_cheat_caller_address(quote, buyer);
    IERC20Dispatcher { contract_address: quote }.approve(pad, (200 * STRK).into());
    stop_cheat_caller_address(quote);
    start_cheat_caller_address(pad, buyer);
    let launchpad = ILaunchpadDispatcher { contract_address: pad };
    let token = launchpad.launch("Quiet Fox", "QFOX", "", 'swap-salt', 0, 0);
    launchpad.buy(token, 200 * STRK, 0);
    stop_cheat_caller_address(pad);
    launchpad.graduate(token);
    let key = IEkuboMigratorDispatcher { contract_address: migrator }.pool_key(token, quote);

    let (pool, _) = declare("MockPool").unwrap().contract_class().deploy(@array![]).unwrap();
    let mut helper_args = array![];
    pool.serialize(ref helper_args);
    EKUBO_ROUTER.serialize(ref helper_args);
    array![migrator].span().serialize(ref helper_args);
    let (helper, _) = declare("PrivateSwap")
        .unwrap()
        .contract_class()
        .deploy(@helper_args)
        .unwrap();

    IMockQuoteDispatcher { contract_address: quote }.mint(pool, (50 * STRK).into());
    Env { quote, token, key, pool, helper }
}

fn request(env: Env, token_in: ContractAddress, amount_in: u128, min_out: u128) -> Span<felt252> {
    let mut calldata = array![];
    SwapRequest { pool_key: env.key, token_in, amount_in, min_out, note_id: 'note' }
        .serialize(ref calldata);
    calldata.span()
}

fn expect_revert<T, +Drop<T>>(result: Result<T, Array<felt252>>, error: felt252) {
    match result {
        Result::Ok(_) => panic!("call should have reverted"),
        Result::Err(data) => assert_eq!(*data.at(0), error),
    }
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
fn buys_and_sells_a_graduated_token_through_the_pool() {
    let env = setup();
    let pool = IMockPoolDispatcher { contract_address: env.pool };

    let bought = pool.run(env.helper, env.quote, 5 * STRK, request(env, env.quote, 5 * STRK, 1));
    assert_eq!(bought.len(), 1);
    let note = *bought.at(0);
    assert_eq!(note.note_id, 'note');
    assert_eq!(note.token, env.token);
    assert!(note.amount > 0);
    assert_eq!(balance(env.token, env.pool), note.amount);

    let half = note.amount / 2;
    let sold = pool.run(env.helper, env.token, half, request(env, env.token, half, 1));
    let back = *sold.at(0);
    assert_eq!(back.token, env.quote);
    assert!(back.amount > 0 && back.amount < 5 * STRK);

    // Nothing stays behind with the helper.
    assert_eq!(balance(env.token, env.helper), 0);
    assert_eq!(balance(env.quote, env.helper), 0);
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn only_the_pool_can_swap() {
    let env = setup();
    let helper = IPrivateSwapSafeDispatcher { contract_address: env.helper };
    start_cheat_caller_address(env.helper, addr('mallory'));
    expect_revert(
        helper
            .privacy_invoke(
                SwapRequest {
                    pool_key: env.key, token_in: env.quote, amount_in: STRK, min_out: 0, note_id: 1,
                },
            ),
        'ONLY_POOL',
    );
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn refuses_pools_it_was_not_given() {
    let env = setup();
    let mut stranger = env;
    stranger.key = PoolKey { extension: addr('other-extension'), ..env.key };
    let pool = IMockPoolSafeDispatcher { contract_address: env.pool };
    expect_revert(
        pool.run(env.helper, env.quote, STRK, request(stranger, env.quote, STRK, 0)),
        'UNKNOWN_POOL',
    );
    assert!(
        !IPrivateSwapDispatcher { contract_address: env.helper }.serves(addr('other-extension'))
    );
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn the_pool_must_send_the_input() {
    let env = setup();
    let pool = IMockPoolSafeDispatcher { contract_address: env.pool };
    expect_revert(
        pool.run(env.helper, env.quote, 0, request(env, env.quote, STRK, 0)), 'POOL_FUNDS_MISSING',
    );
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn min_out_protects_the_order() {
    let env = setup();
    let pool = IMockPoolSafeDispatcher { contract_address: env.pool };
    // Far more tokens than 1 STRK can buy.
    let greedy = request(env, env.quote, STRK, 500_000_000_000_000_000_000_000_000);
    assert!(pool.run(env.helper, env.quote, STRK, greedy).is_err());
}
