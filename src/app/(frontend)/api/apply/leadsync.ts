/**
 * Sends a lead to LeadSync's live endpoint, /applyform-upload-lbc (leads-management: src/server.ts). LeadSync
 * saves it in its production database with a real application ID, adds it to its own Google Sheets, and its
 * email job emails it to the team and the applicant.
 *
 * It only runs where NEXT_PUBLIC_LEADSYNC_API_URL is set (see src/lib/leadsync.ts), so a lead sent from a
 * computer without it never reaches production.
 *
 * The lead goes from this server, not the browser, under the site address in LEAD_SITE_ORIGIN
 * (https://loanbuddy.com.my), because LeadSync:
 * - only takes leads from the addresses on its allowed list (ALLOWED_ORIGINS), and the Vercel address isn't on it;
 * - sends a lead Loanbuddy's emails only when it comes from https://loanbuddy.com.my exactly;
 * - gives a lead to the company named in its address.
 * LeadSync still checks the reCAPTCHA token the page sent, and saves nothing without a good one.
 *
 * Resolves LeadSync's application ID, or null if LeadSync didn't save the lead.
 */

import { LEADSYNC_API_URL, leadSyncEndpoint } from "@/lib/leadsync";
import { siteOrigin } from "./leadRecord";

export async function sendLeadToLeadSync(data: Record<string, unknown>, request: Request): Promise<string | null> {
  if (!LEADSYNC_API_URL) {
    console.warn("[LOCAL API /api/apply] NEXT_PUBLIC_LEADSYNC_API_URL is not set, so the lead was not sent to LeadSync");
    return null;
  }

  // Every field the form sent, token included, as the form would send it to LeadSync itself
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string") body.append(key, value);
  }

  const origin = siteOrigin(request);
  // LeadSync keeps the first address in X-Forwarded-For as the lead's userIp: pass the visitor's on
  const visitorIp = request.headers.get("x-forwarded-for")?.split(",")[0].trim();

  try {
    const response = await fetch(leadSyncEndpoint("/applyform-upload-lbc"), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(origin ? { Origin: origin } : {}),
        ...(visitorIp ? { "X-Forwarded-For": visitorIp } : {}),
      },
      body,
      signal: AbortSignal.timeout(20000),
    });
    const reply = await response.text();
    if (response.ok) {
      const applicationId = (JSON.parse(reply) as { applicationId?: unknown }).applicationId;
      if (typeof applicationId === "string" && applicationId) {
        console.log("[LOCAL API /api/apply] Saved in LeadSync:", applicationId);
        return applicationId;
      }
    }
    console.warn("[LOCAL API /api/apply] LeadSync did not save the lead:", response.status, reply.slice(0, 300));
  } catch (err) {
    console.warn("[LOCAL API /api/apply] Could not reach LeadSync:", err);
  }
  return null;
}
