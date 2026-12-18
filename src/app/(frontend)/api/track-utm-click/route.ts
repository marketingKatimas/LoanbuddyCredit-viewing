import { NextResponse } from "next/server";
import { siteOrigin } from "../apply/leadRecord";

/**
 * LOCAL STAND-IN for LeadSync's click endpoint (leads-frontend: TrafficAnalyticsController::trackClick).
 * Endpoint: POST /api/track-utm-click
 *
 * The site reports each visit through a tagged link here (src/lib/utm.ts, reportLinkClick). The click is
 * saved in the "utm_clicks" collection of the local MongoDB in MONGODB_URI (lpd-local), in the shape
 * LeadSync saves it, so the local portal's Traffic Analytics counts it under Clicks. Like a lead, it is
 * saved under the live site's domain (LEAD_SITE_ORIGIN), so the portal files it under the company.
 */

// Anyone can call this, so keep only short plain text
const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, 255) : "";

// At most 60 clicks a minute from one address, as LeadSync's endpoint allows
const recentByIp = new Map<string, number[]>();
function tooMany(ip: string): boolean {
  const now = Date.now();
  const recent = (recentByIp.get(ip) ?? []).filter((at) => now - at < 60_000);
  recent.push(now);
  recentByIp.set(ip, recent);
  if (recentByIp.size > 5000) recentByIp.clear();
  return recent.length > 60;
}

function siteDomain(request: Request): string {
  try {
    const origin = siteOrigin(request);
    return origin ? new URL(origin).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

export async function POST(request: Request) {
  let data: Record<string, unknown> = {};
  try {
    // Sent as plain text (what navigator.sendBeacon sends), read as JSON
    data = JSON.parse(await request.text());
  } catch {
    return NextResponse.json({ status: "ignored", message: "Not JSON." }, { status: 400 });
  }

  const campaign = text(data.utm_campaign);
  const source = text(data.utm_source);
  const medium = text(data.utm_medium);
  if (!campaign && !source) {
    return NextResponse.json({ status: "ignored", message: "No UTM parameters provided." });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "";
  if (tooMany(ip)) {
    return NextResponse.json({ status: "ignored", message: "Too many clicks." }, { status: 429 });
  }

  const domain = siteDomain(request);
  const click = {
    campaign: campaign || "(No Campaign Name)",
    source: source || "Direct / Social",
    medium: medium || "Organic",
    domain,
    company_domain: domain,
    ip,
    user_agent: (request.headers.get("user-agent") ?? "").slice(0, 255),
    created_at: new Date(),
  };

  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URI;
  try {
    if (!mongoUri) throw new Error("MONGODB_URI is not set");
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(mongoUri);
    try {
      await client.connect();
      await client.db().collection("utm_clicks").insertOne(click);
    } finally {
      await client.close();
    }
  } catch (err) {
    console.error("[LOCAL API /api/track-utm-click] Could not save the click:", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }

  return NextResponse.json({ status: "success" });
}
