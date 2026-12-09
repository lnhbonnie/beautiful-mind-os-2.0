export type PublicProfile = {
  firstName: string | null;
  lastName: string | null;
  preferredName: string | null;
  displayNameSource: string;
};

/**
 * Resolve the display name for a profile.
 *
 * Returns the appropriate name string based on displayNameSource, or null
 * when no usable name is available. Never returns a greeting sentence —
 * the caller is responsible for the "Welcome back." fallback when null.
 */
export function resolveDisplayName(profile: PublicProfile): string | null {
  if (
    profile.displayNameSource === "preferred_name" &&
    profile.preferredName?.trim()
  ) {
    return profile.preferredName.trim();
  }
  return profile.firstName?.trim() || null;
}
