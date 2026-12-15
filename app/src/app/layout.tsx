import type { Metadata } from "next";
import { Martian_Mono, Newsreader, Schibsted_Grotesk } from "next/font/google";
import { Masthead } from "@/components/Masthead";
import { Wire } from "@/components/Wire";
import { Jobs } from "@/components/Jobs";
import { WalletPicker } from "@/components/WalletPicker";
import { FeedProvider } from "@/components/FeedProvider";
import "./globals.css";

const serif = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});
const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Martian_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://hushcurve.xyz"),
  title: { default: "Hushcurve", template: "%s · Hushcurve" },
  openGraph: { siteName: "Hushcurve", type: "website" },
  twitter: { card: "summary_large_image" },
  description:
    "Private bonding-curve token launches on Starknet. Charts, volume and market cap are public; the wallets behind the trades are not.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <FeedProvider>
          <Masthead />
          <Wire />
          <main className="page">{children}</main>
          <footer className="page colophon">
            <span>Hushcurve runs on Starknet Sepolia testnet. Tokens and STRK here have no real value.</span>
            <span>
              Private trades settle through the <a href="https://strk20.starknet.io" target="_blank" rel="noreferrer">STRK20</a>{" "}
              privacy pool.
            </span>
          </footer>
          <Jobs />
          <WalletPicker />
        </FeedProvider>
      </body>
    </html>
  );
}
