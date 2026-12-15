//! Runs graduation against the real Ekubo contracts on a Sepolia fork.

use ekubo::interfaces::core::{
    ICoreDispatcher, ICoreDispatcherTrait, ICoreSafeDispatcher, ICoreSafeDispatcherTrait,
};
use ekubo::types::i129::i129;
use ekubo::types::keys::PoolKey;
use hushcurve::curve::LP_RESERVE;
use hushcurve::launchpad::{
    ILaunchpadAdminDispatcher, ILaunchpadAdminDispatcherTrait, ILaunchpadDispatcher,
    ILaunchpadDispatcherTrait, IMigratorSafeDispatcher, IMigratorSafeDispatcherTrait,
};
use hushcurve::migrator::{
    IEkuboMigratorDispatcher, IEkuboMigratorDispatcherTrait, IEkuboMigratorSafeDispatcher,
    IEkuboMigratorSafeDispatcherTrait,
};
use hushcurve::mocks::{IMockQuoteDispatcher, IMockQuoteDispatcherTrait};
use hushcurve::swap::{
    IEkuboRouterDispatcher, IEkuboRouterDispatcherTrait, MAX_SQRT_RATIO, MIN_SQRT_RATIO, RouteNode,
    TokenAmount,
};
use hushcurve::types::Phase;
use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_caller_address,
    stop_cheat_caller_address, test_address,
};
use starknet::ContractAddress;

const STRK: u128 = 1_000_000_000_000_000_000;
const EKUBO_CORE: felt252 = 0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384;
const EKUBO_POSITIONS: felt252 = 0x06a2aee84bb0ed5dded4384ddd0e40e9c1372b818668375ab8e3ec08807417e5;
const EKUBO_ROUTER: felt252 = 0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763;
// 1% fee in 0.128 fixed point, 2% tick spacing.
const POOL_FEE: u128 = 3402823669209384634633746074317682114;
const TICK_SPACING: u128 = 19802;

#[derive(Drop, Copy)]
struct Env {
    pad: ContractAddress,
    quote: ContractAddress,
    migrator: ContractAddress,
    treasury: ContractAddress,
}

fn addr(name: felt252) -> ContractAddress {
    name.try_into().unwrap()
}

fn setup() -> Env {
    let owner = addr('owner');
    let treasury = addr('treasury');
    let (quote, _) = declare("MockQuote").unwrap().contract_class().deploy(@array![]).unwrap();
    let token_class = declare("LaunchToken").unwrap().contract_class();

    let mut calldata = array![];
    owner.serialize(ref calldata);
    addr('pool').serialize(ref calldata);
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
    treasury.serialize(ref args);
    let (migrator, _) = declare("EkuboMigrator").unwrap().contract_class().deploy(@args).unwrap();

    start_cheat_caller_address(pad, owner);
    ILaunchpadAdminDispatcher { contract_address: pad }.set_migrator(migrator);
    stop_cheat_caller_address(pad);

    Env { pad, quote, migrator, treasury }
}

fn launch_and_sell_out(env: Env) -> ContractAddress {
    let buyer = addr('buyer');
    IMockQuoteDispatcher { contract_address: env.quote }.mint(buyer, (200 * STRK).into());
    start_cheat_caller_address(env.quote, buyer);
    IERC20Dispatcher { contract_address: env.quote }.approve(env.pad, (200 * STRK).into());
    stop_cheat_caller_address(env.quote);

    start_cheat_caller_address(env.pad, buyer);
    let pad = ILaunchpadDispatcher { contract_address: env.pad };
    let token = pad.launch("Quiet Fox", "QFOX", "", 'fork-salt', 0, 0);
    pad.buy(token, 200 * STRK, 0);
    stop_cheat_caller_address(env.pad);
    token
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
fn graduation_opens_a_locked_ekubo_pool() {
    let env = setup();
    let token = launch_and_sell_out(env);
    let pad = ILaunchpadDispatcher { contract_address: env.pad };
    let raised = pad.curve(token).real_quote;

    pad.graduate(token);

    assert_eq!(pad.curve(token).phase, Phase::Graduated);
    let migrator = IEkuboMigratorDispatcher { contract_address: env.migrator };
    let graduation = migrator.graduation(token);
    assert!(graduation.position_id != 0);
    assert!(graduation.liquidity > 0);

    let core = ICoreDispatcher { contract_address: EKUBO_CORE.try_into().unwrap() };
    let key = migrator.pool_key(token, env.quote);
    assert!(core.get_pool_price(key).sqrt_ratio > 0);
    assert_eq!(core.get_pool_liquidity(key), graduation.liquidity);

    // Everything went into the position; at most rounding dust stays with the migrator.
    let dust_token: u128 = IERC20Dispatcher { contract_address: token }
        .balance_of(env.migrator)
        .try_into()
        .unwrap();
    let dust_quote: u128 = IERC20Dispatcher { contract_address: env.quote }
        .balance_of(env.migrator)
        .try_into()
        .unwrap();
    assert!(dust_token < LP_RESERVE / 1000);
    assert!(dust_quote < raised / 1000);
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn nobody_can_open_the_pool_before_graduation() {
    let env = setup();
    let token = launch_and_sell_out(env);
    let key = IEkuboMigratorDispatcher { contract_address: env.migrator }
        .pool_key(token, env.quote);

    let core = ICoreSafeDispatcher { contract_address: EKUBO_CORE.try_into().unwrap() };
    start_cheat_caller_address(EKUBO_CORE.try_into().unwrap(), addr('griefer'));
    match core.initialize_pool(key, i129 { mag: 1000, sign: true }) {
        Result::Ok(_) => panic!("the pool should not open early"),
        Result::Err(data) => assert_eq!(*data.at(0), 'POOL_OPENS_AT_GRADUATION'),
    }
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn only_the_launchpad_can_migrate() {
    let env = setup();
    let safe = IMigratorSafeDispatcher { contract_address: env.migrator };
    start_cheat_caller_address(env.migrator, addr('mallory'));
    match safe.migrate(addr('token'), env.quote, 1, 1) {
        Result::Ok(_) => panic!("a stranger should not be able to migrate"),
        Result::Err(data) => assert_eq!(*data.at(0), 'ONLY_LAUNCHPAD'),
    }
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
#[feature("safe_dispatcher")]
fn fees_need_a_graduated_position() {
    let env = setup();
    let safe = IEkuboMigratorSafeDispatcher { contract_address: env.migrator };
    match safe.collect_fees(addr('nothing')) {
        Result::Ok(_) => panic!("no position exists yet"),
        Result::Err(data) => assert_eq!(*data.at(0), 'NOT_MIGRATED'),
    }
}

fn balance_of(token: ContractAddress, who: ContractAddress) -> u128 {
    IERC20Dispatcher { contract_address: token }.balance_of(who).try_into().unwrap()
}

/// An exact-input swap through Ekubo's router from the test contract itself. The router
/// pays from its own balance and sends the output to whoever clears it.
fn swap(key: PoolKey, token_in: ContractAddress, token_out: ContractAddress, amount: u128) {
    let router = IEkuboRouterDispatcher { contract_address: EKUBO_ROUTER.try_into().unwrap() };
    IERC20Dispatcher { contract_address: token_in }
        .transfer(router.contract_address, amount.into());
    let limit = if token_in == key.token0 {
        MIN_SQRT_RATIO
    } else {
        MAX_SQRT_RATIO
    };
    router
        .swap(
            RouteNode { pool_key: key, sqrt_ratio_limit: limit, skip_ahead: 0 },
            TokenAmount { token: token_in, amount: i129 { mag: amount, sign: false } },
        );
    router.clear_minimum(token_out, 0);
}

#[test]
#[fork(url: "https://starknet-sepolia-rpc.publicnode.com", block_tag: latest)]
fn pool_fees_go_to_the_creator_the_treasury_and_the_burn() {
    let env = setup();
    let token = launch_and_sell_out(env);
    let pad = ILaunchpadDispatcher { contract_address: env.pad };
    pad.graduate(token);
    let migrator = IEkuboMigratorDispatcher { contract_address: env.migrator };
    let key = migrator.pool_key(token, env.quote);

    // A buy and a sell, so both sides of the pool earn fees.
    let me = test_address();
    IMockQuoteDispatcher { contract_address: env.quote }.mint(me, (20 * STRK).into());
    swap(key, env.quote, token, 10 * STRK);
    swap(key, token, env.quote, balance_of(token, me) / 2);

    let creator_before = pad.creator_fees(token);
    let supply_before = IERC20Dispatcher { contract_address: token }.total_supply();
    let (quote_fees, token_fees) = migrator.collect_fees(token);
    assert!(quote_fees > 0 && token_fees > 0);

    let to_creator = quote_fees * 7000 / 10000;
    assert_eq!(pad.creator_fees(token), creator_before + to_creator);
    assert_eq!(balance_of(env.quote, env.treasury), quote_fees - to_creator);
    assert_eq!(
        IERC20Dispatcher { contract_address: token }.total_supply(),
        supply_before - token_fees.into(),
    );
}
