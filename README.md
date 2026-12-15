<p><img src="app/public/brand/hushcurve-logo.svg" alt="Hushcurve" width="320"></p>

Bonding-curve token launches on Starknet where the trades are public and the traders are not.

Live on Starknet Sepolia at **[hushcurve.xyz](https://hushcurve.xyz)**.

Price, size, volume and curve progress sit on the public tape like on any launchpad. Orders placed through the
[STRK20 privacy pool](https://strk20.starknet.io) carry no wallet: the pool spends the buyer's notes, the launchpad
prices the curve, and the tokens land in an open note only the buyer can spend. Creators can launch the same way, so
there is no dev wallet to watch. When a curve sells out, its liquidity moves into an Ekubo pool and stays there, and
the token keeps trading from the same page, privately too.

Built for the STRK20 Request for Startups, [RFP-06](https://strk20.starknet.io/rfp).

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
  src/swap.cairo        PrivateSwap, the pool's helper for private trades after graduation
  src/token.cairo       fixed-supply ERC20 deployed per launch, burnable by its holder
  src/mocks.cairo       MockPool reproduces the pool's withdraw → invoke → pull sequence for tests
  tests/                public and private paths, curve fuzzing, Ekubo on a Sepolia fork
  scripts/              Sepolia deploy, seed data, local CI
app/         Next.js 16 front end, starknet.js 10.8 WalletAccountV6
```

### The curve

1B supply per token. 793.1M are sold along `x · y = k` over virtual reserves (1.073B virtual tokens, 30 virtual STRK
on Sepolia) and 206.9M are kept for the pool. With that split, what a sold-out curve raises matches, within 0.007%,
what the pool needs at the curve's last price. Fee is 1% of the quote side.

**Fees.** 70% of the fee goes to the token's creator and 30% to the platform: 0.7% and 0.3% of every
trade. The split is a constant in the launchpad, so the owner cannot cut it. A public creator calls
`claim_creator_fees` from their address. A private creator committed to the hash of a key at launch; a `Claim` pool
action reveals that key, commits to the next one and pays into an open note, so the creator never appears on-chain.

**Opening tax.** For the first 20 seconds after a launch the fee starts at 99% and falls linearly to 1%, and one order
can take at most 5.5% of supply in that window (per order: a private launchpad cannot see wallets). The tax above 1%
goes to the platform only, so a creator gains nothing by sniping their own launch. The creator's dev buy, made in the
launch transaction, pays the normal 1% and stops at 5% of supply.

**Graduation.** When the last curve token is bought, trading stops and anyone can call `graduate`. The 206.9M reserved
tokens and the STRK the curve raised go to the `EkuboMigrator`, which opens an Ekubo pool at the ratio of that deposit
and puts all of it into one full-range position. The curve raises a hair less than the pool needs at its last price,
so every unit goes in and the pool opens within 0.007% of where the curve stopped. (Were there ever a surplus, it
would be split 70/30 like a fee.) The migrator holds the position and has no way to withdraw it, so the liquidity
is locked for good. `collect_fees` (anyone may call it) sends 70% of the pool's STRK fees to the creator through the
launchpad and 30% to a treasury fixed at deployment, and burns the token side.

**After graduation.** The token page trades against that pool through Ekubo's router. Private orders go through
`PrivateSwap`: the pool withdraws the input to it, it swaps on Ekubo and pays the output into an open note. It only
serves pools whose extension is one of the migrators it was deployed with, refuses partial fills and keeps nothing
between orders.

The migrator is also the Ekubo extension of every pool it opens. Ekubo skips an extension's hooks when the extension
itself is the caller, so its `before_initialize_pool` only runs for others, and refuses them: nobody can open a
token's pool early at a silly price and skim the deposit when the curve graduates. The launchpad's migrator can be set
once and never changed.

### Private orders

The wallet sends three STRK20 actions in one transaction:

1. `withdraw` STRK (or the token, when selling) from the user's notes to the launchpad
2. `transfer` with amount `OPEN` to create the note the output lands in
3. `invoke` the launchpad with a `PoolAction` (`Launch`, `Buy`, `Sell`, `Claim`)

`privacy_invoke` checks the caller is the pool, confirms the input actually arrived by comparing balance against what
it has accounted for, fills the order, approves the pool for the output and returns `Span<OpenNoteDeposit>`. A private
buy that takes the last tokens on a curve is sized to cost exactly what they cost, so it never needs a second note for
change. A private launch opens its note on the token's address before the token exists; the address is deterministic
and the app computes it locally.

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
| Launchpad (v4) | `0x00464dc3c0985c1da9db06133630fe8560ac01639206c0fbee5bfe23bb26b18a` |
| EkuboMigrator (v4) | `0x0693317fa7e3714bd9999cecb102f872bdc86943402bbabaca8c0a47560d7db0` |
| PrivateSwap | `0x05fceed49562fd10b234dc71beccaba613157749cc9e49764214087a8e95a8c8` |
| LaunchToken class | `0x043e80ca7111f3592e7a3899b1f748ffd15fd0c2c229daccc98f29c2941023df` |
| STRK20 pool | `0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91` |
| Ekubo core / positions / router | `0x0444…3384` / `0x06a2…17e5` / `0x0045…b763` |

The earlier launchpads ([v3](contracts/deployments/sepolia-v3.json), [v2](contracts/deployments/sepolia-v2.json))
stay live, and PrivateSwap serves their graduated pools too.

Private orders through the live Sepolia pool, placed from Ready against the current launchpad. Each was submitted by
a shared relayer, and the trader's address does not appear anywhere in the transaction:

| | Transaction |
|---|---|
| Private launch ($HPRB, creator withheld) | [`0x06a4…aec1`](https://sepolia.voyager.online/tx/0x06a40b297aef0e22fe1a537b9452732cb87b1dd9a02a90a1e7fea7731dfeaec1) |
| Private buy ($QFOX, 1 STRK) | [`0x04f0…5e6c`](https://sepolia.voyager.online/tx/0x04f0cafa64f81da09b95fa3c3cec40534b74c92fc120977d34a4706e7f475e6c) |
| Private sell ($QFOX, 7.06M) | [`0x04ec…b980`](https://sepolia.voyager.online/tx/0x04ecb43b898b7523f876f6664d8ce35939ea96964cf59f01e9e26045dae3b980) |
| Private buy after graduation, through PrivateSwap and Ekubo ($TIDE, 1 STRK) | [`0x019d…92e1`](https://sepolia.voyager.online/tx/0x019dc11dc139d8afb732a5ba37e25497c8851f7a4777caf1d29264a2eff492e1) |
| Private creator-fee claim into a note ($HPRB) | [`0x00ef…6df2`](https://sepolia.voyager.online/tx/0x00efd97bf19151869852bc6a5676c2413cd7b2eda209d9d0232dad8984cf6df2) |
| Graduation at the curve's last price ($TIDE, position #11488) | [`0x051b…9a9f`](https://sepolia.voyager.online/tx/0x051bfbf39df133710e0ef3c1d2b7b01782623e14ab9d6e6262e9e3ee94ea9a9f) |
| Pool fees collected: 70% of the STRK side to the creator, token side burned | [`0x06cc…cec1`](https://sepolia.voyager.online/tx/0x06ccb09c55700eab15a5a3ae4ec77af77bd37387c53ac9524721156adb1ecec1) |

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
