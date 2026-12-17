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

function getSupabaseServerConfig(): { url: string; serviceKey: string } {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Leads database unavailable: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing."
    );
  }
  return { url: url.replace(/\/+$/, ""), serviceKey };
}

export async function findExistingLead(
  reportId: string,
  email: string
): Promise<LeadRowRecord | null> {
  if (customLeadsStoreForTests) {
    return customLeadsStoreForTests.findExistingLead(reportId, email);
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(
    `${url}/rest/v1/leads?report_id=eq.${encodeURIComponent(reportId)}&email=eq.${encodeURIComponent(email)}&select=id,report_id,email,company_name,role,monthly_spend_band,purpose,consent_transactional,email_status,email_error,created_at`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase leads lookup failed with HTTP ${response.status}`);
  }
  const rows = (await response.json()) as LeadRowRecord[];
  return rows[0] ?? null;
}

export async function upsertLeadRecord(
  row: Omit<LeadRowRecord, "id" | "created_at">
): Promise<LeadRowRecord> {
  if (customLeadsStoreForTests) {
    return customLeadsStoreForTests.upsertLead(row);
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(
    `${url}/rest/v1/leads?on_conflict=report_id,email`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=representation",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify(row),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase leads upsert failed with HTTP ${response.status}`);
  }
  const rows = (await response.json()) as LeadRowRecord[];
  if (!rows[0]) {
    throw new Error("Supabase leads upsert returned empty representation.");
  }
  return rows[0];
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

  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(
    `${url}/rest/v1/leads?id=eq.${encodeURIComponent(leadId)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ email_status: status, email_error: emailError }),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase leads status update failed with HTTP ${response.status}`);
  }
}
