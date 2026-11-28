// DRY RUN. Reads the platform's Stripe Connect accounts and prints exactly what the migration
// would do on Whop, plus every issue that needs a decision first. Writes nothing to Whop.
// Usage: npm run plan [-- --limit 50]
import { listConnectedAccounts, balanceCents } from "./stripe.ts";
import { toWhopAccount, preflight, WEBHOOK_MAP, type Issue } from "./mapping.ts";
import { flag, writeReport } from "./state.ts";

const limit = Number(flag("limit") ?? Infinity);
const accounts = await listConnectedAccounts(limit);

const rows = [];
const issues: Issue[] = [];
let owedCents = 0;

for (const a of accounts) {
  const bal = await balanceCents(a.id);
  owedCents += bal.available + bal.pending;
  issues.push(...preflight(a, bal));
  rows.push({ stripe: a.id, ...toWhopAccount(a), stripe_verified: a.payouts_enabled });
}

console.log(`\nStripe connected accounts: ${accounts.length}`);
console.table(rows.map((r) => ({ stripe: r.stripe, whop_external_id: r.external_id, email: r.email, verified_on_stripe: r.stripe_verified })));

const blockers = issues.filter((i) => i.severity === "blocker");
const warnings = issues.filter((i) => i.severity === "warning");
console.log(`\nBlockers (${blockers.length}):`);
for (const i of blockers) console.log(`  ${i.stripeId}: ${i.message}`);
console.log(`Warnings (${warnings.length}):`);
for (const i of warnings) console.log(`  ${i.stripeId}: ${i.message}`);

console.log(`\nMoney still on Stripe: $${(owedCents / 100).toFixed(2)} (settle on Stripe before cutover)`);
console.log(`Creators who must re-verify on Whop: ${accounts.filter((a) => a.payouts_enabled).length}`);

console.log("\nWebhook mapping:");
console.table(WEBHOOK_MAP);

const path = writeReport("plan", { accounts: rows, issues, owedCents, webhookMap: WEBHOOK_MAP });
console.log(`\nNothing was written to Whop. Full plan: ${path}`);
