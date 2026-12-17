import { notFound } from "next/navigation";
import { getToken } from "@/lib/indexer";
import { TokenView } from "./TokenView";

const SLOW = Symbol("slow");

/**
 * Whether the launchpad knows this token: true, false, or null when the index could not
 * say in time. A cold index can take a while to fill, and the page should not wait on it.
 */
async function known(address: string): Promise<boolean | null> {
  try {
    const found = await Promise.race([
      getToken(address),
      new Promise<typeof SLOW>((resolve) => setTimeout(() => resolve(SLOW), 2500)),
    ]);
    return found === SLOW ? null : found !== null;
  } catch {
    // The chain is not answering; the view shows its own error.
    return null;
  }
}

/** Made-up and mistyped addresses get a real 404, so they are never indexed as token pages. */
export default async function TokenPage({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ address }, query] = await Promise.all([params, searchParams]);
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(address)) notFound();
  // Straight after a launch the index has not seen the token yet; the view waits for it.
  if (query.new !== "1" && (await known(address)) === false) notFound();
  return <TokenView address={address} />;
}
