import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import './_group.css';

// ─── Types ────────────────────────────────────────────────────────────────────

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
  createdAt: string;
  updatedAt: string;
};

type Priority = 'high' | 'medium' | 'low';

type DemoTask = {
  id: string;
  title: string;
  priority: Priority;
  estimateMinutes: number;
  startHour: number;
  startMin: number;
  chapter: 'morning' | 'afternoon' | 'evening';
  outcome?: string;
};

type ViewMode = 'today' | 'cal-today' | 'cal-3days' | 'cal-week' | 'cal-month';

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
};

// ─── Constants ────────────────────────────────────────────────────────────────

const CLOCK_HALF_PX = 128;
const HOUR_HEIGHT = 44;
const CAL_START_HOUR = 7;
const CAL_END_HOUR = 22;
const CAL_HOURS = Array.from(
  { length: CAL_END_HOUR - CAL_START_HOUR },
  (_, i) => CAL_START_HOUR + i
);

// ─── Demo Data ────────────────────────────────────────────────────────────────

const DEMO_FLOW: DemoTask[] = [
  { id: 'd1', title: 'Warm start', priority: 'low', estimateMinutes: 30, startHour: 9, startMin: 0, chapter: 'morning' },
  { id: 'd2', title: 'Light admin', priority: 'medium', estimateMinutes: 30, startHour: 10, startMin: 0, chapter: 'morning' },
  { id: 'd3', title: 'Build homepage prototype', priority: 'high', estimateMinutes: 90, startHour: 14, startMin: 30, chapter: 'afternoon' },
  { id: 'd4', title: 'Break', priority: 'low', estimateMinutes: 15, startHour: 16, startMin: 0, chapter: 'afternoon' },
  { id: 'd5', title: 'Submit application', priority: 'high', estimateMinutes: 45, startHour: 16, startMin: 15, chapter: 'afternoon' },
  { id: 'd6', title: 'Shutdown + tomorrow setup', priority: 'medium', estimateMinutes: 15, startHour: 19, startMin: 30, chapter: 'evening' },
];

const ACTIVE_DEMO_ID = 'd3';
const FIRST_STEPS = ['Open Replit project', 'Open Home file', "Find Today's Flow"];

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
  googleStatus: (): Promise<{ connected: boolean; reason?: string }> =>
    fetch('/api/google/status')
      .then((r) => r.json())
      .catch(() => ({ connected: false, reason: 'error' })),
  googleDisconnect: () =>
    fetch('/api/google/disconnect', { method: 'POST' }).then((r) => r.json()),
};

// ─── Utilities ────────────────────────────────────────────────────────────────

function fmtEst(min: number | null | undefined): string {
  if (!min) return '';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), r = min % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

function todayLabel(): string {
  return new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function dayLabel(offset: number): string {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function todayISO(): string {
  return new Date().toISOString().split('T')[0];
}

function normalizeDate(s: string): string {
  return s.includes('T') ? s.split('T')[0] : s;
}

function fmtTime(dt: string): string {
  const d = new Date(dt);
  const h = d.getHours(), m = d.getMinutes();
  const h12 = h % 12 || 12;
  return m === 0 ? `${h12}:00` : `${h12}:${String(m).padStart(2, '0')}`;
}

function fmtHour(h: number): string {
  const h12 = h % 12 || 12;
  return `${h12} ${h < 12 ? 'AM' : 'PM'}`;
}

function demoTimeStr(h: number, m: number): string {
  const h12 = h % 12 || 12;
  return m === 0 ? `${h12}:00` : `${h12}:${String(m).padStart(2, '0')}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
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
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(normalizeDate(dueDate) + 'T00:00:00');
  if (isNaN(due.getTime())) return null;
  const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (diff < 0) return { label: 'Overdue', variant: 'due-today' };
  if (diff === 0) return { label: 'Due Today', variant: 'due-today' };
  if (diff === 1) return { label: 'Due Tomorrow', variant: 'due-soon' };
  if (diff <= 7) return { label: `Due ${due.toLocaleDateString('en-US', { weekday: 'short' })}`, variant: 'due-soon' };
  return { label: `Due ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, variant: 'due-later' };
}

function getTasksForDay(tasks: Task[], date: Date): DemoTask[] {
  const dbTasks = tasks
    .filter((t) => t.scheduledStart && isSameDay(new Date(t.scheduledStart), date))
    .map((t) => ({
      id: String(t.id),
      title: t.title,
      priority: (['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'low') as Priority,
      estimateMinutes: t.estimateMinutes ?? 30,
      startHour: new Date(t.scheduledStart!).getHours(),
      startMin: new Date(t.scheduledStart!).getMinutes(),
      chapter: 'morning' as const,
    }));
  return dbTasks;
}

function getMonthDayTasks(tasks: Task[], date: Date, today: Date): { id: string; title: string; priority: string }[] {
  const result: { id: string; title: string; priority: string }[] = [];
  if (isSameDay(date, today)) {
    DEMO_FLOW.forEach((t) => result.push({ id: t.id, title: t.title, priority: t.priority }));
  }
  tasks.forEach((t) => {
    if (t.dueDate && t.status !== 'done') {
      const d = new Date(normalizeDate(t.dueDate) + 'T00:00:00');
      if (isSameDay(d, date)) result.push({ id: String(t.id), title: t.title, priority: t.priority });
    }
  });
  return result;
}

// ─── Form helpers ─────────────────────────────────────────────────────────────

function emptyForm(): FormState {
  return { title: '', priority: 'high', estimateMinutes: '', status: 'inbox', dueDate: '', channel: '', clientName: '', projectName: '', tags: [], outcomeTitle: '', momentumText: '', notes: '', scheduledStart: '' };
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
  };
}

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formToPayload(f: FormState): Record<string, unknown> {
  return {
    title: f.title.trim(),
    priority: f.priority,
    status: f.status,
    estimateMinutes: f.estimateMinutes === '' ? null : Number(f.estimateMinutes),
    dueDate: f.dueDate || null,
    channel: f.channel.trim() || null,
    clientName: f.clientName.trim() || null,
    projectName: f.projectName.trim() || null,
    tags: f.tags.length > 0 ? f.tags : null,
    outcomeTitle: f.outcomeTitle.trim() || null,
    momentumText: f.momentumText.trim() || null,
    notes: f.notes.trim() || null,
    scheduledStart: f.scheduledStart || null,
  };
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
function SearchIconSvg({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>;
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
function MoonIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>;
}
function GiftIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12" /><rect x="2" y="7" width="20" height="5" /><line x1="12" y1="22" x2="12" y2="7" /><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" /><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></svg>;
}
function UserPlusIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>;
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

// ─── Task icon mini SVGs ──────────────────────────────────────────────────────

function _IconLaptop() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" /><polyline points="8 21 12 17 16 21" /></svg>;
}
function _IconCup() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" /></svg>;
}
function _IconList() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>;
}
function _IconRocket() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" /><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" /></svg>;
}
function _IconMoon() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>;
}
function _IconDot() {
  return <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="4" /></svg>;
}

function _taskMiniIcon(title: string): React.ReactElement {
  const t = title.toLowerCase();
  if (t.includes('build') || t.includes('prototype') || t.includes('homepage')) return <_IconLaptop />;
  if (t.includes('warm') || t.includes('coffee')) return <_IconCup />;
  if (t.includes('admin') || t.includes('light')) return <_IconList />;
  if (t.includes('break') || t.includes('rest')) return <_IconMoon />;
  if (t.includes('submit') || t.includes('application') || t.includes('launch')) return <_IconRocket />;
  if (t.includes('shutdown') || t.includes('setup') || t.includes('tomorrow')) return <_IconMoon />;
  return <_IconDot />;
}

function TaskIconChip({ priority, title, size = 20 }: { priority: string; title: string; size?: number }) {
  const br = Math.round(size * 0.3);
  return (
    <div style={{
      position: 'relative',
      width: size, height: size,
      borderRadius: br,
      background: 'transparent',
      border: 'none',
      flexShrink: 0,
      overflow: 'visible',
    }}>
      {/* Priority stripe — outside-left, vertically centered */}
      <div style={{
        position: 'absolute',
        left: -4,
        top: '50%',
        transform: 'translateY(-50%)',
        width: 2,
        height: 13,
        borderRadius: 999,
        background: priorityColor(priority),
      }} />
      {/* Icon centered */}
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--text-secondary)',
      }}>
        {_taskMiniIcon(title)}
      </div>
    </div>
  );
}

// ─── Display components ───────────────────────────────────────────────────────

function PriorityRing({ priority, size = 11 }: { priority: string; size?: number }) {
  return (
    <div style={{
      width: size, height: size,
      borderRadius: '50%',
      border: `2.5px solid ${priorityColor(priority)}`,
      flexShrink: 0,
    }} />
  );
}

function TaskSquare({ priority, size = 16 }: { priority: string; size?: number }) {
  return (
    <div style={{
      width: size, height: size,
      borderRadius: '4px',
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
  onSave: (data: Record<string, unknown>) => void;
  onCancel: () => void;
};

function TaskForm({ initial, isEdit, onSave, onCancel }: TaskFormProps) {
  const [f, setF] = useState<FormState>(initial);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setF((prev) => ({ ...prev, [k]: v }));
  }

  const isValid = f.title.trim().length > 0;

  return (
    <>
      <div className="modal-body">
        {/* Priority selector */}
        <div className="priority-selector">
          {(['high', 'medium', 'low'] as const).map((p) => (
            <button
              key={p}
              className={`priority-btn${f.priority === p ? ` selected-${p}` : ''}`}
              onClick={() => set('priority', p)}
            >
              <PriorityRing priority={p} />
              {p.charAt(0).toUpperCase() + p.slice(1)}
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

        {/* Outcome */}
        <div className="form-group">
          <label className="section-label">Outcome if done</label>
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
      </div>

      <div className="modal-footer">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" onClick={() => onSave(formToPayload(f))} disabled={!isValid}>
          {isEdit ? 'Save changes' : 'Save Task'}
        </button>
      </div>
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
  onSave: (data: Record<string, unknown>) => void;
  onUpdate: (id: number, data: Record<string, unknown>) => void;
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

  function handleSave(data: Record<string, unknown>) {
    if (editTask) onUpdate(editTask.id, data);
    else onSave(data);
    onClose();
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
      <button ref={btnRef} className="view-dropdown-btn" onClick={toggle}>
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

// ─── DemoFlowRow ──────────────────────────────────────────────────────────────

function DemoFlowRow({ task }: { task: DemoTask }) {
  const isActive = task.id === ACTIVE_DEMO_ID;
  return (
    <div
      className={`task-row${isActive ? ' active-row' : ''}`}
      style={{ padding: '4px 8px', display: 'flex', alignItems: 'center', gap: '8px' }}
    >
      <span style={{ width: '34px', fontSize: '11px', flexShrink: 0, color: 'var(--text-secondary)', fontWeight: 400 }}>
        {demoTimeStr(task.startHour, task.startMin)}
      </span>
      <TaskIconChip priority={task.priority} title={task.title} size={15} />
      <span style={{ fontSize: '13px', fontWeight: isActive ? 600 : 400, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: isActive ? 'var(--text-main)' : 'var(--text-muted)' }}>
        {task.title}
      </span>
      <span style={{ fontSize: '11px', color: 'var(--text-secondary)', flexShrink: 0 }}>{fmtEst(task.estimateMinutes)}</span>
    </div>
  );
}

// ─── CalTaskBlock ─────────────────────────────────────────────────────────────

function CalTaskBlock({ task, leftPx, rightPx }: { task: DemoTask; leftPx: number; rightPx: number }) {
  const top = timeToTop(task.startHour, task.startMin);
  const height = Math.max(durationToHeight(task.estimateMinutes) - 2, 16);
  const isActive = task.id === ACTIVE_DEMO_ID;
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
      }}
    >
      <div className="cal-task-title">{task.title}</div>
      {height >= 28 && (
        <div className="cal-task-time">{demoTimeStr(task.startHour, task.startMin)} · {fmtEst(task.estimateMinutes)}</div>
      )}
    </div>
  );
}

// ─── Shared time grid columns ─────────────────────────────────────────────────

function TimeGrid({ days }: {
  days: { label: string; isToday: boolean; tasks: DemoTask[] }[];
}) {
  const now = new Date();
  const nowTop = timeToTop(now.getHours(), now.getMinutes());
  const gridHeight = CAL_HOURS.length * HOUR_HEIGHT;

  return (
    <div className="cal-scroll-zone">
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
              <CalTaskBlock key={t.id} task={t} leftPx={2} rightPx={2} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── CalendarTodayView ────────────────────────────────────────────────────────

function CalendarTodayView({ today }: { today: Date }) {
  const label = today.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const days = [{ label, isToday: true, tasks: DEMO_FLOW }];

  return (
    <div className="cal-container" style={{ paddingRight: 16 }}>
      <div className="cal-day-header-row">
        <div className="cal-time-axis-spacer" />
        <div className={`cal-day-header-cell today-col`} style={{ textAlign: 'left', paddingLeft: 8 }}>
          <span className="cal-day-header-day-num today-circle">{today.getDate()}</span>
          {' '}{today.toLocaleDateString('en-US', { weekday: 'short' })}
          {' · '}{today.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </div>
      </div>
      <TimeGrid days={days} />
    </div>
  );
}

// ─── Calendar3DaysView ────────────────────────────────────────────────────────

function Calendar3DaysView({ today, tasks }: { today: Date; tasks: Task[] }) {
  const dayDates = [0, 1, 2].map((offset) => {
    const d = new Date(today);
    d.setDate(today.getDate() + offset);
    return d;
  });

  const days = dayDates.map((d) => ({
    label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    isToday: isSameDay(d, today),
    tasks: isSameDay(d, today) ? DEMO_FLOW : getTasksForDay(tasks, d),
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
      <TimeGrid days={days} />
    </div>
  );
}

// ─── CalendarWeekView ─────────────────────────────────────────────────────────

function CalendarWeekView({ today, tasks }: { today: Date; tasks: Task[] }) {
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
    tasks: isSameDay(d, today) ? DEMO_FLOW : getTasksForDay(tasks, d),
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
      <TimeGrid days={days} />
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
            const dayTasks = getMonthDayTasks(tasks, date, today);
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
  const dayLabel2 = selectedDay.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const isToday = isSameDay(selectedDay, today);

  const dayTasks = isToday
    ? DEMO_FLOW.map((t) => ({ id: t.id, title: t.title, priority: t.priority, est: t.estimateMinutes }))
    : tasks
        .filter((t) => {
          if (t.dueDate) {
            const d = new Date(normalizeDate(t.dueDate) + 'T00:00:00');
            return isSameDay(d, selectedDay);
          }
          if (t.scheduledStart) return isSameDay(new Date(t.scheduledStart), selectedDay);
          return false;
        })
        .map((t) => ({ id: String(t.id), title: t.title, priority: t.priority, est: t.estimateMinutes ?? 0 }));

  const filtered = search
    ? dayTasks.filter((t) => t.title.toLowerCase().includes(search.toLowerCase()))
    : dayTasks;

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

      {/* Task list */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden auto', display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 10 }}>
        {filtered.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 8px' }}>
            {search ? 'No matches' : 'No tasks scheduled'}
          </div>
        )}
        {filtered.map((t) => (
          <div key={t.id} className="cal-rail-task">
            <TaskIconChip priority={t.priority} title={t.title} size={14} />
            <span style={{ fontSize: 12, fontWeight: 500, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
            {t.est > 0 && <span style={{ fontSize: 10, color: 'var(--text-secondary)', flexShrink: 0 }}>{fmtEst(t.est)}</span>}
          </div>
        ))}
      </div>

      {/* Search pinned bottom */}
      <div style={{ flexShrink: 0, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: 'var(--text-muted)' }}>Search</div>
        <div className="rail-search-wrap">
          <span className="rail-search-icon"><SearchIconSvg size={13} /></span>
          <input
            className="rail-search-input"
            placeholder="Search tasks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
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
}: {
  tasks: Task[];
  onEditTask: (t: Task) => void;
  onOpenNew: () => void;
}) {
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [dopaOpen, setDopaOpen] = useState(false);
  const [dopaExpanded, setDopaExpanded] = useState<number | null>(null);
  const activeDemo = DEMO_FLOW.find((t) => t.id === ACTIVE_DEMO_ID)!;
  const doneTasks = tasks.filter((t) => t.status === 'done');

  const allSearchItems = [
    ...DEMO_FLOW.map((t) => ({ id: t.id, title: t.title, priority: t.priority, type: 'Flow', dbTask: null as Task | null })),
    ...tasks.map((t) => ({ id: String(t.id), title: t.title, priority: t.priority, type: 'Task', dbTask: t })),
    ...FIRST_STEPS.map((s, i) => ({ id: `step-${i}`, title: s, priority: 'low' as Priority, type: 'Step', dbTask: null as Task | null })),
  ];

  const searchResults = search.length > 0
    ? allSearchItems.filter((item) => item.title.toLowerCase().includes(search.toLowerCase())).slice(0, 6)
    : [];

  return (
    <>
      {/* Support group: First 3 Steps + Future Unlock — spacing only, no decoration */}
      <div style={{ flexShrink: 0, marginBottom: 28 }}>

        {/* First 3 Steps */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4, color: '#5F5144' }}>
            First 3 Steps
          </div>
          <div style={{ fontSize: 12, fontStyle: 'italic', fontWeight: 400, color: '#8A7A68', marginBottom: 8 }}>
            {activeDemo.title}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {FIRST_STEPS.map((step, i) => (
              <div key={step} style={{ display: 'grid', gridTemplateColumns: '18px 1fr', columnGap: 8, alignItems: 'baseline' }}>
                <span style={{ color: '#9A8B79', fontWeight: 400, fontSize: 12 }}>{i + 1}</span>
                <span style={{ fontSize: 13, fontWeight: 400, color: '#5F5144' }}>{step}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Future Unlock — inline map, no card */}
        <div>
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 8, color: '#5F5144' }}>
            Future Unlock
          </div>
          <div style={{ lineHeight: 1.6 }}>
            {(() => {
              const t = tasks.find((t) => t.momentumText && t.status !== 'done');
              if (t) return (
                <>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#5F5144' }}>{t.outcomeTitle ?? t.title}</div>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#9A8B79' }}>↓</div>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68' }}>{t.momentumText}</div>
                </>
              );
              return (
                <>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#5F5144' }}>Build homepage prototype</div>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#9A8B79' }}>↓</div>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68' }}>Replit submission</div>
                  <div style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68' }}>possible interview</div>
                </>
              );
            })()}
          </div>
        </div>

      </div>

      {/* Search — quiet row, collapsed at rest */}
      <div style={{ flexShrink: 0, marginBottom: 12 }}>
        {!searchOpen ? (
          <button
            onClick={() => setSearchOpen(true)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 500, color: '#5F5144', fontFamily: 'var(--font-primary)', width: '100%' }}
          >
            <SearchIconSvg size={13} />
            Search
          </button>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 500, marginBottom: 6, color: '#5F5144' }}>
              <SearchIconSvg size={13} />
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
                    <TaskIconChip priority={item.priority} title={item.title} size={14} />
                    <span className="search-result-title">{item.title}</span>
                    <span className="search-result-badge">{item.type}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Dopamine — quiet row, collapsed at rest */}
      <div style={{ flexShrink: 0, marginBottom: 20 }}>
        <button
          onClick={() => setDopaOpen((v) => !v)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 500, color: '#5F5144', fontFamily: 'var(--font-primary)', width: '100%' }}
        >
          <GiftIcon />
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
                  <span style={{ fontSize: 13, color: '#5F5144' }}>{item.label}</span>
                </button>
                {dopaExpanded === i && item.desc && (
                  <div style={{ fontSize: 12, color: '#8A7A68', lineHeight: 1.6, padding: '3px 4px 6px', fontStyle: 'italic' }}>
                    {item.desc}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Your Wins + Daily Shutdown — plain text, no cards */}
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6, color: '#5F5144' }}>
            Your Wins
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {doneTasks.length > 0
              ? doneTasks.slice(-3).map((t) => (
                <div key={t.id} style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68', lineHeight: 1.45 }}>• {t.title}</div>
              ))
              : ['Setup shell project', 'Configured styling', 'Placed layout'].map((w) => (
                <div key={w} style={{ fontSize: 13, fontWeight: 400, color: '#8A7A68', lineHeight: 1.45 }}>• {w}</div>
              ))
            }
          </div>
        </div>

        <div className="rail-clickable" style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '6px 0', background: 'transparent', border: 'none' }}>
          <MoonIcon />
          <span style={{ fontSize: 14, fontWeight: 500, color: '#5F5144' }}>Daily Shutdown</span>
        </div>
      </div>
    </>
  );
}

// ─── HomepageInner ────────────────────────────────────────────────────────────

function HomepageInner() {
  const client = useQueryClient();
  const [viewMode, setViewMode] = useState<ViewMode>('today');
  const [highExpanded, setHighExpanded] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [selectedCalDay, setSelectedCalDay] = useState<Date>(today);

  const { data: tasks = [] } = useQuery<Task[]>({ queryKey: ['tasks'], queryFn: api.list });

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

  // ── Derived ──────────────────────────────────────────────────────────────
  const highTasks = tasks.filter((t) => t.priority === 'high' && t.status !== 'done');
  const counts = {
    high: highTasks.length,
    medium: tasks.filter((t) => t.priority === 'medium' && t.status !== 'done').length,
    low: tasks.filter((t) => t.priority === 'low' && t.status !== 'done').length,
    brain_dump: tasks.filter((t) => t.priority === 'brain_dump' && t.status !== 'done').length,
    done: tasks.filter((t) => t.status === 'done').length,
  };

  const tomorrow = todayISO() ? (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0]; })() : '';
  const dayAfter = (() => { const d = new Date(); d.setDate(d.getDate() + 2); return d.toISOString().split('T')[0]; })();
  const tomorrowTasks = tasks.filter((t) => t.dueDate && normalizeDate(t.dueDate) === tomorrow);
  const dayAfterTasks = tasks.filter((t) => t.dueDate && normalizeDate(t.dueDate) === dayAfter);

  const isCalView = viewMode !== 'today';

  // ── Clock ──────────────────────────────────────────────────────────────
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const clockTime = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  const eodTarget = new Date(now); eodTarget.setHours(20, 0, 0, 0);
  if (eodTarget <= now) eodTarget.setDate(eodTarget.getDate() + 1);
  const diffMs = eodTarget.getTime() - now.getTime();
  const diffH = Math.floor(diffMs / 3600000);
  const diffM = Math.floor((diffMs % 3600000) / 60000);
  const timeUntil = diffH > 0 ? `${diffH}h ${diffM}m until 8:00 PM` : `${diffM}m until 8:00 PM`;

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
      {/* ── CLOCK — center col, spans both rows, sits at z:0 ── */}
      <div style={{
        gridColumn: '2', gridRow: '1 / 3',
        textAlign: 'center', paddingTop: '34px',
        pointerEvents: 'none', zIndex: 0,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        overflow: 'visible',
      }}>
        <div style={{ fontSize: '42px', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.1, fontFamily: 'var(--font-primary)' }}>
          {clockTime}
        </div>
        <div style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-muted)', marginTop: '5px', marginBottom: '22px', fontFamily: 'var(--font-primary)' }}>
          {timeUntil}
        </div>
        <div style={{ width: '100%', height: '1px', background: 'var(--border-subtle)' }} />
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
              onClick={() => label === 'Home' && setViewMode('today')}
            >
              {icon}{label}
            </div>
          ))}
        </div>

        <div style={{ height: 1, background: 'var(--border-subtle)', marginBottom: 8 }} />

        {/* Priority groups */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, overflow: 'hidden' }}>
          {/* High — expandable */}
          {(() => {
            const demoHighFallback = [
              'Build homepage prototype',
              'Submit application',
              'Finalize task modal design',
            ];
            const displayTasks = highTasks.length > 0
              ? highTasks.slice(0, 4)
              : demoHighFallback.map((title, i) => ({ id: -(i + 1), title, priority: 'high', status: 'todo', dueDate: null, createdAt: '', updatedAt: '' } as unknown as typeof highTasks[0]));
            const displayCount = highTasks.length > 0 ? counts.high : demoHighFallback.length;
            return (
              <div>
                <div
                  className="nav-item"
                  onClick={() => setHighExpanded((v) => !v)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 10px', fontSize: 12, fontWeight: 400, cursor: 'pointer', color: 'var(--text-muted)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <PriorityRing priority="high" />
                    High
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 18, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{displayCount}</span>
                </div>
                {highExpanded && displayTasks.map((t) => (
                  <div
                    key={t.id}
                    className="nav-item"
                    onClick={() => t.id > 0 && openEdit(t as typeof highTasks[0])}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 10px 2px 20px', fontSize: 11 }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, color: 'var(--text-secondary)', fontWeight: 400 }}>{t.title}</span>
                  </div>
                ))}
              </div>
            );
          })()}

          {(['medium', 'low', 'brain_dump', 'done'] as const).map((p) => (
            <div
              key={p}
              className="nav-item"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 10px', fontSize: 12, fontWeight: 400, cursor: 'pointer', color: 'var(--text-secondary)' }}
              onClick={openNew}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <PriorityRing priority={p} />
                {p === 'brain_dump' ? 'Brain Dump' : p === 'done' ? 'Done' : p.charAt(0).toUpperCase() + p.slice(1)}
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 18, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {counts[p]}
              </span>
            </div>
          ))}
        </div>

        {/* Bottom: Bonnie / Invite */}
        {isCalView
          ? <div className="invite-btn" onClick={openNew}>
              <UserPlusIcon />
              Invite someone
            </div>
          : <div className="bonnie-btn">Bonnie L</div>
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
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', paddingLeft: 16, paddingRight: 16, paddingTop: 8 }}>

            {/* Focus stack — 1 Thing + Current Focus as one calm area */}
            <div className="focus-stack" style={{ flexShrink: 0 }}>
              {/* 1 Thing */}
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', color: '#8A7A68', marginBottom: 4 }}>
                  1 THING
                </div>
                <div style={{ fontSize: 16, fontWeight: 600, color: '#181B25', letterSpacing: '-0.01em' }}>
                  Build homepage prototype
                </div>
              </div>

              {/* Divider */}
              <div style={{ height: 1, background: 'rgba(93,64,32,0.06)', marginTop: -2 }} />

              {/* Current Focus */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <TaskIconChip priority="high" title="Build homepage prototype" size={17} />
                    <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240 }}>
                      Build homepage prototype
                    </span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', flexShrink: 0 }}>1h 30m</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <div style={{ flex: 1, height: 5, background: 'rgba(93,64,32,0.10)', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ width: '69%', height: '100%', background: '#2DBE8A', borderRadius: 999 }} />
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>69%</span>
                </div>
                <button className="start-focus-btn">
                  Start focus <ArrowRight />
                </button>
              </div>
            </div>

            {/* Today's Flow */}
            <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 5 }}>Today's Flow</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {([
                  { chapter: 'morning' as const, label: 'Morning · 06:00–12:00', bg: 'rgba(255,222,145,0.18)' },
                  { chapter: 'afternoon' as const, label: 'Afternoon · 12:00–17:00', bg: 'rgba(191,239,219,0.16)' },
                  { chapter: 'evening' as const, label: 'Evening · 17:00–22:00', bg: 'rgba(216,210,255,0.14)' },
                ]).map(({ chapter, label, bg }) => {
                  const rows = DEMO_FLOW.filter((t) => t.chapter === chapter);
                  return (
                    <div key={chapter} className="flow-block" style={{ flexShrink: 0, background: bg, borderRadius: 10, padding: '7px 10px 7px 22px', overflow: 'hidden' }}>
                      <div className="flow-line" />
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(0,0,0,0.5)', marginBottom: 4 }}>{label}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {rows.length > 0
                          ? rows.map((t) => <DemoFlowRow key={t.id} task={t} />)
                          : <div style={{ fontSize: 12, color: 'rgba(0,0,0,0.25)', padding: '2px 8px' }}>No tasks scheduled</div>
                        }
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ flexShrink: 0, paddingTop: 4 }}>
                <span className="add-task-btn" onClick={openNew}>+ Add task</span>
              </div>
            </div>

            {/* Divider */}
            <div style={{ height: 1, background: 'var(--border-subtle)', flexShrink: 0 }} />

            {/* Next 2 Days */}
            <div style={{ flexShrink: 0, paddingBottom: 2, marginTop: 2 }}>
              <div style={{ fontSize: 11, fontWeight: 500, marginBottom: 6, color: 'var(--text-secondary)', letterSpacing: '0.03em' }}>Next 2 Days</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {(() => {
                  const DEMO_NEXT = [
                    { label: 'Tomorrow', dayOffset: 1, tasks: ['Submit application', 'Polish prototype'], extra: 2 },
                    { label: 'Day After', dayOffset: 2, tasks: ['Follow up', 'Rest / admin'], extra: 0 },
                  ];
                  return DEMO_NEXT.map(({ label, dayOffset, tasks, extra }) => (
                    <div key={label} className="next2days-card" style={{ padding: '7px 10px', background: 'rgba(255,248,237,0.28)', border: '1px solid rgba(93,64,32,0.07)' }}>
                      <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 2 }}>
                        {label} · {dayLabel(dayOffset)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {tasks.join(' · ')}{extra > 0 ? ` · +${extra} more` : ''}
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Calendar views */}
        {viewMode === 'cal-today' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <CalendarTodayView today={today} />
          </div>
        )}
        {viewMode === 'cal-3days' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <Calendar3DaysView today={today} tasks={tasks} />
          </div>
        )}
        {viewMode === 'cal-week' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingLeft: 16, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            <CalendarWeekView today={today} tasks={tasks} />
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
        borderLeft: '1px solid var(--border-subtle)',
        overflow: 'hidden', zIndex: 1, position: 'relative',
        paddingTop: '85px',
        background: 'var(--app-bg)',
      }}>
        {viewMode === 'today' && (
          <TodayRightRail tasks={tasks} onEditTask={openEdit} onOpenNew={openNew} />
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
          onSave={(data) => createMutation.mutate(data)}
          onUpdate={(id, data) => updateMutation.mutate({ id, data })}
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
