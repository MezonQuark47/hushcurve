// Private orders on a graduated token. The pool withdraws the input to the PrivateSwap
// helper, which trades it against the token's Ekubo pool and pays the output into an
// open note, so the order carries no wallet even after the curve is gone.
import { canonical, NOTE_0, type Strk20Action } from "./actions";
import { SWAP_HELPER } from "./config";
import type { PoolKey } from "./ekubo";
import { hex } from "./felt";

export function privateSwap(p: {
  key: PoolKey;
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  minOut: bigint;
  recipient: string;
}): Strk20Action[] {
  return canonical([
    { type: "withdraw", token: p.tokenIn, amount: hex(p.amountIn), recipient: SWAP_HELPER },
    { type: "transfer", token: p.tokenOut, amount: "OPEN", recipient: p.recipient },
    // SwapRequest: pool key, token in, amount in, minimum out, note.
    { type: "invoke", contract: SWAP_HELPER, calldata: [...p.key, p.tokenIn, hex(p.amountIn), hex(p.minOut), NOTE_0] },
  ]);
}
