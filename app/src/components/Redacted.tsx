import { EXPLORER } from "@/lib/config";
import { shortAddress } from "@/lib/format";

export function Redacted({ chars = 9, thin = false, label = "hidden" }: { chars?: number; thin?: boolean; label?: string }) {
  return (
    <span
      className={thin ? "redact thin" : "redact"}
      style={{ width: `${chars}ch` }}
      role="img"
      aria-label={label}
      title="Hidden. This went through the STRK20 privacy pool, so no wallet is attached to it."
    />
  );
}

/** A trader or creator: an address when public, a bar when it came through the pool. */
export function Party({ address, chars = 11, plain = false }: { address: string | null; chars?: number; plain?: boolean }) {
  if (!address) return <Redacted chars={chars} thin />;
  if (plain) return <span className="mono">{shortAddress(address)}</span>;
  return (
    <a className="mono" href={`${EXPLORER}/contract/${address}`} target="_blank" rel="noreferrer">
      {shortAddress(address)}
    </a>
  );
}
