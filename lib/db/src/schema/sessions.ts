import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";
import { profilesTable } from "./profile";

// ─── Anonymous Sessions ────────────────────────────────────────────────────────
//
// One row per browser session. The raw session token is never stored here —
// only its SHA-256 hex hash. The opaque token lives exclusively in the
// browser's HttpOnly cookie.

export const anonymousSessionsTable = pgTable("anonymous_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profilesTable.id, { onDelete: "cascade" }),
  // SHA-256 hex of the raw session token. UNIQUE enforced at DB level.
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export type AnonymousSession = typeof anonymousSessionsTable.$inferSelect;
