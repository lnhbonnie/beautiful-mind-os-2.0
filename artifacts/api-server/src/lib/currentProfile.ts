import type { Request } from "express";
import { db, profilesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export class ConfigurationError extends Error {
  readonly name = "ConfigurationError";
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Fetch the current profile for the authenticated request.
 * Throws ConfigurationError if no session is attached to the request,
 * or if the profile cannot be found (data integrity issue).
 * Route handlers should catch ConfigurationError and return 401.
 */
export async function getCurrentProfile(req: Request) {
  const profileId = req.profileId;

  if (!profileId) {
    throw new ConfigurationError(
      "No authenticated session — call POST /api/anonymous-session first",
    );
  }

  const [profile] = await db
    .select()
    .from(profilesTable)
    .where(eq(profilesTable.id, profileId));

  if (!profile) {
    throw new ConfigurationError(
      `Profile not found for profileId=${profileId}`,
    );
  }

  return profile;
}
