/**
 * Adds each lead /api/apply receives (from the RinggitPlus page and the /mohon-pinjaman-online form) to a
 * Google Sheet, under LeadSync's application ID when LeadSync took the lead (see ./route.ts).
 *
 * It only runs where GOOGLE_SHEET_WEBHOOK_URL is set: in .env.local (which git ignores) on a computer, and
 * in the Vercel project's Environment Variables for the live site. Nothing is sent from anywhere that
 * setting isn't. The URL is a Google Apps Script web app attached to the sheet; it adds the row under the
 * headers in the sheet's first row, matching them by name, and only if the request carries
 * GOOGLE_SHEET_WEBHOOK_SECRET. Staff Name, Status, Approve Amount and Remark are left for the team.
 *
 * Resolves true only when the sheet says it added the row.
 */

import type { LeadRecord } from "./leadRecord";

const SECTOR_LABELS: Record<string, string> = {
  "Penjawat-Awam": "Penjawat Awam",
  "Pekerja-GLC": "Pekerja GLC",
  "Pekerja-Swasta": "Pekerja Swasta",
  "Bekerja-Sendiri": "Bekerja Sendiri",
  "Freelance-Pekerja-Gig": "Freelance / Pekerja Gig",
  Pelajar: "Pelajar",
};

const BRANCH_LABELS: Record<string, string> = {
  kualaLumpur: "Kuala Lumpur",
  kuching: "Kota Samarahan",
  kotaSamarahan: "Kota Samarahan",
  bintulu: "Bintulu",
};

export async function sendLeadToGoogleSheet(lead: LeadRecord): Promise<boolean> {
  const url = process.env.GOOGLE_SHEET_WEBHOOK_URL;
  if (!url) {
    console.warn("[LOCAL API /api/apply] GOOGLE_SHEET_WEBHOOK_URL is not set, so the lead was not sent to the Google Sheet");
    return false;
  }

  // Amounts, ages and salaries go in as numbers, so the sheet can add them up
  const number = (value = "") => (/^\d+(\.\d+)?$/.test(value) ? Number(value) : value);

  const pageUrl = lead.fullUrl ?? "";
  const isRinggitPlus = lead.leadsFrom === "ringgitplus" || pageUrl.includes("/apply-personal-loan");

  // "How did you find us": RinggitPlus leads always start with "RinggitPlus", then any UTM tags
  // from an ad or partner link
  const utmTags = [lead.utm_source ?? "", lead.utm_campaign ?? ""].filter(
    (value) => value && !(isRinggitPlus && value.toLowerCase() === "ringgitplus"),
  );
  const foundUs = [isRinggitPlus ? "RinggitPlus" : (lead.leadsFrom ?? ""), ...utmTags].filter(Boolean);

  const row: Record<string, string | number> = {
    "Application Id": lead.applicationId,
    "Loan Amount": number(lead.amount),
    Age: number(lead.age),
    Name: lead.name ?? "",
    Email: lead.email ?? "",
    "Phone No": lead.phone ?? "",
    "Employment Sector": SECTOR_LABELS[lead.sector ?? ""] ?? lead.sector ?? "",
    "Monthly Gross Salary": number(lead.salary),
    "Monthly Nett Salary": number(lead.nettSalary),
    Origin: isRinggitPlus
      ? "RinggitPlus"
      : pageUrl.includes("/mohon-pinjaman-online")
        ? "Mohon Pinjaman Online"
        : "Website",
    Branch: BRANCH_LABELS[lead.branch ?? ""] ?? lead.branch ?? "",
    "How did you find us": foundUs.join(" / "),
    "Date Time": lead.submittedAt,
    // These columns fill in once the sheet has these headers in row 1
    "UTM Source": lead.utm_source ?? "",
    "UTM Medium": lead.utm_medium ?? "",
    "UTM Campaign": lead.utm_campaign ?? "",
    "UTM Term": lead.utm_term ?? "",
    "UTM Content": lead.utm_content ?? "",
  };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: process.env.GOOGLE_SHEET_WEBHOOK_SECRET ?? "", row }),
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    const reply = await response.text();
    if (response.ok && reply.includes('"ok":true')) {
      console.log("[LOCAL API /api/apply] Added to Google Sheet:", lead.applicationId);
      return true;
    }
    console.warn("[LOCAL API /api/apply] Google Sheet did not add the lead:", response.status, reply.slice(0, 300));
  } catch (err) {
    console.warn("[LOCAL API /api/apply] Could not reach the Google Sheet:", err);
  }
  return false;
}
