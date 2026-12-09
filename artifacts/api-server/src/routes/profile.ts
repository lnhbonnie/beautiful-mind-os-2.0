import { Router, type IRouter } from "express";
import { db, profilesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getCurrentProfile, ConfigurationError } from "../lib/currentProfile.js";

const router: IRouter = Router();

// ── Public profile response — id and scope never exposed ─────────────────────

function toPublicProfile(profile: typeof profilesTable.$inferSelect) {
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    preferredName: profile.preferredName,
    displayNameSource: profile.displayNameSource,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

// ── GET /api/profile ─────────────────────────────────────────────────────────

router.get("/profile", async (req, res): Promise<void> => {
  try {
    const profile = await getCurrentProfile(req);
    res
      .header("Cache-Control", "private, no-store")
      .json(toPublicProfile(profile));
  } catch (err) {
    if (err instanceof ConfigurationError) {
      res.status(401).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// ── PATCH /api/profile ───────────────────────────────────────────────────────

type ProfileUpdateData = {
  firstName?: string | null;
  lastName?: string | null;
  preferredName?: string | null;
  displayNameSource?: "first_name" | "preferred_name";
};

function parseProfileUpdate(
  body: unknown,
): { ok: true; data: ProfileUpdateData } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const b = body as Record<string, unknown>;
  const data: ProfileUpdateData = {};

  for (const key of ["firstName", "lastName", "preferredName"] as const) {
    if (key in b) {
      const v = b[key];
      if (v !== null && typeof v !== "string") {
        return { ok: false, error: `${key} must be a string or null` };
      }
      data[key] = v as string | null;
    }
  }

  if ("displayNameSource" in b) {
    const v = b["displayNameSource"];
    if (v !== "first_name" && v !== "preferred_name") {
      return {
        ok: false,
        error: "displayNameSource must be 'first_name' or 'preferred_name'",
      };
    }
    data.displayNameSource = v;
  }

  return { ok: true, data };
}

router.patch("/profile", async (req, res): Promise<void> => {
  try {
    const profile = await getCurrentProfile(req);

    const parsed = parseProfileUpdate(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const data = parsed.data;
    const updates: Record<string, unknown> = {};

    // Normalize: empty/whitespace-only strings become null; 1-char names accepted.
    if ("firstName" in data) {
      updates.firstName = data.firstName?.trim() || null;
    }
    if ("lastName" in data) {
      updates.lastName = data.lastName?.trim() || null;
    }
    if ("preferredName" in data) {
      updates.preferredName = data.preferredName?.trim() || null;
    }
    if ("displayNameSource" in data) {
      updates.displayNameSource = data.displayNameSource;
    }

    // Guard: if the effective preferredName is null/empty and the effective
    // displayNameSource is 'preferred_name', silently correct to 'first_name'.
    const effectivePref = ("preferredName" in updates
      ? (updates.preferredName as string | null)
      : profile.preferredName) ?? null;
    const effectiveSource = ("displayNameSource" in updates
      ? (updates.displayNameSource as string)
      : profile.displayNameSource);

    if (!effectivePref && effectiveSource === "preferred_name") {
      updates.displayNameSource = "first_name";
    }

    const [updated] = await db
      .update(profilesTable)
      .set(updates)
      .where(eq(profilesTable.id, profile.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Profile not found" });
      return;
    }

    req.log.info({ profileId: profile.id }, "Profile updated");

    res
      .header("Cache-Control", "private, no-store")
      .json(toPublicProfile(updated));
  } catch (err) {
    if (err instanceof ConfigurationError) {
      res.status(401).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;
