/**
 * Single-flight session bootstrap.
 *
 * The first call to `ensureAnonymousSession()` fires `POST /api/anonymous-session`
 * and caches the promise. Every subsequent call (including React Query retries
 * within the same module lifetime) reuses the same promise — so the request is
 * sent exactly once per page load regardless of how many components call this.
 *
 * On failure the cached promise is cleared so the next call (e.g. React Query's
 * retry) will issue a fresh request rather than recycling the failed one.
 */

// React Query v5 prohibits undefined return values from queryFn.
// This module resolves to null (not void/undefined) on success.
let _promise: Promise<null> | null = null;

export function ensureAnonymousSession(): Promise<null> {
  if (!_promise) {
    _promise = fetch("/api/anonymous-session", {
      method: "POST",
      // credentials: 'same-origin' is the fetch default for same-origin requests;
      // included explicitly for documentation clarity.
      credentials: "same-origin",
    })
      .then((r) => {
        if (!r.ok) {
          throw new Error(`Session bootstrap failed: HTTP ${r.status}`);
        }
        // Return null — React Query v5 requires queryFn to return non-undefined.
        return null as null;
      })
      .catch((err: unknown) => {
        // Reset so React Query retry (or a future mount) issues a fresh request.
        _promise = null;
        throw err;
      });
  }
  return _promise;
}
