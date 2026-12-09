import type { Request, Response, NextFunction } from "express";
import { db } from "@workspace/db";
import { anonymousSessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { hashToken } from "./tokenUtils.js";

const COOKIE_NAME = "bm_session";
const LAST_SEEN_THROTTLE_MS = 60_000;

/**
 * Session middleware — reads the bm_session HttpOnly cookie, validates the
 * hashed token against anonymous_sessions, and sets req.profileId when the
 * session is valid.
 *
 * Never throws. Errors are logged and the request continues without a profileId.
 * Route handlers that require auth must check req.profileId and return 401.
 */
export async function sessionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawToken: string | undefined = req.cookies?.[COOKIE_NAME];

  if (!rawToken) {
    next();
    return;
  }

  try {
    const hash = hashToken(rawToken);

    const [session] = await db
      .select({
        id: anonymousSessionsTable.id,
        profileId: anonymousSessionsTable.profileId,
        lastSeenAt: anonymousSessionsTable.lastSeenAt,
        expiresAt: anonymousSessionsTable.expiresAt,
        revokedAt: anonymousSessionsTable.revokedAt,
      })
      .from(anonymousSessionsTable)
      .where(eq(anonymousSessionsTable.tokenHash, hash));

    const now = new Date();

    if (session && !session.revokedAt && session.expiresAt > now) {
      req.profileId = session.profileId;

      // Throttled lastSeenAt update — non-blocking, explicitly caught.
      // Never an unhandled floating promise.
      if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
        db.update(anonymousSessionsTable)
          .set({ lastSeenAt: now })
          .where(eq(anonymousSessionsTable.id, session.id))
          .catch((err: unknown) => {
            req.log.error({ err }, "sessionMiddleware: lastSeenAt update failed");
          });
      }
    }
  } catch (err) {
    req.log.error({ err }, "sessionMiddleware: unexpected error");
  }

  next();
}
