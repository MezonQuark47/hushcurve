use starknet::ContractAddress;

/// Same field order as `privacy::objects::OpenNoteDeposit`. The pool decodes our return
/// value positionally, so this layout must never change.
#[derive(Serde, Copy, Drop, PartialEq, Debug)]
pub struct OpenNoteDeposit {
    pub note_id: felt252,
    pub token: ContractAddress,
    pub amount: u128,
}

/// The single argument of `privacy_invoke`. The wallet sends it as raw calldata:
/// the variant index first, then the fields in order.
#[derive(Serde, Drop, Debug)]
pub enum PoolAction {
    Launch: LaunchParams,
    Buy: BuyParams,
    Sell: SellParams,
    Claim: ClaimParams,
}

#[derive(Serde, Drop, Debug)]
pub struct LaunchParams {
    pub name: ByteArray,
    pub symbol: ByteArray,
    pub image: ByteArray,
    pub salt: felt252,
    pub quote_in: u128,
    pub min_tokens_out: u128,
    pub note_id: felt252,
    /// Poseidon hash of the first key the anonymous creator will claim fees with.
    pub creator_commit: felt252,
}

#[derive(Serde, Copy, Drop, Debug)]
pub struct BuyParams {
    pub token: ContractAddress,
    pub quote_in: u128,
    pub min_tokens_out: u128,
    pub note_id: felt252,
    /// Second open note, only needed when the buy can complete the curve and leave change.
    pub refund_note_id: felt252,
}

#[derive(Serde, Copy, Drop, Debug)]
pub struct SellParams {
    pub token: ContractAddress,
    pub tokens_in: u128,
    pub min_quote_out: u128,
    pub note_id: felt252,
}

/// A private creator collecting fees. `key` must hash to the stored commitment and is
/// spent by the claim; `next_commit` is the hash of the key for the next claim.
#[derive(Serde, Copy, Drop, Debug)]
pub struct ClaimParams {
    pub token: ContractAddress,
    pub key: felt252,
    pub next_commit: felt252,
    pub note_id: felt252,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug, starknet::Store)]
pub enum Phase {
    #[default]
    Unlisted,
    Trading,
    Complete,
    Graduated,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug, starknet::Store)]
pub struct Curve {
    pub phase: Phase,
    /// Zero when the token was launched through the pool.
    pub creator: ContractAddress,
    pub launched_at: u64,
    pub virtual_quote: u128,
    pub virtual_tokens: u128,
    pub real_quote: u128,
    pub tokens_left: u128,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct Config {
    pub pool: ContractAddress,
    pub quote_token: ContractAddress,
    pub token_class: starknet::ClassHash,
    pub fee_bps: u128,
    pub initial_virtual_quote: u128,
    pub migrator: ContractAddress,
    pub fees: u128,
    pub snipe_window: u64,
    pub snipe_start_bps: u128,
    pub creator_share_bps: u128,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct BuyFill {
    pub tokens_out: u128,
    /// Quote that entered the reserves.
    pub quote_net: u128,
    pub fee: u128,
    /// Unused quote handed back when the buy completed the curve.
    pub refund: u128,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct SellFill {
    pub quote_out: u128,
    /// Quote that left the reserves (quote_out + fee).
    pub quote_gross: u128,
    pub fee: u128,
}
