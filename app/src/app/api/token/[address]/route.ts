import { NextResponse } from "next/server";
import { getToken } from "@/lib/indexer";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(address)) {
    return NextResponse.json({ error: "Not an address." }, { status: 400 });
  }
  try {
    const detail = await getToken(address);
    if (!detail) return NextResponse.json({ error: "No such token on this launchpad." }, { status: 404 });
    return NextResponse.json(detail, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("token", err);
    return NextResponse.json({ error: "The chain is not answering right now." }, { status: 502 });
  }
}
