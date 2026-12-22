/**
 * LeadSync's live address. Where LeadSync is on, leads (/api/apply) and their documents (/muat-naik-dokumen)
 * go to LeadSync's production database. Where it is off, they stay on this site (the local database and
 * uploads folder).
 *
 * It is on in production builds (the live site, which Vercel builds with `next build`) and off in
 * `next dev`, so testing on a computer never reaches production. NEXT_PUBLIC_LEADSYNC_API_URL overrides
 * this: set it to an address to turn LeadSync on anywhere, or to an empty value to turn it off. Next.js
 * writes the value into the site when it is built (the upload page uses it in the browser), so a change to
 * it takes a new deploy.
 */
export const LEADSYNC_API_URL = (
  process.env.NEXT_PUBLIC_LEADSYNC_API_URL ??
  (process.env.NODE_ENV === "production" ? "https://script.leadsync.com.my" : "")
).trim();

/**
 * The site address every lead is sent to LeadSync under, whichever address the visitor used
 * (loanbuddy-credit-viewing.vercel.app for now). LeadSync knows Loanbuddy by it: it gives the lead to
 * Loanbuddy, and sends Loanbuddy's emails, only for this exact address.
 */
export const LEADSYNC_SITE_ORIGIN = "https://loanbuddy.com.my";

export function leadSyncEndpoint(path: string): string {
  return new URL(path, LEADSYNC_API_URL).toString();
}
