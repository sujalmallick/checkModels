import { NextResponse } from "next/server";
import { buildRssXml, getChangelogItems } from "@/lib/changelog";

export const revalidate = 300;

export async function GET() {
  const items = await getChangelogItems();
  const xml = buildRssXml(items);

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
