// Read-only Stripe Connect client (plus account creation, used only by seed in test mode).
const STRIPE = "https://api.stripe.com/v1";
const KEY = process.env.STRIPE_SECRET_KEY;

export function stripeIsTestMode() {
  return !!KEY && /^(sk|rk)_test_/.test(KEY);
}

async function stripe<T = any>(method: "GET" | "POST", path: string, params?: Record<string, string>, account?: string): Promise<T> {
  if (!KEY) throw new Error("Set STRIPE_SECRET_KEY (a test key, sk_test_...)");
  const qs = params ? new URLSearchParams(params).toString() : "";
  const headers: Record<string, string> = { Authorization: `Bearer ${KEY}` };
  if (account) headers["Stripe-Account"] = account;
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  const res = await fetch(method === "GET" && qs ? `${STRIPE}${path}?${qs}` : `${STRIPE}${path}`, {
    method,
    headers,
    body: method === "POST" ? qs : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${json?.error?.message ?? res.status}`);
  return json as T;
}

export type StripeAccount = {
  id: string;
  email: string | null;
  country: string;
  type: string;
  payouts_enabled: boolean;
  details_submitted: boolean;
  business_profile?: { name?: string | null };
  metadata?: Record<string, string>;
};

export async function listConnectedAccounts(limit = Infinity): Promise<StripeAccount[]> {
  const out: StripeAccount[] = [];
  let starting_after: string | undefined;
  while (out.length < limit) {
    const page = await stripe<{ data: StripeAccount[]; has_more: boolean }>("GET", "/accounts", {
      limit: "100",
      ...(starting_after ? { starting_after } : {}),
    });
    out.push(...page.data);
    if (!page.has_more || page.data.length === 0) break;
    starting_after = page.data[page.data.length - 1].id;
  }
  return out.slice(0, limit);
}

// Money still sitting in the creator's Stripe balance (available + pending), in USD cents.
export async function balanceCents(accountId: string): Promise<{ available: number; pending: number }> {
  const b = await stripe<{ available: { amount: number; currency: string }[]; pending: { amount: number; currency: string }[] }>(
    "GET", "/balance", undefined, accountId,
  );
  const sum = (xs: { amount: number; currency: string }[]) => xs.filter((x) => x.currency === "usd").reduce((s, x) => s + x.amount, 0);
  return { available: sum(b.available), pending: sum(b.pending) };
}

export async function createTestExpressAccount(email: string, name: string) {
  return stripe<StripeAccount>("POST", "/accounts", {
    // Express-style account described with `controller` (the legacy `type` field is rejected
    // for new platforms): Stripe collects requirements, owns losses, and hosts the dashboard.
    "controller[losses][payments]": "stripe",
    "controller[fees][payer]": "application",
    "controller[requirement_collection]": "stripe",
    "controller[stripe_dashboard][type]": "express",
    country: "US",
    email,
    "business_profile[name]": name,
    "capabilities[transfers][requested]": "true",
    "metadata[seeded_by]": "stripe-to-whop",
  });
}
