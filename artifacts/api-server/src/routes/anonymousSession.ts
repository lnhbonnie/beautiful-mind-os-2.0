import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { profilesTable, anonymousSessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { generateToken, hashToken } from "../lib/tokenUtils.js";

const router: IRouter = Router();

// Cookie name — must match sessionMiddleware.ts when added in Step 7
const COOKIE_NAME = "bm_session";

// Session TTL: 365 days
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

// lastSeenAt throttle: only write if more than 60 s stale
const LAST_SEEN_THROTTLE_MS = 60_000;

/**
 * POST /api/anonymous-session
 *
 * Idempotent bootstrap endpoint.
 * - If the request carries a valid, non-expired, non-revoked session cookie:
 *   acknowledge it (and throttle-update lastSeenAt) and return 200.
 * - Otherwise: create a new profile + session atomically, set the cookie, return 200.
 *
 * The raw token is set as an HttpOnly cookie and is never returned in the
 * response body. The response body is intentionally empty (no profile info).
 */
router.post("/anonymous-session", async (req, res): Promise<void> => {
  const isProduction = process.env["NODE_ENV"] === "production";

  // ── Try to honour an existing cookie ──────────────────────────────────────
  const rawToken: string | undefined = req.cookies?.[COOKIE_NAME];

  if (rawToken) {
    const hash = hashToken(rawToken);
    const [session] = await db
      .select()
      .from(anonymousSessionsTable)
      .where(eq(anonymousSessionsTable.tokenHash, hash));

    const now = new Date();

    if (
      session &&
      !session.revokedAt &&
      session.expiresAt > now
    ) {
      // Valid session — throttle lastSeenAt update
      if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
        await db
          .update(anonymousSessionsTable)
          .set({ lastSeenAt: now })
          .where(eq(anonymousSessionsTable.id, session.id));
      }

      res
        .header("Cache-Control", "private, no-store")
        .sendStatus(200);
      return;
    }
  }

  // ── No valid session — create profile + session atomically ─────────────────
  const token = generateToken();
  const hash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.transaction(async (tx) => {
    const [profile] = await tx
      .insert(profilesTable)
      .values({})
      .returning();

    await tx.insert(anonymousSessionsTable).values({
      profileId: profile.id,
      tokenHash: hash,
      expiresAt,
    });
  });

  // Express res.cookie maxAge is in milliseconds (just like Date arithmetic).
  // Do NOT divide by 1000 — Express converts to the Set-Cookie Max-Age header
  // value (seconds) internally.
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: SESSION_TTL_MS,
  });

  req.log.info("Anonymous session created");

  res
    .header("Cache-Control", "private, no-store")
    .sendStatus(200);
});

export default router;
