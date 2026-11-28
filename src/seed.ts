// Create fake creators as Stripe Express accounts in TEST mode, so there's something to migrate.
// Usage: npm run seed -- --count 5
import { createTestExpressAccount, stripeIsTestMode } from "./stripe.ts";
import { flag } from "./state.ts";

if (!stripeIsTestMode()) {
  console.error("Refusing to seed: STRIPE_SECRET_KEY must be a test key (sk_test_...)");
  process.exit(1);
}

const count = Number(flag("count") ?? 5);
// Whop rejects emails that can't receive mail (example.com included), so seed with a real
// inbox using plus-addressing: --email you@gmail.com -> you+creator1-xyz@gmail.com
const [user, domain] = (flag("email") ?? "creator@example.com").split("@");
const run = Date.now().toString(36);
for (let i = 1; i <= count; i++) {
  const a = await createTestExpressAccount(`${user}+creator${i}-${run}@${domain}`, `Test Creator ${i}`);
  console.log(`created ${a.id} (${a.email})`);
}
