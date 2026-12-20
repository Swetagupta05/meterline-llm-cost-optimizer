import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface LeadRowRecord {
  id: string;
  report_id: string;
  email: string;
  company_name: string | null;
  role: string | null;
  monthly_spend_band: string | null;
  purpose: "save_report" | "book_consultation";
  consent_transactional: boolean;
  email_status: "pending" | "sent" | "failed";
  email_error: string | null;
  created_at: string;
}

export interface LeadsStoreAdapter {
  findExistingLead: (
    reportId: string,
    email: string
  ) => Promise<LeadRowRecord | null>;
  upsertLead: (
    row: Omit<LeadRowRecord, "id" | "created_at">
  ) => Promise<LeadRowRecord>;
  updateEmailStatus: (
    leadId: string,
    status: "sent" | "failed",
    emailError: string | null
  ) => Promise<void>;
}

let customLeadsStoreForTests: LeadsStoreAdapter | null = null;

export function setLeadsStoreForTests(store: LeadsStoreAdapter | null): void {
  customLeadsStoreForTests = store;
}

const LEADS_SELECT_COLUMNS =
  "id,report_id,email,company_name,role,monthly_spend_band,purpose,consent_transactional,email_status,email_error,created_at";

export async function findExistingLead(
  reportId: string,
  email: string
): Promise<LeadRowRecord | null> {
  if (customLeadsStoreForTests) {
    return customLeadsStoreForTests.findExistingLead(reportId, email);
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("leads")
    .select(LEADS_SELECT_COLUMNS)
    .eq("report_id", reportId)
    .eq("email", email)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Supabase leads lookup failed${error.code ? ` (${error.code})` : ""}.`
    );
  }
  return (data as LeadRowRecord | null) ?? null;
}

export async function upsertLeadRecord(
  row: Omit<LeadRowRecord, "id" | "created_at">
): Promise<LeadRowRecord> {
  if (customLeadsStoreForTests) {
    return customLeadsStoreForTests.upsertLead(row);
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("leads")
    .upsert(row, { onConflict: "report_id,email" })
    .select(LEADS_SELECT_COLUMNS)
    .single();

  if (error) {
    throw new Error(
      `Supabase leads upsert failed${error.code ? ` (${error.code})` : ""}.`
    );
  }
  if (!data) {
    throw new Error("Supabase leads upsert returned empty representation.");
  }
  return data as LeadRowRecord;
}

export async function updateLeadEmailStatus(
  leadId: string,
  status: "sent" | "failed",
  emailError: string | null
): Promise<void> {
  if (customLeadsStoreForTests) {
    return customLeadsStoreForTests.updateEmailStatus(
      leadId,
      status,
      emailError
    );
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("leads")
    .update({ email_status: status, email_error: emailError })
    .eq("id", leadId);

  if (error) {
    throw new Error(
      `Supabase leads status update failed${error.code ? ` (${error.code})` : ""}.`
    );
  }
}
