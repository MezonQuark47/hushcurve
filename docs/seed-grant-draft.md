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

Hushcurve is a bonding-curve token launchpad built on STRK20. Every token is sold along a bonding curve whose state, trade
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
- Launchpad v4 0x00464dc3c0985c1da9db06133630fe8560ac01639206c0fbee5bfe23bb26b18a with its Ekubo migrator
  0x0693317fa7e3714bd9999cecb102f872bdc86943402bbabaca8c0a47560d7db0
- PrivateSwap 0x05fceed49562fd10b234dc71beccaba613157749cc9e49764214087a8e95a8c8: private trading of graduated tokens,
  swapping against their Ekubo pools from shielded notes
- Creator fees: 70% of the 1% trading fee and of the graduated pool's fees, claimable privately into a note
- A curve taken from launch to a locked Ekubo pool holding everything it raised (position #11490):
  0x0218827b3518f9454086f100207e304eb9746029750712d5baef427c770b67f5
- The pool's fees collected and split, 70% of the STRK side to the creator and the token side burned:
  0x063c9c324a3e5a039616a4a27db3e736db8940a4e4e3cf639a10c1a6701eb811
- Anti-snipe (99% falling to 1% over 20 seconds, 5.5% cap per order), a 5% dev-buy cap, image uploads to IPFS served
  through our own proxy, a live stats page, CI with fuzz tests and Ekubo fork tests

**Private orders through the live STRK20 pool, from Ready, on the current launchpad:**
- Private launch with a dev buy into a note, creator withheld ($GOJO): 0x0579807ebea85a2f1cfd4b042a19762a7e8c67d75933db218ee669021724dc7c
- Private buy ($QFOX): 0x07e090f3e83da8d4a96e92353c268c5f35870a22fa8ff794269055119d7c8be8
- Private buy ($GOJO): 0x01b8676eec814b65cccb8dea79278ccb02f47ee3f3a755737bc1bbd1a0370283
- Private sell ($GOJO): 0x057fdf6e0e187853d46147ee5679dc31520b826636b41373b03df933afd860b4
- Private buy of a graduated token through PrivateSwap and Ekubo ($TIDE): 0x054e3bc615c497bc457e0d5a8beb0ea86a311fe5f84eecc1da724587eefaa198
- Private creator-fee claim into a note ($GOJO): 0x04435e8f741508b76ac8f45e5dd1f1c473bae037a253896c912334b2f7ad0904
- In each, the sender is a shared pool relayer and the trader's address appears nowhere in the transaction: not in
  the sender, the calldata, the signature or any of the 19 to 28 events. The same flow also ran on the three earlier
  deployments (for example 0x075930769d0ac3cc39cea742e64a1e07993b31a9f0f1416ab5a461f360d21826).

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
- Graduation into a locked full-range Ekubo position opened at the curve's last price, with the migrator acting as the
  pool's extension so nobody can open the pool early and skim the deposit.
- Private trading after graduation through our own STRK20 helper, so a token never has to leave the pool to trade.
- Creator fees that keep private creators private: each claim reveals a one-time key and commits to the next.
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

**Business model:** 1% fee on the quote side of every curve trade, split 0.7% to the token's creator, 0.3%
to the platform. The opening tax paid by snipers goes to the platform. Graduated Ekubo positions keep earning their
1% pool fee, split the same way on the STRK side; the liquidity itself stays locked.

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
- Launch fee and copycat-name protection on the board
- USDC as the quote asset on mainnet, with graduation sized in dollars rather than STRK
- Routing graduated tokens through AVNU's private swap helper where it adds depth beyond the token's own pool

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
