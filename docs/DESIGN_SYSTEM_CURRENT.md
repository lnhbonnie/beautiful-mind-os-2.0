# Beautiful Mind Execution OS — Design System (Current State)

This document reflects the actual, current visual system as implemented in
`artifacts/app/src/components/Homepage.tsx` and `Homepage.css`. It is not
aspirational — update it whenever the implementation changes.

## Settings store

- Single source of truth: `artifacts/app/src/lib/settings.ts`.
- Persisted in `localStorage` under key `bm_app_settings`.
- Exports: `getSettings()` (sync, no React), `saveSettings(patch)`, `useSettings()` hook.
- Changes broadcast via `window` custom event `bm-settings-change` so all `useSettings()` subscribers update.
- Schema: `workdayStartMinutes`, `workdayEndMinutes`, `automatedDailyPlanningEnabled`,
  `autoRolloverTasksEnabled`, `timezone`, `lastRolloverDate`.

## Settings screen

- Opened by clicking "Bonnie L" at the bottom-left of the left nav.
- Renders as a full-screen view (not a modal) via `appView === 'settings'` in `HomepageInner`.
- "Return to workspace" top-left button sets `appView` back to `'home'`.
- Left sidebar: General (placeholder) and Rituals sections.
- Rituals controls: workday start time, workday end time, automated daily planning toggle,
  auto-rollover toggle (disabled when automated planning is off).

## Timezone

- Single source of truth: `artifacts/app/src/lib/timezone.ts`.
- `getUserTimeZone()` reads from `getSettings().timezone` (default `America/Los_Angeles`).
- All "today", calendar-grid, and Today's Flow calculations must go through
  this module's helpers (`getDateKeyInUserTimeZone`, `isSameUserDay`,
  `formatTimeInUserTimeZone`, `toDatetimeLocalInUserTimeZone`,
  `fromDatetimeLocalInUserTimeZone`, `getMinutesAfterMidnightInUserTimeZone`)
  rather than hardcoding a zone or using the browser's local timezone.

## Color tokens (`Homepage.css` `:root`)

| Token | Purpose |
|---|---|
| `--color-high` | High priority accent (red) |
| `--color-medium` | Medium priority accent (amber) |
| `--color-low` | Low priority accent (blue) |
| `--color-braindump` | Brain Dump accent (violet) |
| `--color-done` | Done accent (green) |
| `--app-bg`, `--border-subtle`, `--text-primary/secondary/muted` | Base surface + text tokens |

Priority hex values used for stripes/glows in JS (`priorityHex()` in
`Homepage.tsx`) mirror these tokens: high `#D64545`, medium `#B86A05`,
low `#2F7BD8`, brain_dump `#815FE8`, done `#2FAE7E`.

## Today's Flow — shared geometry engine

`computeFlowGeometry(rawItems, nowMin, timelineHeightPx)` in `Homepage.tsx` is
the single source of truth for timeline layout. It:

- Expands the visible window to include a base 8am–8pm range plus any
  scheduled task or the current time that falls outside it.
- Converts minutes-of-day to pixel positions using a dynamic px-per-minute
  scale so the timeline always fills the available panel height.
- Clamps block heights between 28px and 110px, and pushes overlapping blocks
  down to keep an 8px gap.
- Returns `nowTop` so the current-time indicator (`.flow-now-line` /
  `.flow-now-dot`) can be positioned consistently with the task blocks.

`flowYToMinutes(y, geo)` is the inverse mapping, used for drag-to-schedule —
dropping a task onto the timeline computes its new `scheduledStart` from the
drop's pixel position, snapped to 5-minute increments.

Both rendering and drag/drop math call into this one engine so the visuals
and the interaction target never drift apart.

## Today's Flow visuals

- Icon bubble/capsule: rounded (`50%` when short, pill radius otherwise),
  background = task's `iconBgColor`.
- Priority stripe: `inset 3px 0 0 <priorityHex>` box-shadow on the icon bubble
  for non-active tasks.
- Active task (current time falls within its scheduled window): stronger
  glow (`0 0 0 2.5px` + blurred `0 0 12px` in the priority color) plus a
  `flow-block-active` CSS animation (`flow-pulse-glow`) for a soft pulsing
  brightness effect.
- Detail text (`.flow-detail-text`): always renders `<time> · <duration>`
  under the title, regardless of block height.
- Drop target affordance: `.flow-timeline.flow-drop-target` (dashed amber
  outline) — reserved for future drag-over visual feedback.

## Left navigation (priority buckets)

- Buckets: High, Medium, Low, Brain Dump, Done — each expandable, each shows
  a live count derived from `tasks`.
- Ordering within a bucket is driven by the `sortOrder` column (nullable
  integer on `tasks`); ties fall back to `id`. See `sortByOrder()` in
  `Homepage.tsx`.
- Drag and drop:
  - Reordering within a bucket, or dragging a task onto a different bucket
    header/row, calls `moveTaskToBucket()`, which recomputes sequential
    `sortOrder` values (step of 10) for the whole destination bucket and
    updates `priority`/`status` on the moved task as needed.
  - Dragging a task out of Today's Flow onto a nav bucket, or a nav task onto
    the Today's Flow timeline (which schedules it via `flowYToMinutes`), both
    share the same `application/x-task-id` drag payload so either surface can
    be a drag source or drop target.

## History

- `TaskHistoryRow` entries are written server-side in
  `artifacts/api-server/src/routes/tasks.ts` for every tracked field change
  (`TRACKED_FIELDS`), plus a synthetic "created" row on task creation.
- `completedAt` is never client-supplied — it's derived server-side from
  `status` transitions into/out of `"done"`.
- Field labels and value formatting for the history panel live in
  `HISTORY_FIELD_LABELS` / `historyFieldLabel()` / `historyFormatValue()` in
  `Homepage.tsx`.

## Form payload rules

`formToPayload()` in `Homepage.tsx`:

- Create mode: omits empty optional fields entirely (avoids zod `min(1)`
  validation failures on empty strings).
- Edit mode: sends explicit `null` for fields the user cleared, so the API
  actually clears the stored value instead of leaving it stale.
