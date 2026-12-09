/**
 * backfillLegacyTasks.ts
 *
 * Run this script AFTER Step 3 (bootstrap endpoint is deployed) and the user
 * has opened the app in exactly ONE normal browser tab, creating exactly ONE
 * profile and ONE active session.
 *
 * Preconditions (enforced — script exits without modification if violated):
 *   1. Exactly 1 profile exists.
 *   2. Exactly 1 active (non-revoked, non-expired) session exists.
 *   3. That session's profile_id matches the single profile's id.
 *
 * What it does:
 *   UPDATE tasks SET profile_id = <sole_profile_id>
 *   WHERE profile_id IS NULL
 *   -- intentionally includes soft-deleted tasks
 *
 * The script is idempotent: running it a second time is safe (WHERE clause
 * filters out already-backfilled rows).
 *
 * Usage:
 *   pnpm --filter @workspace/api-server tsx src/scripts/backfillLegacyTasks.ts --env=development
 */

import { db } from "@workspace/db";
import { profilesTable, anonymousSessionsTable, tasksTable } from "@workspace/db";
import { isNull, sql, count, eq } from "drizzle-orm";

async function main() {
  // ── Guard: must be run with explicit env flag ──────────────────────────────
  const envFlag = process.argv.find((a) => a.startsWith("--env="));
  if (!envFlag) {
    console.error(
      "ERROR: Pass --env=development (or production) to confirm environment.",
    );
    process.exit(1);
  }

  const now = new Date();

  // ── Precondition 1: exactly 1 profile ─────────────────────────────────────
  const [profileCountRow] = await db
    .select({ n: count() })
    .from(profilesTable);

  const profileCount = Number(profileCountRow?.n ?? 0);
  if (profileCount !== 1) {
    console.error(
      `ABORT: Expected exactly 1 profile, found ${profileCount}. ` +
        "Open the app in exactly one browser tab and try again.",
    );
    process.exit(1);
  }

  const [profile] = await db.select().from(profilesTable);
  if (!profile) {
    console.error("ABORT: Could not fetch profile row.");
    process.exit(1);
  }

  // ── Precondition 2: exactly 1 active session ──────────────────────────────
  const activeSessions = await db
    .select()
    .from(anonymousSessionsTable)
    .where(
      sql`${anonymousSessionsTable.revokedAt} IS NULL AND ${anonymousSessionsTable.expiresAt} > NOW()`,
    );

  if (activeSessions.length !== 1) {
    console.error(
      `ABORT: Expected exactly 1 active session, found ${activeSessions.length}. ` +
        "Ensure only one tab has been opened.",
    );
    process.exit(1);
  }

  const session = activeSessions[0]!;

  // ── Precondition 3: session belongs to the sole profile ───────────────────
  if (session.profileId !== profile.id) {
    console.error(
      `ABORT: Session profile_id (${session.profileId}) does not match ` +
        `the sole profile id (${profile.id}).`,
    );
    process.exit(1);
  }

  console.log(`Backfilling tasks → profile_id=${profile.id} …`);

  // ── Backfill ───────────────────────────────────────────────────────────────
  const updated = await db
    .update(tasksTable)
    .set({ profileId: profile.id })
    .where(isNull(tasksTable.profileId))
    .returning({ id: tasksTable.id });

  console.log(`Done. ${updated.length} task(s) backfilled.`);
}

main().catch((err) => {
  console.error("Backfill error:", err);
  process.exit(1);
});
