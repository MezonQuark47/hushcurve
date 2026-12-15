// Two ways to reach the launchpad. Public: an ordinary multicall from the user's
// account. Private: STRK20 actions the wallet proves and a relayer submits, so the
// user's address never touches the transaction.
import type { Call, STRK20_ACTION } from "starknet";
import { LAUNCHPAD, QUOTE } from "./config";
import { encodeByteArray, hex, u256 } from "./felt";

export type Strk20Action = STRK20_ACTION;

// The wallet swaps these literals for real values while assembling the transaction.
export const NOTE_0 = "${openNoteIds[0]}";

const ACTION = { launch: "0x0", buy: "0x1", sell: "0x2", claim: "0x3" } as const;

/**
 * Ready validates every felt against the spec pattern, which forbids leading zeros
 * (0x05a9… is rejected with INVALID_REQUEST_PAYLOAD, 0x5a9… is fine). Addresses are
 * stored zero-padded everywhere else, so everything is canonicalised on the way out.
 */
export function canonical(actions: Strk20Action[]): Strk20Action[] {
  const felt = (v: string) => (v.startsWith("0x") ? hex(BigInt(v)) : v);
  return actions.map((a) => {
    const out: Record<string, unknown> = { ...a };
    for (const key of ["token", "recipient", "contract", "amount"] as const) {
      const v = out[key];
      if (typeof v === "string" && v !== "OPEN") out[key] = felt(v);
    }
    if (Array.isArray(out.calldata)) out.calldata = (out.calldata as string[]).map(felt);
    return out as Strk20Action;
  });
}

/**
 * One open note, always. A buy that finishes the curve is sized by the caller to cost
 * exactly what the last tokens cost, so there is no change to send back and no second
 * note for it, a shape the live pool has never been shown to accept. If someone else
 * trades first and change appears after all, the launchpad reverts with
 * REFUND_NOTE_REQUIRED and nothing is lost.
 */
export function privateBuy(p: { token: string; quoteIn: bigint; minOut: bigint; recipient: string }): Strk20Action[] {
  return canonical([
    { type: "withdraw", token: QUOTE, amount: hex(p.quoteIn), recipient: LAUNCHPAD },
    { type: "transfer", token: p.token, amount: "OPEN", recipient: p.recipient },
    { type: "invoke", contract: LAUNCHPAD, calldata: [ACTION.buy, p.token, hex(p.quoteIn), hex(p.minOut), NOTE_0, "0x0"] },
  ]);
}

export function privateSell(p: { token: string; tokensIn: bigint; minOut: bigint; recipient: string }): Strk20Action[] {
  return canonical([
    { type: "withdraw", token: p.token, amount: hex(p.tokensIn), recipient: LAUNCHPAD },
    { type: "transfer", token: QUOTE, amount: "OPEN", recipient: p.recipient },
    {
      type: "invoke",
      contract: LAUNCHPAD,
      calldata: [ACTION.sell, p.token, hex(p.tokensIn), hex(p.minOut), NOTE_0],
    },
  ]);
}

export type LaunchInput = {
  name: string;
  symbol: string;
  image: string;
  salt: string;
  quoteIn: bigint;
  minOut: bigint;
};

function launchArgs(l: LaunchInput): string[] {
  return [
    ...encodeByteArray(l.name),
    ...encodeByteArray(l.symbol),
    ...encodeByteArray(l.image),
    l.salt,
    hex(l.quoteIn),
    hex(l.minOut),
  ];
}

/**
 * `predicted` is the token's address before it exists; the creator's note is opened on it.
 * `creatorCommit` is the hash of the key that will unlock the creator's first fee claim.
 */
export function privateLaunch(
  l: LaunchInput & { predicted: string; recipient: string; creatorCommit: string },
): Strk20Action[] {
  return canonical([
    { type: "withdraw", token: QUOTE, amount: hex(l.quoteIn), recipient: LAUNCHPAD },
    { type: "transfer", token: l.predicted, amount: "OPEN", recipient: l.recipient },
    { type: "invoke", contract: LAUNCHPAD, calldata: [ACTION.launch, ...launchArgs(l), NOTE_0, l.creatorCommit] },
  ]);
}

/** A private creator collects their fees into a fresh note of the quote token. Nothing is withdrawn. */
export function privateClaim(p: { token: string; key: string; nextCommit: string; recipient: string }): Strk20Action[] {
  return canonical([
    { type: "transfer", token: QUOTE, amount: "OPEN", recipient: p.recipient },
    { type: "invoke", contract: LAUNCHPAD, calldata: [ACTION.claim, p.token, p.key, p.nextCommit, NOTE_0] },
  ]);
}

export function publicClaim(token: string): Call[] {
  return [{ contractAddress: LAUNCHPAD, entrypoint: "claim_creator_fees", calldata: [token] }];
}

/** Wallet API 0.10.5 adds `register`; starknet.js 10.8 does not type it yet. Must be sent alone. */
export const register = [{ type: "register" }] as unknown as Strk20Action[];

export function shield(token: string, amount: bigint): Strk20Action[] {
  return canonical([{ type: "deposit", token, amount: hex(amount) }]);
}

export function unshield(token: string, amount: bigint, recipient: string): Strk20Action[] {
  return canonical([{ type: "withdraw", token, amount: hex(amount), recipient }]);
}

function approve(token: string, amount: bigint): Call {
  return { contractAddress: token, entrypoint: "approve", calldata: [LAUNCHPAD, ...u256(amount)] };
}

export function publicBuy(token: string, quoteIn: bigint, minOut: bigint): Call[] {
  return [
    approve(QUOTE, quoteIn),
    { contractAddress: LAUNCHPAD, entrypoint: "buy", calldata: [token, hex(quoteIn), hex(minOut)] },
  ];
}

export function publicSell(token: string, tokensIn: bigint, minOut: bigint): Call[] {
  return [
    approve(token, tokensIn),
    { contractAddress: LAUNCHPAD, entrypoint: "sell", calldata: [token, hex(tokensIn), hex(minOut)] },
  ];
}

export function publicLaunch(l: LaunchInput): Call[] {
  const launch: Call = { contractAddress: LAUNCHPAD, entrypoint: "launch", calldata: launchArgs(l) };
  return l.quoteIn > 0n ? [approve(QUOTE, l.quoteIn), launch] : [launch];
}
