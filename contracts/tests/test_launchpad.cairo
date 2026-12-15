use core::num::traits::Zero;
use hushcurve::curve::{CURVE_SUPPLY, LP_RESERVE, TOTAL_SUPPLY, VIRTUAL_TOKENS};
use hushcurve::launchpad::{
    ILaunchpadAdminDispatcher, ILaunchpadAdminDispatcherTrait, ILaunchpadAdminSafeDispatcher,
    ILaunchpadAdminSafeDispatcherTrait, ILaunchpadDispatcher, ILaunchpadDispatcherTrait,
    ILaunchpadSafeDispatcher, ILaunchpadSafeDispatcherTrait, Launchpad,
};
use hushcurve::mocks::{
    IMockMigratorDispatcher, IMockMigratorDispatcherTrait, IMockPoolDispatcher,
    IMockPoolDispatcherTrait, IMockPoolSafeDispatcher, IMockPoolSafeDispatcherTrait,
    IMockQuoteDispatcher, IMockQuoteDispatcherTrait,
};
use hushcurve::types::{BuyParams, LaunchParams, OpenNoteDeposit, Phase, PoolAction, SellParams};
use openzeppelin_interfaces::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, EventSpyAssertionsTrait, declare, spy_events,
    start_cheat_block_timestamp_global, start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::syscalls::call_contract_syscall;
use starknet::{ContractAddress, SyscallResult};

const STRK: u128 = 1_000_000_000_000_000_000;
const VIRTUAL_QUOTE: u128 = 30_000_000_000_000_000_000;
const FEE_BPS: u128 = 100;

#[derive(Drop, Copy)]
struct Env {
    pad: ContractAddress,
    quote: ContractAddress,
    pool: ContractAddress,
    owner: ContractAddress,
}

fn addr(name: felt252) -> ContractAddress {
    name.try_into().unwrap()
}

fn setup() -> Env {
    setup_with(0, 0)
}

fn setup_with(snipe_window: u64, snipe_start_bps: u128) -> Env {
    let owner = addr('owner');
    let (quote, _) = declare("MockQuote").unwrap().contract_class().deploy(@array![]).unwrap();
    let (pool, _) = declare("MockPool").unwrap().contract_class().deploy(@array![]).unwrap();
    let token_class = declare("LaunchToken").unwrap().contract_class();

    let mut calldata = array![];
    owner.serialize(ref calldata);
    pool.serialize(ref calldata);
    quote.serialize(ref calldata);
    (*token_class.class_hash).serialize(ref calldata);
    FEE_BPS.serialize(ref calldata);
    VIRTUAL_QUOTE.serialize(ref calldata);
    snipe_window.serialize(ref calldata);
    snipe_start_bps.serialize(ref calldata);
    let (pad, _) = declare("Launchpad").unwrap().contract_class().deploy(@calldata).unwrap();

    Env { pad, quote, pool, owner }
}

fn pad(env: Env) -> ILaunchpadDispatcher {
    ILaunchpadDispatcher { contract_address: env.pad }
}

fn erc20(token: ContractAddress) -> IERC20Dispatcher {
    IERC20Dispatcher { contract_address: token }
}

fn balance(token: ContractAddress, who: ContractAddress) -> u128 {
    erc20(token).balance_of(who).try_into().unwrap()
}

/// Mints quote to `who` and approves the launchpad to spend it.
fn fund(env: Env, who: ContractAddress, amount: u128) {
    IMockQuoteDispatcher { contract_address: env.quote }.mint(who, amount.into());
    start_cheat_caller_address(env.quote, who);
    erc20(env.quote).approve(env.pad, amount.into());
    stop_cheat_caller_address(env.quote);
}

fn launch_public(env: Env, creator: ContractAddress, dev_buy: u128) -> ContractAddress {
    if dev_buy > 0 {
        fund(env, creator, dev_buy);
    }
    start_cheat_caller_address(env.pad, creator);
    let token = pad(env).launch("Quiet Fox", "QFOX", "", 'salt-1', dev_buy, 0);
    stop_cheat_caller_address(env.pad);
    token
}

fn buy_public(env: Env, who: ContractAddress, token: ContractAddress, amount: u128) -> u128 {
    fund(env, who, amount);
    start_cheat_caller_address(env.pad, who);
    let out = pad(env).buy(token, amount, 0);
    stop_cheat_caller_address(env.pad);
    out
}

fn encode(action: PoolAction) -> Span<felt252> {
    let mut calldata = array![];
    action.serialize(ref calldata);
    calldata.span()
}

/// Plays the pool's part: withdraw `input_amount` to the launchpad, invoke, pull deposits.
fn through_pool(
    env: Env, input_token: ContractAddress, input_amount: u128, action: PoolAction,
) -> Span<OpenNoteDeposit> {
    IMockPoolDispatcher { contract_address: env.pool }
        .run(env.pad, input_token, input_amount, encode(action))
}

fn expect_revert<T, +Drop<T>>(result: Result<T, Array<felt252>>, error: felt252) {
    match result {
        Result::Ok(_) => panic!("call should have reverted"),
        Result::Err(data) => assert_eq!(*data.at(0), error),
    }
}

#[test]
fn public_launch_opens_a_curve() {
    let env = setup();
    let alice = addr('alice');
    let predicted = pad(env).token_address("Quiet Fox", "QFOX", 'salt-1');
    let token = launch_public(env, alice, 0);

    assert_eq!(token, predicted);
    let curve = pad(env).curve(token);
    assert_eq!(curve.phase, Phase::Trading);
    assert_eq!(curve.creator, alice);
    assert_eq!(curve.virtual_quote, VIRTUAL_QUOTE);
    assert_eq!(curve.virtual_tokens, VIRTUAL_TOKENS);
    assert_eq!(curve.tokens_left, CURVE_SUPPLY);
    assert_eq!(balance(token, env.pad), TOTAL_SUPPLY);
    assert_eq!(pad(env).token_count(), 1);
    assert_eq!(pad(env).token_at(0), token);
}

#[test]
fn launch_with_dev_buy_sends_tokens_to_creator() {
    let env = setup();
    let alice = addr('alice');
    let token = launch_public(env, alice, 2 * STRK);

    let held = balance(token, alice);
    assert!(held > 0);
    assert_eq!(pad(env).curve(token).tokens_left, CURVE_SUPPLY - held);
}

#[test]
fn public_buy_matches_quote() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    let bob = addr('bob');

    let quoted = pad(env).quote_buy(token, 10 * STRK);
    let out = buy_public(env, bob, token, 10 * STRK);

    assert_eq!(out, quoted.tokens_out);
    assert_eq!(balance(token, bob), quoted.tokens_out);
    assert_eq!(quoted.fee, STRK / 10);
    assert_eq!(pad(env).curve(token).real_quote, 10 * STRK - STRK / 10);
    assert_eq!(pad(env).config().fees, STRK / 10);
}

#[test]
fn selling_everything_back_returns_quote_minus_two_fees() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    let bob = addr('bob');
    let tokens = buy_public(env, bob, token, 10 * STRK);

    start_cheat_caller_address(token, bob);
    erc20(token).approve(env.pad, tokens.into());
    stop_cheat_caller_address(token);
    start_cheat_caller_address(env.pad, bob);
    let received = pad(env).sell(token, tokens, 0);
    stop_cheat_caller_address(env.pad);

    // 10 STRK in, 1% out on the way in and 1% on the way back.
    let ideal = 10 * STRK * 99 / 100 * 99 / 100;
    assert!(received <= ideal);
    assert!(ideal - received < 10);
    assert_eq!(balance(env.quote, bob), received);
    assert_eq!(pad(env).curve(token).tokens_left, CURVE_SUPPLY);
}

#[test]
#[feature("safe_dispatcher")]
fn buy_respects_min_out() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    let bob = addr('bob');
    let quoted = pad(env).quote_buy(token, STRK);
    fund(env, bob, STRK);

    start_cheat_caller_address(env.pad, bob);
    let safe = ILaunchpadSafeDispatcher { contract_address: env.pad };
    expect_revert(safe.buy(token, STRK, quoted.tokens_out + 1), 'SLIPPAGE');
}

#[test]
fn private_buy_fills_the_open_note() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    IMockQuoteDispatcher { contract_address: env.quote }.mint(env.pool, (5 * STRK).into());
    let quoted = pad(env).quote_buy(token, 5 * STRK);

    start_cheat_block_timestamp_global(1_765_000_000);
    let mut spy = spy_events();
    let deposits = through_pool(
        env,
        env.quote,
        5 * STRK,
        PoolAction::Buy(
            BuyParams {
                token, quote_in: 5 * STRK, min_tokens_out: 0, note_id: 0x11, refund_note_id: 0,
            },
        ),
    );

    assert_eq!(deposits.len(), 1);
    assert_eq!(
        *deposits.at(0), OpenNoteDeposit { note_id: 0x11, token, amount: quoted.tokens_out }
    );
    assert_eq!(balance(token, env.pool), quoted.tokens_out);
    assert_eq!(balance(env.quote, env.pool), 0);

    let curve = pad(env).curve(token);
    spy
        .assert_emitted(
            @array![
                (
                    env.pad,
                    Launchpad::Event::Trade(
                        Launchpad::Trade {
                            token,
                            trader: Zero::zero(),
                            private: true,
                            is_buy: true,
                            quote_amount: 5 * STRK,
                            token_amount: quoted.tokens_out,
                            fee: quoted.fee,
                            virtual_quote: curve.virtual_quote,
                            virtual_tokens: curve.virtual_tokens,
                            tokens_left: curve.tokens_left,
                            timestamp: 1_765_000_000,
                        },
                    ),
                ),
            ],
        );
}

#[test]
fn private_sell_pays_into_a_quote_note() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    IMockQuoteDispatcher { contract_address: env.quote }.mint(env.pool, (5 * STRK).into());
    let bought = through_pool(
        env,
        env.quote,
        5 * STRK,
        PoolAction::Buy(
            BuyParams {
                token, quote_in: 5 * STRK, min_tokens_out: 0, note_id: 0x11, refund_note_id: 0,
            },
        ),
    );
    let tokens = *bought.at(0).amount;
    let quoted = pad(env).quote_sell(token, tokens);

    let deposits = through_pool(
        env,
        token,
        tokens,
        PoolAction::Sell(SellParams { token, tokens_in: tokens, min_quote_out: 0, note_id: 0x22 }),
    );

    assert_eq!(deposits.len(), 1);
    assert_eq!(
        *deposits.at(0),
        OpenNoteDeposit { note_id: 0x22, token: env.quote, amount: quoted.quote_out },
    );
    assert_eq!(balance(env.quote, env.pool), quoted.quote_out);
    assert_eq!(balance(token, env.pool), 0);
}

#[test]
fn private_launch_leaves_no_creator() {
    let env = setup();
    IMockQuoteDispatcher { contract_address: env.quote }.mint(env.pool, (2 * STRK).into());
    let predicted = pad(env).token_address("Night Owl", "OWL", 'salt-9');

    let deposits = through_pool(
        env,
        env.quote,
        2 * STRK,
        PoolAction::Launch(
            LaunchParams {
                name: "Night Owl",
                symbol: "OWL",
                image: "ipfs://owl",
                salt: 'salt-9',
                quote_in: 2 * STRK,
                min_tokens_out: 0,
                note_id: 0x44,
            },
        ),
    );

    assert_eq!(deposits.len(), 1);
    let deposit = *deposits.at(0);
    assert_eq!(deposit.token, predicted);
    assert_eq!(deposit.note_id, 0x44);
    assert_eq!(balance(predicted, env.pool), deposit.amount);
    assert_eq!(pad(env).curve(predicted).creator, Zero::zero());
    assert_eq!(pad(env).image(predicted), "ipfs://owl");
}

#[test]
#[feature("safe_dispatcher")]
fn only_the_pool_can_invoke() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    start_cheat_caller_address(env.pad, addr('mallory'));
    let safe = ILaunchpadSafeDispatcher { contract_address: env.pad };
    let action = PoolAction::Buy(
        BuyParams { token, quote_in: STRK, min_tokens_out: 0, note_id: 1, refund_note_id: 0 },
    );
    expect_revert(safe.privacy_invoke(action), 'ONLY_POOL');
}

#[test]
#[feature("safe_dispatcher")]
fn pool_must_actually_send_the_input() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    let safe = IMockPoolSafeDispatcher { contract_address: env.pool };
    let action = PoolAction::Buy(
        BuyParams { token, quote_in: STRK, min_tokens_out: 0, note_id: 1, refund_note_id: 0 },
    );
    expect_revert(safe.run(env.pad, env.quote, 0, encode(action)), 'POOL_FUNDS_MISSING');
}

#[test]
#[feature("safe_dispatcher")]
fn last_buy_completes_the_curve_and_refunds() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    let bob = addr('bob');

    let out = buy_public(env, bob, token, 200 * STRK);

    assert_eq!(out, CURVE_SUPPLY);
    let curve = pad(env).curve(token);
    assert_eq!(curve.phase, Phase::Complete);
    assert_eq!(curve.tokens_left, 0);
    let spent = 200 * STRK - balance(env.quote, bob);
    // About 87.9 STRK reaches the reserves with these parameters, plus the 1% fee.
    assert!(curve.real_quote > 87 * STRK && curve.real_quote < 89 * STRK);
    assert!(spent > curve.real_quote && spent < curve.real_quote * 102 / 100);

    fund(env, bob, STRK);
    start_cheat_caller_address(env.pad, bob);
    let safe = ILaunchpadSafeDispatcher { contract_address: env.pad };
    expect_revert(safe.buy(token, STRK, 0), 'NOT_TRADING');
}

#[test]
#[feature("safe_dispatcher")]
fn private_completion_needs_a_refund_note() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    IMockQuoteDispatcher { contract_address: env.quote }.mint(env.pool, (400 * STRK).into());

    let safe = IMockPoolSafeDispatcher { contract_address: env.pool };
    let without_refund = PoolAction::Buy(
        BuyParams {
            token, quote_in: 200 * STRK, min_tokens_out: 0, note_id: 0x11, refund_note_id: 0,
        },
    );
    expect_revert(
        safe.run(env.pad, env.quote, 200 * STRK, encode(without_refund)), 'REFUND_NOTE_REQUIRED',
    );

    let deposits = through_pool(
        env,
        env.quote,
        200 * STRK,
        PoolAction::Buy(
            BuyParams {
                token, quote_in: 200 * STRK, min_tokens_out: 0, note_id: 0x11, refund_note_id: 0x33,
            },
        ),
    );
    assert_eq!(deposits.len(), 2);
    assert_eq!(*deposits.at(0).amount, CURVE_SUPPLY);
    let refund = *deposits.at(1);
    assert_eq!(refund.token, env.quote);
    assert_eq!(refund.note_id, 0x33);
    // The pool keeps 200 STRK it never sent, plus whatever came back as change.
    assert_eq!(balance(env.quote, env.pool), 200 * STRK + refund.amount);
}

#[test]
#[feature("safe_dispatcher")]
fn graduation_hands_liquidity_to_the_migrator() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    buy_public(env, addr('bob'), token, 200 * STRK);
    let raised = pad(env).curve(token).real_quote;

    let safe = ILaunchpadSafeDispatcher { contract_address: env.pad };
    expect_revert(safe.graduate(token), 'NO_MIGRATOR');

    let (migrator, _) = declare("MockMigrator")
        .unwrap()
        .contract_class()
        .deploy(@array![])
        .unwrap();
    start_cheat_caller_address(env.pad, env.owner);
    ILaunchpadAdminDispatcher { contract_address: env.pad }.set_migrator(migrator);
    stop_cheat_caller_address(env.pad);

    pad(env).graduate(token);

    assert_eq!(pad(env).curve(token).phase, Phase::Graduated);
    assert_eq!(balance(token, migrator), LP_RESERVE);
    assert_eq!(balance(env.quote, migrator), raised);
    let (seen_token, seen_quote, token_amount, quote_amount) = IMockMigratorDispatcher {
        contract_address: migrator,
    }
        .last();
    assert_eq!(seen_token, token);
    assert_eq!(seen_quote, env.quote);
    assert_eq!(token_amount, LP_RESERVE);
    assert_eq!(quote_amount, raised);
    expect_revert(safe.graduate(token), 'NOT_COMPLETE');
}

#[test]
#[feature("safe_dispatcher")]
fn only_owner_withdraws_fees() {
    let env = setup();
    let token = launch_public(env, addr('alice'), 0);
    buy_public(env, addr('bob'), token, 10 * STRK);
    let treasury = addr('treasury');

    start_cheat_caller_address(env.pad, addr('mallory'));
    let safe = ILaunchpadAdminSafeDispatcher { contract_address: env.pad };
    expect_revert(safe.withdraw_fees(treasury), 'Caller is not the owner');
    stop_cheat_caller_address(env.pad);

    start_cheat_caller_address(env.pad, env.owner);
    let amount = ILaunchpadAdminDispatcher { contract_address: env.pad }.withdraw_fees(treasury);
    stop_cheat_caller_address(env.pad);

    assert_eq!(amount, STRK / 10);
    assert_eq!(balance(env.quote, treasury), STRK / 10);
    assert_eq!(pad(env).config().fees, 0);
}

#[test]
#[feature("safe_dispatcher")]
fn launch_checks_metadata() {
    let env = setup();
    start_cheat_caller_address(env.pad, addr('alice'));
    let safe = ILaunchpadSafeDispatcher { contract_address: env.pad };
    expect_revert(safe.launch("", "X", "", 1, 0, 0), 'BAD_NAME');
    expect_revert(safe.launch("Name", "WAYTOOLONGSYMBOL", "", 2, 0, 0), 'BAD_SYMBOL');
}

/// Raw `launch` calldata with a hand-written name and a well-formed ticker and image.
fn launch_with_raw_name(
    env: Env, name: Array<felt252>, salt: felt252,
) -> SyscallResult<Span<felt252>> {
    let mut calldata = name;
    let symbol: ByteArray = "STRK";
    let image: ByteArray = "";
    symbol.serialize(ref calldata);
    image.serialize(ref calldata);
    calldata.append(salt);
    calldata.append(0);
    calldata.append(0);
    start_cheat_caller_address(env.pad, addr('alice'));
    let result = call_contract_syscall(env.pad, selector!("launch"), calldata.span());
    stop_cheat_caller_address(env.pad);
    result
}

/// A ByteArray whose pending word holds more bytes than its declared length would read as
/// one name here ("S") and another in a wallet that reads the whole word ("Starknet
/// Token"). The entry point's own deserialisation turns such names away; this keeps it so.
#[test]
#[feature("safe_dispatcher")]
fn launch_rejects_malformed_names() {
    let env = setup();
    expect_revert(
        launch_with_raw_name(env, array![0, 'Starknet Token', 1], 1),
        'Failed to deserialize param #1',
    );
    // A full 31-byte word left in the pending slot instead of the data array.
    expect_revert(
        launch_with_raw_name(env, array![0, 'abcdefghijklmnopqrstuvwxyz01234', 31], 2),
        'Failed to deserialize param #1',
    );
    // The same name in canonical form goes through.
    assert!(launch_with_raw_name(env, array![0, 'Starknet Token', 14], 3).is_ok());
}

#[test]
#[feature("safe_dispatcher")]
fn migrator_is_set_once() {
    let env = setup();
    let admin = ILaunchpadAdminSafeDispatcher { contract_address: env.pad };
    start_cheat_caller_address(env.pad, env.owner);
    expect_revert(admin.set_migrator(Zero::zero()), 'ZERO_MIGRATOR');
    ILaunchpadAdminDispatcher { contract_address: env.pad }.set_migrator(addr('first'));
    expect_revert(admin.set_migrator(addr('second')), 'MIGRATOR_LOCKED');
    stop_cheat_caller_address(env.pad);
    assert_eq!(pad(env).config().migrator, addr('first'));
}

#[test]
fn opening_tax_falls_to_the_base_fee() {
    // 25% at launch, falling to 1% over 60 seconds.
    let env = setup_with(60, 2500);
    start_cheat_block_timestamp_global(1_000_000);
    let token = launch_public(env, addr('alice'), 0);

    assert_eq!(pad(env).current_fee_bps(token), 2500);
    start_cheat_block_timestamp_global(1_000_030);
    assert_eq!(pad(env).current_fee_bps(token), 2500 - (2500 - 100) * 30 / 60);
    start_cheat_block_timestamp_global(1_000_060);
    assert_eq!(pad(env).current_fee_bps(token), 100);
}

#[test]
fn sniper_pays_the_opening_tax() {
    let env = setup_with(60, 2500);
    start_cheat_block_timestamp_global(1_000_000);
    let token = launch_public(env, addr('alice'), 0);

    let quoted = pad(env).quote_buy(token, 10 * STRK);
    assert_eq!(quoted.fee, 10 * STRK / 4);
    buy_public(env, addr('bot'), token, 10 * STRK);
    assert_eq!(pad(env).config().fees, 10 * STRK / 4);
}

#[test]
fn creator_opening_buy_is_not_taxed() {
    let env = setup_with(60, 2500);
    start_cheat_block_timestamp_global(1_000_000);
    launch_public(env, addr('alice'), 2 * STRK);
    // Only the normal 1% on the creator's own first buy.
    assert_eq!(pad(env).config().fees, 2 * STRK / 100);
}

#[test]
#[feature("safe_dispatcher")]
fn anti_snipe_settings_are_capped() {
    let env = setup();
    let admin = ILaunchpadAdminSafeDispatcher { contract_address: env.pad };
    start_cheat_caller_address(env.pad, env.owner);
    expect_revert(admin.set_anti_snipe(3601, 2500), 'SNIPE_WINDOW_TOO_LONG');
    expect_revert(admin.set_anti_snipe(60, 5001), 'SNIPE_FEE_TOO_HIGH');
}
