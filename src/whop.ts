// Minimal Whop API client over fetch. Defaults to the sandbox (no real money).
// Every call pins Api-Version-Date so a Whop release can't change response shapes under us.
const BASE = process.env.WHOP_API_BASE ?? "https://sandbox-api.whop.com/api/v1";
const API_VERSION = process.env.WHOP_API_VERSION ?? "2026-11-23";
const KEY = process.env.WHOP_API_KEY;

export const whopIsSandbox = () => BASE.includes("sandbox");

export class WhopError extends Error {
  constructor(public status: number, public code: string | undefined, message: string) {
    super(message);
  }
}

export async function whop<T = any>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  opts: { idempotencyKey?: string; body?: unknown } = {},
): Promise<T> {
  if (!KEY) throw new Error("Set WHOP_API_KEY (sandbox key from sandbox.whop.com/dashboard/developer)");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${KEY}`,
    "Api-Version-Date": API_VERSION,
    "Content-Type": "application/json",
  };
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (res.ok) return json as T;

    const code = json?.error?.code;
    // Same key still running (409) or rate limited (429): wait and retry with the SAME key.
    const retryable = (res.status === 409 && code === "idempotency_request_in_progress") || res.status === 429;
    if (retryable && attempt < 5) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }
    throw new WhopError(res.status, code, json?.error?.message ?? text);
  }
}

export type WhopAccount = { id: string; email: string | null; external_id: string | null; title?: string };

// All subaccounts whose external_id starts with a prefix (Whop supports a trailing % match).
export async function listSubaccountsByPrefix(prefix: string): Promise<WhopAccount[]> {
  const out: WhopAccount[] = [];
  let after: string | null = null;
  do {
    const qs = new URLSearchParams({ external_id: `${prefix}%`, first: "100", ...(after ? { after } : {}) });
    const page: any = await whop("GET", `/accounts?${qs}`);
    out.push(...page.data);
    after = page.page_info?.has_next_page ? page.page_info.end_cursor : null;
  } while (after);
  return out;
}

export async function verificationStatus(accountId: string): Promise<string> {
  const page: any = await whop("GET", `/verifications?account_id=${accountId}`);
  const statuses: string[] = (page.data ?? []).map((v: any) => v.status);
  if (statuses.includes("approved")) return "approved";
  return statuses[0] ?? "not_started";
}
