//! Constant-product pricing over virtual reserves. Every token starts with the same
//! shape as on pump.fun: 1B supply, 793.1M sold along the curve, 206.9M kept back for
//! DEX liquidity. With 1.073B virtual tokens that split makes the quote a sold-out curve
//! raises match, within 0.007%, what the pool needs at the curve's last price.

use crate::types::{BuyFill, Curve, Phase, SellFill};

pub const BPS: u128 = 10_000;
pub const TOTAL_SUPPLY: u128 = 1_000_000_000_000_000_000_000_000_000;
pub const CURVE_SUPPLY: u128 = 793_100_000_000_000_000_000_000_000;
pub const LP_RESERVE: u128 = 206_900_000_000_000_000_000_000_000;
pub const VIRTUAL_TOKENS: u128 = 1_073_000_000_000_000_000_000_000_000;
/// The creator's buy in the launch transaction stops at 5% of supply.
pub const MAX_DEV_BUY: u128 = 50_000_000_000_000_000_000_000_000;
/// While the anti-snipe fee runs, one buy stops at 5.5% of supply. Per order, not per
/// wallet: wallets are exactly what a private launchpad cannot see.
pub const MAX_EARLY_BUY: u128 = 55_000_000_000_000_000_000_000_000;

pub fn new_curve(
    creator: starknet::ContractAddress, launched_at: u64, virtual_quote: u128,
) -> Curve {
    Curve {
        phase: Phase::Trading,
        creator,
        launched_at,
        virtual_quote,
        virtual_tokens: VIRTUAL_TOKENS,
        real_quote: 0,
        tokens_left: CURVE_SUPPLY,
    }
}

pub fn buy(curve: Curve, quote_in: u128, fee_bps: u128) -> (Curve, BuyFill) {
    assert(quote_in > 0, 'ZERO_AMOUNT');
    let fee = mul_div(quote_in, fee_bps, BPS);
    let net = quote_in - fee;
    let out = mul_div(curve.virtual_tokens, net, curve.virtual_quote + net);

    if out < curve.tokens_left {
        assert(out > 0, 'ZERO_OUTPUT');
        let next = Curve {
            virtual_quote: curve.virtual_quote + net,
            virtual_tokens: curve.virtual_tokens - out,
            real_quote: curve.real_quote + net,
            tokens_left: curve.tokens_left - out,
            ..curve,
        };
        return (next, BuyFill { tokens_out: out, quote_net: net, fee, refund: 0 });
    }

    // This buy reaches the end of the curve. Sell exactly what is left, charge only the
    // quote that costs, and hand the rest back.
    let out = curve.tokens_left;
    let needed = mul_div_up(curve.virtual_quote, out, curve.virtual_tokens - out);
    let mut gross = mul_div_up(needed, BPS, BPS - fee_bps);
    if gross > quote_in {
        gross = quote_in;
    }
    let next = Curve {
        phase: Phase::Complete,
        virtual_quote: curve.virtual_quote + needed,
        virtual_tokens: curve.virtual_tokens - out,
        real_quote: curve.real_quote + needed,
        tokens_left: 0,
        ..curve,
    };
    (
        next,
        BuyFill {
            tokens_out: out, quote_net: needed, fee: gross - needed, refund: quote_in - gross,
        },
    )
}

pub fn sell(curve: Curve, tokens_in: u128, fee_bps: u128) -> (Curve, SellFill) {
    assert(tokens_in > 0, 'ZERO_AMOUNT');
    assert(curve.tokens_left + tokens_in <= CURVE_SUPPLY, 'EXCEEDS_SOLD');
    let mut gross = mul_div(curve.virtual_quote, tokens_in, curve.virtual_tokens + tokens_in);
    if gross > curve.real_quote {
        gross = curve.real_quote;
    }
    let fee = mul_div(gross, fee_bps, BPS);
    let out = gross - fee;
    assert(out > 0, 'ZERO_OUTPUT');
    let next = Curve {
        virtual_quote: curve.virtual_quote - gross,
        virtual_tokens: curve.virtual_tokens + tokens_in,
        real_quote: curve.real_quote - gross,
        tokens_left: curve.tokens_left + tokens_in,
        ..curve,
    };
    (next, SellFill { quote_out: out, quote_gross: gross, fee })
}

pub fn mul_div(a: u128, b: u128, c: u128) -> u128 {
    let a: u256 = a.into();
    let b: u256 = b.into();
    let c: u256 = c.into();
    (a * b / c).try_into().expect('MATH_OVERFLOW')
}

fn mul_div_up(a: u128, b: u128, c: u128) -> u128 {
    let a: u256 = a.into();
    let b: u256 = b.into();
    let c: u256 = c.into();
    ((a * b + c - 1) / c).try_into().expect('MATH_OVERFLOW')
}
