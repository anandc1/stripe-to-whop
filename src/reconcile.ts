// Compare Stripe (source) against Whop (destination) and flag every mismatch.
// Read-only on both sides. Run it after migrate, and again before cutover.
// Usage: npm run reconcile
import { listConnectedAccounts } from "./stripe.ts";
import { listSubaccountsByPrefix, verificationStatus } from "./whop.ts";
import { EXTERNAL_ID_PREFIX } from "./mapping.ts";
import { writeReport } from "./state.ts";

const stripeAccounts = await listConnectedAccounts();
const whopAccounts = await listSubaccountsByPrefix(EXTERNAL_ID_PREFIX);
const whopByStripeId = new Map(whopAccounts.map((w) => [w.external_id!.slice(EXTERNAL_ID_PREFIX.length), w]));

type Row = { stripe: string; whop: string; result: string };
const rows: Row[] = [];
const counts = { ok: 0, missing: 0, email_mismatch: 0, needs_verification: 0, orphan: 0 };

for (const s of stripeAccounts) {
  const w = whopByStripeId.get(s.id);
  if (!w) { counts.missing++; rows.push({ stripe: s.id, whop: "-", result: "MISSING on Whop" }); continue; }
  whopByStripeId.delete(s.id);

  if ((s.email ?? "").toLowerCase() !== (w.email ?? "").toLowerCase()) {
    counts.email_mismatch++;
    rows.push({ stripe: s.id, whop: w.id, result: `EMAIL MISMATCH (${s.email} vs ${w.email})` });
    continue;
  }
  // Creators who could get paid on Stripe but can't yet on Whop = payouts at risk at cutover.
  const v = await verificationStatus(w.id);
  if (s.payouts_enabled && v !== "approved") {
    counts.needs_verification++;
    rows.push({ stripe: s.id, whop: w.id, result: `NEEDS RE-VERIFICATION (Whop: ${v})` });
    continue;
  }
  counts.ok++;
  rows.push({ stripe: s.id, whop: w.id, result: "ok" });
}

// Whop subaccounts tagged as migrated whose Stripe account no longer exists.
for (const [stripeId, w] of whopByStripeId) {
  counts.orphan++;
  rows.push({ stripe: stripeId, whop: w.id, result: "ORPHAN (not in Stripe)" });
}

console.table(rows);
console.log(counts);
const ready = counts.missing + counts.email_mismatch + counts.needs_verification + counts.orphan === 0;
console.log(ready ? "\nREADY FOR CUTOVER" : "\nNOT READY: fix the rows above, re-run migrate/reconcile");
console.log(`report: ${writeReport("reconcile", { counts, rows })}`);
process.exit(ready ? 0 : 1);
