/**
 * LeadSync's live address (https://script.leadsync.com.my), from NEXT_PUBLIC_LEADSYNC_API_URL. Where it is
 * set, leads (/api/apply) and their documents (/muat-naik-dokumen) go to LeadSync's production database.
 * Where it isn't, they stay on this site (the local database and uploads folder), so testing on a computer
 * never reaches production.
 *
 * It is NEXT_PUBLIC_ because the upload page uses it in the browser. Next.js writes the value into the site
 * when it is built, so a change to it takes a new deploy.
 */
export const LEADSYNC_API_URL = process.env.NEXT_PUBLIC_LEADSYNC_API_URL?.trim() ?? "";

export function leadSyncEndpoint(path: string): string {
  return new URL(path, LEADSYNC_API_URL).toString();
}
