import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ensureAnonymousSession } from '../lib/bootstrapSession';
import { resolveDisplayName } from '../lib/resolveDisplayName';
import { createPortal } from 'react-dom';
import EmojiPicker from 'emoji-picker-react';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import './Homepage.css';
import {
  getUserTimeZone,
  getTodayKeyInUserTimeZone,
  getDateKeyInUserTimeZone,
  getZonedParts,
  isSameUserDay,
  getMinutesAfterMidnightInUserTimeZone,
  fromDatetimeLocalInUserTimeZone,
  toDatetimeLocalInUserTimeZone,
} from '../lib/timezone';
import { getSettings, saveSettings, useSettings } from '../lib/settings';
import { useSuggestions, getSuggestions, saveSuggestions } from '../lib/suggestions';
import type { ScheduleSuggestion } from '../lib/suggestions';
import { SettingsScreen } from './SettingsScreen';

// ─── Types ────────────────────────────────────────────────────────────────────

type PublicProfile = {
  firstName: string | null;
  lastName: string | null;
  preferredName: string | null;
  displayNameSource: 'first_name' | 'preferred_name';
  createdAt: string;
  updatedAt: string;
};

type Task = {
  id: number;
  title: string;
  notes?: string | null;
  clientName?: string | null;
  projectName?: string | null;
  channel?: string | null;
  tags?: string[] | null;
  estimateMinutes?: number | null;
  status: string;
  priority: string;
  dueDate?: string | null;
  outcomeTitle?: string | null;
  momentumText?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  iconEmoji?: string | null;
  iconBgColor?: string | null;
  firstSteps?: string[] | null;
  firstStepsSource?: string | null;
  firstStepsTaskSnapshot?: string | null;
  sortOrder?: number | null;
  createdAt: string;
  updatedAt: string;
};

type Priority = 'high' | 'medium' | 'low';

// A day-column display item derived from a real Task — never demo data.
type DayFlowItem = {
  id: string;
  title: string;
  priority: string;
  estimateMinutes: number | null;
  startHour: number;
  startMin: number;
  iconEmoji: string;
  iconBgColor: string;
  dbTask: Task;
  isPendingSuggestion?: boolean;
};

type ViewMode = 'today' | 'cal-today' | 'cal-3days' | 'cal-week' | 'cal-month';

type TaskHistoryRow = {
  id: number;
  taskId: number;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  verb: string;
  changedAt: string;
};

type FormState = {
  title: string;
  priority: string;
  estimateMinutes: number | '';
  status: string;
  dueDate: string;
  channel: string;
  clientName: string;
  projectName: string;
  tags: string[];
  outcomeTitle: string;
  momentumText: string;
  notes: string;
  scheduledStart: string;
  iconEmoji: string;
  iconBgColor: string;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const CLOCK_HALF_PX = 128;
const HOUR_HEIGHT = 44;
const CAL_START_HOUR = 0;
const CAL_END_HOUR = 24;
const CAL_HOURS = Array.from(
  { length: CAL_END_HOUR - CAL_START_HOUR },
  (_, i) => CAL_START_HOUR + i
);

// ─── Task icon colours ────────────────────────────────────────────────────────

const ICON_BG_COLORS = [
  '#FFD4C2', '#C8EDD8', '#DDD0F0', '#FFF0C0',
  '#C8E4F8', '#F8D8E0', '#D0E8D4', '#FFE4C8',
] as const;

function getRowHeight(durationMinutes: number): number {
  const PIXELS_PER_MINUTE = 1.5;
  const MINIMUM_HEIGHT = 22;
  return Math.max(durationMinutes * PIXELS_PER_MINUTE, MINIMUM_HEIGHT);
}

// ─── Timezone (Pacific) ─────────────────────────────────────────────────────
// The app always operates on the user's configured timezone (default
// America/Los_Angeles). getUserTimeZone() is called live on each use so it
// reflects settings changes without a page reload.

function pacificParts(d: Date = new Date()): {
  year: number; month: number; day: number; hour: number; minute: number; second: number;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: getUserTimeZone(),
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour') % 24, minute: get('minute'), second: get('second'),
  };
}

// Returns "today" (Pacific) as a Date object at local midnight — used purely
// for calendar-grid math (comparisons use pacificDateKey / pacificDayKey below).
function pacificNow(): Date {
  const p = pacificParts();
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// YYYY-MM-DD key for "today" in Pacific time.
function pacificDateKeyOf(d: Date): string {
  const p = pacificParts(d);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// YYYY-MM-DD key for a calendar-grid Date (already Pacific-normalized local date, no TZ conversion needed).
function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pacificHourMinute(d: Date): { hour: number; minute: number } {
  const p = pacificParts(d);
  return { hour: p.hour, minute: p.minute };
}

// ─── QueryClient ──────────────────────────────────────────────────────────────

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});

// ─── API helpers ──────────────────────────────────────────────────────────────

const api = {
  list: (): Promise<Task[]> =>
    fetch('/api/tasks').then((r) => {
      if (!r.ok) throw new Error('Failed to load tasks');
      return r.json();
    }),
  create: (data: Record<string, unknown>): Promise<Task> =>
    fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then((r) => {
      if (!r.ok) throw new Error('Failed to create task');
      return r.json();
    }),
  update: (id: number, data: Record<string, unknown>): Promise<Task> =>
    fetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then((r) => {
      if (!r.ok) throw new Error('Failed to update task');
      return r.json();
    }),
  delete: (id: number): Promise<void> =>
    fetch(`/api/tasks/${id}`, { method: 'DELETE' }).then((r) => {
      if (!r.ok && r.status !== 404) throw new Error('Failed to delete task');
    }),
  generateFirstSteps: (id: number, dayContext: string): Promise<{ steps: string[]; source: string }> =>
    fetch(`/api/tasks/${id}/first-steps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dayContext }),
    }).then((r) => {
      if (!r.ok) throw new Error('Failed to generate steps');
      return r.json();
    }),
  history: (id: number): Promise<TaskHistoryRow[]> =>
    fetch(`/api/tasks/${id}/history`).then((r) => {
      if (!r.ok) throw new Error('Failed to load history');
      return r.json();
    }),
  googleStatus: (): Promise<{ connected: boolean; reason?: string }> =>
    fetch('/api/google/status')
      .then((r) => r.json())
      .catch(() => ({ connected: false, reason: 'error' })),
  googleDisconnect: () =>
    fetch('/api/google/disconnect', { method: 'POST' }).then((r) => r.json()),
  getProfile: (): Promise<PublicProfile> =>
    fetch('/api/profile').then((r) => {
      if (!r.ok) throw new Error('Failed to load profile');
      return r.json();
    }),
  updateProfile: (data: Partial<Pick<PublicProfile, 'firstName' | 'lastName' | 'preferredName' | 'displayNameSource'>>): Promise<PublicProfile> =>
    fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then((r) => {
      if (!r.ok) throw new Error('Failed to update profile');
      return r.json();
    }),
};

// ─── Utilities ────────────────────────────────────────────────────────────────

function fmtEst(min: number | null | undefined): string {
  if (!min) return '';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), r = min % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

// Calendar time format: omits ":00" for whole hours, 12-hour AM/PM
// 10 → "10 AM", 8:15 → "8:15 AM", 13:30 → "1:30 PM"
function fmtCalTime(h: number, m: number): string {
  const period = h < 12 ? 'AM' : 'PM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function historyRelative(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(diffMs / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return '1d ago';
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function historyAbsDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const HISTORY_FIELD_LABELS: Record<string, string> = {
  title: 'title',
  priority: 'priority',
  status: 'status',
  estimateMinutes: 'estimate',
  iconEmoji: 'icon',
  iconBgColor: 'icon color',
  outcomeTitle: 'outcome',
  momentumText: 'momentum note',
  dueDate: 'due date',
  scheduledStart: 'scheduled time',
  notes: 'notes',
};

function historyFieldLabel(field: string): string {
  return HISTORY_FIELD_LABELS[field] ?? field;
}

function historyFormatValue(field: string, value: string | null): string | null {
  if (value === null || value === '') return null;
  if (field === 'estimateMinutes') return fmtEst(Number(value));
  if (field === 'dueDate') {
    const d = new Date(normalizeDate(value) + 'T00:00:00');
    return isNaN(d.getTime()) ? value : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  if (field === 'scheduledStart') {
    const d = new Date(value);
    if (isNaN(d.getTime())) return value;
    const { hour, minute } = pacificHourMinute(d);
    const h12 = hour % 12 || 12;
    return `${h12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  }
  return value;
}

function todayLabel(): string {
  return pacificNow().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function dayLabel(offset: number): string {
  const d = pacificNow(); d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// YYYY-MM-DD for "today" in Pacific time.
function todayISO(): string {
  return pacificDateKeyOf(new Date());
}

function normalizeDate(s: string): string {
  return s.includes('T') ? s.split('T')[0] : s;
}

function fmtTime(dt: string): string {
  const { hour, minute } = pacificHourMinute(new Date(dt));
  const h12 = hour % 12 || 12;
  const ampm = hour < 12 ? 'AM' : 'PM';
  return `${h12}:${String(minute).padStart(2, '0')} ${ampm}`;
}

function fmtHour(h: number): string {
  const h12 = h % 12 || 12;
  return `${h12} ${h < 12 ? 'AM' : 'PM'}`;
}

function fmtTimeStr(h: number, m: number): string {
  const h12 = h % 12 || 12;
  const ampm = h < 12 ? 'AM' : 'PM';
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}


// Same-day comparison for local calendar-grid Dates (already normalized, no TZ math).
function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Same-day comparison for a raw task timestamp against a Pacific calendar-grid date.
function isSamePacificDay(taskIso: string, gridDate: Date): boolean {
  return pacificDateKeyOf(new Date(taskIso)) === localDateKey(gridDate);
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const dow = d.getDay();
  const diff = (dow + 6) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function buildMonthCells(year: number, month: number): { date: Date; isCurrent: boolean }[] {
  const firstDay = new Date(year, month, 1);
  const lastDate = new Date(year, month + 1, 0).getDate();
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const totalCells = Math.ceil((mondayOffset + lastDate) / 7) * 7;
  const cells: { date: Date; isCurrent: boolean }[] = [];
  const gridStart = new Date(year, month, 1 - mondayOffset);
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push({ date: d, isCurrent: d.getMonth() === month });
  }
  return cells;
}

function timeToTop(hour: number, min: number): number {
  return (hour - CAL_START_HOUR) * HOUR_HEIGHT + (min / 60) * HOUR_HEIGHT;
}

function durationToHeight(minutes: number): number {
  return (minutes / 60) * HOUR_HEIGHT;
}

// ─── Priority color system — single source of truth ─────────────────────────
// priorityHex()   → raw hex literals. Used in Today's Flow via hexToRgba() for
//                   marker stripe and active glow. Use wherever alpha blending needed.
// priorityColor() → CSS vars resolving to the same hues. Use for calendar borders,
//                   list chip stripes, and any plain DOM color property.
// priorityBg()    → RGBA soft tint at ~0.12 opacity. Use for calendar block fills.
// All three must stay in sync. Never create per-view color overrides.
//
// Visual constants — do not change independently:
//   Today's Flow compact marker:   28×28px circle/squircle, stripe 3px inside left
//   Today's Flow pill:             28px wide, height = estimateMinutes × pxPerMinute
//   Right rail mini marker:        16×16px, stripe 2px inside left (via TaskIconChip)
//   Calendar task block left edge: 3px solid priorityColor
//   Calendar block radius:         4px
//   Calendar priority tint:        priorityBg (~0.12 opacity fill)
function priorityHex(p: string): string {
  const m: Record<string, string> = {
    high: '#D64545',
    medium: '#B86A05',
    low: '#2F7BD8',
    brain_dump: '#815FE8',
    done: '#2FAE7E',
  };
  return m[p] ?? '#9CA3AF';
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ─── Target Boundary Line — shared wave/zigzag component ────────────────────
// Used for both Target Start and Target Stop. Identical visual spec for both.
// Differences between uses: label text, y-position, and labelBelow flag only.
// Visual: repeating zigzag, 1px warm-neutral stroke (#C8BEB4), opacity 0.5.
// Not orange. Not a solid bar. Not dashed. Not dotted. Not thick gray.
const ZIGZAG_D = 'M 0,3 ' + Array.from({ length: 300 }, (_, i) =>
  `L ${(i + 1) * 10},${(i + 1) % 2 === 1 ? 1 : 5}`,
).join(' ');

function TargetBoundaryLine({ y, label }: {
  y: number;
  label?: string; // optional — wave renders without text when omitted
}) {
  return (
    <>
      {/* Zigzag wave centered at y — clipped to 6px zone */}
      <div style={{
        position: 'absolute', top: y - 3, left: 0, right: 0, height: 6,
        overflow: 'hidden', pointerEvents: 'none', zIndex: 0,
      }}>
        <svg width="3000" height="6" style={{ position: 'absolute', left: 0, top: 0, opacity: 0.5 }}>
          <path d={ZIGZAG_D} stroke="#C8BEB4" strokeWidth="1" fill="none" />
        </svg>
      </div>
      {label && (
        <div style={{
          position: 'absolute',
          top: y - 13,
          left: 84,
          fontSize: 9, color: '#C4B8AC',
          lineHeight: 1, whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
          pointerEvents: 'none', zIndex: 0,
        }}>{label}</div>
      )}
    </>
  );
}

// ─── Today's Flow geometry engine ──────────────────────────────────────────
// Single shared layout engine used by both the Today's Flow timeline render
// and its drag/drop hit-testing, so visuals and interaction never drift apart.
type FlowGeometryItem = DayFlowItem & { top: number; height: number };
type FlowGeometry = {
  timelineStartMin: number;
  timelineEndMin: number;
  pxPerMinute: number;
  items: FlowGeometryItem[];
  nowTop: number;
};

function computeFlowGeometry(
  rawItems: DayFlowItem[],
  nowMin: number,
  timelineHeightPx: number,
  workdayStartMin: number,
  workdayEndMin: number,
): FlowGeometry {
  const MARKER_D = 28;

  // Marker height: circle for null or < 60 min; pill for >= 60 min (explicit user-saved only)
  function markerHeight(estimateMinutes: number | null, pxPerMin: number): number {
    if (estimateMinutes === null || estimateMinutes < 60) return MARKER_D;
    return Math.max(estimateMinutes * pxPerMin, MARKER_D);
  }

  const starts = rawItems.map((t) => t.startHour * 60 + t.startMin);
  const ends = rawItems.map((t) => t.startHour * 60 + t.startMin + (t.estimateMinutes ?? 0));
  const earliestStart = starts.length ? Math.min(...starts) : workdayStartMin;
  const latestEnd = ends.length ? Math.max(...ends) : workdayEndMin;

  // nowMin must NOT expand the timeline bounds — only task times and workday window do
  const timelineStartMin = Math.floor(Math.min(workdayStartMin, earliestStart) / 60) * 60;
  const timelineEndMin = Math.ceil(Math.max(workdayEndMin, latestEnd) / 60) * 60;
  const totalMinutes = Math.max(timelineEndMin - timelineStartMin, 60);
  const pxPerMinute = Math.max(timelineHeightPx, 60) / totalMinutes;

  const sorted = [...rawItems].sort(
    (a, b) => (a.startHour * 60 + a.startMin) - (b.startHour * 60 + b.startMin),
  );

  // No collision avoidance — markers always sit at their true scheduled time anchor.
  // If tasks overlap visually, that is correct: two tasks at the same time stack at the same pixel.
  const items: FlowGeometryItem[] = sorted.map((t) => {
    const startMin = t.startHour * 60 + t.startMin;
    const top = (startMin - timelineStartMin) * pxPerMinute;
    const height = markerHeight(t.estimateMinutes, pxPerMinute);
    return { ...t, top, height };
  });

  // nowTop: same scale, clamped only for out-of-range times (no expansion of range)
  const rawNowTop = (nowMin - timelineStartMin) * pxPerMinute;
  const nowTop = Math.max(0, Math.min(timelineHeightPx, rawNowTop));

  return { timelineStartMin, timelineEndMin, pxPerMinute, items, nowTop };
}

// Inverse of the geometry engine's vertical mapping — given a pixel Y within
// the timeline body, returns the nearest 5-minute-snapped minute-of-day.
function flowYToMinutes(y: number, geo: Pick<FlowGeometry, 'timelineStartMin' | 'pxPerMinute'>): number {
  const raw = geo.timelineStartMin + y / geo.pxPerMinute;
  const snapped = Math.round(raw / 5) * 5;
  return Math.max(0, Math.min(24 * 60 - 5, snapped));
}

function priorityColor(p: string): string {
  const m: Record<string, string> = {
    high: 'var(--color-high)',
    medium: 'var(--color-medium)',
    low: 'var(--color-low)',
    brain_dump: 'var(--color-braindump)',
    done: 'var(--color-done)',
  };
  return m[p] ?? 'var(--text-secondary)';
}

function priorityBg(p: string): string {
  const m: Record<string, string> = {
    high: 'rgba(239,68,68,0.12)',
    medium: 'rgba(245,158,11,0.12)',
    low: 'rgba(59,130,246,0.12)',
    brain_dump: 'rgba(167,139,250,0.12)',
    done: 'rgba(16,185,129,0.12)',
  };
  return m[p] ?? 'rgba(0,0,0,0.06)';
}

function taskChips(task: Task): string[] {
  const chips: string[] = [];
  if (task.channel) chips.push(task.channel);
  if (task.clientName) chips.push(task.clientName);
  if (task.projectName) chips.push(task.projectName);
  (task.tags ?? []).forEach((t) => chips.push(t));
  return chips;
}

function matchesSearch(task: Task, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return [task.title, task.outcomeTitle, task.momentumText, task.clientName, task.projectName, ...(task.tags ?? [])]
    .some((v) => v?.toLowerCase().includes(q));
}

type DueMeta = { label: string; variant: 'due-today' | 'due-soon' | 'due-later' };

function dueMeta(dueDate: string | null | undefined): DueMeta | null {
  if (!dueDate) return null;
  const todayKey = todayISO();
  const dueKey = normalizeDate(dueDate);
  const due = new Date(dueKey + 'T00:00:00');
  if (isNaN(due.getTime())) return null;
  const today = new Date(todayKey + 'T00:00:00');
  const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (diff < 0) return { label: 'Overdue', variant: 'due-today' };
  if (diff === 0) return { label: 'Due Today', variant: 'due-today' };
  if (diff === 1) return { label: 'Due Tomorrow', variant: 'due-soon' };
  if (diff <= 7) return { label: `Due ${due.toLocaleDateString('en-US', { weekday: 'short' })}`, variant: 'due-soon' };
  return { label: `Due ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, variant: 'due-later' };
}

// Real DB tasks scheduled on the given (Pacific) calendar-grid day.
function getTasksForDay(tasks: Task[], date: Date): DayFlowItem[] {
  return tasks
    .filter((t) => t.scheduledStart && t.status !== 'done' && isSamePacificDay(t.scheduledStart, date))
    .map((t) => {
      const { hour, minute } = pacificHourMinute(new Date(t.scheduledStart!));
      return {
        id: String(t.id),
        title: t.title,
        priority: t.priority,
        estimateMinutes: t.estimateMinutes ?? 30,
        startHour: hour,
        startMin: minute,
        iconEmoji: t.iconEmoji ?? '📋',
        iconBgColor: t.iconBgColor ?? '#FFE4C8',
        dbTask: t,
      };
    });
}

// Real DB tasks due on the given calendar-grid day (used by the month view).
function getMonthDayTasks(tasks: Task[], date: Date): { id: string; title: string; priority: string }[] {
  const result: { id: string; title: string; priority: string }[] = [];
  tasks.forEach((t) => {
    if (t.dueDate && t.status !== 'done') {
      const d = new Date(normalizeDate(t.dueDate) + 'T00:00:00');
      if (isSameDay(d, date)) result.push({ id: String(t.id), title: t.title, priority: t.priority });
    }
  });
  return result;
}

// ─── Planning helpers ─────────────────────────────────────────────────────────

const PRIORITY_RANK: Record<string, number> = { high: 1, medium: 2, low: 3, brain_dump: 4 };

type CurrentTask = {
  id: number | null;
  title: string;
  estimateMinutes?: number | null;
  firstSteps?: string[] | null;
  firstStepsSource?: string | null;
  firstStepsTaskSnapshot?: string | null;
  outcomeTitle?: string | null;
  momentumText?: string | null;
};

function mkCurrentTask(t: Task): CurrentTask {
  return { id: t.id, title: t.title, estimateMinutes: t.estimateMinutes, firstSteps: t.firstSteps, firstStepsSource: t.firstStepsSource, firstStepsTaskSnapshot: t.firstStepsTaskSnapshot, outcomeTitle: t.outcomeTitle, momentumText: t.momentumText };
}

function getCurrentMostImportantTask(tasks: Task[], selectedTask?: Task | null): CurrentTask | null {
  // 1. Currently opened / selected task in modal
  if (selectedTask && selectedTask.status !== 'done') {
    return mkCurrentTask(selectedTask);
  }

  // 2. Current Today's Flow task (scheduledStart window overlaps right now, Pacific time)
  const nowPacific = pacificHourMinute(new Date());
  const nowMin = nowPacific.hour * 60 + nowPacific.minute;
  const todayStr = todayISO();
  const currentFlowTask = tasks.find((t) => {
    if (!t.scheduledStart || t.status === 'done') return false;
    if (!isSamePacificDay(t.scheduledStart, new Date())) return false;
    const { hour, minute } = pacificHourMinute(new Date(t.scheduledStart));
    const startMin = hour * 60 + minute;
    const endMin = startMin + (t.estimateMinutes ?? 30);
    return nowMin >= startMin && nowMin < endMin;
  });
  if (currentFlowTask) return mkCurrentTask(currentFlowTask);

  // 3. 1 Thing: today's tasks sorted by priority
  const todayTasks = tasks.filter((t) => {
    if (t.status === 'done') return false;
    if (t.status === 'today' || t.status === 'active') return true;
    if (t.scheduledStart && isSamePacificDay(t.scheduledStart, new Date())) return true;
    if (t.dueDate && normalizeDate(t.dueDate) === todayStr) return true;
    return false;
  });
  if (todayTasks.length > 0) {
    const sorted = [...todayTasks].sort((a, b) => (PRIORITY_RANK[a.priority] ?? 5) - (PRIORITY_RANK[b.priority] ?? 5));
    return mkCurrentTask(sorted[0]);
  }

  // 4-7. Priority waterfall: high → medium → low → brain_dump
  for (const p of ['high', 'medium', 'low', 'brain_dump']) {
    const t = tasks.find((tk) => tk.priority === p && tk.status !== 'done');
    if (t) return mkCurrentTask(t);
  }

  return null;
}

function getFirstThreeTinySteps(task: CurrentTask): string[] {
  if (task.firstSteps && task.firstSteps.length === 3 && task.firstSteps.every((s) => s.trim().length > 0)) {
    return task.firstSteps as string[];
  }
  const t = task.title.toLowerCase();
  if (t.includes('email') || t.includes('reply') || t.includes('respond') || t.includes('message')) {
    return ['Open email', 'Find the thread', 'Write first line'];
  }
  if (t.includes('submit') || t.includes('application')) {
    return ['Open application page', 'Attach final resume', 'Review submit button'];
  }
  if (t.includes('resume') || t.includes('cv')) {
    return ['Open resume file', 'Find top summary', 'Tighten first bullet'];
  }
  if (t.includes('build') || t.includes('code') || t.includes('prototype') || t.includes('homepage') || t.includes('replit')) {
    return ['Open the project file', 'Review what you last worked on', 'Start the next small piece'];
  }
  if (t.includes('clean') || t.includes('tidy') || t.includes('kitchen') || t.includes('room')) {
    return ['Clear one surface', 'Start dishwasher', 'Wipe counter'];
  }
  if (t.includes('write') || t.includes('draft') || t.includes('blog') || t.includes('article')) {
    return ['Open the document', 'Write first sentence', 'Set a 10-min timer'];
  }
  if (t.includes('read') || t.includes('review') || t.includes('study')) {
    return ['Open the document', 'Read first paragraph', 'Note one key idea'];
  }
  if (t.includes('call') || t.includes('meeting') || t.includes('zoom') || t.includes('interview')) {
    return ['Open meeting link', 'Check your notes', 'Mute other apps'];
  }
  if (t.includes('design') || t.includes('figma') || t.includes('mockup')) {
    return ['Open design tool', 'Review last frame', 'Pick one to fix'];
  }
  if (t.includes('plan') || t.includes('prepare') || t.includes('organize')) {
    return ['Open blank doc', 'Write main goal', 'List first 3 steps'];
  }
  const words = task.title.split(' ').slice(0, 3).join(' ');
  return [`Open ${words}`, 'Read the first part', 'Start the first step'];
}

// ─── Form helpers ─────────────────────────────────────────────────────────────

function emptyForm(): FormState {
  return { title: '', priority: 'high', estimateMinutes: '', status: 'inbox', dueDate: '', channel: '', clientName: '', projectName: '', tags: [], outcomeTitle: '', momentumText: '', notes: '', scheduledStart: '', iconEmoji: '📋', iconBgColor: '#FFE4C8' };
}

function taskToForm(t: Task): FormState {
  return {
    title: t.title,
    priority: t.priority,
    estimateMinutes: t.estimateMinutes ?? '',
    status: t.status,
    dueDate: t.dueDate ? normalizeDate(t.dueDate) : '',
    channel: t.channel ?? '',
    clientName: t.clientName ?? '',
    projectName: t.projectName ?? '',
    tags: t.tags ?? [],
    outcomeTitle: t.outcomeTitle ?? '',
    momentumText: t.momentumText ?? '',
    notes: t.notes ?? '',
    scheduledStart: t.scheduledStart ? toDatetimeLocal(t.scheduledStart) : '',
    iconEmoji: t.iconEmoji ?? '📋',
    iconBgColor: t.iconBgColor ?? '#FFE4C8',
  };
}

function toDatetimeLocal(iso: string): string {
  return toDatetimeLocalInUserTimeZone(iso);
}

// Builds the API payload from form state.
// - Create mode: omit empty optional fields entirely (avoids Zod min(1) failures on "").
// - Edit mode: send explicit `null` for cleared optional fields so the server
//   actually clears them, instead of silently leaving stale values in place.
function formToPayload(f: FormState, isEdit = false): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: f.title.trim(),
    priority: f.priority || 'brain_dump',
    status: f.status || 'inbox',
  };

  const setOptional = (key: string, value: unknown, isEmpty: boolean) => {
    if (!isEmpty) { payload[key] = value; return; }
    if (isEdit) payload[key] = null;
  };

  setOptional('estimateMinutes', f.estimateMinutes === '' ? undefined : Number(f.estimateMinutes), f.estimateMinutes === '');
  setOptional('dueDate', f.dueDate, !f.dueDate);
  setOptional('channel', f.channel.trim(), !f.channel.trim());
  setOptional('clientName', f.clientName.trim(), !f.clientName.trim());
  setOptional('projectName', f.projectName.trim(), !f.projectName.trim());
  setOptional('tags', f.tags, f.tags.length === 0);
  setOptional('outcomeTitle', f.outcomeTitle.trim(), !f.outcomeTitle.trim());
  setOptional('momentumText', f.momentumText.trim(), !f.momentumText.trim());
  setOptional('notes', f.notes.trim(), !f.notes.trim());
  const scheduledStartIso = f.scheduledStart ? fromDatetimeLocalInUserTimeZone(f.scheduledStart) : '';
  setOptional('scheduledStart', scheduledStartIso, !f.scheduledStart);
  setOptional('iconEmoji', f.iconEmoji, !f.iconEmoji);
  setOptional('iconBgColor', f.iconBgColor, !f.iconBgColor);
  return payload;
}

// ─── Icon components ──────────────────────────────────────────────────────────

function ChevronDown() {
  return <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>;
}
function ChevronRight() {
  return <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M9 18l6-6-6-6" /></svg>;
}
function EditIcon() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>;
}
function TrashIcon() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>;
}
function ArrowRight() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14M12 5l7 7-7 7" /></svg>;
}
function GoogleCalIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>;
}
function SearchIconSvg({ size = 14, color }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? 'currentColor'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>;
}
function UnlockIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" /></svg>;
}
function StarIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z" /></svg>;
}
function WinsIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>;
}
function MoonIcon({ size = 15, color }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? 'currentColor'} strokeWidth="2" strokeLinecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>;
}
function GiftIcon({ size = 14, color }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12" /><rect x="2" y="7" width="20" height="5" /><line x1="12" y1="22" x2="12" y2="7" /><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" /><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></svg>;
}
function UserPlusIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>;
}
function TrophyIcon({ size = 14, color = '#C8870A' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none" style={{ flexShrink: 0 }}>
      <path d="M8 21h8l-1-3H9l-1 3zm4-4c-3.314 0-6-2.686-6-6V4h12v7c0 3.314-2.686 6-6 6zM5 6H2v3a3 3 0 0 0 3 3v0M19 6h3v3a3 3 0 0 1-3 3v0" />
    </svg>
  );
}
function HomeNavIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>;
}
function PlanNavIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>;
}
function FocusNavIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" /><line x1="6" y1="1" x2="6" y2="4" /><line x1="10" y1="1" x2="10" y2="4" /><line x1="14" y1="1" x2="14" y2="4" /></svg>;
}

// ─── TaskIcon component ───────────────────────────────────────────────────────

function TaskIcon({ emoji, bgColor, size = 24, showBackground = true }: {
  emoji: string;
  bgColor: string;
  size?: number;
  showBackground?: boolean;
}) {
  if (showBackground) {
    return (
      <div style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        backgroundColor: bgColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.6,
        flexShrink: 0,
      }}>
        {emoji}
      </div>
    );
  }
  return (
    <span style={{ fontSize: size, flexShrink: 0, lineHeight: 1 }}>
      {emoji}
    </span>
  );
}

// Renders a task's saved icon (iconEmoji/iconBgColor) with a priority stripe.
// Never guesses an icon from the title — always uses the persisted fields.
function TaskIconChip({ priority, iconEmoji, iconBgColor, size = 20 }: { priority: string; iconEmoji?: string | null; iconBgColor?: string | null; size?: number }) {
  const br = Math.round(size * 0.3);
  const emoji = iconEmoji ?? '📋';
  return (
    <div style={{
      position: 'relative',
      width: size, height: size,
      borderRadius: br,
      background: iconBgColor ?? '#FFE4C8',
      border: 'none',
      flexShrink: 0,
      overflow: 'hidden',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {/* Priority stripe — integrated inside left edge (2px, matches Today's Flow pattern) */}
      <div style={{
        position: 'absolute',
        left: 0, top: 0, bottom: 0,
        width: 2,
        borderRadius: '999px 0 0 999px',
        background: priorityColor(priority),
      }} />
      {/* Icon centered */}
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.6,
      }}>
        {emoji}
      </div>
    </div>
  );
}

// ─── Display components ───────────────────────────────────────────────────────

function PriorityRing({ priority, size = 11 }: { priority: string; size?: number }) {
  if (priority === 'done') {
    return (
      <svg width={size} height={size} viewBox="0 0 11 11" fill="none" style={{ flexShrink: 0 }}>
        <path d="M1.5 5.5L4 8L9.5 3" stroke="var(--color-done)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    );
  }
  if (priority === 'brain_dump') {
    return (
      <div style={{
        width: size, height: size,
        borderRadius: '4px',
        border: `2px solid ${priorityColor(priority)}`,
        flexShrink: 0,
      }} />
    );
  }
  return (
    <div style={{
      width: size, height: size,
      borderRadius: '50%',
      border: `2px solid ${priorityColor(priority)}`,
      flexShrink: 0,
    }} />
  );
}

function TaskSquare({ priority, size = 16 }: { priority: string; size?: number }) {
  return (
    <div style={{
      width: size, height: size,
      borderRadius: '3px',
      border: `2px solid ${priorityColor(priority)}`,
      background: priorityBg(priority),
      flexShrink: 0,
    }} />
  );
}

function DurationBar({ minutes, compact = false }: { minutes: number; compact?: boolean }) {
  const pct = Math.min((minutes / 240) * 100, 100);
  if (compact) {
    return (
      <div className="card-duration-bar">
        <div className="card-duration-track">
          <div className="card-duration-fill" style={{ width: `${pct}%` }} />
        </div>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0 }}>{fmtEst(minutes)}</span>
      </div>
    );
  }
  return (
    <div className="duration-bar-wrap">
      <div className="duration-bar-track">
        <div className="duration-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="duration-label">{fmtEst(minutes)}</span>
    </div>
  );
}

function HashChip({ label }: { label: string }) {
  return <span className="hash-chip">#{label}</span>;
}

// ─── ContextChipInput ─────────────────────────────────────────────────────────

function ContextChipInput({
  chips, onChange,
}: {
  chips: string[];
  onChange: (chips: string[]) => void;
}) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  function addChip(raw: string) {
    const val = raw.replace(/^#/, '').trim();
    if (val && !chips.includes(val)) onChange([...chips, val]);
    setInput('');
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (['Enter', ',', ' '].includes(e.key)) {
      e.preventDefault();
      addChip(input);
    } else if (e.key === 'Backspace' && !input) {
      onChange(chips.slice(0, -1));
    }
  }

  return (
    <div className="context-chips-wrap" onClick={() => inputRef.current?.focus()}>
      {chips.map((c) => (
        <span key={c} className="context-chip">
          #{c}
          <button className="context-chip-remove" onClick={(e) => { e.stopPropagation(); onChange(chips.filter((x) => x !== c)); }}>×</button>
        </span>
      ))}
      <input
        ref={inputRef}
        className="context-chip-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKey}
        onBlur={() => { if (input.trim()) addChip(input); }}
        placeholder={chips.length === 0 ? '#client  #project  #channel…' : ''}
      />
    </div>
  );
}

// ─── EstimateSelector ─────────────────────────────────────────────────────────

const EST_PRESETS = [15, 30, 60, 90] as const;
const MAX_EST = 240;

function EstimateSelector({
  value, onChange,
}: {
  value: number | '';
  onChange: (v: number | '') => void;
}) {
  const [custom, setCustom] = useState('');
  const pct = value ? Math.min((Number(value) / MAX_EST) * 100, 100) : 0;

  return (
    <>
      <div className="estimate-chips">
        {EST_PRESETS.map((p) => (
          <button
            key={p}
            className={`estimate-chip${value === p ? ' selected' : ''}`}
            onClick={() => onChange(value === p ? '' : p)}
          >
            {fmtEst(p)}
          </button>
        ))}
        <input
          className="estimate-custom-input"
          type="number"
          min={1}
          max={MAX_EST}
          placeholder="custom"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            const n = Number(e.target.value);
            if (n > 0 && n <= MAX_EST) onChange(n);
          }}
        />
      </div>
      <div className="duration-bar-wrap">
        <div className="duration-bar-track">
          <div className="duration-bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="duration-label">{value ? fmtEst(Number(value)) : '—'}</span>
      </div>
    </>
  );
}

// ─── TaskForm ─────────────────────────────────────────────────────────────────

type TaskFormProps = {
  initial: FormState;
  isEdit: boolean;
  taskId?: number;
  saving?: boolean;
  saveError?: string | null;
  onSave: (data: Record<string, unknown>) => void;
  onCancel: () => void;
};

function TaskForm({ initial, isEdit, taskId, saving, saveError, onSave, onCancel }: TaskFormProps) {
  const [f, setF] = useState<FormState>(initial);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const { data: historyRows = [] } = useQuery<TaskHistoryRow[]>({
    queryKey: ['task-history', taskId],
    queryFn: () => api.history(taskId!),
    enabled: !!(isEdit && taskId),
    staleTime: 30000,
  });

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setF((prev) => ({ ...prev, [k]: v }));
  }

  const isValid = f.title.trim().length > 0;

  return (
    <>
      <div className="modal-body">
        {/* Priority selector — 4 pills on one line */}
        <div className="priority-selector" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', gap: 6 }}>
          {(['high', 'medium', 'low', 'brain_dump'] as const).map((p) => (
            <button
              key={p}
              className={`priority-btn${f.priority === p ? ` selected-${p}` : ''}`}
              onClick={() => set('priority', p)}
              style={{ flex: 1, whiteSpace: 'nowrap', fontSize: 11, padding: '5px 8px' }}
            >
              <PriorityRing priority={p} />
              {p === 'brain_dump' ? 'Dump' : p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>

        {/* Title */}
        <input
          className="task-title-input"
          autoFocus
          placeholder="What needs to happen?"
          value={f.title}
          onChange={(e) => set('title', e.target.value)}
        />

        {/* Icon picker */}
        <div className="form-group" style={{ marginBottom: 8, position: 'relative' }}>
          <label className="section-label" style={{ marginBottom: 6 }}>Task icon</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => setShowEmojiPicker(v => !v)}
              style={{ background: f.iconBgColor, borderRadius: 8, width: 36, height: 36, border: '1.5px solid rgba(0,0,0,0.10)', cursor: 'pointer', fontSize: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
            >
              {f.iconEmoji}
            </button>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {ICON_BG_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set('iconBgColor', c)}
                  style={{ width: 20, height: 20, borderRadius: 4, background: c, border: f.iconBgColor === c ? '2px solid #374151' : '1.5px solid rgba(0,0,0,0.10)', cursor: 'pointer', padding: 0 }}
                />
              ))}
            </div>
          </div>
          {showEmojiPicker && (
            <div style={{ position: 'absolute', zIndex: 999, top: 44, left: 0 }}>
              <EmojiPicker
                onEmojiClick={(data) => { set('iconEmoji', data.emoji); setShowEmojiPicker(false); }}
                height={340}
                width={300}
              />
            </div>
          )}
        </div>

        {/* Outcome */}
        <div className="form-group">
          <label className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}><TrophyIcon size={12} color="#C8870A" /> Outcome if done</label>
          <input
            className="outcome-input"
            style={{ width: '100%' } as React.CSSProperties}
            placeholder="What becomes possible?"
            value={f.outcomeTitle}
            onChange={(e) => set('outcomeTitle', e.target.value)}
          />
        </div>

        {/* Momentum */}
        <div className="form-group">
          <label className="section-label">Momentum / why now</label>
          <input
            className="outcome-input"
            style={{ width: '100%' } as React.CSSProperties}
            placeholder="What's at stake or what it unlocks…"
            value={f.momentumText}
            onChange={(e) => set('momentumText', e.target.value)}
          />
        </div>

        {/* Estimate */}
        <div className="form-group">
          <label className="section-label">Time estimate</label>
          <EstimateSelector value={f.estimateMinutes} onChange={(v) => set('estimateMinutes', v)} />
        </div>

        {/* Context chips */}
        <div className="form-group">
          <label className="section-label">Context</label>
          <ContextChipInput chips={f.tags} onChange={(v) => set('tags', v)} />
        </div>

        {/* Status + due date row */}
        <div className="form-row form-group">
          <div>
            <label className="form-label">Status</label>
            <select
              className="form-input"
              value={f.status}
              onChange={(e) => set('status', e.target.value)}
            >
              {['inbox', 'today', 'active', 'done'].map((s) => (
                <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label">Due date</label>
            <input
              type="date"
              className="form-input"
              value={f.dueDate}
              min={todayISO()}
              onChange={(e) => set('dueDate', e.target.value)}
            />
          </div>
        </div>

        {/* Schedule (collapsible) */}
        <button className={`collapse-toggle ${scheduleOpen ? 'open' : ''}`} onClick={() => setScheduleOpen((v) => !v)}>
          <ChevronRight />
          Schedule
        </button>
        {scheduleOpen && (
          <div style={{ paddingLeft: '2px', marginTop: '6px' }}>
            <div className="form-row form-group">
              <div>
                <label className="form-label">Client</label>
                <input className="form-input" placeholder="Client name" value={f.clientName} onChange={(e) => set('clientName', e.target.value)} />
              </div>
              <div>
                <label className="form-label">Project</label>
                <input className="form-input" placeholder="Project name" value={f.projectName} onChange={(e) => set('projectName', e.target.value)} />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Channel</label>
              <input className="form-input" placeholder="e.g. email, slack, zoom" value={f.channel} onChange={(e) => set('channel', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Scheduled start</label>
              <input type="datetime-local" className="form-input" value={f.scheduledStart} onChange={(e) => set('scheduledStart', e.target.value)} />
            </div>
          </div>
        )}

        {/* Notes (collapsible) */}
        <button className={`collapse-toggle ${notesOpen ? 'open' : ''}`} onClick={() => setNotesOpen((v) => !v)}>
          <ChevronRight />
          Notes
        </button>
        {notesOpen && (
          <div style={{ paddingLeft: '2px', marginTop: '6px' }}>
            <textarea
              className="outcome-input"
              style={{ width: '100%', resize: 'none' } as React.CSSProperties}
              rows={3}
              placeholder="Any sub-steps, links, or context…"
              value={f.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        )}

        {/* Activity history — quiet metadata at bottom of form */}
        {isEdit && historyRows.length > 0 && (
          <div style={{ borderTop: '1px solid rgba(93,64,32,0.07)', paddingTop: 10, marginTop: 6 }}>
            <div style={{ fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em', marginBottom: 7 }}>Activity</div>
            <div style={{ position: 'relative', paddingLeft: 14 }}>
              <div style={{ position: 'absolute', left: 3, top: 4, bottom: 4, width: 1, background: 'rgba(0,0,0,0.07)' }} />
              {historyRows.map((row) => {
                const abs = historyAbsDate(row.changedAt);
                const rel = historyRelative(row.changedAt);
                let label = '';
                if (row.verb === 'created') label = 'Created this task';
                else if (row.verb === 'finished') label = 'Marked this task done';
                else {
                  const friendlyField = historyFieldLabel(row.fieldName);
                  const val = historyFormatValue(row.fieldName, row.newValue);
                  label = val ? `Set ${friendlyField} to ${val}` : `Cleared ${friendlyField}`;
                }
                return (
                  <div key={row.id} style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 5, position: 'relative' }}>
                    <div style={{
                      position: 'absolute', left: -11, top: 3,
                      width: 7, height: 7, borderRadius: '50%',
                      background: '#F5F0EA', border: '1px solid rgba(0,0,0,0.14)',
                      zIndex: 1, flexShrink: 0,
                    }} />
                    <span style={{ fontSize: 11, color: 'rgba(80,70,60,0.65)', lineHeight: 1.4 }}>
                      {label}{' '}
                      <span style={{ color: '#B0A898' }}>on {abs} · {rel}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="modal-footer">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" onClick={() => onSave(formToPayload(f, isEdit))} disabled={!isValid || saving}>
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save Task'}
        </button>
      </div>
      {saveError && (
        <div style={{ padding: '6px 16px 10px', color: '#EF4444', fontSize: 12 }}>{saveError}</div>
      )}
    </>
  );
}

// ─── InboxTaskCard ────────────────────────────────────────────────────────────

function InboxTaskCard({ task, onEdit, onDelete }: { task: Task; onEdit: () => void; onDelete: () => void }) {
  const due = dueMeta(task.dueDate);
  const chips = taskChips(task);
  return (
    <div className="inbox-task-card" onClick={onEdit}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
        <PriorityRing priority={task.priority} />
        <span style={{ fontSize: '11px', fontWeight: 600, color: priorityColor(task.priority), textTransform: 'capitalize' }}>
          {task.priority === 'brain_dump' ? 'Brain Dump' : task.priority}
        </span>
        <div style={{ flex: 1 }} />
        {due && <span className={`due-pill ${due.variant}`}>{due.label}</span>}
        <span className={`status-badge ${task.status}`}>{task.status}</span>
      </div>
      <div style={{
        fontSize: '14px', fontWeight: 600, letterSpacing: '-0.01em',
        marginBottom: '4px', lineHeight: 1.35,
        textDecoration: task.status === 'done' ? 'line-through' : 'none',
        color: task.status === 'done' ? 'var(--text-muted)' : 'var(--text-main)',
        paddingRight: '48px',
      }}>
        {task.title}
      </div>
      {task.estimateMinutes && <DurationBar minutes={task.estimateMinutes} compact />}
      {task.outcomeTitle && (
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px', lineHeight: 1.4 }}>
          <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Outcome</span> → {task.outcomeTitle}
        </div>
      )}
      {chips.length > 0 && (
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '4px' }}>
          {chips.map((c) => <HashChip key={c} label={c} />)}
        </div>
      )}
      <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '2px' }}>
        Created {new Date(task.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
        {task.scheduledStart && ` · Scheduled ${fmtTime(task.scheduledStart)}`}
      </div>
      <div className="inbox-row-actions">
        <button className="task-row-action-btn" title="Edit" onClick={(e) => { e.stopPropagation(); onEdit(); }}><EditIcon /></button>
        <button className="task-row-action-btn delete" title="Delete"
          onClick={(e) => { e.stopPropagation(); if (window.confirm(`Delete "${task.title}"?`)) onDelete(); }}>
          <TrashIcon />
        </button>
      </div>
    </div>
  );
}

// ─── AddEditModal ─────────────────────────────────────────────────────────────

type ModalProps = {
  editTask: Task | null;
  tasks: Task[];
  onClose: () => void;
  onSave: (data: Record<string, unknown>) => Promise<unknown>;
  onUpdate: (id: number, data: Record<string, unknown>) => Promise<unknown>;
  onDelete: (id: number) => void;
  onEditTask: (task: Task) => void;
};

function AddEditModal({ editTask, tasks, onClose, onSave, onUpdate, onDelete, onEditTask }: ModalProps) {
  const [tab, setTab] = useState<'form' | 'inbox'>('form');
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxStatus, setInboxStatus] = useState('all');

  const inboxTasks = tasks.filter(
    (t) => (inboxStatus === 'all' || t.status === inboxStatus) && matchesSearch(t, inboxSearch)
  );

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave(data: Record<string, unknown>) {
    setSaveError(null);
    setSaving(true);
    try {
      if (editTask) await onUpdate(editTask.id, data);
      else await onSave(data);
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-tabs">
          <button className={`modal-tab ${tab === 'form' ? 'active' : ''}`} onClick={() => setTab('form')}>
            {editTask ? 'Edit Task' : 'New Task'}
          </button>
          <button className={`modal-tab ${tab === 'inbox' ? 'active' : ''}`} onClick={() => setTab('inbox')}>
            Task Inbox ({tasks.length})
          </button>
        </div>

        {tab === 'form' && (
          <TaskForm
            key={editTask?.id ?? 'new'}
            initial={editTask ? taskToForm(editTask) : emptyForm()}
            isEdit={!!editTask}
            taskId={editTask?.id}
            saving={saving}
            saveError={saveError}
            onSave={handleSave}
            onCancel={onClose}
          />
        )}

        {tab === 'inbox' && (
          <div className="modal-body" style={{ paddingBottom: '16px' }}>
            <div className="inbox-search">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
              <input placeholder="Search by title, outcome, chip, priority…" value={inboxSearch} onChange={(e) => setInboxSearch(e.target.value)} autoFocus />
              {inboxSearch && <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 0 }} onClick={() => setInboxSearch('')}>×</button>}
            </div>
            <div className="status-pills">
              {(['all', 'inbox', 'today', 'active', 'done'] as const).map((s) => (
                <button key={s} className={`status-pill ${inboxStatus === s ? 'active' : ''}`} onClick={() => setInboxStatus(s)}>
                  {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}{' '}
                  {s === 'all' ? tasks.length : tasks.filter((t) => t.status === s).length}
                </button>
              ))}
            </div>
            {inboxTasks.length === 0
              ? <div className="empty-state">{inboxSearch ? 'No tasks match.' : 'No tasks yet. Add one!'}</div>
              : inboxTasks.map((t) => (
                <InboxTaskCard key={t.id} task={t}
                  onEdit={() => { onEditTask(t); setTab('form'); }}
                  onDelete={() => onDelete(t.id)}
                />
              ))
            }
          </div>
        )}
      </div>
    </div>
  );
}

// ─── ViewDropdown ─────────────────────────────────────────────────────────────

const VIEW_LABELS: Record<ViewMode, string> = {
  'today': 'Today',
  'cal-today': 'Calendar · Today',
  'cal-3days': 'Calendar · 3 Days',
  'cal-week': 'Calendar · Week',
  'cal-month': 'Calendar · Month',
};

function ViewDropdown({ viewMode, onChange }: { viewMode: ViewMode; onChange: (v: ViewMode) => void }) {
  const [open, setOpen] = useState(false);
  const [gcalMsg, setGcalMsg] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const client = useQueryClient();

  const { data: gcalStatus } = useQuery({
    queryKey: ['gcal-status'],
    queryFn: api.googleStatus,
    staleTime: 30_000,
  });

  useEffect(() => {
    function handler(e: MouseEvent) {
      const menu = document.getElementById('view-dropdown-portal');
      if (
        ref.current && !ref.current.contains(e.target as Node) &&
        (!menu || !menu.contains(e.target as Node))
      ) {
        setOpen(false);
        setGcalMsg('');
      }
    }
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function toggle() {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setMenuPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
    }
    setOpen((v) => !v);
    setGcalMsg('');
  }

  function handleGCal() {
    if (gcalStatus?.connected) {
      api.googleDisconnect().then(() => { client.invalidateQueries({ queryKey: ['gcal-status'] }); });
      setOpen(false);
      return;
    }
    if (gcalStatus?.reason === 'credentials_missing') {
      setGcalMsg('Google Calendar credentials are not configured yet.');
      return;
    }
    window.location.href = '/api/google/auth';
  }

  const menu = open && menuPos && createPortal(
    <div
      id="view-dropdown-portal"
      className="view-dropdown-menu"
      style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }}
    >
      {(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => (
        <button
          key={v}
          className={`view-dropdown-item${viewMode === v ? ' active' : ''}`}
          onClick={() => { onChange(v); setOpen(false); }}
        >
          {VIEW_LABELS[v]}
        </button>
      ))}
      <div className="view-dropdown-divider" />
      <button
        className="view-dropdown-item"
        style={{ color: gcalStatus?.connected ? 'var(--color-done)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}
        onClick={handleGCal}
      >
        <GoogleCalIcon />
        {gcalStatus?.connected ? 'Manage Google Calendar' : 'Connect Google Calendar'}
      </button>
      {gcalMsg && (
        <div style={{ padding: '5px 14px 9px', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, maxWidth: 210 }}>
          {gcalMsg}
        </div>
      )}
    </div>,
    document.body
  );

  return (
    <div className="view-dropdown" ref={ref}>
      <button ref={btnRef} className="view-dropdown-btn" onClick={toggle} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <GoogleCalIcon />
        {VIEW_LABELS[viewMode]}
        <ChevronDown />
      </button>
      {menu}
    </div>
  );
}

// ─── GoogleCalButton ──────────────────────────────────────────────────────────

function GoogleCalButton() {
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const { data: status } = useQuery({
    queryKey: ['gcal-status'],
    queryFn: api.googleStatus,
    staleTime: 30_000,
  });

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    }
    if (menuOpen) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [menuOpen]);

  if (status?.connected) {
    return (
      <div style={{ position: 'relative' }} ref={ref}>
        <button className="gcal-btn connected" onClick={() => setMenuOpen((v) => !v)}>
          <GoogleCalIcon />
          Google Calendar · Open
          <ChevronDown />
        </button>
        {menuOpen && (
          <div className="view-dropdown-menu" style={{ left: 0, minWidth: 160 }}>
            <button className="view-dropdown-item" onClick={() => setMenuOpen(false)}>Manage calendars</button>
            <button className="view-dropdown-item" onClick={() => setMenuOpen(false)}>Refresh events</button>
            <div className="view-dropdown-divider" />
            <button className="view-dropdown-item" style={{ color: '#EF4444' }} onClick={() => {
              api.googleDisconnect().then(() => { client.invalidateQueries({ queryKey: ['gcal-status'] }); setMenuOpen(false); });
            }}>Disconnect</button>
          </div>
        )}
      </div>
    );
  }

  const credsMissing = status?.reason === 'credentials_missing';
  return (
    <button
      className="gcal-btn"
      disabled={credsMissing}
      title={credsMissing ? 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI in environment secrets to enable' : 'Connect Google Calendar'}
      onClick={() => !credsMissing && (window.location.href = '/api/google/auth')}
    >
      <GoogleCalIcon />
      {credsMissing ? 'Google Cal (no key)' : 'Google Calendar · Connect'}
    </button>
  );
}

// ─── CalTaskBlock ─────────────────────────────────────────────────────────────

function CalTaskBlock({
  task, leftPx, rightPx, onClick,
  ppm, calVisibleStartMin, nowMinOverride,
}: {
  task: DayFlowItem; leftPx: number; rightPx: number; onClick?: () => void;
  // Optional dynamic-scale props — used by CalendarTodayGrid; absent = week-view HOUR_HEIGHT path
  ppm?: number; calVisibleStartMin?: number; nowMinOverride?: number;
}) {
  // Single source of truth — null, undefined, any non-number is not an explicit duration
  const hasExplicitDuration = typeof task.estimateMinutes === 'number';

  // Geometry
  const top = (ppm !== undefined && calVisibleStartMin !== undefined)
    ? (task.startHour * 60 + task.startMin - calVisibleStartMin) * ppm
    : timeToTop(task.startHour, task.startMin);

  // Cast is safe: guarded by hasExplicitDuration (typeof === 'number')
  const explicitMin = task.estimateMinutes as number;

  const rawDurationPx = (ppm !== undefined)
    ? (hasExplicitDuration ? explicitMin * ppm : 0)
    : durationToHeight(hasExplicitDuration ? explicitMin : 0);
  const height = Math.max(rawDurationPx - 2, 16);

  // Active highlight — only when duration is explicitly saved; no range to check otherwise
  const nowMin = nowMinOverride ?? (() => { const n = pacificNow(); return n.getHours() * 60 + n.getMinutes(); })();
  const startMin = task.startHour * 60 + task.startMin;
  const isActive = hasExplicitDuration
    && nowMin >= startMin
    && nowMin < startMin + explicitMin;

  // Metadata — no fake end time when duration is missing
  const metaStr = hasExplicitDuration
    ? (() => {
        const endMin = startMin + explicitMin;
        return `${fmtCalTime(task.startHour, task.startMin)} – ${fmtCalTime(Math.floor(endMin / 60) % 24, endMin % 60)} · ${fmtEst(explicitMin)}`;
      })()
    : fmtCalTime(task.startHour, task.startMin);

  return (
    <div
      className="cal-task-block"
      style={{
        position: 'absolute',
        top: top + 1,
        height,
        left: leftPx,
        right: rightPx,
        background: priorityBg(task.priority),
        borderLeft: `3px solid ${priorityColor(task.priority)}`,
        boxShadow: isActive ? `0 2px 8px ${priorityBg(task.priority)}` : undefined,
        cursor: onClick ? 'pointer' : 'default',
      }}
      onClick={onClick}
    >
      <div className="cal-task-title">
        <span style={{ marginRight: 3, fontSize: '0.85em', lineHeight: 1, flexShrink: 0 }}>
          {task.iconEmoji ?? '📋'}
        </span>
        {task.title}
      </div>
      {height >= 28 && (
        <div className="cal-task-time">{metaStr}</div>
      )}
    </div>
  );
}

// ─── Shared time grid columns ─────────────────────────────────────────────────

function TimeGrid({ days, onTaskClick }: {
  days: { label: string; isToday: boolean; tasks: DayFlowItem[] }[];
  onTaskClick?: (task: DayFlowItem) => void;
}) {
  const now = new Date();
  const nowTop = timeToTop(now.getHours(), now.getMinutes());
  const gridHeight = CAL_HOURS.length * HOUR_HEIGHT;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      const scrollTarget = Math.max(0, nowTop - 100);
      scrollRef.current.scrollTop = scrollTarget;
    }
  }, [nowTop]);

  return (
    <div className="cal-scroll-zone" ref={scrollRef}>
      <div className="cal-scroll-inner" style={{ height: gridHeight }}>
        {/* Time axis */}
        <div className="cal-time-axis" style={{ height: gridHeight }}>
          {CAL_HOURS.map((h) => (
            <div key={h} className="cal-time-label" style={{ top: (h - CAL_START_HOUR) * HOUR_HEIGHT }}>
              {fmtHour(h)}
            </div>
          ))}
        </div>
        {/* Day columns */}
        {days.map((day, di) => (
          <div
            key={di}
            className={`cal-day-col${day.isToday ? ' today-day-col' : ''}`}
            style={{ height: gridHeight }}
          >
            {CAL_HOURS.map((h) => (
              <React.Fragment key={h}>
                <div className="cal-hour-line" style={{ top: (h - CAL_START_HOUR) * HOUR_HEIGHT }} />
                <div className="cal-half-line" style={{ top: (h - CAL_START_HOUR) * HOUR_HEIGHT + HOUR_HEIGHT / 2 }} />
              </React.Fragment>
            ))}
            {day.isToday && (
              <div className="cal-now-line" style={{ top: nowTop }}>
                <div className="cal-now-dot" />
              </div>
            )}
            {day.tasks.map((t) => (
              <CalTaskBlock key={t.id} task={t} leftPx={2} rightPx={2} onClick={onTaskClick ? () => onTaskClick(t) : undefined} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── CalendarTodayGrid ────────────────────────────────────────────────────────
// No-scroll, dynamic-scale calendar column for the Today view.
// One ResizeObserver-driven pxPerMinute applies to every element —
// grid lines, task blocks, now-line, and target boundary waves.

const LABEL_CAL_TOP_INSET    = 10; // px — prevents top hour label from clipping
const LABEL_CAL_BOTTOM_INSET = 10; // px — prevents bottom hour label from clipping

function CalendarTodayGrid({
  tasks, today, settings, onTaskClick, now,
}: {
  tasks: Task[];
  today: Date;
  settings: ReturnType<typeof useSettings>[0];
  onTaskClick?: (t: Task) => void;
  now: Date;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerH, setContainerH] = useState(400);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setContainerH(e.contentRect.height));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Map tasks — preserve null estimateMinutes, no ?? fallback that creates fake durations
  const dayItems: DayFlowItem[] = tasks
    .filter((t) => t.scheduledStart && t.status !== 'done' && isSamePacificDay(t.scheduledStart, today))
    .map((t) => {
      const { hour, minute } = pacificHourMinute(new Date(t.scheduledStart!));
      return {
        id: String(t.id),
        title: t.title,
        priority: t.priority,
        estimateMinutes: typeof t.estimateMinutes === 'number' ? t.estimateMinutes : null,
        startHour: hour,
        startMin: minute,
        iconEmoji: t.iconEmoji ?? '📋',
        iconBgColor: t.iconBgColor ?? '#FFE4C8',
        dbTask: t,
      };
    });

  // Fixed 24-hour scale: 0–1440 minutes — never adaptive
  const ppm = containerH / 1440; // single formula — every element uses this

  // Current time — canonical source matching top clock and Today's Flow
  const nowMin = getMinutesAfterMidnightInUserTimeZone(now);
  const nowTop = nowMin * ppm;     // no offset — calVisibleStartMin is 0
  const nowInRange = nowMin >= 0 && nowMin <= 1440;

  // Hours 0–23 = "12 AM" through "11 PM" — full 24-hour axis, no half-hour labels
  const visibleHours = Array.from({ length: 24 }, (_, i) => i);

  // Target boundary y-positions — direct minute * ppm, no offset subtraction
  const targetStartY = settings.workdayStartMinutes * ppm;
  const targetStopY  = settings.workdayEndMinutes   * ppm;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
      {/* Time axis — label text clamped so top/bottom never clip; grid lines at true rawY */}
      <div style={{ width: 52, flexShrink: 0, position: 'relative', overflow: 'hidden' }}>
        {visibleHours.map((h) => {
          const rawY = h * 60 * ppm; // calVisibleStartMin is 0
          const labelY = Math.max(LABEL_CAL_TOP_INSET, Math.min(containerH - LABEL_CAL_BOTTOM_INSET, rawY));
          return (
            <div key={h} style={{
              position: 'absolute', top: labelY,
              right: 4, fontSize: 10,
              color: '#9CA3AF', fontVariantNumeric: 'tabular-nums',
              lineHeight: 1, whiteSpace: 'nowrap',
              pointerEvents: 'none', transform: 'translateY(-50%)',
            }}>
              {fmtHour(h)}
            </div>
          );
        })}
      </div>

      {/* Day column — all positioned elements use ppm */}
      <div ref={containerRef} style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {/* Hour grid lines at true rawY — no half-hour lines */}
        {visibleHours.map((h) => (
          <div key={h} className="cal-hour-line" style={{ position: 'absolute', top: h * 60 * ppm, left: 0, right: 0 }} />
        ))}

        {/* Current-time line — same canonical now source as top clock */}
        {nowInRange && (
          <div className="cal-now-line" style={{ top: nowTop }}>
            <div className="cal-now-dot" />
          </div>
        )}

        {/* Target boundary waves — both start and stop, no text labels */}
        <TargetBoundaryLine y={targetStartY} />
        <TargetBoundaryLine y={targetStopY}  />

        {/* Task blocks — top and height both derived from ppm */}
        {dayItems.map((t) => (
          <CalTaskBlock
            key={t.id}
            task={t}
            leftPx={2}
            rightPx={2}
            ppm={ppm}
            calVisibleStartMin={0}
            nowMinOverride={nowMin}
            onClick={onTaskClick ? () => onTaskClick(t.dbTask) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

// ─── CalendarTodayView ────────────────────────────────────────────────────────

function CalendarTodayView({ today, tasks, onEditTask, now }: {
  today: Date; tasks: Task[]; onEditTask?: (t: Task) => void; now: Date;
}) {
  const [settings] = useSettings();
  return (
    <div className="cal-container" style={{ paddingRight: 16, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="cal-day-header-row" style={{ flexShrink: 0 }}>
        <div className="cal-time-axis-spacer" />
        <div className={`cal-day-header-cell today-col`} style={{ textAlign: 'left', paddingLeft: 8 }}>
          <span className="cal-day-header-day-num today-circle">{today.getDate()}</span>
          {' '}{today.toLocaleDateString('en-US', { weekday: 'short' })}
          {' · '}{today.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </div>
      </div>
      <CalendarTodayGrid tasks={tasks} today={today} settings={settings} onTaskClick={onEditTask} now={now} />
    </div>
  );
}

// ─── Calendar3DaysView ────────────────────────────────────────────────────────

function Calendar3DaysView({ today, tasks, onEditTask }: { today: Date; tasks: Task[]; onEditTask?: (t: Task) => void }) {
  const dayDates = [0, 1, 2].map((offset) => {
    const d = new Date(today);
    d.setDate(today.getDate() + offset);
    return d;
  });

  const days = dayDates.map((d) => ({
    label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    isToday: isSameDay(d, today),
    tasks: getTasksForDay(tasks, d),
  }));

  return (
    <div className="cal-container" style={{ paddingRight: 16 }}>
      <div className="cal-day-header-row">
        <div className="cal-time-axis-spacer" />
        {days.map((day, i) => (
          <div key={i} className={`cal-day-header-cell${day.isToday ? ' today-col' : ''}`}>
            <div>
              <span className={`cal-day-header-day-num${day.isToday ? ' today-circle' : ''}`}>
                {dayDates[i].getDate()}
              </span>
              {' '}{dayDates[i].toLocaleDateString('en-US', { weekday: 'short' })}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 400 }}>
              {dayDates[i].toLocaleDateString('en-US', { month: 'short' })}
            </div>
          </div>
        ))}
      </div>
      <TimeGrid days={days} onTaskClick={onEditTask ? (t) => onEditTask(t.dbTask) : undefined} />
    </div>
  );
}

// ─── CalendarWeekView ─────────────────────────────────────────────────────────

function CalendarWeekView({ today, tasks, onEditTask }: { today: Date; tasks: Task[]; onEditTask?: (t: Task) => void }) {
  const weekStart = getWeekStart(today);
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const dayDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const days = dayDates.map((d) => ({
    label: DOW[dayDates.indexOf(d)] + ' ' + d.getDate(),
    isToday: isSameDay(d, today),
    tasks: getTasksForDay(tasks, d),
  }));

  return (
    <div className="cal-container" style={{ paddingRight: 16 }}>
      <div className="cal-day-header-row">
        <div className="cal-time-axis-spacer" />
        {days.map((day, i) => (
          <div key={i} className={`cal-day-header-cell${day.isToday ? ' today-col' : ''}`}>
            <span className={`cal-day-header-day-num${day.isToday ? ' today-circle' : ''}`}>
              {dayDates[i].getDate()}
            </span>
            {' '}{DOW[i]}
          </div>
        ))}
      </div>
      <TimeGrid days={days} onTaskClick={onEditTask ? (t) => onEditTask(t.dbTask) : undefined} />
    </div>
  );
}

// ─── CalendarMonthView ────────────────────────────────────────────────────────

function CalendarMonthView({
  today, tasks, selectedDay, onSelectDay,
}: {
  today: Date;
  tasks: Task[];
  selectedDay: Date;
  onSelectDay: (d: Date) => void;
}) {
  const [monthOffset, setMonthOffset] = useState(0);
  const year = today.getFullYear();
  const month = today.getMonth() + monthOffset;
  const viewYear = year + Math.floor(month / 12);
  const viewMonth = ((month % 12) + 12) % 12;
  const cells = buildMonthCells(viewYear, viewMonth);
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="cal-container" style={{ paddingRight: 16 }}>
      {/* Month header with nav */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, flexShrink: 0 }}>
        <button
          style={{ background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', fontSize: 13, fontFamily: 'var(--font-primary)', color: 'var(--text-muted)' }}
          onClick={() => setMonthOffset((v) => v - 1)}
        >‹</button>
        <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>{monthLabel}</span>
        <button
          style={{ background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', fontSize: 13, fontFamily: 'var(--font-primary)', color: 'var(--text-muted)' }}
          onClick={() => setMonthOffset((v) => v + 1)}
        >›</button>
      </div>

      <div className="month-grid-wrap">
        <div className="month-dow-headers">
          {DOW.map((d) => <div key={d} className="month-dow-cell">{d}</div>)}
        </div>
        <div className="month-cells-grid">
          {cells.map(({ date, isCurrent }, idx) => {
            const isToday = isSameDay(date, today);
            const isSelected = isSameDay(date, selectedDay);
            const dayTasks = getMonthDayTasks(tasks, date);
            const shown = dayTasks.slice(0, 2);
            const extra = dayTasks.length - shown.length;
            return (
              <div
                key={idx}
                className={`month-cell${!isCurrent ? ' other-month' : ''}${isToday ? ' today-cell' : ''}${isSelected ? ' selected-cell' : ''}`}
                onClick={() => onSelectDay(date)}
              >
                <div className="month-cell-date">
                  {isToday
                    ? <span className="month-cell-date-circle">{date.getDate()}</span>
                    : date.getDate()
                  }
                </div>
                {shown.map((t, ti) => (
                  <div
                    key={t.id + ti}
                    className="month-event-chip"
                    style={{ background: priorityBg(t.priority) }}
                  >
                    {t.title}
                  </div>
                ))}
                {extra > 0 && <div className="month-event-more">+{extra} more</div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── CalendarRightRail ────────────────────────────────────────────────────────

function CalendarRightRail({
  tasks,
  selectedDay,
  today,
  onAddTask,
}: {
  tasks: Task[];
  selectedDay: Date;
  today: Date;
  onAddTask: () => void;
}) {
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const dayLabel2 = selectedDay.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const isToday = isSameDay(selectedDay, today);

  // Planned tasks — always shown, never filtered by search
  const dayTasks = tasks
    .filter((t) => {
      if (t.dueDate) {
        const d = new Date(normalizeDate(t.dueDate) + 'T00:00:00');
        return isSameDay(d, selectedDay);
      }
      if (t.scheduledStart) return isSameDay(new Date(t.scheduledStart), selectedDay);
      return false;
    })
    .map((t) => ({ id: String(t.id), title: t.title, priority: t.priority, est: typeof t.estimateMinutes === 'number' ? t.estimateMinutes : 0, iconEmoji: t.iconEmoji, iconBgColor: t.iconBgColor }));

  // Search results — separate section from ALL tasks, only when search is active
  const searchResults = searchOpen && search
    ? tasks.filter((t) => matchesSearch(t, search)).slice(0, 8)
    : [];

  return (
    <>
      {/* Day label */}
      <div style={{ fontSize: 13, fontWeight: 700, color: isToday ? '#10B981' : 'var(--text-main)', marginBottom: 8, flexShrink: 0 }}>
        {isToday ? '⬤ ' : ''}{dayLabel2}
      </div>

      {/* Add task */}
      <span className="add-task-btn" style={{ marginBottom: 8, display: 'inline-block', flexShrink: 0 }} onClick={onAddTask}>
        + Add task
      </span>

      {/* Planned task list — always visible, unaffected by search state */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden auto', display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 6 }}>
        {dayTasks.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 8px' }}>
            No tasks scheduled
          </div>
        )}
        {dayTasks.map((t) => (
          <div key={t.id} className="cal-rail-task">
            <TaskIconChip priority={t.priority} iconEmoji={t.iconEmoji} iconBgColor={t.iconBgColor} size={16} />
            <span style={{ fontSize: 12, fontWeight: 500, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
            {t.est > 0 && <span style={{ fontSize: 10, color: 'var(--text-secondary)', flexShrink: 0 }}>{fmtEst(t.est)}</span>}
          </div>
        ))}
      </div>

      {/* Search results — separate section, rendered above the search control */}
      {searchOpen && search && (
        <div style={{ flexShrink: 0, marginBottom: 4, maxHeight: 140, overflowY: 'auto' }}>
          {searchResults.length === 0 ? (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', padding: '2px 4px' }}>No matches</div>
          ) : (
            searchResults.map((t) => (
              <div key={t.id} className="cal-rail-task" style={{ opacity: 0.85 }}>
                <TaskIconChip priority={t.priority} iconEmoji={t.iconEmoji ?? undefined} iconBgColor={t.iconBgColor ?? undefined} size={14} />
                <span style={{ fontSize: 11, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Search — collapsed icon-row by default, expands on click (mirrors TodayRightRail) */}
      <div style={{ flexShrink: 0, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
        {!searchOpen ? (
          <button
            onClick={() => setSearchOpen(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 12, color: 'var(--text-muted)', padding: '2px 0', width: '100%',
            }}
          >
            <SearchIconSvg size={13} />
            Search
          </button>
        ) : (
          <div className="rail-search-wrap">
            <span className="rail-search-icon"><SearchIconSvg size={13} /></span>
            <input
              className="rail-search-input"
              autoFocus
              placeholder="Search tasks…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={() => setTimeout(() => { if (!search) { setSearchOpen(false); } }, 200)}
            />
          </div>
        )}
      </div>
    </>
  );
}

// ─── TodayRightRail ───────────────────────────────────────────────────────────

const DOPA_ITEMS = [
  { label: 'Visualize your sweet success', desc: 'Imagine the end of the day after your most important task is done. Notice the relief, pride, and freedom. Now work backward to the next tiny step.' },
  { label: 'Play one energizing song', desc: null },
  { label: 'Step outside for 3 minutes', desc: null },
  { label: 'Tiny celebration', desc: null },
  { label: 'Look at Future Unlock', desc: null },
];

function TodayRightRail({
  tasks,
  onEditTask,
  onOpenNew,
  selectedTask,
}: {
  tasks: Task[];
  onEditTask: (t: Task) => void;
  onOpenNew: () => void;
  selectedTask?: Task | null;
}) {
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [dopaOpen, setDopaOpen] = useState(false);
  const [dopaExpanded, setDopaExpanded] = useState<number | null>(null);

  const currentMostImportant = getCurrentMostImportantTask(tasks, selectedTask);
  const doneTasks = tasks.filter((t) => t.status === 'done');

  // ── First 3 Steps AI state ──────────────────────────────────────────────
  const [stepsLoading, setStepsLoading] = useState(false);
  const [stepsError, setStepsError] = useState(false);
  const [localSteps, setLocalSteps] = useState<string[] | null>(null);
  const [localStepsSource, setLocalStepsSource] = useState<string | null>(null);
  // Track which task title we last generated for — prevents re-triggering on cache refreshes
  const lastGeneratedFor = useRef<string | null>(null);
  // Prevent concurrent calls
  const isGenerating = useRef(false);

  // Build a day context summary string for the AI
  const dayContextStr = tasks
    .filter((t) => t.status !== 'done')
    .slice(0, 5)
    .map((t) => `${t.priority}: ${t.title}`)
    .join(', ');

  const task = currentMostImportant;
  const stepsFromTask = task?.firstSteps?.length === 3 && task.firstSteps.every((s) => s.trim()) ? task.firstSteps : null;
  // Stale if title changed since last generation
  const stepsAreStale = !!(task && task.firstStepsTaskSnapshot && task.firstStepsTaskSnapshot !== task.title);
  // Show local state first; fall back to persisted steps (if not stale)
  const displaySteps = localSteps ?? (stepsAreStale ? null : stepsFromTask);

  // Stable ref to current task for use inside async callbacks (avoids stale closure)
  const taskRef = useRef(task);
  taskRef.current = task;
  const dayContextRef = useRef(dayContextStr);
  dayContextRef.current = dayContextStr;

  const triggerGenerate = React.useCallback(async (force = false) => {
    const t = taskRef.current;
    if (!t) return;
    if (isGenerating.current) return;

    if (!t.id) {
      // Demo task — use local fallback immediately, no API call
      setLocalSteps(getFirstThreeTinySteps(t));
      setLocalStepsSource('fallback');
      lastGeneratedFor.current = t.title;
      return;
    }

    // Don't auto-regenerate if we already have steps for this exact task title
    if (!force && lastGeneratedFor.current === t.title) return;
    // Don't auto-overwrite manual steps
    if (!force && t.firstStepsSource === 'manual' && stepsFromTask) return;

    isGenerating.current = true;
    setStepsLoading(true);
    setStepsError(false);
    try {
      const result = await api.generateFirstSteps(t.id, dayContextRef.current);
      setLocalSteps(result.steps);
      setLocalStepsSource(result.source);
      lastGeneratedFor.current = t.title;
      // Note: intentionally NOT invalidating the query cache here to avoid
      // triggering a re-render that would restart generation.
    } catch {
      setStepsError(true);
      setLocalSteps(getFirstThreeTinySteps(t));
      setLocalStepsSource('fallback');
      lastGeneratedFor.current = t.title;
    } finally {
      setStepsLoading(false);
      isGenerating.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-generate only when the current task id/title changes
  useEffect(() => {
    if (!task) return;
    if (lastGeneratedFor.current === task.title) return;
    if (task.firstStepsSource === 'manual' && stepsFromTask) return;
    triggerGenerate(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, task?.title]);

  const allSearchItems = tasks.map((t) => ({ id: String(t.id), title: t.title, priority: t.priority, type: 'Task', dbTask: t }));

  const searchResults = search.length > 0
    ? allSearchItems.filter((item) => item.title.toLowerCase().includes(search.toLowerCase())).slice(0, 6)
    : [];

  return (
    <>
      {/* First 3 steps — AI cold-start assistant */}
      <div style={{ flexShrink: 0, marginBottom: 16 }}>
        {/* Header row: label + regenerate icon */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
          <div style={{ fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em' }}>
            First 3 steps
          </div>
          <button
            onClick={() => triggerGenerate(true)}
            disabled={stepsLoading || !task}
            title="Regenerate tiny steps"
            style={{
              background: 'none', border: 'none', cursor: stepsLoading || !task ? 'default' : 'pointer',
              padding: 0, display: 'flex', alignItems: 'center',
              opacity: stepsLoading ? 0.3 : 0.45,
              transition: 'opacity 0.15s',
            }}
            onMouseEnter={(e) => { if (!stepsLoading && task) (e.currentTarget as HTMLButtonElement).style.opacity = '0.8'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = stepsLoading ? '0.3' : '0.45'; }}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" stroke="#9CA3AF" strokeWidth="1.4" strokeLinecap="round"/>
              <circle cx="8" cy="8" r="2.5" stroke="#9CA3AF" strokeWidth="1.4"/>
            </svg>
          </button>
        </div>

        {/* Current task context */}
        <div style={{ fontSize: 12, fontStyle: 'italic', fontWeight: 400, color: '#6B7280', marginBottom: 6, lineHeight: 1.25 }}>
          {task?.title ?? 'Build homepage prototype'}
        </div>

        {/* Steps — loading / error / content */}
        {stepsLoading ? (
          <div style={{ fontSize: 11, color: '#9CA3AF', lineHeight: 1.4, fontStyle: 'italic' }}>
            Thinking through the tiniest start…
          </div>
        ) : displaySteps ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {displaySteps.map((step, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '14px 1fr', columnGap: 7, alignItems: 'baseline', margin: 0, lineHeight: 1.35 }}>
                <span style={{ color: '#9CA3AF', fontWeight: 400, fontSize: 11 }}>{i + 1}</span>
                <span style={{ fontSize: 12, fontWeight: 400, color: '#6B7280', lineHeight: 1.35 }}>{step}</span>
              </div>
            ))}
            {stepsError && (
              <div style={{ fontSize: 10, color: '#9CA3AF', marginTop: 3 }}>using offline steps</div>
            )}
          </div>
        ) : (
          <div style={{ fontSize: 11, color: '#9CA3AF', lineHeight: 1.4 }}>
            Nothing to start right now.
          </div>
        )}
      </div>

      {/* Future unlock */}
      <div style={{ flexShrink: 0, marginBottom: 16, borderLeft: '2px solid #F59E0B', paddingLeft: 8, paddingTop: 2, paddingBottom: 2 }}>
        <div style={{ fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em', marginBottom: 5 }}>
          Future unlock
        </div>
        <div style={{ lineHeight: 1.35 }}>
          {(() => {
            const dbTask = tasks.find((t) => t.momentumText && t.status !== 'done');
            if (dbTask) return (
              <>
                <div style={{ fontSize: 11, fontStyle: 'italic', color: '#9CA3AF', lineHeight: 1.3, marginBottom: 2 }}>{dbTask.title}</div>
                <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 2 }}>↓</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: '#8B4513', lineHeight: 1.35 }}>{dbTask.momentumText}</div>
                {dbTask.outcomeTitle && <div style={{ fontSize: 13, fontWeight: 500, color: '#8B4513', lineHeight: 1.35 }}>{dbTask.outcomeTitle}</div>}
              </>
            );
            return (
              <>
                <div style={{ fontSize: 11, fontStyle: 'italic', color: '#9CA3AF', lineHeight: 1.3, marginBottom: 2 }}>{currentMostImportant?.title ?? 'Build homepage prototype'}</div>
                <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 2 }}>↓</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: '#8B4513', lineHeight: 1.35 }}>Replit submission · possible interview</div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Dopamine — collapsed at rest, gift icon kept */}
      <div style={{ flexShrink: 0, marginBottom: 12 }}>
        <button
          onClick={() => setDopaOpen((v) => !v)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 7, fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em', fontFamily: 'var(--font-primary)', width: '100%' }}
        >
          <GiftIcon size={12} color="#9CA3AF" />
          Dopamine
          <ChevronDown />
        </button>
        {dopaOpen && (
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {DOPA_ITEMS.map((item, i) => (
              <div key={i}>
                <button
                  className="step-row"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left', padding: '5px 4px', fontFamily: 'var(--font-primary)', display: 'block' }}
                  onClick={() => setDopaExpanded(dopaExpanded === i ? null : i)}
                >
                  <span style={{ fontSize: 12, color: '#6B7280' }}>{item.label}</span>
                </button>
                {dopaExpanded === i && item.desc && (
                  <div style={{ fontSize: 12, color: '#6B7280', lineHeight: 1.6, padding: '3px 4px 6px', fontStyle: 'italic' }}>
                    {item.desc}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Search — collapsed at rest */}
      <div style={{ flexShrink: 0 }}>
        {!searchOpen ? (
          <button
            onClick={() => setSearchOpen(true)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 7, fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em', fontFamily: 'var(--font-primary)', width: '100%' }}
          >
            <SearchIconSvg size={12} color="#9CA3AF" />
            Search
          </button>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 10, fontWeight: 500, marginBottom: 6, color: '#9CA3AF', letterSpacing: '0.04em' }}>
              <SearchIconSvg size={12} color="#9CA3AF" />
              Search
            </div>
            <div className="rail-search-wrap focused">
              <span className="rail-search-icon"><SearchIconSvg size={12} /></span>
              <input
                className="rail-search-input"
                placeholder="Search tasks, steps, notes…"
                value={search}
                autoFocus
                onBlur={() => { setTimeout(() => { if (!search) setSearchOpen(false); }, 200); }}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {searchResults.length > 0 && (
              <div className="search-results">
                {searchResults.map((item) => (
                  <div
                    key={item.id}
                    className="search-result"
                    onClick={() => { if (item.dbTask) onEditTask(item.dbTask); setSearch(''); setSearchOpen(false); }}
                  >
                    <TaskIconChip priority={item.priority} iconEmoji={item.dbTask?.iconEmoji} iconBgColor={item.dbTask?.iconBgColor} size={14} />
                    <span className="search-result-title">{item.title}</span>
                    <span className="search-result-badge">{item.type}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Flex spacer pushes wins + shutdown to bottom */}
      <div style={{ flex: 1 }} />

      {/* Your wins + Daily Shutdown — bottom aligned */}
      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em', marginBottom: 6 }}>
            Your wins
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {doneTasks.length > 0
              ? doneTasks.slice(-3).map((t) => (
                <div key={t.id} style={{ fontSize: 12, fontWeight: 400, color: '#6B7280', lineHeight: 1.45 }}>• {t.title}</div>
              ))
              : ['Setup shell project', 'Configured styling', 'Placed layout'].map((w) => (
                <div key={w} style={{ fontSize: 12, fontWeight: 400, color: '#6B7280', lineHeight: 1.45 }}>• {w}</div>
              ))
            }
          </div>
        </div>

        <div className="rail-clickable" style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '6px 0', background: 'transparent', border: 'none' }}>
          <MoonIcon size={14} color="#9CA3AF" />
          <span style={{ fontSize: 10, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.04em' }}>Daily Shutdown</span>
        </div>
      </div>
    </>
  );
}


// ─── Shared Clock Header ──────────────────────────────────────────────────────

function ClockHeader({
  hideSubtitle, hideDivider, now, actualFlowEndMinutes,
}: {
  hideSubtitle?: boolean;
  hideDivider?: boolean;
  now: Date;
  actualFlowEndMinutes?: number;
}) {
  const tz = getUserTimeZone();
  const s = getSettings();

  const clockTime = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const { hour: nowHourInZone, minute: nowMinInZone } = getZonedParts(now);
  const nowTotalMin = nowHourInZone * 60 + nowMinInZone;

  const targetStartMin = s.workdayStartMinutes;
  const targetStopMin = s.workdayEndMinutes;
  const flowEndMin = actualFlowEndMinutes ?? targetStopMin;
  // actualFlowEndMin is the true end of the day — equals targetStopMin when not extended
  const actualFlowEndMin = Math.max(targetStopMin, flowEndMin);

  function fmtStatusMin(m: number): string {
    const h = Math.floor(m / 60) % 24;
    const min = m % 60;
    const h12 = h % 12 || 12;
    const ampm = h >= 12 ? 'PM' : 'AM';
    return min === 0 ? `${h12}:00 ${ampm}` : `${h12}:${String(min).padStart(2, '0')} ${ampm}`;
  }

  function fmtDur(diff: number): string {
    const dh = Math.floor(diff / 60);
    const dm = diff % 60;
    if (dh > 0 && dm > 0) return `${dh}h ${dm}m`;
    if (dh > 0) return `${dh}h`;
    return `${dm}m`;
  }

  let timeUntil: string;
  if (nowTotalMin < targetStartMin) {
    const diff = targetStartMin - nowTotalMin;
    timeUntil = `Starts in ${fmtDur(diff)} · ${fmtStatusMin(targetStartMin)}`;
  } else if (nowTotalMin < actualFlowEndMin) {
    const diff = actualFlowEndMin - nowTotalMin;
    if (actualFlowEndMin > targetStopMin) {
      // Extended day — countdown and shown time both point to actualFlowEndMin
      timeUntil = `${fmtDur(diff)} until extended stop · ${fmtStatusMin(actualFlowEndMin)}`;
    } else {
      // Normal day — countdown and shown time both point to targetStopMin
      timeUntil = `${fmtDur(diff)} until stop · ${fmtStatusMin(targetStopMin)}`;
    }
  } else {
    timeUntil = 'Today is done. Tomorrow can wait.';
  }

  return (
    <>
      <div style={{ fontSize: '42px', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.1, fontFamily: 'var(--font-primary)' }}>
        {clockTime}
      </div>
      {!hideSubtitle && (
        <div style={{ fontSize: '14px', fontWeight: 500, color: '#374151', marginTop: '5px', marginBottom: '22px', fontFamily: 'var(--font-primary)' }}>
          {timeUntil}
        </div>
      )}
      {!hideDivider && (
        <div style={{ width: '100%', height: '1px', background: 'var(--border-subtle)' }} />
      )}
    </>
  );
}

// ─── Focus Mode ───────────────────────────────────────────────────────────────

function FocusMode({ task, onBack }: { task: CurrentTask | null; onBack: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [isRunning, setIsRunning] = useState(false);
  const [actualSeconds, setActualSeconds] = useState(0);

  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(() => setActualSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isRunning]);

  const plannedMins = task?.estimateMinutes ?? 90;
  const plannedH = Math.floor(plannedMins / 60);
  const plannedM = plannedMins % 60;
  const plannedStr = `${plannedH}:${String(plannedM).padStart(2, '0')}`;

  const actualH = Math.floor(actualSeconds / 3600);
  const actualM = Math.floor((actualSeconds % 3600) / 60);
  const actualS = actualSeconds % 60;
  const actualStr = actualSeconds > 0
    ? actualH > 0
      ? `${actualH}:${String(actualM).padStart(2, '0')}:${String(actualS).padStart(2, '0')}`
      : `${actualM}:${String(actualS).padStart(2, '0')}`
    : '--:--';

  if (!task) {
    return (
      <div style={{
        position: 'fixed', inset: 0, background: '#FCF4E8',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'var(--font-primary)',
        zIndex: 100,
      }}>
        <div style={{ fontSize: 18, fontWeight: 500, color: '#5F5144', marginBottom: 10 }}>
          No focus task yet.
        </div>
        <div style={{ fontSize: 14, fontWeight: 400, color: '#8A7A68', marginBottom: 28 }}>
          Choose one thing from Home to begin.
        </div>
        <button
          onClick={onBack}
          style={{
            background: 'rgba(255,249,239,0.78)', border: '1px solid rgba(93,64,32,0.14)',
            borderRadius: 8, padding: '8px 18px', fontSize: 13, fontWeight: 500,
            color: '#171A22', cursor: 'pointer', fontFamily: 'var(--font-primary)',
          }}
        >
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: '#FCF4E8',
      fontFamily: 'var(--font-primary)',
      overflow: 'hidden',
      zIndex: 100,
      width: '100vw',
      height: '100vh',
    }}>
      {/* ── Clock — same column 2 position as Home (left:220px right:260px paddingTop:34px) ── */}
      <div style={{
        position: 'absolute', left: 220, right: 260, top: 0,
        paddingTop: 34,
        textAlign: 'center', pointerEvents: 'none', zIndex: 1,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        overflow: 'visible',
      }}>
        <ClockHeader hideSubtitle hideDivider now={now} />
      </div>
      {/* ── Full-width divider under clock ── */}
      <div style={{
        position: 'absolute', top: 116, left: 0, right: 0,
        width: '100vw', height: 1,
        background: 'rgba(93, 64, 32, 0.06)',
        pointerEvents: 'none', zIndex: 1,
      }} />

      {/* ── Top-left toolbar ── */}
      <div style={{ position: 'absolute', top: 18, left: 24, display: 'flex', alignItems: 'center', gap: 8, zIndex: 10 }}>
        {/* Back icon — 16px chevron, no background */}
        <button
          onClick={onBack}
          title="Back to Home"
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            padding: 2, display: 'flex', alignItems: 'center', color: '#8A7A68',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M10 3.5L5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>

        {/* Focus pill — with FocusNavIcon */}
        <div style={{
          height: 24, padding: '0 8px', borderRadius: 6,
          fontSize: 11, fontWeight: 600, gap: 5,
          background: 'rgba(255,249,239,0.72)', border: '1px solid rgba(93,64,32,0.12)',
          color: '#171A22', display: 'flex', alignItems: 'center',
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#5F5144" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
            <line x1="6" y1="1" x2="6" y2="4" /><line x1="10" y1="1" x2="10" y2="4" /><line x1="14" y1="1" x2="14" y2="4" />
          </svg>
          Focus
        </div>

        {/* Pomodoro pill — with timer/clock icon */}
        <div style={{
          height: 24, padding: '0 8px', borderRadius: 6,
          fontSize: 11, fontWeight: 500, gap: 5,
          background: 'transparent', border: '1px solid rgba(93,64,32,0.10)',
          color: '#8A7A68', display: 'flex', alignItems: 'center', cursor: 'pointer',
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8A7A68" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
          </svg>
          Pomodoro
        </div>
      </div>

      {/* ── Main task cluster ── */}
      <div style={{
        position: 'relative',
        width: 760,
        marginLeft: 'clamp(180px, 17vw, 260px)',
        marginTop: '22vh',
      }}>

        {/* Title row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Completion circle — 17px, 1.3px border */}
          <div style={{
            width: 17, height: 17, borderRadius: 999,
            border: '1.3px solid #8A7A68', flex: '0 0 17px', cursor: 'pointer',
          }} />

          {/* Task title — quieter */}
          <div style={{
            fontSize: 21, lineHeight: 1.18, fontWeight: 600,
            letterSpacing: '-0.01em', color: '#211E1A',
          }}>
            {task.title}
          </div>
        </div>

        {/* Timing area — flex row, flush to the right of title */}
        <div style={{
          position: 'absolute', top: 0, left: 470,
          display: 'flex', alignItems: 'flex-end', gap: 18,
          whiteSpace: 'nowrap',
        }}>
          {/* ACTUAL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A8B79', lineHeight: 1 }}>
              ACTUAL
            </div>
            <div style={{ fontSize: 18, lineHeight: 1, fontWeight: 500, color: '#5F5144', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {actualStr}
            </div>
          </div>

          {/* PLANNED */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A8B79', lineHeight: 1 }}>
              PLANNED
            </div>
            <div style={{ fontSize: 18, lineHeight: 1, fontWeight: 500, color: '#5F5144', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {plannedStr}
            </div>
          </div>

          {/* START / PAUSE button — no label above, only text inside button */}
          <button
            onClick={() => setIsRunning((v) => !v)}
            style={{
              height: 24, padding: '0 10px', borderRadius: 5, border: 'none',
              fontSize: 10, fontWeight: 700, letterSpacing: '0.03em',
              color: 'white',
              background: isRunning ? '#F59E0B' : '#2DBE8A',
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
              fontFamily: 'var(--font-primary)',
              alignSelf: 'flex-end',
            }}
          >
            {isRunning ? (
              <>
                <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                  <rect x="0.5" y="0.5" width="2.5" height="7" rx="0.5" fill="currentColor"/>
                  <rect x="5" y="0.5" width="2.5" height="7" rx="0.5" fill="currentColor"/>
                </svg>
                PAUSE
              </>
            ) : (
              <>
                <svg width="8" height="10" viewBox="0 0 8 10" fill="none">
                  <path d="M1 1L7 5L1 9V1Z" fill="currentColor"/>
                </svg>
                START
              </>
            )}
          </button>
        </div>

        {/* Add subtask row */}
        <div style={{ marginTop: 16, marginLeft: 29, display: 'flex', alignItems: 'center', gap: 9 }}>
          <div style={{
            width: 15, height: 15, borderRadius: 999,
            border: '1.2px solid #9A8B79',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, cursor: 'pointer', color: '#9A8B79',
          }}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
              <path d="M4 1V7M1 4h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
            </svg>
          </div>
          <span style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68', cursor: 'pointer' }}>
            Add subtask
          </span>
        </div>

        {/* Notes placeholder */}
        <div style={{ marginTop: 34, marginLeft: 29 }}>
          <span style={{ fontSize: 13, fontWeight: 400, color: '#B6A996' }}>
            Notes...
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── HomepageInner ────────────────────────────────────────────────────────────

function HomepageInner() {
  const client = useQueryClient();

  // ── Session bootstrap (single-flight, must succeed before tasks load) ──────
  const bootstrapQuery = useQuery({
    queryKey: ['session-bootstrap'],
    queryFn: ensureAnonymousSession,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 3,
  });

  // ── Profile (gated on bootstrap) ──────────────────────────────────────────
  const { data: profile = null } = useQuery<PublicProfile | null>({
    queryKey: ['profile'],
    queryFn: api.getProfile,
    enabled: bootstrapQuery.isSuccess,
  });

  const onProfileUpdate = useCallback(
    async (data: Partial<Pick<PublicProfile, 'firstName' | 'lastName' | 'preferredName' | 'displayNameSource'>>) => {
      const updated = await api.updateProfile(data);
      client.setQueryData<PublicProfile | null>(['profile'], updated);
    },
    [client],
  );

  const [settings, updateSettings] = useSettings();
  const todayKey = getTodayKeyInUserTimeZone();
  const [allSuggestions, updateSuggestions] = useSuggestions(todayKey);
  const [appView, setAppView] = useState<'home' | 'focus' | 'settings'>('home');
  const [viewMode, setViewMode] = useState<ViewMode>('today');
  const [highExpanded, setHighExpanded] = useState(true);
  const [mediumExpanded, setMediumExpanded] = useState(false);
  const [lowExpanded, setLowExpanded] = useState(false);
  const [brainDumpExpanded, setBrainDumpExpanded] = useState(false);
  const [doneExpanded, setDoneExpanded] = useState(false);
  const [drainHeight, setDrainHeight] = useState(() => {
    const s = getSettings();
    const now = new Date();
    const minsNow = getMinutesAfterMidnightInUserTimeZone(now);
    const start = s.workdayStartMinutes, end = s.workdayEndMinutes;
    if (minsNow <= start) return 100;
    if (minsNow >= end) return 0;
    return Math.round(((end - minsNow) / (end - start)) * 100);
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [selectedCalDay, setSelectedCalDay] = useState<Date>(today);

  const { data: tasks = [], isSuccess: tasksLoaded } = useQuery<Task[]>({
    queryKey: ['tasks'],
    queryFn: api.list,
    enabled: bootstrapQuery.isSuccess,
  });

  // ── Suggestion collection (replaces mutating rollover) ─────────────────────
  // Runs once per session when tasks load. For every unfinished prior-day task
  // that has a scheduledStart, creates a PENDING suggestion for today —
  // without touching the task's scheduledStart in the DB. The user decides
  // via Yes / No on each block in Today's Flow.
  const rolloverAttemptedRef = useRef(false);
  useEffect(() => {
    if (!tasksLoaded) return;
    if (rolloverAttemptedRef.current) return;
    rolloverAttemptedRef.current = true;

    const s = getSettings();
    if (!s.automatedDailyPlanningEnabled || !s.autoRolloverTasksEnabled) return;

    const currentTodayKey = getTodayKeyInUserTimeZone();
    const existing = getSuggestions(currentTodayKey);
    const existingTaskIds = new Set(existing.map((sg) => sg.taskId));

    const candidates = tasks.filter((t) => {
      if (t.status === 'done') return false;
      if (!t.scheduledStart) return false;
      if (existingTaskIds.has(t.id)) return false;
      // any task whose scheduledStart day is strictly before today
      return getDateKeyInUserTimeZone(t.scheduledStart) < currentTodayKey;
    });

    if (candidates.length === 0) return;

    const newSuggs: ScheduleSuggestion[] = candidates.map((t) => {
      const parts = getZonedParts(new Date(t.scheduledStart!));
      const localValue = `${currentTodayKey}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
      const suggestedStartIso = fromDatetimeLocalInUserTimeZone(localValue);
      return {
        taskId: t.id,
        suggestedStartIso,
        originalScheduledStartIso: t.scheduledStart ?? null,
        status: 'pending',
        source: 'rollover',
        createdAt: new Date().toISOString(),
      };
    });

    saveSuggestions(currentTodayKey, [...existing, ...newSuggs]);
  }, [tasksLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const createMutation = useMutation({
    mutationFn: api.create,
    onSuccess: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Record<string, unknown> }) => api.update(id, data),
    onSuccess: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
  const deleteMutation = useMutation({
    mutationFn: api.delete,
    onSuccess: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });

  function openNew() { setEditTask(null); setModalOpen(true); }
  function openEdit(t: Task) { setEditTask(t); setModalOpen(true); }
  function closeModal() { setModalOpen(false); setEditTask(null); }

  // ── Suggestion Yes / No handlers ────────────────────────────────────────────
  function handleAcceptSuggestion(sg: ScheduleSuggestion) {
    const updated = allSuggestions.map((s) =>
      s.taskId === sg.taskId ? { ...s, status: 'accepted' as const } : s,
    );
    updateSuggestions(updated);
    if (sg.suggestedStartIso) {
      updateMutation.mutate({ id: sg.taskId, data: { scheduledStart: sg.suggestedStartIso } });
    }
  }

  function handleDismissSuggestion(sg: ScheduleSuggestion) {
    const updated = allSuggestions.map((s) =>
      s.taskId === sg.taskId ? { ...s, status: 'dismissed' as const } : s,
    );
    updateSuggestions(updated);
  }

  // ── Drag & drop (left nav reorder / bucket moves / Today's Flow) ──────────
  function getBucketTasks(bucket: string): Task[] {
    return (bucket === 'done'
      ? tasks.filter((t) => t.status === 'done')
      : tasks.filter((t) => t.priority === bucket && t.status !== 'done')
    ).sort(sortByOrder);
  }

  function moveTaskToBucket(draggedId: number, bucket: string, beforeTaskId?: number) {
    const dragged = tasks.find((t) => t.id === draggedId);
    if (!dragged) return;
    const bucketTasks = getBucketTasks(bucket).filter((t) => t.id !== draggedId);

    let insertAt = bucketTasks.length;
    if (beforeTaskId !== undefined) {
      const idx = bucketTasks.findIndex((t) => t.id === beforeTaskId);
      if (idx !== -1) insertAt = idx;
    }
    bucketTasks.splice(insertAt, 0, dragged);

    bucketTasks.forEach((t, i) => {
      const newSortOrder = i * 10;
      const data: Record<string, unknown> = {};
      if (t.sortOrder !== newSortOrder) data.sortOrder = newSortOrder;
      if (t.id === draggedId) {
        if (bucket === 'done') {
          if (t.status !== 'done') data.status = 'done';
        } else {
          if (t.priority !== bucket) data.priority = bucket;
          if (t.status === 'done') data.status = 'inbox';
        }
      }
      if (Object.keys(data).length > 0) {
        updateMutation.mutate({ id: t.id, data });
      }
    });
  }

  function handleNavTaskDragStart(e: React.DragEvent, taskId: number) {
    e.dataTransfer.setData('application/x-task-id', String(taskId));
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleNavDrop(e: React.DragEvent, bucket: string, beforeTaskId?: number) {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = Number(e.dataTransfer.getData('application/x-task-id'));
    if (!draggedId) return;
    moveTaskToBucket(draggedId, bucket, beforeTaskId);
  }

  function scheduleTaskFromFlowDrop(e: React.DragEvent, geo: Pick<FlowGeometry, 'timelineStartMin' | 'pxPerMinute'>, containerTop: number) {
    e.preventDefault();
    const draggedId = Number(e.dataTransfer.getData('application/x-task-id'));
    if (!draggedId) return;
    const dragged = tasks.find((t) => t.id === draggedId);
    if (!dragged) return;
    const y = e.clientY - containerTop;
    const minutes = flowYToMinutes(y, geo);
    const todayKey = getTodayKeyInUserTimeZone();
    const [yy, mm, dd] = todayKey.split('-').map(Number);
    const hh = Math.floor(minutes / 60);
    const min = minutes % 60;
    const localValue = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const scheduledStartIso = fromDatetimeLocalInUserTimeZone(localValue);
    updateMutation.mutate({ id: draggedId, data: { scheduledStart: scheduledStartIso } });
  }

  // ── Derived ──────────────────────────────────────────────────────────────
  function sortByOrder(a: Task, b: Task): number {
    const ao = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return a.id - b.id;
  }

  const highTasks = tasks.filter((t) => t.priority === 'high' && t.status !== 'done').sort(sortByOrder);
  const counts = {
    high: highTasks.length,
    medium: tasks.filter((t) => t.priority === 'medium' && t.status !== 'done').length,
    low: tasks.filter((t) => t.priority === 'low' && t.status !== 'done').length,
    brain_dump: tasks.filter((t) => t.priority === 'brain_dump' && t.status !== 'done').length,
    done: tasks.filter((t) => t.status === 'done').length,
  };

  // Timezone-safe "tomorrow" and "day after" keys derived from today's parts
  const _todayParts = todayKey.split('-').map(Number);
  const tomorrow = getDateKeyInUserTimeZone(
    new Date(Date.UTC(_todayParts[0]!, _todayParts[1]! - 1, _todayParts[2]! + 1, 12, 0, 0)),
  );
  const dayAfter = getDateKeyInUserTimeZone(
    new Date(Date.UTC(_todayParts[0]!, _todayParts[1]! - 1, _todayParts[2]! + 2, 12, 0, 0)),
  );
  const tomorrowTasks = tasks.filter((t) => t.dueDate && normalizeDate(t.dueDate) === tomorrow);
  const dayAfterTasks = tasks.filter((t) => t.dueDate && normalizeDate(t.dueDate) === dayAfter);

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const minsNow = getMinutesAfterMidnightInUserTimeZone(now);
      const start = settings.workdayStartMinutes, end = settings.workdayEndMinutes;
      if (minsNow <= start) { setDrainHeight(100); return; }
      if (minsNow >= end) { setDrainHeight(0); return; }
      setDrainHeight(Math.round(((end - minsNow) / (end - start)) * 100));
    };
    const id = setInterval(update, 60000);
    return () => clearInterval(id);
  }, [settings.workdayStartMinutes, settings.workdayEndMinutes]);

  const isCalView = viewMode !== 'today';

  const currentMostImportant = getCurrentMostImportantTask(tasks, editTask);

  // ── Shared clock source — one Date for top clock + Today's Flow orange line ──
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // ── Today's Flow timeline height — measured directly from the track element ─
  const [flowTrackH, setFlowTrackH] = useState(200);
  const flowTrackRoRef = useRef<ResizeObserver | null>(null);
  const flowTrackRef = useCallback((el: HTMLDivElement | null) => {
    if (flowTrackRoRef.current) { flowTrackRoRef.current.disconnect(); flowTrackRoRef.current = null; }
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setFlowTrackH(e.contentRect.height));
    ro.observe(el);
    flowTrackRoRef.current = ro;
  }, []);

  // Bootstrap error gate — must come before any early returns that render content
  if (bootstrapQuery.isError) {
    return (
      <div style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'Inter, sans-serif',
        background: '#FAF7F2',
      }}>
        <div style={{ textAlign: 'center', maxWidth: 320 }}>
          <p style={{ color: '#6B7280', fontSize: 14, marginBottom: 16 }}>
            Could not connect. Please check your connection and try again.
          </p>
          <button
            onClick={() => bootstrapQuery.refetch()}
            style={{
              padding: '8px 20px',
              background: '#111827',
              color: '#FFF',
              border: 'none',
              borderRadius: 8,
              fontSize: 13,
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (appView === 'focus') {
    return <FocusMode task={currentMostImportant} onBack={() => setAppView('home')} />;
  }

  if (appView === 'settings') {
    return (
      <SettingsScreen
        onBack={() => setAppView('home')}
        profile={profile}
        onProfileUpdate={onProfileUpdate}
      />
    );
  }

  // Compute actualFlowEndMinutes for ClockHeader — uses same gating rule as Today's Flow.
  // Proposed items only count when both planning toggles are ON.
  const _todayKeyForClock = getTodayKeyInUserTimeZone();
  const _scheduledEndMins = tasks
    .filter((t) => t.scheduledStart && t.status !== 'done' && isSameUserDay(t.scheduledStart!, _todayKeyForClock))
    .map((t) => {
      const { hour, minute } = getZonedParts(new Date(t.scheduledStart!));
      return hour * 60 + minute + (t.estimateMinutes ?? 0);
    });
  const _proposedEndMins =
    settings.automatedDailyPlanningEnabled && settings.autoRolloverTasksEnabled
      ? allSuggestions
          .filter((sg) => sg.status === 'pending' && sg.suggestedStartIso)
          .flatMap((sg): number[] => {
            const t = tasks.find((task) => task.id === sg.taskId);
            if (!t) return [];
            const { hour, minute } = getZonedParts(new Date(sg.suggestedStartIso!));
            return [hour * 60 + minute + (t.estimateMinutes ?? 0)];
          })
      : [];
  const actualFlowEndMinutes = Math.max(
    settings.workdayEndMinutes,
    ..._scheduledEndMins,
    ..._proposedEndMins,
  );

  return (
    <div
      className="app-root"
      style={{
        height: '100vh', overflow: 'hidden',
        display: 'grid',
        gridTemplateColumns: '220px 1fr 260px',
        gridTemplateRows: `${CLOCK_HALF_PX}px 1fr`,
        color: 'var(--text-main)',
        fontFamily: 'var(--font-primary)',
        position: 'relative',
      }}
    >
      {/* ── DRAIN OVERLAY — amber warmth receding from bottom as day progresses ── */}
      <div style={{
        position: 'fixed', bottom: 0, left: 0, right: 0,
        height: `${drainHeight}%`,
        background: '#F5D99A',
        opacity: 0.10,
        pointerEvents: 'none',
        zIndex: 0,
      }} />

      {/* ── CLOCK — center col, spans both rows, sits at z:0 ── */}
      <div style={{
        gridColumn: '2', gridRow: '1 / 3',
        textAlign: 'center', paddingTop: '34px',
        pointerEvents: 'none', zIndex: 0,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        overflow: 'visible',
      }}>
        <ClockHeader now={now} actualFlowEndMinutes={actualFlowEndMinutes} />
      </div>

      {/* ── LEFT NAV — col 1, spans both rows, top content aligns with subtitle line ── */}
      <div style={{
        gridColumn: '1', gridRow: '1 / 3',
        display: 'flex', flexDirection: 'column',
        paddingLeft: '20px', paddingRight: '16px', paddingBottom: '16px',
        borderRight: '1px solid var(--border-subtle)',
        overflow: 'hidden', zIndex: 1, position: 'relative',
        paddingTop: '85px',
        background: 'var(--app-bg)',
      }}>
        {/* Primary nav */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 10 }}>
          {[
            { label: 'Home', active: !isCalView, icon: <HomeNavIcon /> },
            { label: 'Planning', active: false, icon: <PlanNavIcon /> },
            { label: 'Focus', active: false, icon: <FocusNavIcon /> },
          ].map(({ label, active, icon }) => (
            <div
              key={label}
              className={`nav-item${active ? ' active' : ''}`}
              style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 10px', fontSize: 13, fontWeight: active ? 600 : 400, color: active ? 'var(--text-main)' : 'var(--text-secondary)', lineHeight: '20px' }}
              onClick={() => {
                if (label === 'Home') { setAppView('home'); setViewMode('today'); }
                if (label === 'Focus') setAppView('focus');
              }}
            >
              {icon}{label}
            </div>
          ))}
        </div>

        <div style={{ height: 1, background: 'var(--border-subtle)', marginBottom: 8 }} />

        {/* Priority groups */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, overflow: 'hidden' }}>
          {/* High — expandable */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => handleNavDrop(e, 'high')}
          >
            <div
              className="nav-item"
              onClick={() => setHighExpanded((v) => !v)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 10px', fontSize: 12, fontWeight: 400, cursor: 'pointer', color: 'var(--text-muted)' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <PriorityRing priority="high" />
                High
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 18, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{counts.high}</span>
            </div>
            {highExpanded && highTasks.map((t) => (
              <div
                key={t.id}
                className="nav-item"
                draggable
                onDragStart={(e) => handleNavTaskDragStart(e, t.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleNavDrop(e, 'high', t.id)}
                onClick={() => openEdit(t)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 10px 2px 20px', fontSize: 11, cursor: 'grab' }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, color: 'var(--text-secondary)', fontWeight: 400 }}>{t.title}</span>
              </div>
            ))}
          </div>

          {([
            { p: 'medium' as const, label: 'Medium', expanded: mediumExpanded, toggle: () => setMediumExpanded(v => !v) },
            { p: 'low' as const, label: 'Low', expanded: lowExpanded, toggle: () => setLowExpanded(v => !v) },
            { p: 'brain_dump' as const, label: 'Brain Dump', expanded: brainDumpExpanded, toggle: () => setBrainDumpExpanded(v => !v) },
            { p: 'done' as const, label: 'Done', expanded: doneExpanded, toggle: () => setDoneExpanded(v => !v) },
          ]).map(({ p, label, expanded, toggle }) => {
            const groupTasks = getBucketTasks(p);
            return (
              <div
                key={p}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleNavDrop(e, p)}
              >
                <div
                  className="nav-item"
                  onClick={toggle}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 10px', fontSize: 12, fontWeight: 400, cursor: 'pointer', color: 'var(--text-secondary)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <PriorityRing priority={p} />
                    {label}
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 18, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{counts[p]}</span>
                </div>
                {expanded && groupTasks.map((t) => (
                  <div
                    key={t.id}
                    className="nav-item"
                    draggable
                    onDragStart={(e) => handleNavTaskDragStart(e, t.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleNavDrop(e, p, t.id)}
                    onClick={() => openEdit(t)}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 10px 2px 20px', fontSize: 11, cursor: 'grab' }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, color: 'var(--text-secondary)', fontWeight: 400 }}>{t.title}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>

        {/* Bottom: Bonnie / Invite */}
        {isCalView
          ? <div className="invite-btn" onClick={openNew}>
              <UserPlusIcon />
              Invite someone
            </div>
          : <div className="bonnie-btn" style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-secondary)', cursor: 'pointer' }} onClick={() => setAppView('settings')}>
              {profile ? (resolveDisplayName(profile) ?? 'Welcome back.') : 'Welcome back.'}
            </div>
        }
      </div>

      {/* ── CENTER — col 2, row 2, overlays clock lower half at z:1 ── */}
      <div style={{
        gridColumn: '2', gridRow: '2',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden', zIndex: 1, position: 'relative',
        paddingBottom: 16,
        background: 'var(--app-bg)',
      }}>
        {/* Date + View dropdown header — no frosted bar, just clean row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 16px 7px', flexShrink: 0 }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 400, letterSpacing: '0.01em' }}>
            Today · {todayLabel()}
          </span>
          <ViewDropdown viewMode={viewMode} onChange={setViewMode} />
        </div>

        {/* Today View */}
        {viewMode === 'today' && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 0, overflow: 'hidden', paddingLeft: 16, paddingRight: 16, paddingTop: 8 }}>

            {/* ── 1 Thing card ── */}
            {(() => {
              const taskForCard = currentMostImportant ? tasks.find(t => t.id === currentMostImportant.id) : null;
              const cardEmoji = taskForCard?.iconEmoji ?? '📋';
              const cardBg = taskForCard?.iconBgColor ?? '#FFE4C8';
              return (
                <div
                  style={{
                    flexShrink: 0,
                    border: '1px solid rgba(0,0,0,0.08)',
                    borderRadius: 10,
                    padding: 16,
                    background: 'rgba(255,255,255,0.9)',
                    cursor: taskForCard ? 'pointer' : 'default',
                  }}
                  onClick={() => { if (taskForCard) openEdit(taskForCard); }}
                >
                  {/* Header row: trophy + 1 THING */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
                    <TrophyIcon size={14} color="#C8870A" />
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#9CA3AF', letterSpacing: '0.05em' }}>1 THING</span>
                  </div>
                  {/* Task name */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <TaskIcon emoji={cardEmoji} bgColor={cardBg} size={24} showBackground />
                    <span style={{ fontSize: 20, fontWeight: 700, color: '#111827', lineHeight: 1.25, letterSpacing: '-0.01em' }}>
                      {currentMostImportant?.title ?? 'Build homepage prototype'}
                    </span>
                  </div>
                  {/* Progress bar */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <div style={{ flex: 1, height: 8, background: 'rgba(93,64,32,0.10)', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: '69%', height: '100%', background: '#2DBE8A', borderRadius: 4 }} />
                    </div>
                    <span style={{ fontSize: 11, color: '#6B7280', flexShrink: 0 }}>69%</span>
                  </div>
                  {/* Start Focus button */}
                  <button
                    onClick={(e) => { e.stopPropagation(); setAppView('focus'); }}
                    style={{
                      background: 'var(--color-done)', color: 'white', border: 'none', borderRadius: 8,
                      padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                      fontFamily: 'var(--font-primary)', display: 'inline-flex', alignItems: 'center', gap: 6,
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '0.85'; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '1'; }}
                  >
                    ▶ Start focus
                  </button>
                </div>
              );
            })()}

            {/* Today's flow — shared geometry-engine timeline */}
            {(() => {
              const todayKey = getTodayKeyInUserTimeZone();
              const nowMin = getMinutesAfterMidnightInUserTimeZone(now);

              // Accepted tasks already have scheduledStart == today; normal blocks
              const scheduledItems: DayFlowItem[] = tasks
                .filter((t) => t.scheduledStart && t.status !== 'done')
                .filter((t) => isSameUserDay(t.scheduledStart!, todayKey))
                .map((t) => {
                  const { hour, minute } = getZonedParts(new Date(t.scheduledStart!));
                  return {
                    id: String(t.id),
                    title: t.title,
                    priority: t.priority,
                    estimateMinutes: t.estimateMinutes ?? null,
                    startHour: hour,
                    startMin: minute,
                    iconEmoji: t.iconEmoji ?? '📋',
                    iconBgColor: t.iconBgColor ?? '#FFE4C8',
                    dbTask: t,
                  };
                });

              // Pending rollover suggestions — only rendered when both planning toggles are ON
              const pendingItems: DayFlowItem[] = (settings.automatedDailyPlanningEnabled && settings.autoRolloverTasksEnabled)
                ? allSuggestions
                    .filter((sg) => sg.status === 'pending' && sg.suggestedStartIso)
                    .flatMap((sg) => {
                      const task = tasks.find((t) => t.id === sg.taskId);
                      if (!task) return [];
                      const { hour, minute } = getZonedParts(new Date(sg.suggestedStartIso!));
                      const item: DayFlowItem = {
                        id: `suggestion-${sg.taskId}`,
                        title: task.title,
                        priority: task.priority,
                        estimateMinutes: task.estimateMinutes ?? null,
                        startHour: hour,
                        startMin: minute,
                        iconEmoji: task.iconEmoji ?? '📋',
                        iconBgColor: task.iconBgColor ?? '#FFE4C8',
                        dbTask: task,
                        isPendingSuggestion: true,
                      };
                      return [item];
                    })
                : [];

              const rawItems: DayFlowItem[] = [...scheduledItems, ...pendingItems];

              const SPINE_X = 62;
              const MARKER_D = 28;
              const MARKER_LEFT = SPINE_X - MARKER_D / 2;   // 48
              const TITLE_LEFT = SPINE_X + MARKER_D / 2 + 8; // 84
              const LABEL_W = 50; // explicit — wide enough for "10:00 AM" at 10px; spine at 62 leaves 12px gap

              if (rawItems.length === 0) {
                return (
                  <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', marginTop: 16 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6, color: '#111827', flexShrink: 0 }}>Today's flow</div>
                    <div style={{ flex: 1, minHeight: 0 }} />
                    <div style={{ fontSize: 12, color: '#9CA3AF', padding: '4px 0', flexShrink: 0 }}>No tasks scheduled</div>
                    <div style={{ marginTop: 8, flexShrink: 0 }}>
                      <span className="add-task-btn" onClick={openNew}>+ Add task</span>
                    </div>
                  </div>
                );
              }

              // Use flowTrackH — measured directly on the .flow-timeline element
              const timelineH = Math.max(flowTrackH, 60);
              const geo = computeFlowGeometry(rawItems, nowMin, timelineH, settings.workdayStartMinutes, settings.workdayEndMinutes);

              const boundaryStartLabel = fmtTimeStr(
                Math.floor(geo.timelineStartMin / 60),
                geo.timelineStartMin % 60,
              );
              const boundaryEndLabel = fmtTimeStr(
                Math.floor(geo.timelineEndMin / 60),
                geo.timelineEndMin % 60,
              );
              const nowInRange = nowMin >= geo.timelineStartMin && nowMin <= geo.timelineEndMin;
              const nowLabel = fmtTimeStr(
                Math.floor(nowMin / 60),
                nowMin % 60,
              );

              return (
                <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', marginTop: 16 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: '#111827', flexShrink: 0 }}>Today's flow</div>
                  {/* Dedicated timeline track — this element's height is the scale source */}
                  <div
                    ref={flowTrackRef}
                    className="flow-timeline"
                    style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => scheduleTaskFromFlowDrop(e, geo, e.currentTarget.getBoundingClientRect().top)}
                  >
                    {/* Warm beige spine — spans full track height, top-to-bottom */}
                    <div style={{
                      position: 'absolute', left: SPINE_X - 1, top: 0, bottom: 0,
                      width: 2, background: '#E8DDD0', borderRadius: 1, zIndex: 0, pointerEvents: 'none',
                    }} />

                    {/* visibleStart boundary label — always shown at top */}
                    <div style={{
                      position: 'absolute', top: 2,
                      left: 0, width: LABEL_W,
                      textAlign: 'right', fontSize: 10,
                      color: '#C4B8AC', fontVariantNumeric: 'tabular-nums',
                      lineHeight: 1, whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 1,
                    }}>{boundaryStartLabel}</div>

                    {/* visibleEnd boundary label — always shown at bottom */}
                    <div style={{
                      position: 'absolute', bottom: 2,
                      left: 0, width: LABEL_W,
                      textAlign: 'right', fontSize: 10,
                      color: '#C4B8AC', fontVariantNumeric: 'tabular-nums',
                      lineHeight: 1, whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 1,
                    }}>{boundaryEndLabel}</div>

                    {/* Current-time indicator — same pxPerMinute scale as task markers */}
                    <div className="flow-now-line" style={{ top: geo.nowTop }}>
                      <div className="flow-now-dot" style={{ left: MARKER_LEFT - 6 }} />
                      {nowInRange && (
                        <div style={{
                          position: 'absolute',
                          top: -7, left: 0, width: LABEL_W,
                          textAlign: 'right', fontSize: 10,
                          color: '#F59E0B', fontVariantNumeric: 'tabular-nums',
                          lineHeight: 1, whiteSpace: 'nowrap', fontWeight: 500, pointerEvents: 'none',
                        }}>{nowLabel}</div>
                      )}
                    </div>

                    {/* Target workday-stop wave only — no start wave, no text label */}
                    {(() => {
                      const targetStopY = (settings.workdayEndMinutes - geo.timelineStartMin) * geo.pxPerMinute;
                      if (targetStopY < 8 || targetStopY > timelineH - 8) return null;
                      return <TargetBoundaryLine y={targetStopY} />;
                    })()}

                    {/* ── Time label layer ───────────────────────────────────────────────────
                         Rule: one label per unique start-minute. Items at the exact same
                         minute share one label. Items at distinct-but-close times cluster into
                         a combined "5:28 PM / 5:30 PM" label. Task marker y-positions never
                         change — only label rendering is affected. */}
                    {(() => {
                      const MIN_GAP = 12; // px — labels within this distance cluster
                      // Which start-minutes have an active (in-progress) confirmed task?
                      const activeStartMins = new Set<number>();
                      for (const item of geo.items) {
                        const sm = item.startHour * 60 + item.startMin;
                        if (!item.isPendingSuggestion && item.estimateMinutes !== null
                          && nowMin >= sm && nowMin < sm + item.estimateMinutes) {
                          activeStartMins.add(sm);
                        }
                      }
                      // One entry per unique startMin — midY of the first item at that minute
                      const labelMap = new Map<number, number>(); // startMin → midY
                      for (const item of geo.items) {
                        const sm = item.startHour * 60 + item.startMin;
                        if (!labelMap.has(sm)) labelMap.set(sm, item.top + item.height / 2);
                      }
                      // Sort by y ascending
                      const sorted = [...labelMap.entries()].sort((a, b) => a[1] - b[1]);
                      // Cluster consecutive entries whose y values are within MIN_GAP of each other
                      const clusters: { startMins: number[]; ys: number[] }[] = [];
                      for (const [sm, y] of sorted) {
                        const last = clusters[clusters.length - 1];
                        const lastY = last ? last.ys[last.ys.length - 1] : -Infinity;
                        if (last && y - lastY < MIN_GAP) {
                          last.startMins.push(sm);
                          last.ys.push(y);
                        } else {
                          clusters.push({ startMins: [sm], ys: [y] });
                        }
                      }
                      return clusters.map((cl, ci) => {
                        const clY = cl.ys.reduce((s, v) => s + v, 0) / cl.ys.length;
                        const isActiveCl = cl.startMins.some((m) => activeStartMins.has(m));
                        // Each time string is its own nowrap line — prevents "5:28 PM / 5:30 PM"
                        // from overflowing LABEL_W. Each individual time fits in 50px at 10px font.
                        const timeLines = cl.startMins.map((m) => fmtTimeStr(Math.floor(m / 60), m % 60));
                        const stackH = timeLines.length * 11; // 10px text + 1px leading per line
                        return (
                          <div key={`lbl-${ci}`} style={{
                            position: 'absolute',
                            top: clY - stackH / 2,
                            left: 0, width: LABEL_W,
                            textAlign: 'right',
                            color: isActiveCl ? '#F59E0B' : '#9CA3AF',
                            fontVariantNumeric: 'tabular-nums',
                            pointerEvents: 'none', zIndex: 1,
                          }}>
                            {timeLines.map((t, i) => (
                              <div key={i} style={{ fontSize: 10, lineHeight: '11px', whiteSpace: 'nowrap' }}>{t}</div>
                            ))}
                          </div>
                        );
                      });
                    })()}

                    {geo.items.map((item) => {
                      const taskStartMin = item.startHour * 60 + item.startMin;
                      const isPill = item.estimateMinutes !== null && item.estimateMinutes >= 60;
                      const isActive = !item.isPendingSuggestion
                        && item.estimateMinutes !== null
                        && nowMin >= taskStartMin
                        && nowMin < taskStartMin + item.estimateMinutes;
                      // Only show duration text when the user explicitly saved one
                      const durStr = item.estimateMinutes !== null
                        ? (item.estimateMinutes >= 60
                          ? `${Math.floor(item.estimateMinutes / 60)}h${item.estimateMinutes % 60 > 0 ? ` ${item.estimateMinutes % 60}m` : ''}`
                          : `${item.estimateMinutes}m`)
                        : null;
                      const stripeColor = priorityHex(item.priority);
                      const midY = item.top + item.height / 2;

                      // Find the matching suggestion object for pending items
                      const sugg = item.isPendingSuggestion
                        ? allSuggestions.find((sg) => sg.taskId === item.dbTask.id && sg.status === 'pending')
                        : undefined;

                      if (item.isPendingSuggestion && sugg) {
                        // ── Proposed suggestion row ──────────────────────────
                        return (
                          <React.Fragment key={item.id}>
                            {/* Marker — centered on SPINE_X, circle or pill, dimmed */}
                            <div style={{
                              position: 'absolute',
                              top: item.top,
                              left: MARKER_LEFT,
                              width: MARKER_D,
                              height: item.height,
                              borderRadius: isPill ? 14 : '50%',
                              background: item.iconBgColor ?? '#FFE4C8',
                              overflow: 'hidden',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              zIndex: 1,
                              opacity: 0.55,
                              flexShrink: 0,
                            }}>
                              {/* Priority stripe — inset left edge, no outside border */}
                              <div style={{
                                position: 'absolute', left: 0, top: 0, bottom: 0, width: 3,
                                background: stripeColor, pointerEvents: 'none',
                              }} />
                              <span style={{ fontSize: 13, lineHeight: 1, userSelect: 'none' }}>
                                {item.iconEmoji}
                              </span>
                            </div>

                            {/* Single flex row: title · duration · Proposed [Add] [No] */}
                            <div style={{
                              position: 'absolute',
                              top: midY - 9,
                              left: TITLE_LEFT,
                              right: 8,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              overflow: 'hidden',
                            }}>
                              <span style={{
                                fontSize: 12, fontWeight: 400, color: '#8A7A68',
                                flex: 1,
                                minWidth: 0,
                                overflow: 'hidden', textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap', lineHeight: '18px',
                              }}>{item.title}</span>
                              {durStr && (
                                <span style={{
                                  fontSize: 11, color: '#B0A898',
                                  whiteSpace: 'nowrap', lineHeight: '18px', flexShrink: 0,
                                }}>{durStr}</span>
                              )}
                              <span style={{ fontSize: 11, color: '#B0A898', fontWeight: 400, flexShrink: 0 }}>Proposed</span>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleAcceptSuggestion(sugg); }}
                                style={{
                                  fontSize: 11, fontWeight: 500,
                                  padding: '2px 8px',
                                  borderRadius: 5,
                                  border: '1px solid #D1C9BE',
                                  background: 'transparent',
                                  color: '#374151',
                                  cursor: 'pointer',
                                  fontFamily: 'inherit',
                                  flexShrink: 0,
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = '#F0EBE3'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                              >Add</button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDismissSuggestion(sugg); }}
                                style={{
                                  fontSize: 11, fontWeight: 400,
                                  padding: '2px 6px',
                                  borderRadius: 5,
                                  border: 'none',
                                  background: 'transparent',
                                  color: '#9CA3AF',
                                  cursor: 'pointer',
                                  fontFamily: 'inherit',
                                  flexShrink: 0,
                                }}
                              >No</button>
                            </div>
                          </React.Fragment>
                        );
                      }

                      return (
                        <React.Fragment key={item.id}>
                          {/* Marker — centered on SPINE_X, circle/squircle or vertical pill */}
                          <div
                            className={isActive ? 'flow-marker flow-marker-active' : 'flow-marker'}
                            draggable={!!item.dbTask}
                            onDragStart={(e) => {
                              if (!item.dbTask) return;
                              e.dataTransfer.setData('application/x-task-id', String(item.dbTask.id));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            style={{
                              position: 'absolute',
                              top: item.top,
                              left: MARKER_LEFT,
                              width: MARKER_D,
                              height: item.height,
                              borderRadius: isPill ? 14 : '50%',
                              background: item.iconBgColor ?? '#FFE4C8',
                              overflow: 'hidden',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              zIndex: 1,
                              cursor: item.dbTask ? 'grab' : 'default',
                              flexShrink: 0,
                              boxShadow: isActive
                                ? `0 0 0 2.5px ${hexToRgba(stripeColor, 0.45)}, 0 0 10px 2px ${hexToRgba(stripeColor, 0.3)}`
                                : 'none',
                            }}
                            onClick={() => { if (item.dbTask) openEdit(item.dbTask); }}
                          >
                            {/* Priority stripe — inset left edge inside marker, no outside border */}
                            <div style={{
                              position: 'absolute', left: 0, top: 0, bottom: 0, width: 3,
                              background: stripeColor, pointerEvents: 'none',
                            }} />
                            <span style={{ fontSize: 13, lineHeight: 1, userSelect: 'none' }}>
                              {item.iconEmoji}
                            </span>
                          </div>

                          {/* Title + optional duration — right of spine, single line */}
                          <div
                            style={{
                              position: 'absolute',
                              top: midY - 9,
                              left: TITLE_LEFT,
                              right: 8,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 5,
                              cursor: item.dbTask ? 'pointer' : 'default',
                              overflow: 'hidden',
                            }}
                            onClick={() => { if (item.dbTask) openEdit(item.dbTask); }}
                          >
                            <span style={{
                              fontSize: 12,
                              fontWeight: isActive ? 600 : 500,
                              color: isActive ? '#374151' : '#4B4540',
                              flex: 1,
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              lineHeight: '18px',
                            }}>{item.title}</span>
                            {durStr && (
                              <span style={{
                                fontSize: 11,
                                color: isActive ? '#9CA3AF' : '#B0A898',
                                whiteSpace: 'nowrap',
                                lineHeight: '18px',
                                flexShrink: 0,
                              }}>{durStr}</span>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* + Add task — below timeline, separate from spine */}
                  <div style={{ marginTop: 8, flexShrink: 0 }}>
                    <span className="add-task-btn" onClick={openNew}>+ Add task</span>
                  </div>
                </div>
              );
            })()}

            {/* Divider */}
            <div style={{ height: 1, background: 'var(--border-subtle)', flexShrink: 0 }} />

            {/* Next 2 days */}
            <div style={{ flexShrink: 0, paddingBottom: 2, marginTop: 2 }}>
              <div style={{ fontSize: 11, fontWeight: 500, marginBottom: 6, color: 'var(--text-secondary)', letterSpacing: '0.03em' }}>Next 2 days</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {(() => {
                  const NEXT_LABELS = ['Tomorrow', 'Day After'];
                  return [1, 2].map((dayOffset) => {
                    const d = new Date(pacificNow());
                    d.setDate(d.getDate() + dayOffset);
                    const dayTasks = getTasksForDay(tasks, d).filter((t) => t.dbTask.status !== 'done');
                    const titles = dayTasks.slice(0, 2).map((t) => t.title);
                    const extra = Math.max(dayTasks.length - 2, 0);
                    return (
                      <div key={dayOffset} className="next2days-card" style={{ padding: '7px 10px', background: 'rgba(255,248,237,0.28)', border: '1px solid rgba(93,64,32,0.07)' }}>
                        <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 2 }}>
                          {NEXT_LABELS[dayOffset - 1]} · {dayLabel(dayOffset)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {titles.length > 0 ? `${titles.join(' · ')}${extra > 0 ? ` · +${extra} more` : ''}` : 'No tasks scheduled'}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Calendar views */}
        {viewMode === 'cal-today' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <CalendarTodayView today={today} tasks={tasks} onEditTask={openEdit} now={now} />
          </div>
        )}
        {viewMode === 'cal-3days' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <Calendar3DaysView today={today} tasks={tasks} onEditTask={openEdit} />
          </div>
        )}
        {viewMode === 'cal-week' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <CalendarWeekView today={today} tasks={tasks} onEditTask={openEdit} />
          </div>
        )}
        {viewMode === 'cal-month' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <CalendarMonthView
              today={today}
              tasks={tasks}
              selectedDay={selectedCalDay}
              onSelectDay={setSelectedCalDay}
            />
          </div>
        )}
      </div>

      {/* ── RIGHT RAIL — col 3, spans both rows, top content aligns with subtitle line ── */}
      <div style={{
        gridColumn: '3', gridRow: '1 / 3',
        display: 'flex', flexDirection: 'column',
        paddingLeft: '16px', paddingRight: '20px', paddingBottom: '16px',
        borderLeft: '1px solid rgba(236,196,94,0.28)',
        overflow: 'hidden', zIndex: 1, position: 'relative',
        paddingTop: '85px',
        background: 'var(--app-bg)',
      }}>
        {viewMode === 'today' && (
          <TodayRightRail tasks={tasks} onEditTask={openEdit} onOpenNew={openNew} selectedTask={editTask} />
        )}
        {viewMode !== 'today' && (
          <CalendarRightRail tasks={tasks} selectedDay={selectedCalDay} today={today} onAddTask={openNew} />
        )}
      </div>

      {/* ── Modal ── */}
      {modalOpen && (
        <AddEditModal
          editTask={editTask}
          tasks={tasks}
          onClose={closeModal}
          onSave={(data) => createMutation.mutateAsync(data)}
          onUpdate={(id, data) => updateMutation.mutateAsync({ id, data })}
          onDelete={(id) => deleteMutation.mutate(id)}
          onEditTask={(t) => setEditTask(t)}
        />
      )}
    </div>
  );
}

// ─── Homepage ─────────────────────────────────────────────────────────────────

export function Homepage() {
  return (
    <QueryClientProvider client={qc}>
      <HomepageInner />
    </QueryClientProvider>
  );
}
