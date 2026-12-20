import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type DbPingFn = () => Promise<boolean>;

let customDbPingForTests: DbPingFn | null = null;

export function setHealthDbPingForTests(fn: DbPingFn | null): void {
  customDbPingForTests = fn;
}

export async function pingSupabaseHealth(): Promise<boolean> {
  if (customDbPingForTests) {
    try {
      return await customDbPingForTests();
    } catch {
      return false;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const supabase = createSupabaseAdminClient();
    const { error } = await supabase
      .from("reports")
      .select("id")
      .limit(1)
      .abortSignal(controller.signal);
    return !error;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
