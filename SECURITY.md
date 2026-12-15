# Security

Hushcurve runs on Starknet Sepolia and has not been audited. Please do not use it with funds you care about.

## Reporting

Found something? Open a [private security advisory](https://github.com/MezonQuark47/hushcurve/security/advisories/new)
on this repository rather than a public issue. Include the contract or page, what an attacker gains, and the steps to
reproduce it.

## What the system promises

| | Promise |
|---|---|
| Trader identity | An order placed through the STRK20 pool carries no wallet address. The pool's relayer submits it; the launchpad sees the pool as caller and records the trader as zero. |
| Creator identity | A private launch records the creator as zero, and the creator's allocation lands in an encrypted note. |
| Curve integrity | Buys and sells follow `x · y = k` over virtual reserves. Rounding always favours the reserves. A sell can never pay out more than the curve has taken in. |
| Pool funds | `privacy_invoke` only runs when the caller is the pool and only spends what the pool actually sent: the contract compares its balance against what it has already accounted for. |
| Graduated liquidity | When a curve sells out, the reserved tokens and the raised STRK go into a full-range Ekubo position held by the migrator, which has no way to withdraw it. |
| Pool opening | The migrator is the Ekubo extension of every pool it creates and refuses `initialize_pool` from anyone else, so a pool cannot be opened early at a bad price and skimmed at graduation. |

## What it does not promise

- **Amounts are public.** Trade sizes, prices and times are on the tape by design. A distinctive amount right after a
  distinctive deposit can be linked by timing.
- **Shielding and withdrawing are public.** The depositing address and amount are visible when STRK enters the pool,
  and the destination and amount are visible on the way out.
- **Sniping is priced, not prevented.** The opening tax makes the first minute expensive; it does not stop a bot from
  buying.
- **The wallet sees your notes.** Your wallet (and, for Ready and Xverse, its servers) holds the viewing key and builds
  proofs. Hushcurve never receives it.

## Who can do what

The launchpad has an owner. Everything the owner can change is capped and emits an event.

| Owner can | Bounds |
|---|---|
| Change the trading fee | at most 3% |
| Change the opening tax | at most 50%, over at most one hour |
| Change the virtual liquidity of future curves | existing curves are never touched |
| Set the migrator | **once**; after that it is locked |
| Withdraw accrued protocol fees | fees only, never curve reserves |

The owner cannot move curve reserves, cannot touch graduated liquidity, cannot pause trading and cannot upgrade the
contracts. The migrator has no owner at all; its treasury address, which receives Ekubo trading fees, is fixed at
deployment.

## Known limitations

- **Launch front-running.** A token's address depends on its name, ticker and salt. Someone who sees a pending launch
  can launch the same three first and make the original revert. Nothing is lost but the fee.
- **Stray transfers.** Tokens or STRK sent straight to the launchpad, rather than through a trade, are not tracked and
  can be used by the next private order. Do not send funds to the contract directly.
- **Unlimited launches.** Launching is free, so names can be copied and the board can be spammed.
- **No pause and no upgrade path.** A bug means a redeploy. The pool address is fixed at deployment.
- **Opening tax and the clock.** The tax follows the block timestamp, which the sequencer sets. The app widens slippage
  during the first minute for this reason.

## Front end

- Content Security Policy, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`
  and HSTS are set on every page.
- Token images are IPFS only and are served through `/api/img`, so a token's creator never sees the address of anyone
  who views it. The proxy only serves images that a token on this launchpad uses, so it cannot be used to host other
  files under this domain. It fetches from a fixed list of gateways, caps the size at 2 MB and checks the file's own
  bytes for PNG, JPEG, GIF or WebP; SVG is refused. The operator can withhold an image with `BLOCKED_IMAGE_CIDS`.
- Uploads only come from the launch form on this site, are limited to 1 MB, checked the same way and rate-limited.
  Before pinning, the server strips every piece of metadata (EXIF with GPS position and camera serial, XMP, comments,
  embedded thumbnails, trailing data), since a pinned file is public for good and could otherwise name a withheld
  creator.
- Token names and tickers are shown without control, direction-changing or invisible characters, so one token cannot
  pose as another, and launch metadata that is not well-formed is ignored.
- Every felt sent to the wallet is canonicalised. The wallet is asked for its network right before every signature,
  and nothing is sent unless it answers Sepolia. A private launch's token address is computed locally, not fetched.
- Balance reads still go from the browser to a public Starknet RPC, which therefore sees the reader's IP next to the
  address being read.

## Tests

`contracts/tests` covers every public and private path against a mock pool, invariant fuzzing of the curve maths, and
graduation against the live Ekubo contracts on a Sepolia fork.
