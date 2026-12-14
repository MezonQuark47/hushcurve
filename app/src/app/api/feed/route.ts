import { NextResponse } from "next/server";
import { getFeed } from "@/lib/indexer";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getFeed(), { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("feed", err);
    return NextResponse.json({ error: "The chain is not answering right now." }, { status: 502 });
  }
}
