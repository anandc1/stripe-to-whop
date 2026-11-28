// How Stripe Connect concepts map onto Whop. This is the "plan" a customer reviews before anything moves.
import type { StripeAccount } from "./stripe.ts";

export const EXTERNAL_ID_PREFIX = "stripe:";

// The Stripe account ID becomes the Whop external_id. That one decision makes the whole
// migration retry-safe: Whop returns the same subaccount for the same (email, external_id),
// and reconcile can find every migrated account with a single prefix query.
export function toWhopAccount(a: StripeAccount) {
  return {
    email: a.email,
    external_id: `${EXTERNAL_ID_PREFIX}${a.id}`,
    title: a.business_profile?.name || a.email || a.id,
    country: a.country,
    metadata: { stripe_account_id: a.id, migrated_by: "stripe-to-whop" },
  };
}

// Webhooks the platform handles today on Stripe -> what to subscribe to on Whop.
export const WEBHOOK_MAP: { stripe: string; whop: string; note: string }[] = [
  { stripe: "account.updated", whop: "account.updated + identity_profile.updated", note: "verification state moves to identity_profile.*; re-fetch /verifications" },
  { stripe: "transfer.created", whop: "transfer.completed / transfer.failed", note: "Whop's transfer.created fires on success, not on creation; final status is `succeeded`" },
  { stripe: "transfer.reversed", whop: "(none for transfers)", note: "ask Whop: how are transfer clawbacks represented?" },
  { stripe: "payout.paid", whop: "payout.updated", note: "check payout status on the event / re-fetch" },
  { stripe: "payout.failed", whop: "payout.updated", note: "check payout status on the event / re-fetch" },
];

export type Issue = { stripeId: string; severity: "blocker" | "warning"; message: string };

// Things that can't be copied over and need a human decision per creator.
export function preflight(a: StripeAccount, balance: { available: number; pending: number }): Issue[] {
  const issues: Issue[] = [];
  if (!a.email) issues.push({ stripeId: a.id, severity: "blocker", message: "no email on Stripe account; Whop requires one for subaccounts" });
  if (a.payouts_enabled) issues.push({ stripeId: a.id, severity: "warning", message: "verified on Stripe; must re-verify on Whop before first payout (KYC does not transfer)" });
  if (!a.details_submitted) issues.push({ stripeId: a.id, severity: "warning", message: "never finished Stripe onboarding; send Whop onboarding link instead" });
  const owed = balance.available + balance.pending;
  if (owed > 0) issues.push({ stripeId: a.id, severity: "warning", message: `$${(owed / 100).toFixed(2)} still on Stripe; pay out on Stripe before cutover, don't move it` });
  return issues;
}
