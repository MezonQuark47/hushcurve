<p><img src="app/public/brand/hushcurve-logo.svg" alt="Hushcurve" width="320"></p>

Bonding-curve token launches on Starknet where the trades are public and the traders are not.

Live on Starknet Sepolia at **[hushcurve.xyz](https://hushcurve.xyz)**.

Price, size, volume and curve progress sit on the public tape like on any launchpad. Orders placed through the
[STRK20 privacy pool](https://strk20.starknet.io) carry no wallet: the pool spends the buyer's notes, the launchpad
prices the curve, and the tokens land in an open note only the buyer can spend. Creators can launch the same way, so
there is no dev wallet to watch. When a curve sells out, its liquidity moves into an Ekubo pool and stays there.

Built for the STRK20 Request for Startups, [RFP-06](https://strk20.starknet.io/rfp/private-pumpfun).

## What is public and what is not

| | |
|---|---|
| Who bought or sold | withheld when the order comes through the pool |
| Who launched a token | withheld for private launches (creator is zero on-chain) |
| Where the creator's tokens are | withheld, they sit in encrypted notes |
| Trade size, price, time | public |
| Shielding into / withdrawing from the pool | public |

Amounts are never hidden. Identity privacy comes from the pool's shared relayers and the anonymity set, so a very
distinctive amount right after a distinctive deposit can still be linked by timing. [SECURITY.md](SECURITY.md) has
the full list of what is and is not promised, and what the owner can and cannot do.

## Layout

```
contracts/   Cairo 2.22 package (Scarb + Starknet Foundry)
  src/launchpad.cairo   one contract runs every curve and is the pool's privacy_invoke helper
  src/curve.cairo       constant-product pricing over virtual reserves
  src/migrator.cairo    Ekubo migrator, and the extension that keeps graduated pools closed until graduation
  src/token.cairo       fixed-supply ERC20 deployed per launch
  src/mocks.cairo       MockPool reproduces the pool's withdraw → invoke → pull sequence for tests
  tests/                public and private paths, curve fuzzing, Ekubo on a Sepolia fork
  scripts/              Sepolia deploy, seed data, local CI
app/         Next.js 16 front end, starknet.js 10.8 WalletAccountV6
```

### The curve

1B supply per token. 800M are sold along `x · y = k` over virtual reserves (1.073B virtual tokens, 30 virtual STRK on
Sepolia). Fee is 1% of the quote side.

**Opening tax.** For the first 60 seconds after a launch the fee starts at 25% and falls linearly to 1%. A bot that buys
in the first block pays for it; the creator's own opening buy, made in the launch transaction, pays the normal 1%.

**Graduation.** When the last curve token is bought, trading stops and anyone can call `graduate`. The 200M reserved
tokens and the STRK raised go to the `EkuboMigrator`, which opens an Ekubo pool at the ratio of the deposit and puts
everything into one full-range position. The migrator holds that position and has no way to withdraw it, so the
liquidity is locked for good; trading fees from it go to a treasury fixed at deployment.

The migrator is also the Ekubo extension of every pool it opens. Ekubo skips an extension's hooks when the extension
itself is the caller, so its `before_initialize_pool` only runs for others, and refuses them: nobody can open a
token's pool early at a silly price and skim the deposit when the curve graduates. The launchpad's migrator can be set
once and never changed.

### Private orders

The wallet sends three STRK20 actions in one transaction:

1. `withdraw` STRK (or the token, when selling) from the user's notes to the launchpad
2. `transfer` with amount `OPEN` to create the note the output lands in
3. `invoke` the launchpad with a `PoolAction` (`Launch`, `Buy`, `Sell`)

`privacy_invoke` checks the caller is the pool, confirms the input actually arrived by comparing balance against what
it has accounted for, fills the order, approves the pool for the output and returns `Span<OpenNoteDeposit>`. If a buy
sells out the curve, the wallet opens a second note for the change. A private launch opens its note on the token's
address before the token exists; the address is deterministic (`token_address` view).

## Running it

Contracts need Scarb 2.22 and Starknet Foundry 0.65 (Linux or WSL; Foundry has no Windows build). Sepolia only accepts
Sierra 1.10 classes, which is what Scarb 2.22 emits.

```
cd contracts
scarb build
snforge test                           # everything, including the Sepolia fork tests
bash scripts/check.sh                  # what CI runs
```

Deploy to Sepolia with an sncast account named `hushcurve-deployer`:

```
bash contracts/scripts/deploy-sepolia.sh
bash contracts/scripts/seed-sepolia.sh     # optional: sample launches, trades and one graduation
cd app && npm run sync-deployment
```

Front end:

```
cd app
cp .env.example .env.local      # PINATA_JWT enables image uploads
npm install
npm run dev                     # http://localhost:3200
```

Private orders need a wallet that implements the STRK20 Wallet API on Sepolia (Ready today). Any Starknet wallet can
trade on the public route.

## Deployments

Starknet Sepolia:

| | |
|---|---|
| Launchpad | `0x01875b0cb08e994704a30bdde763bdbe96b5e8cdc8ad064d3276c03709fed74c` |
| EkuboMigrator | `0x0541a600384b825aa8fa29a09444d7724b99e965d0c062ffd4256fb59511ea69` |
| LaunchToken class | `0x037cdd0d50b1e2146ff49a642286c3350cf3a220caff09f5333106c2191d2777` |
| STRK20 pool | `0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91` |
| Ekubo core / positions | `0x0444…3384` / `0x06a2…17e5` |

A curve taken all the way through: [$TIDE graduated](https://sepolia.voyager.online/tx/0x0461e0a9b2e96bb78835cbd6934b8b20324feef267c051c62bae3f1eeba101d9)
into Ekubo position #11482.

Private orders through the live Sepolia pool, placed from Ready against the first deployment
(`0x01d10f…59d5`). Each was submitted by a relayer, and the trader's address does not appear anywhere in the
transaction:

| | Transaction |
|---|---|
| Private launch ($WCAT, creator withheld) | [`0x0759…1826`](https://sepolia.voyager.online/tx/0x075930769d0ac3cc39cea742e64a1e07993b31a9f0f1416ab5a461f360d21826) |
| Private buy ($QFOX, 5 STRK) | [`0x4d1e…4024`](https://sepolia.voyager.online/tx/0x4d1e9c7f6beb0dd7c5cf65786ade99eb41ac57fd4126761bb8024454f294024) |
| Private sell ($QFOX, 20M) | [`0x04af…eab1`](https://sepolia.voyager.online/tx/0x04af2b47a693421439600ba2181cebcaa1dded11d50fd795e80a5833ee2eeab1) |

## Wallets

Private orders need a wallet that implements the STRK20 Wallet API. **Ready** is the reference: it switches network
on request, registers the viewing key through the API (`register`, Wallet API 0.10.5), shields, proves and relays.
Its relayer takes about 2 STRK per pool transaction on Sepolia. Xverse implements 0.10.4: it cannot be switched
from a page and registers only from its own UI. Ready rejects felts with leading zeros (`0x05a9…`) as
`INVALID_REQUEST_PAYLOAD`, so the app canonicalises every value it sends.

## Brand

Logos, the mark and the social card are in [`app/public/brand`](app/public/brand).

## Status

Sepolia only, unaudited. See [SECURITY.md](SECURITY.md).

## License

MIT
