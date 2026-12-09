// ─── App Settings — single source of truth ─────────────────────────────────
// Persisted in localStorage under one key. All Ritual/workday values live here.
// Read with getSettings() anywhere (sync, no React required).
// Write with saveSettings() anywhere.
// Subscribe in React via useSettings().

import { useState, useEffect } from 'react';

const STORAGE_KEY = 'bm_app_settings';

export interface AppSettings {
  workdayStartMinutes: number;
  workdayEndMinutes: number;
  automatedDailyPlanningEnabled: boolean;
  autoRolloverTasksEnabled: boolean;
  automaticTimeAndTimeZone: boolean;
  adjustDaylightSavingAutomatically: boolean;
  timezone: string;
  lastRolloverDate: string | null;
}

const DEFAULTS: AppSettings = {
  workdayStartMinutes: 480,
  workdayEndMinutes: 1320,
  automatedDailyPlanningEnabled: true,
  autoRolloverTasksEnabled: true,
  automaticTimeAndTimeZone: true,
  adjustDaylightSavingAutomatically: true,
  timezone: 'America/Los_Angeles',
  lastRolloverDate: null,
};

export function getSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch: Partial<AppSettings>): void {
  try {
    const current = getSettings();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
    window.dispatchEvent(new CustomEvent('bm-settings-change'));
  } catch {
    // ignore storage errors
  }
}

export function useSettings(): [AppSettings, (patch: Partial<AppSettings>) => void] {
  const [settings, setSettings] = useState<AppSettings>(getSettings);

  useEffect(() => {
    const handler = () => setSettings(getSettings());
    window.addEventListener('bm-settings-change', handler);
    return () => window.removeEventListener('bm-settings-change', handler);
  }, []);

  function update(patch: Partial<AppSettings>) {
    saveSettings(patch);
    setSettings(getSettings());
  }

  return [settings, update];
}

export function minutesToTimeString(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeStringToMinutes(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
