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

  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(
      `${url.replace(/\/+$/, "")}/rest/v1/reports?select=id&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
        signal: controller.signal,
        cache: "no-store",
      }
    );
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
