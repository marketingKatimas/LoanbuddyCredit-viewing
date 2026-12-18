import { NextResponse, after } from "next/server";
import { sendLeadToGoogleSheet } from "./googleSheet";
import { toLeadRecord } from "./leadRecord";

/**
 * LOCAL DEVELOPMENT API ROUTE
 * Endpoint: POST /api/apply
 * 
 * Description:
 * Handles loan application form submissions locally during development.
 * Generates a mock applicationId, logs submitted application details to local console, and saves the
 * lead in the "applies" collection of the local MongoDB in MONGODB_URI, in the same shape LeadSync saves
 * it (see ./leadRecord.ts). Locally that is lpd-local, the local copy of LeadSync's database, set in
 * .env.local. Only once the lead is saved is it copied to a Google Sheet, when GOOGLE_SHEET_WEBHOOK_URL
 * is set (see ./googleSheet.ts), after the response, so the form doesn't wait on it.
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

    // RinggitPlus leads get their own prefix, so they stand out from the /mohon-pinjaman-online ones
    const mockApplicationId = `${data.source === "ringgitplus" ? "LBC-RP" : "LBC-LOCAL"}-${Date.now()}`;

    console.log("========================================");
    console.log("[LOCAL API /api/apply] Received Loan Application:");
    console.log("Application ID:", mockApplicationId);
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

    // Save the lead first, as LeadSync does; if it can't be saved, the form is told it failed
    // and nothing goes to the Google Sheet
    const lead = toLeadRecord(mockApplicationId, data, request);
    const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URI;
    try {
      if (!mongoUri) throw new Error("MONGODB_URI is not set");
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
    } catch (dbErr) {
      console.error("[LOCAL API /api/apply] Could not save the lead in local MongoDB, so it was not sent on:", dbErr);
      return NextResponse.json(
        { success: false, error: "Gagal menyimpan permohonan secara tempatan." },
        { status: 500 }
      );
    }

    after(() => sendLeadToGoogleSheet(lead));

    return NextResponse.json({
      success: true,
      message: "Permohonan berjaya diterima (Mod Pembangunan Tempatan).",
      applicationId: mockApplicationId,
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
