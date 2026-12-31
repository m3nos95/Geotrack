import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import {
  authorizeReportSend,
  parseEmailList,
  resolveSampleCompany,
} from "./recipient-policy.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface EmailRequest {
  to: string;
  cc?: string;
  subject: string;
  filename?: string;
  /** LabTrak PDF (legacy name). Prefer attachmentBase64 for non-PDF. */
  pdfBase64?: string;
  attachmentBase64?: string;
  contentType?: string;
  /** When set, used as the plain-text email body instead of the LabTrak template. */
  textBody?: string;
  gmailUser?: string;
  gmailAppPassword?: string;
  reportType?: string;
  contract?: string;
  testNo?: string;
  material?: string;
  location?: string;
  dateSampled?: string;
  dateTested?: string;
  result?: string;
  reportedBy?: string;
  road?: string;
  contractor?: string;
  projectManager?: string | null;
  sourceApp?: string;
  /** Per-source report distribution fields */
  reportVersion?: "internal" | "source";
  sampleId?: string | null;
  companyId?: string | null;
  resendOf?: string | null;
  sentBy?: string | null;
}

function buildBody(data: EmailRequest): string {
  const lines = [
    `A ${data.reportType || "Lab Report"} has been completed in LabTrak.`,
    "",
    `Contract:        ${data.contract || "—"}`,
    `Road / Project:  ${data.road || "—"}`,
    `Contractor:      ${data.contractor || "—"}`,
  ];
  if (data.projectManager) {
    lines.push(`Project Manager: ${data.projectManager}`);
  }
  lines.push(
    "",
    `Test No:      ${data.testNo || "—"}`,
    `Date Sampled: ${data.dateSampled || "—"}`,
    `Date Tested:  ${data.dateTested || "—"}`,
    `Material:     ${data.material || "—"}`,
    `Location:     ${data.location || "—"}`,
    "",
    `Result: ${data.result || "—"}`,
    "",
    `Reported by:  ${data.reportedBy || "—"}`,
    "",
    "─────────────────────────────────────────",
    "Automated notification from LabTrak.",
    "The full report is attached as a PDF.",
  );
  return lines.join("\n");
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeGmailPass(pass: string): string {
  return pass.replace(/\s+/g, "");
}

const MAIL_ROLES = new Set([
  "admin",
  "section_admin",
  "field",
  "lab",
  "concrete",
  "hotmix",
  "precast",
  "chemlab",
  "pm",
]);

interface CallerContext {
  role: string;
  displayName: string;
  email: string;
  // deno-lint-ignore no-explicit-any
  admin: any;
}

async function signedInMailContext(req: Request): Promise<CallerContext | Response> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const authHeader = req.headers.get("Authorization") || "";
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonResponse({ error: "Email service is missing its Supabase credentials." }, 500);
  }
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return jsonResponse({ error: "Sign in to LabTrak before sending mail." }, 401);
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  const caller = userData?.user;
  if (userErr || !caller) {
    return jsonResponse({ error: "Sign in to LabTrak before sending mail." }, 401);
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileErr } = await admin
    .from("st_user_profiles")
    .select("role, active, display_name")
    .eq("auth_user_id", caller.id)
    .maybeSingle();
  if (profileErr) return jsonResponse({ error: profileErr.message }, 500);
  const role = profile?.active === false ? "" : (profile?.role || "");
  if (!MAIL_ROLES.has(role)) {
    return jsonResponse({ error: "This sign-in cannot send LabTrak mail." }, 403);
  }
  return {
    role,
    displayName: profile?.display_name || caller.email || role,
    email: caller.email || "",
    admin,
  };
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// deno-lint-ignore no-explicit-any
async function resolveProjectPmEmail(admin: any, managerValue: string | null | undefined): Promise<string | null> {
  const mgr = String(managerValue || "").trim();
  if (!mgr) return null;
  const { data: profiles } = await admin
    .from("st_user_profiles")
    .select("auth_user_id, app_user_id, display_name")
    .eq("role", "pm")
    .eq("active", true);
  const match = (profiles || []).find((p: { app_user_id?: string; display_name?: string }) =>
    (p.app_user_id && p.app_user_id === mgr) ||
    (p.display_name && p.display_name.trim().toLowerCase() === mgr.toLowerCase())
  );
  if (!match?.auth_user_id) return null;
  const { data: uData } = await admin.auth.admin.getUserById(match.auth_user_id);
  return uData?.user?.email || null;
}

// deno-lint-ignore no-explicit-any
async function logReportSend(admin: any, row: Record<string, unknown>): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from("report_email_sends")
      .insert(row)
      .select("id")
      .maybeSingle();
    if (error) {
      console.warn("report_email_sends insert skipped:", error.message);
      return null;
    }
    return data?.id || null;
  } catch (e) {
    console.warn("report_email_sends insert error:", e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const ctx = await signedInMailContext(req);
    if (ctx instanceof Response) return ctx;
    const { admin, displayName } = ctx;

    const payload: EmailRequest = await req.json();
    const bodyUser = payload.gmailUser?.trim() || "";
    const bodyPass = normalizeGmailPass(payload.gmailAppPassword || "");
    const envUser = (Deno.env.get("GMAIL_USER") || "").trim();
    const envPass = normalizeGmailPass(Deno.env.get("GMAIL_APP_PASSWORD") || "");
    const gmailUser = envUser || bodyUser;
    const gmailPass = envPass || bodyPass;
    if (!gmailUser || !gmailPass) {
      return jsonResponse({
        error:
          "Gmail not configured. Add your Gmail address and app password in LabTrak Settings → Auto-Email (or GeoTrak Submit request), or set GMAIL_USER and GMAIL_APP_PASSWORD in Supabase Edge Function secrets.",
      }, 500);
    }

    const { to, cc, subject, filename } = payload;
    const attachmentB64 = (payload.attachmentBase64 || payload.pdfBase64 || "")
      .trim();
    if (!to?.trim() || !subject?.trim() || !attachmentB64) {
      return jsonResponse({
        error:
          "Missing required fields: to, subject, and attachmentBase64 (or pdfBase64)",
      }, 400);
    }

    let recipients = parseEmailList(to);
    let ccRecipients = parseEmailList(cc || "");
    if (!recipients.length) {
      return jsonResponse({ error: "No valid recipient addresses in to" }, 400);
    }

    const isManagedReport = payload.reportVersion === "internal" || payload.reportVersion === "source";
    let resolvedCompanyId: string | null = payload.companyId || null;
    let resolvedCompanyName: string | null = null;

    if (isManagedReport) {
      // Load global internal lab list
      const { data: sharedRow } = await admin
        .from("labtrak_shared")
        .select("payload")
        .eq("id", "report_internal_distribution")
        .maybeSingle();
      const globalInternal = parseEmailList(sharedRow?.payload?.emails || "");

      // Load project & PM email when contract is present
      let projectInternal: string[] = [];
      let pmEmail: string | null = null;
      const contractKey = String(payload.contract || "").trim();
      if (contractKey && contractKey !== "—") {
        const { data: proj } = await admin
          .from("projects")
          .select("email_distribution, project_manager")
          .ilike("contract", contractKey)
          .is("deleted_at", null)
          .maybeSingle();
        if (proj) {
          projectInternal = parseEmailList(proj.email_distribution || "");
          pmEmail = await resolveProjectPmEmail(admin, proj.project_manager);
        }
      }
      if (!pmEmail && payload.projectManager) {
        pmEmail = await resolveProjectPmEmail(admin, payload.projectManager);
      }

      const internalAllowed = parseEmailList([
        ...globalInternal,
        ...projectInternal,
        ...(pmEmail ? [pmEmail] : []),
      ]);

      let company: { id: string; name: string; active?: boolean } | null = null;
      let companyContacts: Array<{ company_id: string; email: string; active?: boolean }> = [];

      if (payload.reportVersion === "source") {
        const [{ data: companies }, { data: maps }, { data: contacts }] = await Promise.all([
          admin.from("source_companies").select("id, name, name_key, active"),
          admin.from("source_company_map").select("stockpile_key, company_id"),
          admin.from("source_contacts").select("company_id, email, active"),
        ]);

        if (payload.sampleId) {
          const { data: sample } = await admin
            .from("samples")
            .select("id, supplied_by, source, test_category")
            .eq("id", payload.sampleId)
            .maybeSingle();
          if (sample) {
            const resolved = resolveSampleCompany(sample, maps || [], companies || []);
            company = resolved.company;
          }
        } else if (payload.companyId) {
          company = (companies || []).find((c: { id: string; active?: boolean }) =>
            String(c.id) === String(payload.companyId) && c.active !== false
          ) || null;
        }

        if (company) {
          resolvedCompanyId = company.id;
          resolvedCompanyName = company.name;
          companyContacts = (contacts || []).filter(
            (c: { company_id: string }) => String(c.company_id) === String(company!.id)
          );
        }
      }

      const authz = authorizeReportSend({
        version: payload.reportVersion,
        requestedTo: recipients,
        requestedCc: ccRecipients,
        internalAllowed,
        company,
        companyContacts,
        ccLabAllowed: globalInternal.length ? globalInternal : internalAllowed,
      });

      if (!authz.ok) {
        if (authz.code === "skipped_no_company" || authz.code === "skipped_no_contact") {
          await logReportSend(admin, {
            sample_id: payload.sampleId || null,
            test_no: payload.testNo || null,
            contract: payload.contract || null,
            company_id: resolvedCompanyId,
            company_name: resolvedCompanyName,
            version: payload.reportVersion,
            recipients_to: [],
            recipients_cc: [],
            subject,
            status: authz.code,
            error: authz.error,
            resend_of: payload.resendOf || null,
            sent_by: payload.sentBy || displayName,
          });
        }
        return jsonResponse({ ok: false, code: authz.code, error: authz.error }, authz.status);
      }

      recipients = authz.to;
      ccRecipients = authz.cc;
    }

    const fileBytes = decodeBase64(attachmentB64);
    const contentType = (payload.contentType || "application/pdf").trim() ||
      "application/pdf";
    const defaultName = contentType.includes("sheet") ||
        contentType.includes("excel") || /\.xlsx$/i.test(filename || "")
      ? "attachment.xlsx"
      : contentType.includes("csv")
      ? "attachment.csv"
      : "report.pdf";
    const emailContent = (payload.textBody && payload.textBody.trim())
      ? payload.textBody.trim()
      : buildBody(payload);

    const client = new SMTPClient({
      connection: {
        hostname: "smtp.gmail.com",
        port: 465,
        tls: true,
        auth: {
          username: gmailUser,
          password: gmailPass,
        },
      },
    });

    try {
      // deno-lint-ignore no-explicit-any
      const mailOpts: any = {
        from: gmailUser,
        to: recipients,
        subject,
        content: emailContent,
        attachments: [
          {
            filename: filename || defaultName,
            content: fileBytes,
            encoding: "binary",
            contentType,
          },
        ],
      };
      if (ccRecipients.length) mailOpts.cc = ccRecipients;
      await client.send(mailOpts);
      await client.close();
    } catch (smtpErr) {
      const errMsg = smtpErr instanceof Error ? smtpErr.message : String(smtpErr);
      if (isManagedReport) {
        await logReportSend(admin, {
          sample_id: payload.sampleId || null,
          test_no: payload.testNo || null,
          contract: payload.contract || null,
          company_id: resolvedCompanyId,
          company_name: resolvedCompanyName,
          version: payload.reportVersion,
          recipients_to: recipients,
          recipients_cc: ccRecipients,
          subject,
          status: "failed",
          error: errMsg,
          resend_of: payload.resendOf || null,
          sent_by: payload.sentBy || displayName,
        });
      }
      throw smtpErr;
    }

    let sendId: string | null = null;
    if (isManagedReport) {
      sendId = await logReportSend(admin, {
        sample_id: payload.sampleId || null,
        test_no: payload.testNo || null,
        contract: payload.contract || null,
        company_id: resolvedCompanyId,
        company_name: resolvedCompanyName,
        version: payload.reportVersion,
        recipients_to: recipients,
        recipients_cc: ccRecipients,
        subject,
        status: "sent",
        error: null,
        resend_of: payload.resendOf || null,
        sent_by: payload.sentBy || displayName,
      });
    }

    return jsonResponse({
      ok: true,
      sent: recipients.length,
      ccSent: ccRecipients.length,
      sendId,
      version: payload.reportVersion || null,
      companyId: resolvedCompanyId,
      sourceApp: payload.sourceApp || null,
    });
  } catch (e) {
    console.error("send-report-email error:", e);
    let message = e instanceof Error ? e.message : String(e);
    if (/535|badcredentials|username and password not accepted/i.test(message)) {
      message =
        "Gmail rejected the app password. Generate a new App Password at myaccount.google.com → Security → App Passwords (not your normal Gmail password), then save it in LabTrak Settings → Auto-Email or GeoTrak Submit request.";
    }
    return jsonResponse({ error: message }, 500);
  }
});
