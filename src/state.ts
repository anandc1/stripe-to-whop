// Local record of what the migration has done, so a crash mid-run can resume where it stopped.
// Whop's idempotency already prevents duplicates; this file is for progress and auditing.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const FILE = ".migration-state.json";

export type Entry = {
  stripeId: string;
  whopAccountId?: string;
  status: "migrated" | "failed";
  onboardingUrl?: string;
  error?: string;
  at: string;
};

export function loadState(): Record<string, Entry> {
  return existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
}

export function saveState(s: Record<string, Entry>) {
  writeFileSync(FILE, JSON.stringify(s, null, 2));
}

export function writeReport(name: string, data: unknown) {
  mkdirSync("reports", { recursive: true });
  const path = `reports/${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(path, JSON.stringify(data, null, 2));
  return path;
}

export function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "true";
}
