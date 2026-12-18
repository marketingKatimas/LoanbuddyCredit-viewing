/**
 * Remembers the link tags (UTM tags and ad click IDs) of the link a visitor arrived on, so a lead sent later,
 * from any page of the site, is still credited to the ad or partner that brought them. The newest tagged link
 * wins, and tags are kept for 30 days.
 *
 * This works like LeadSync's own tracker (leads-frontend: public/js/utm-tracker.js), with the same storage key,
 * tag list and format, so the two share what they remember. The tracker adds the tags to a hidden pageUrl
 * field; this site's forms build pageUrl when they are sent, so they add the tags themselves (leadLinkTags).
 * LeadSync's Traffic Analytics credits a lead from the tags in that page address.
 */

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type UtmTags = Partial<Record<(typeof UTM_KEYS)[number], string>>;

// Same list as LeadSync's tracker: UTM tags, then the click IDs Google, Meta and TikTok ads add
const TAG_NAMES = [
  ...UTM_KEYS,
  "utm_id",
  "gclid",
  "gbraid",
  "wbraid",
  "gad_source",
  "gad_campaignid",
  "fbclid",
  "ttclid",
] as const;
type LinkTags = Partial<Record<(typeof TAG_NAMES)[number], string>>;

const STORE_KEY = "lpd_link_tags";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

// The link tags in a query string, or null when there are none
function tagsFrom(search: string): LinkTags | null {
  const params = new URLSearchParams(search);
  const tags: LinkTags = {};
  for (const name of TAG_NAMES) {
    const value = params.get(name)?.trim();
    if (value) tags[name] = value.slice(0, 255);
  }
  return Object.keys(tags).length > 0 ? tags : null;
}

function rememberedTags(): LinkTags | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as { tags?: unknown; at?: unknown } | null;
    if (!saved || typeof saved.at !== "number" || Date.now() - saved.at > KEEP_MS) return null;
    // Keep only known tags that are text, whoever wrote them
    const stored = (saved.tags ?? {}) as Record<string, unknown>;
    const tags: LinkTags = {};
    for (const name of TAG_NAMES) {
      const value = stored[name];
      if (typeof value === "string" && value) tags[name] = value.slice(0, 255);
    }
    return Object.keys(tags).length > 0 ? tags : null;
  } catch {
    // Storage blocked (e.g. some private windows) or unreadable
    return null;
  }
}

// What a click is recorded as (as LeadSync's tracker does): ad auto-tagging without UTM tags still names the platform
function clickPayload(tags: LinkTags) {
  let source = tags.utm_source ?? "";
  let medium = tags.utm_medium ?? "";
  const campaign = tags.utm_campaign ?? tags.utm_id ?? tags.gad_campaignid ?? "";
  if (!source) {
    if (tags.gclid || tags.gbraid || tags.wbraid || tags.gad_source || tags.gad_campaignid) {
      source = "google";
      medium ||= "cpc";
    } else if (tags.fbclid) {
      source = "facebook";
      medium ||= "paid_social";
    } else if (tags.ttclid) {
      source = "tiktok";
      medium ||= "cpc";
    }
  }
  return { utm_campaign: campaign, utm_source: source, utm_medium: medium };
}

/**
 * Reports a visit through a tagged link, once per browser tab for the same link, so Traffic Analytics can count
 * it under Clicks. LeadSync's tracker reports it to LeadSync; this site reports it to its own
 * /api/track-utm-click, which saves it in the local LeadSync database (see that route).
 */
export function reportLinkClick() {
  const tags = tagsFrom(window.location.search);
  if (!tags) return;
  const payload = clickPayload(tags);
  if (!payload.utm_campaign && !payload.utm_source) return;

  const onceKey = "lpd_tracked_" + [payload.utm_campaign, payload.utm_source, payload.utm_medium].join("|");
  try {
    if (sessionStorage.getItem(onceKey)) return;
    sessionStorage.setItem(onceKey, "1");
  } catch {
    // Storage blocked: report it anyway
  }

  const endpoint = "/api/track-utm-click";
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon?.(endpoint, new Blob([body], { type: "text/plain" }))) return;
  } catch {
    // Fall back to fetch
  }
  fetch(endpoint, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {});
}

/** Saves the tags in the current page address, if it has any. */
export function rememberLinkTags() {
  const tags = tagsFrom(window.location.search);
  if (!tags) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ tags, at: Date.now() }));
  } catch {
    // Storage blocked; the address is still read when a form is sent
  }
}

/**
 * What a lead form sends: the page address, with the remembered tags added when the address has none of its
 * own (as LeadSync's tracker does), and each UTM tag on its own.
 */
export function leadLinkTags(): { pageUrl: string; utm: UtmTags } {
  const ownTags = tagsFrom(window.location.search);
  const tags = ownTags ?? rememberedTags() ?? {};

  const url = new URL(window.location.href);
  if (!ownTags) {
    for (const [name, value] of Object.entries(tags)) url.searchParams.set(name, value);
  }

  const utm: UtmTags = {};
  for (const key of UTM_KEYS) {
    if (tags[key]) utm[key] = tags[key];
  }
  return { pageUrl: url.toString(), utm };
}
