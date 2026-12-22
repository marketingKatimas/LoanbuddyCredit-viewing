import { NextResponse, after } from "next/server";
import { LEADSYNC_API_URL } from "@/lib/leadsync";
import { sendLeadToGoogleSheet } from "./googleSheet";
import { sendLeadToLeadSync } from "./leadsync";
import { toLeadRecord, type LeadRecord } from "./leadRecord";

/**
 * Endpoint: POST /api/apply
 *
 * Description:
 * Handles loan application form submissions (the RinggitPlus page and /mohon-pinjaman-online).
 * Logs submitted application details to the console, then:
 * 1. Sends the lead to LeadSync's production database, where LeadSync is on: on the live site, not in
 *    `next dev` (see src/lib/leadsync.ts and ./leadsync.ts). LeadSync gives it its real application ID,
 *    which the sheet and the upload page then use.
 * 2. Sends it to the Google Sheet, when GOOGLE_SHEET_WEBHOOK_URL is set (see ./googleSheet.ts). When
 *    LeadSync has the lead, this happens after the response, so the form doesn't wait on it.
 * 3. Only when LeadSync didn't take the lead: keeps it under a stand-in application ID, and saves it in
 *    the "applies" collection of the MongoDB in MONGODB_URI (or DATABASE_URI), in the same shape LeadSync
 *    saves it (see ./leadRecord.ts). Locally that is lpd-local, the local copy of LeadSync's database,
 *    set in .env.local. Once the sheet has the lead this happens after the response; if the sheet didn't
 *    take it either, the form waits for the database instead.
 * The form is told it failed only when none of LeadSync, the sheet and the database has the lead.
 * The reply carries the application ID only when the upload page can use it (see the end of POST).
 */

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let data: Record<string, any> = {};

    if (contentType.includes("application/x-www-form-urlencoded")) {
      const formData = await request.formData();
      formData.forEach((value, key) => {
        data[key] = value;
      });
    } else if (contentType.includes("application/json")) {
      data = await request.json();
    } else {
      const text = await request.text();
      const params = new URLSearchParams(text);
      params.forEach((value, key) => {
        data[key] = value;
      });
    }

    console.log("========================================");
    console.log("[LOCAL API /api/apply] Received Loan Application:");
    if (data.source) console.log("Source:", data.source);
    console.log("Name:", data.name);
    console.log("Age:", data.age);
    console.log("Phone:", data.phone);
    console.log("Email:", data.email);
    console.log("Sector:", data.sector);
    console.log("Amount:", data.amount);
    console.log("Branch:", data.branch);
    console.log("Salary (Gross):", data.salary);
    console.log("Net Salary:", data.nettSalary || data.netSalary);
    if (data.leadsWhere) console.log("How did you find us:", data.leadsWhere);
    console.log("Submitted At:", new Date().toISOString());
    console.log("========================================");

    // Production first, for the lead's real application ID. Without it the lead gets a stand-in ID:
    // RinggitPlus leads get their own prefix, so they stand out from the /mohon-pinjaman-online ones
    const leadSyncId = await sendLeadToLeadSync(data, request);
    const applicationId =
      leadSyncId ?? `${data.source === "ringgitplus" ? "LBC-RP" : "LBC-LOCAL"}-${Date.now()}`;
    console.log("[LOCAL API /api/apply] Application ID:", applicationId);

    // Then the Google Sheet. If LeadSync has the lead, the sheet copy goes after the response. If not,
    // the sheet and then the database are the fallbacks, and the form is told it failed only if
    // neither can keep the lead
    const lead = toLeadRecord(applicationId, data, request);
    if (leadSyncId) {
      after(() => sendLeadToGoogleSheet(lead));
    } else if (await sendLeadToGoogleSheet(lead)) {
      after(() => saveLeadInDatabase(lead));
    } else if (!(await saveLeadInDatabase(lead))) {
      return NextResponse.json(
        { success: false, error: "Gagal menyimpan permohonan secara tempatan." },
        { status: 500 }
      );
    }

    // The upload page sends documents to the same place as the lead. With LeadSync on, it only takes
    // documents for an ID it gave, so a lead it refused gets no ID back, and the mohon form shows its
    // plain thank-you instead of sending the applicant to an upload that would fail
    const uploadId = leadSyncId ?? (LEADSYNC_API_URL ? undefined : applicationId);

    return NextResponse.json({
      success: true,
      message: "Permohonan berjaya diterima (Mod Pembangunan Tempatan).",
      applicationId: uploadId,
      receivedData: data,
    });
  } catch (error) {
    console.error("[LOCAL API /api/apply] Error processing local application:", error);
    return NextResponse.json(
      { success: false, error: "Gagal memproses permohonan secara tempatan." },
      { status: 500 }
    );
  }
}

// Saves the lead in the "applies" collection, as LeadSync does, when a database is set.
// Resolves true only once it is saved.
async function saveLeadInDatabase(lead: LeadRecord): Promise<boolean> {
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URI;
  if (!mongoUri) {
    console.warn("[LOCAL API /api/apply] MONGODB_URI is not set, so the lead was not saved in a database");
    return false;
  }
  try {
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(mongoUri);
    const db = client.db();
    try {
      await client.connect();
      await db.collection("applies").insertOne({ ...lead });
    } finally {
      await client.close();
    }
    console.log("[LOCAL API /api/apply] Saved the lead in local MongoDB:", `${db.databaseName}.applies`);
    return true;
  } catch (dbErr) {
    console.error("[LOCAL API /api/apply] Could not save the lead in local MongoDB:", dbErr);
    return false;
  }
}
