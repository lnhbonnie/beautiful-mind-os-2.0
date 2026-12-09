---
name: Wave 1 session/profile architecture
description: Anonymous session + profile schema, cookie flow, constraints, and migration lessons from Beautiful Mind Wave 1.
---

## Schema

- `profiles` — UUID PK, firstName/lastName/preferredName (nullable text), displayNameSource (enum: first_name | preferred_name, DB CHECK), timestamps.
- `anonymous_sessions` — UUID PK, profileId FK → profiles(id) ON DELETE CASCADE, tokenHash UNIQUE, timestamps.
- `tasks.profile_id` — UUID NOT NULL, FK → profiles(id) ON DELETE RESTRICT. Added as nullable first, backfilled, then promoted to NOT NULL + FK.

## Cookie flow

- `POST /api/anonymous-session` — generates 32-byte hex token, SHA-256 hashes it, stores hash in DB, sets `bm_session` HttpOnly cookie. Express `res.cookie` `maxAge` is **milliseconds** — do NOT divide by 1000.
- `sessionMiddleware` — reads `bm_session`, looks up by hash, sets `req.profileId`. Throttled `lastSeenAt` update (fire-and-forget, non-blocking).
- `GET /api/profile` and `PATCH /api/profile` — use `getCurrentProfile(req)` which throws `ConfigurationError` if session absent.

## Schema migration order (constraint promotion pattern)

1. Add column as nullable, no FK.
2. Backfill all rows (idempotent script with strict preconditions).
3. Verify zero NULLs.
4. `ALTER TABLE tasks ALTER COLUMN profile_id SET NOT NULL` + `ADD CONSTRAINT ... FOREIGN KEY`.

**Why:** drizzle-kit push can't run non-interactively in Replit; all DDL goes through `executeSql()` in CodeExecution. Constraint promotion after backfill avoids any downtime or NULL violation.

## lib/db cross-file references

When a table in `index.ts` references a table from a sibling schema file (e.g. `profilesTable` from `./profile`), it must be explicitly imported — `export * from "./profile"` in the same file does NOT make it available for use within that file's own expressions.

**How to apply:** Always add `import { xTable } from "./x"` alongside `export * from "./x"` if you need `xTable` as a Drizzle `.references()` target in the same file.

## zod/v4 not available in api-server

`api-server` does not have `zod` in its direct dependencies. Do NOT import `from "zod/v4"` in api-server route files. Use manual validation or import from `@workspace/api-zod` generated schemas instead.

## Public task columns

Zod `.parse()` via generated `ListTasksResponse`/`GetTaskResponse` schemas auto-strips `profileId` and `deletedAt` because those fields are absent from the OpenAPI Task schema. No explicit mapping needed.

## Profile section in SettingsScreen

- Blur autosave for text fields (firstName, lastName, preferredName).
- Immediate autosave for radio (displayNameSource).
- Monotonic `saveVersionRef` prevents stale out-of-order responses from clobbering the React Query cache: `const myVersion = ++saveVersionRef.current; ... if (myVersion !== saveVersionRef.current) return;`
- `onProfileUpdate` lives in HomepageInner, calls `client.setQueryData(['profile'], updated)`.
