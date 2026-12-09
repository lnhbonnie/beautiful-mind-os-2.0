---
name: Today's Flow timeline layout
description: Absolute-position timeline constants and collision logic for the Today's Flow section in Homepage.tsx
---

## Constants

- `PX_PER_MIN = 1` — 1 CSS pixel per minute
- `CLAMP_MIN_H = 34` — minimum shape height (renders as circle at exactly 34px, borderRadius 50%)
- `CLAMP_MAX_H = 120` — maximum capsule height
- `PAD_TOP = 8` — top padding inside container
- `PAD_BOTTOM = 40` — bottom padding (space for "+ Add task")
- `SPINE_X = 62` — horizontal center of spine and icon shapes
- `SHAPE_W = 34` — width of icon bubble
- `SHAPE_LEFT = SPINE_X - SHAPE_W / 2 = 45`
- `TITLE_LEFT = SPINE_X + SHAPE_W / 2 + 10 = 89`

## Anchor point

`flowStartMin = Math.floor(firstTask.startHour * 60 / 60) * 60`
— always floor to nearest hour so 9:30 becomes 9:00 anchor.

## Collision logic

Iterate in time-sorted order, tracking `prevBottom`:
```
adjustedTop = Math.max(originalTop, prevBottom + 8)
prevBottom = adjustedTop + shapeH
```

## Container height

```
containerH = last.adjustedTop + last.shapeH + PAD_BOTTOM
```

## Shape type

`isCircle = shapeH <= 38` → use `borderRadius: '50%'`, else `borderRadius: shapeH / 2` (capsule).

## Active state

`isActive = nowMin >= taskStartMin && nowMin < taskStartMin + estimateMinutes`
— amber ring: `boxShadow: '0 0 0 2.5px rgba(245,158,11,0.4)'`

## DB vs demo fallback

Use `dbScheduledItems` (tasks with `scheduledStart` today, `status !== 'done'`) if non-empty; otherwise fall back to `DEMO_FLOW` mapped through `DEMO_ICONS`.

**Why:** Fallback gives a polished empty-state while the user has no real scheduled tasks.
