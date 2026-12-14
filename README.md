# Hushcurve

Bonding-curve token launches on Starknet where the trades are public and the traders are not.

Price, size, volume and curve progress sit on the public tape like on any launchpad. Orders placed through the
[STRK20 privacy pool](https://strk20.starknet.io) carry no wallet: the pool spends the buyer's notes, the launchpad
prices the curve, and the tokens land in an open note only the buyer can spend. Creators can launch the same way, so
there is no dev wallet to watch.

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
distinctive amount right after a distinctive deposit can still be linked by timing.

## Layout

```
contracts/   Cairo 2.18 package (Scarb + Starknet Foundry)
  src/launchpad.cairo   one contract runs every curve and is the pool's privacy_invoke helper
  src/curve.cairo       constant-product pricing over virtual reserves
  src/token.cairo       fixed-supply ERC20 deployed per launch
  src/mocks.cairo       MockPool reproduces the pool's withdraw → invoke → pull sequence for tests
  tests/                snforge tests, public and private paths
  scripts/              Sepolia deploy
app/         Next.js 16 front end, starknet.js 10.8 WalletAccountV6
```

### The curve

1B supply per token. 800M are sold along `x · y = k` over virtual reserves (1.073B virtual tokens, a configurable
amount of virtual STRK). The remaining 200M plus the STRK raised go to a migrator when the curve sells out. Fee is 1% of
the quote side.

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

Contracts (Linux or WSL; Starknet Foundry has no Windows build):

```
cd contracts
scarb build
snforge test
```

Deploy to Sepolia with an sncast account named `hushcurve-deployer`:

```
bash contracts/scripts/deploy-sepolia.sh
cd app && npm run sync-deployment
```

Front end:

```
cd app
npm install
npm run dev        # http://localhost:3200
```

Private orders need a wallet that implements the STRK20 Wallet API on Sepolia (Ready today). Any Starknet wallet can
trade on the public route.

## Status

Sepolia only, unaudited. Graduation calls a pluggable `IMigrator`; the Ekubo migrator is the next piece of work.

## License

MIT
