// Create a Whop subaccount for every Stripe connected account. Safe to re-run at any point:
// the Stripe ID is the Whop external_id AND the idempotency key, so a retry, a crash, or a
// second run returns the same subaccount instead of creating duplicates.
// Usage: npm run migrate [-- --limit 10] [--onboarding-links]
import { createHash } from "node:crypto";
import { listConnectedAccounts } from "./stripe.ts";
import { whop, whopIsSandbox, WhopError } from "./whop.ts";
import { toWhopAccount } from "./mapping.ts";
import { loadState, saveState, flag } from "./state.ts";

if (!whopIsSandbox() && flag("i-mean-production") !== "true") {
  console.error("WHOP_API_BASE is production. Re-run with --i-mean-production if that's intended.");
  process.exit(1);
}

const limit = Number(flag("limit") ?? Infinity);
const withLinks = flag("onboarding-links") === "true";
const state = loadState();
const accounts = await listConnectedAccounts(limit);

let created = 0, skipped = 0, failed = 0;

for (const a of accounts) {
  if (state[a.id]?.status === "migrated") { skipped++; continue; }
  const body = toWhopAccount(a);
  if (!body.email) {
    state[a.id] = { stripeId: a.id, status: "failed", error: "no email", at: new Date().toISOString() };
    failed++; saveState(state); continue;
  }

  try {
    // Key = Stripe ID + hash of the exact body. Whop replays 4xx responses for a reused key and
    // rejects a reused key with a different body, so once a bad email is fixed on Stripe the
    // corrected request must count as a new one. An identical retry still replays safely.
    const bodyHash = createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 12);
    const acct = await whop("POST", "/accounts", { idempotencyKey: `migrate:${a.id}:${bodyHash}`, body });
    let onboardingUrl: string | undefined;
    if (withLinks) {
      const link = await whop("POST", "/account_links", {
        body: {
          account_id: acct.id,
          use_case: "account_onboarding",
          return_url: "https://example.com/onboarding/complete",
          refresh_url: "https://example.com/onboarding/refresh",
        },
      });
      onboardingUrl = link.url;
    }
    state[a.id] = { stripeId: a.id, whopAccountId: acct.id, status: "migrated", onboardingUrl, at: new Date().toISOString() };
    created++;
    console.log(`${a.id} -> ${acct.id}`);
  } catch (e) {
    const msg = e instanceof WhopError ? `${e.status} ${e.code ?? ""} ${e.message}` : String(e);
    state[a.id] = { stripeId: a.id, status: "failed", error: msg, at: new Date().toISOString() };
    failed++;
    console.error(`${a.id} FAILED: ${msg}`);
  }
  saveState(state); // after every account, so a crash loses nothing
}

console.log(`\nmigrated ${created}, already done ${skipped}, failed ${failed}. Run \`npm run reconcile\` next.`);
