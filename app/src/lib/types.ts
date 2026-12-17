// Shapes the API sends to the browser. Token amounts travel as decimal strings.

export type Phase = "trading" | "complete" | "graduated";

export type TokenRow = {
  address: string;
  name: string;
  symbol: string;
  image: string;
  creator: string | null;
  privateLaunch: boolean;
  launchedAt: number;
  initialVirtualQuote: string;
  virtualQuote: string;
  virtualTokens: string;
  tokensLeft: string;
  realQuote: string;
  phase: Phase;
  trades: number;
  privateTrades: number;
  volume: string;
  lastTradeAt: number | null;
  /** Circulating supply sitting inside the STRK20 pool, i.e. held privately. */
  poolHeld: string | null;
  /** Quote per token in the Ekubo pool, once graduated. The curve's last price stops meaning anything then. */
  dexPrice: number | null;
  /** Volume over the last 24 hours, curve and Ekubo pool together, for the trending sort. */
  volume24h: string;
  /** Everything this token has earned its creator so far, claimed or not. */
  creatorEarned: string;
  /** Live price against the price 24 hours ago (or at launch, for younger tokens), as a ratio minus one. */
  change24h: number;
};

export type TradeRow = {
  token: string;
  symbol: string;
  trader: string | null;
  private: boolean;
  isBuy: boolean;
  quote: string;
  tokens: string;
  /** Quote per whole token once the trade settled: the curve's spot price, or the Ekubo pool's after graduation. */
  price: number;
  venue: "curve" | "ekubo";
  timestamp: number;
  tx: string;
  block: number;
};

export type Feed = {
  deployed: boolean;
  latestBlock: number;
  tokens: TokenRow[];
  trades: TradeRow[];
};

export type TokenDetail = {
  token: TokenRow;
  trades: TradeRow[];
};
