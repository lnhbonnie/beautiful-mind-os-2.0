import crypto from "crypto";

/**
 * Generate a cryptographically secure 32-byte random session token.
 * Returns it as a 64-character lowercase hex string.
 * Never store this value — store only its SHA-256 hash.
 */
export function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Produce the SHA-256 hex digest of a raw session token.
 * This is the only value written to the database.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
