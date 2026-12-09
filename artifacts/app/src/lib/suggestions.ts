// ─── Schedule Suggestion Store ───────────────────────────────────────────────
// Pending rollover suggestions live entirely in localStorage — no DB touch.
// Keyed by bm_suggestions_YYYY-MM-DD; old day keys are simply ignored.
// Exported hook keeps any subscribed component in sync via custom event.

import { useState, useEffect } from 'react';

export interface ScheduleSuggestion {
  taskId: number;
  suggestedStartIso: string | null;
  originalScheduledStartIso: string | null;
  status: 'pending' | 'accepted' | 'dismissed';
  source: 'rollover';
  createdAt: string;
}

const KEY_PREFIX = 'bm_suggestions_';
const EVENT = 'bm-suggestions-change';

export function getSuggestions(dateKey: string): ScheduleSuggestion[] {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + dateKey);
    if (!raw) return [];
    return JSON.parse(raw) as ScheduleSuggestion[];
  } catch {
    return [];
  }
}

export function saveSuggestions(dateKey: string, suggestions: ScheduleSuggestion[]): void {
  try {
    localStorage.setItem(KEY_PREFIX + dateKey, JSON.stringify(suggestions));
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { dateKey } }));
  } catch {
    // ignore storage errors
  }
}

export function useSuggestions(
  dateKey: string,
): [ScheduleSuggestion[], (s: ScheduleSuggestion[]) => void] {
  const [suggestions, setSuggestions] = useState<ScheduleSuggestion[]>(
    () => getSuggestions(dateKey),
  );

  useEffect(() => {
    setSuggestions(getSuggestions(dateKey));
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ dateKey: string }>).detail;
      if (detail.dateKey === dateKey) setSuggestions(getSuggestions(dateKey));
    };
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
  }, [dateKey]);

  function update(s: ScheduleSuggestion[]) {
    saveSuggestions(dateKey, s);
    setSuggestions(s);
  }

  return [suggestions, update];
}
