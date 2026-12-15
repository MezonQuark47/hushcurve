//! Invariants of the curve maths, checked on random inputs.

use hushcurve::curve::{CURVE_SUPPLY, buy, new_curve, sell};
use hushcurve::types::{Curve, Phase};

const STRK: u128 = 1_000_000_000_000_000_000;
const VIRTUAL_QUOTE: u128 = 30_000_000_000_000_000_000;

fn fresh() -> Curve {
    new_curve('creator'.try_into().unwrap(), 0, VIRTUAL_QUOTE)
}

/// A curve somewhere along its way, so the invariants are not only checked at launch.
fn after(spent: u128) -> Curve {
    if spent == 0 {
        return fresh();
    }
    let (c, _) = buy(fresh(), spent, 100);
    c
}

fn bounded(x: u128, max: u128) -> u128 {
    1 + x % max
}

#[test]
#[fuzzer(runs: 300, seed: 7)]
fn a_buy_accounts_for_every_unit_of_quote(seed_spent: u128, seed_in: u128, seed_fee: u128) {
    let c = after(seed_spent % (80 * STRK));
    let quote_in = bounded(seed_in, 200 * STRK);
    let fee_bps = seed_fee % 5001;
    let (next, fill) = buy(c, quote_in, fee_bps);

    assert_eq!(fill.quote_net + fill.fee + fill.refund, quote_in);
    assert!(fill.tokens_out <= c.tokens_left);
    assert_eq!(next.tokens_left, c.tokens_left - fill.tokens_out);
    assert_eq!(next.real_quote, c.real_quote + fill.quote_net);
    if next.tokens_left == 0 {
        assert_eq!(next.phase, Phase::Complete);
    } else {
        assert_eq!(fill.refund, 0);
    }
}

#[test]
#[fuzzer(runs: 300, seed: 11)]
fn buying_and_selling_back_never_profits(seed_spent: u128, seed_in: u128) {
    let c = after(seed_spent % (60 * STRK));
    let quote_in = bounded(seed_in, 20 * STRK);
    let (mid, bought) = buy(c, quote_in, 100);
    if mid.phase != Phase::Trading || bought.tokens_out == 0 {
        return;
    }
    let (end, sold) = sell(mid, bought.tokens_out, 100);

    assert!(sold.quote_out <= quote_in);
    assert_eq!(end.tokens_left, c.tokens_left);
    assert!(end.real_quote >= c.real_quote);
}

#[test]
#[fuzzer(runs: 300, seed: 13)]
fn a_sell_never_pays_more_than_the_reserve(seed_spent: u128, seed_sell: u128) {
    let c = after(1 + seed_spent % (80 * STRK));
    let sold_so_far = CURVE_SUPPLY - c.tokens_left;
    if sold_so_far == 0 {
        return;
    }
    let tokens_in = bounded(seed_sell, sold_so_far);
    let (next, fill) = sell(c, tokens_in, 100);

    assert!(fill.quote_gross <= c.real_quote);
    assert_eq!(fill.quote_out + fill.fee, fill.quote_gross);
    assert_eq!(next.real_quote, c.real_quote - fill.quote_gross);
    assert!(next.tokens_left <= CURVE_SUPPLY);
}

#[test]
#[fuzzer(runs: 300, seed: 17)]
fn price_only_moves_with_the_trade(seed_spent: u128, seed_in: u128) {
    let c = after(seed_spent % (60 * STRK));
    let quote_in = bounded(seed_in, 10 * STRK);
    let (next, _) = buy(c, quote_in, 100);
    // virtual_quote / virtual_tokens can only rise on a buy
    let before: u256 = c.virtual_quote.into() * next.virtual_tokens.into();
    let after_: u256 = next.virtual_quote.into() * c.virtual_tokens.into();
    assert!(after_ >= before);
}
