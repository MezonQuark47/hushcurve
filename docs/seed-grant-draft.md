# Seed grant application — draft answers

Field-by-field drafts for the Starknet Foundation Seed Grant form. Personal and legal fields are left for the
applicant. Numbers marked TBD get filled once Sepolia usage is in.

## General

**Project name:** Hushcurve

**One liner:** Hushcurve addresses wallet surveillance in token launches (copy-trade alerts, dev-wallet watching,
sniper tracking) for memecoin traders and creators through a bonding-curve launchpad whose trades settle through the
STRK20 privacy pool on Starknet.

**Website:** https://hushcurve.xyz (live, running against Starknet Sepolia)

**Project GitHub:** https://github.com/MezonQuark47/hushcurve

## Project details

**Project overview**

Hushcurve is a pump.fun-style launchpad built on STRK20. Every token is sold along a bonding curve whose state, trade
sizes and prices are public, so charts, market caps and graduation progress work exactly as traders expect. What is
missing is the link between a trade and a wallet: orders placed through the STRK20 pool are executed by the launchpad as
a `privacy_invoke` helper, paid from the buyer's shielded notes and delivered into an open note only the buyer can
spend. Creators can launch privately too, which removes the "dev wallet" that every memecoin community watches.

It is a direct answer to STRK20 RFP-06 (bonding-curve launches with hidden buyers, visible price action). On other
chains, launch activity is the most surveilled moment in a token's life: wallets with a track record get copy-traded,
devs get dumped on the moment they move. Starknet is the only place where this can be done with real funds today,
because STRK20 lets an ordinary contract act on private balances.

**Current phase:** MVP/Development (live on Starknet Sepolia)

**Raise details:** N/A, no external funding, no revenue yet.

**What already works on Sepolia:**
- Launchpad 0x01875b0cb08e994704a30bdde763bdbe96b5e8cdc8ad064d3276c03709fed74c with its Ekubo migrator
  0x0541a600384b825aa8fa29a09444d7724b99e965d0c062ffd4256fb59511ea69
- A curve taken from launch to a locked Ekubo pool (position #11482):
  0x0461e0a9b2e96bb78835cbd6934b8b20324feef267c051c62bae3f1eeba101d9
- Opening tax against sniping (25% falling to 1% over the first minute), image uploads to IPFS served through our own
  proxy, a live stats page, CI with fuzz tests

**Private orders through the live STRK20 pool, from Ready** (first deployment, 0x01d10f…59d5):
- Private launch, creator withheld: 0x075930769d0ac3cc39cea742e64a1e07993b31a9f0f1416ab5a461f360d21826
- Private buy: 0x4d1e9c7f6beb0dd7c5cf65786ade99eb41ac57fd4126761bb8024454f294024
- Private sell: 0x04af2b47a693421439600ba2181cebcaa1dded11d50fd795e80a5833ee2eeab1
- In each, the sender is a pool relayer and the trader's address appears nowhere in the transaction.

## Technical

**Integrated chains:** Starknet (Sepolia testnet today, mainnet planned in Milestone 1)

**Project live:** Yes — Testnet

**Tools, infrastructure & frameworks:**
- Cairo 2.22, Scarb, Starknet Foundry (snforge, sncast), OpenZeppelin Cairo 4.0
- STRK20 privacy pool: `privacy_invoke` helper pattern, open notes, `OpenNoteDeposit`
- starknet.js 10.8 `WalletAccountV6` and the STRK20 Wallet API (`strk20InvokeTransaction`, `strk20Balances`)
- Ekubo for graduated liquidity (live on Sepolia: our migrator is a pool extension), AVNU private swaps for trading after graduation

**Starknet specifics:** Built for Starknet from the start. The product depends on STRK20, which only exists on Starknet.

**Starknet language:** Cairo. All contracts are written in Cairo 2.22.

**Starknet contributions:** TBD (hackathons, open-source work, community activity)

**Proposed solution / unique value**
- A launchpad contract that doubles as a STRK20 anonymizer: launch, buy and sell all work from shielded balances.
- Private launches: the creator field is zero on-chain and the creator's allocation lives in notes.
- Deterministic token addresses so a private launch can open the creator's note before the token exists.
- Exact change handling: a buy that sells out the curve returns the unused STRK into a second private note, which keeps
  the pool's "every open note gets filled" rule intact.
- A public "held unseen" metric per token: the share of circulating supply sitting inside the pool.
- Graduation into a locked full-range Ekubo position, with the migrator acting as the pool's extension so nobody can open
  the pool early and skim the deposit.
- An opening tax that makes first-block sniping expensive without needing anyone's identity, which a private launchpad
  cannot check anyway.
- Open-source contracts with a mock pool that reproduces the withdraw → invoke → pull sequence, usable by any team
  writing STRK20 helpers.

## Strategy & execution

**Project KPIs**
- Tokens launched, and the share launched privately
- Trades, and the share routed through the STRK20 pool
- STRK volume through the curves
- Curves that sell out and graduate
- STRK shielded into the pool by Hushcurve users (new pool demand)

**User acquisition strategy**
- Listing on the STRK20 live-apps page and the Starknet ecosystem directory
- Starknet memecoin and trading communities on X and Telegram; launch competitions with STRK prizes on testnet
- Partnerships with Ekubo and AVNU, where graduated tokens trade
- Creator incentives (fee share, see Milestone 3)

## Business & financials

**Business model:** 1% fee on the quote side of every curve trade, the opening tax paid by snipers, and the trading fees
of every graduated Ekubo position (sent to the treasury; the liquidity itself stays locked). A share goes back to
creators in Milestone 2.

**Project cost components:** development, security review, RPC and indexer hosting, community and launch campaigns.

**Security & audits:** No external audit yet. Contracts are covered by snforge tests for every public and private path
(access control, slippage, pool funding checks, curve completion and refunds, graduation, fee withdrawal, opening tax),
invariant fuzzing of the curve maths, and graduation against the live Ekubo contracts on a Sepolia fork. SECURITY.md
lists what the owner can and cannot do and the known limitations. An external review is planned before mainnet and
budgeted in Milestone 1.

## Project plan (draft — amounts total 25,000 USD in STRK)

**Milestone 1 — Mainnet beta (upfront, 5,000 USD)**
- Launchpad and Ekubo migrator deployed on Starknet mainnet against the live STRK20 pool
- At least 3 mainnet transactions through the pool (private launch, buy, sell) and one mainnet graduation
- hushcurve.xyz switched to mainnet, backed by a persistent indexer instead of per-instance memory
- Independent review of the Cairo contracts, findings fixed

**Milestone 2 — Fair openings and creators (10,000 USD, ~2 months later)**
- Sealed-bid opening round for new launches, settled from shielded notes (the RFP-08 primitive applied to launches)
- Creator fee share, claimable privately into a note
- Launch fee and copycat-name protection on the board
- Private trading of graduated tokens through the AVNU private swap helper, from the token page

**Milestone 3 — Traction (10,000 USD, ~2 months later)**
- Mainnet launch campaign with Starknet communities and creators
- Targets, read from the live stats page: TBD launches, TBD% of trades through the pool, TBD STRK volume, TBD graduations

## Past work & grants

**Track record:** TBD (live projects with links)

**Previously applied for a Seed Grant:** No

**Other grants:** TBD

## Collaboration & support

**Starknet collaborations:** StarkWare privacy team (STRK20 integration review), Ekubo (graduation), AVNU (private
swaps after graduation), wallet teams shipping the STRK20 Wallet API.

**Extra support:** Mainnet proving and relayer details for helper contracts; introductions to Starknet trading
communities.
