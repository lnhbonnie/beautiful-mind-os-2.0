---
name: App settings store
description: localStorage-backed settings for workday window, rollover, timezone — how to read, write, and subscribe.
---

## The rule
All user-configurable runtime preferences live in `artifacts/app/src/lib/settings.ts`. Never hardcode workday start/end or timezone anywhere else.

## How to apply
- Read outside React: `getSettings()` — sync, safe to call anywhere.
- Write anywhere: `saveSettings({ key: value })` — merges with current, broadcasts `bm-settings-change`.
- Subscribe in React: `const [settings, updateSettings] = useSettings()` — re-renders when any setting changes.
- `getUserTimeZone()` in `timezone.ts` calls `getSettings().timezone`, so changing timezone in settings propagates to all timezone helpers automatically.

**Why:** Single source of truth prevents drift between the timeline geometry engine, the drain overlay, the rollover logic, and the Settings UI. Previously `WORK_DAY_START/WORK_DAY_END` constants were duplicated; now everything reads `settings.workdayStartMinutes` / `settings.workdayEndMinutes`.

## Key schema fields
| Field | Default | Purpose |
|---|---|---|
| `workdayStartMinutes` | 480 (8am) | Timeline start; drain calc start |
| `workdayEndMinutes` | 1320 (10pm) | Timeline end; drain calc end |
| `automatedDailyPlanningEnabled` | true | Gates rollover effect |
| `autoRolloverTasksEnabled` | true | Gates actual task PATCHes |
| `timezone` | `'America/Los_Angeles'` | Feeds `getUserTimeZone()` |
| `lastRolloverDate` | null | YYYY-MM-DD idempotency guard |

## Rollover order (critical)
1. Check `lastRolloverDate === todayKey` → skip if already ran
2. Check `automatedDailyPlanningEnabled` → skip if off
3. Check `autoRolloverTasksEnabled`; if off, mark done and return
4. Find tasks with `scheduledStart` on yesterday, `status !== 'done'`
5. PATCH each task's `scheduledStart` to same wall-clock time today
6. **Only after all PATCHes resolve**: save `lastRolloverDate = todayKey`
7. If no tasks match, save `lastRolloverDate = todayKey` immediately (no-op day)

Never save `lastRolloverDate` before PATCHes complete — a failed PATCH should retry next load.
