// Token names and tickers come from whoever launched the token. Characters that change
// how the rest of the line renders, or that render as nothing, let one token pose as
// another ("QFOX" and "QF​OX" look the same), so they are dropped before display.

const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
const BIDI = /[؜‎‏‪-‮⁦-⁩]/g;
const INVISIBLE = /[­͏ᅟᅠ឴឵᠎​‌⁠-⁤ㅤ﻿ﾠ]/g;
// A zero-width joiner only does something between two emoji (👨‍👩‍👧); anywhere else it hides.
const LONE_ZWJ = /(?<!\p{Extended_Pictographic}️?)‍|‍(?!\p{Extended_Pictographic})/gu;

export function cleanLabel(value: string): string {
  return value.replace(CONTROLS, "").replace(BIDI, "").replace(INVISIBLE, "").replace(LONE_ZWJ, "").normalize("NFC").trim();
}

const encoder = new TextEncoder();

/** The contract limits names by bytes, not characters: "ç" is two of them. */
export function byteLength(value: string): number {
  return encoder.encode(value).length;
}
