/**
 * LOCAL TESTING ONLY: builds a lead the way LeadSync's /applyform-upload-lbc saves it in "applies"
 * (leads-management: src/server.ts, and the Apply model in src/db.ts), so a lead saved in lpd-local,
 * the local copy of LeadSync's database, looks like a real one.
 *
 * It also keeps each UTM tag as its own field (utm_source, utm_medium, ...). LeadSync's Apply model
 * doesn't have these yet, so the real LeadSync drops them until its model is updated.
 */

import { UTM_KEYS, type UtmTags } from "@/lib/utm";

export type LeadRecord = {
  applicationId: string;
  amount?: string;
  age?: string;
  icno?: string;
  name?: string;
  email?: string;
  phone?: string;
  sector?: string;
  salary?: string;
  nettSalary?: string;
  branch?: string;
  leadsFrom?: string;
  submittedAt: string;
  origin?: string;
  origin2?: string;
  fullUrl?: string;
  deviceType?: string;
  userIp?: string;
  emailSent: boolean;
  fileUploaded: boolean;
  createdAt: Date;
  updatedAt: Date;
  __v: number;
} & UtmTags;

// The website a lead is saved under. LeadSync's CRM gives a lead to the company whose name is in its
// origin ("https://loanbuddy.com.my-kualaLumpur"), so a lead saved from localhost or an ngrok address
// would belong to no company. LEAD_SITE_ORIGIN (in .env.local) stands in for the live address.
export function siteOrigin(request: Request): string | undefined {
  try {
    const configured = process.env.LEAD_SITE_ORIGIN?.trim();
    if (configured) return new URL(configured).origin;
  } catch {
    // Not a web address: use the request's own origin
  }
  return request.headers.get("origin") || undefined;
}

export function toLeadRecord(applicationId: string, data: Record<string, unknown>, request: Request): LeadRecord {
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : "") || undefined;
  const origin = siteOrigin(request);
  const branch = text("branch");
  const now = new Date();

  // Each UTM tag the form sent; for a form that doesn't send them, the tags in its page address
  const pageQuery = (() => {
    try {
      return new URL(text("pageUrl") ?? "").searchParams;
    } catch {
      return new URLSearchParams();
    }
  })();
  const utm: UtmTags = {};
  for (const key of UTM_KEYS) {
    const value = text(key) ?? (pageQuery.get(key)?.trim() || undefined);
    if (value) utm[key] = value.slice(0, 200);
  }

  // Same fields, in the same order, as LeadSync saves them
  const record: LeadRecord = {
    applicationId,
    amount: text("amount"),
    age: text("age"),
    icno: text("icno"),
    name: text("name"),
    email: text("email"),
    phone: text("phone"),
    sector: text("sector"),
    salary: text("salary"),
    nettSalary: text("nettSalary") ?? text("netSalary"),
    branch,
    // "How did you find us"; the RinggitPlus page sends "ringgitplus"
    leadsFrom: text("leadsWhere"),
    submittedAt: malaysiaTime(now),
    // LeadSync adds the branch to the site address, e.g. https://loanbuddy.com.my-kualaLumpur
    origin: origin && branch ? `${origin}-${branch}` : origin,
    origin2: origin,
    fullUrl: text("pageUrl"),
    deviceType: text("deviceType"),
    userIp: request.headers.get("x-forwarded-for")?.split(",")[0].trim() || undefined,
    ...utm,
    // LeadSync's email job emails every lead still marked false, to the team and to the applicant.
    // A local test lead must never be emailed, so it is saved as already sent, like the imported leads.
    emailSent: true,
    fileUploaded: false,
    createdAt: now,
    updatedAt: now,
    __v: 0,
  };

  // Leave out fields the form didn't send, as Mongoose does
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as LeadRecord;
}

// "2026-12-11 14:05:09" in Malaysia time, as LeadSync writes submittedAt
export function malaysiaTime(date: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}
