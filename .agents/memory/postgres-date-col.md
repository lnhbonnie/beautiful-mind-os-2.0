---
name: Postgres date column format
description: Drizzle date() column returns a full ISO timestamp string (not YYYY-MM-DD) when read via the pg driver.
---

**Rule:** When reading a `date` column value from Postgres via Drizzle + pg driver, the value comes back as `"YYYY-MM-DDTHH:MM:SS.000Z"` rather than a plain `"YYYY-MM-DD"` string.

**Why:** The pg driver coerces `date` columns to JS Date objects, which Drizzle serializes back to ISO strings. This differs from what you'd expect.

**How to apply:** Always strip the `T…` suffix before parsing for display or comparison:
```ts
const dateOnly = dueDate.includes('T') ? dueDate.split('T')[0] : dueDate;
const d = new Date(dateOnly + 'T00:00:00');
```
