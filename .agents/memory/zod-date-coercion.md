---
name: Zod date coercion from OpenAPI format:date
description: Orval generates zod.coerce.date() for format:date fields, producing Date objects that Drizzle date() columns cannot accept.
---

**Rule:** When the OpenAPI spec uses `format: date`, Orval generates `zod.coerce.date()` which parses the input to a JS `Date`. But Drizzle's `date()` column expects a `YYYY-MM-DD` string.

**Why:** Orval treats both `format: date` and `format: date-time` as `zod.coerce.date()`. There is no built-in way to keep it as a string.

**How to apply:** In route handlers, always convert before writing to Drizzle:
```ts
const dueDateStr = data.dueDate instanceof Date
  ? data.dueDate.toISOString().split('T')[0]
  : data.dueDate ?? null;
```
