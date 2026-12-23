import type { SearchIndexEntry } from '@/types';
import { isSafeInternalRoute } from './safeNavigation';

const SEARCH_HISTORY_STORAGE_KEY = 'global-search-recent-v1';
const MAX_RECENT_ITEMS = 5;

export interface RecentSearchItem {
  type: SearchIndexEntry['type'];
  id: string;
  title: string;
  subtitle: string;
  route: string;
  badge?: string;
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

export function loadRecentSearchItems(): RecentSearchItem[] {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((item): item is RecentSearchItem => (
        Boolean(item)
        && typeof item.id === 'string'
        && typeof item.title === 'string'
        && typeof item.route === 'string'
        && isSafeInternalRoute(item.route)
      ))
      .slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

export function saveRecentSearchItem(entry: SearchIndexEntry): RecentSearchItem[] {
  const safeRoute = isSafeInternalRoute(entry.route) ? entry.route : '/';
  const nextItem: RecentSearchItem = {
    type: entry.type,
    id: entry.id,
    title: entry.title,
    subtitle: entry.subtitle,
    route: safeRoute,
    ...(entry.badge ? { badge: entry.badge } : {}),
  };

  const existing = loadRecentSearchItems().filter(
    (item) => !(item.type === nextItem.type && item.id === nextItem.id),
  );
  const next = [nextItem, ...existing].slice(0, MAX_RECENT_ITEMS);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or privacy-mode failures.
    }
  }

  return next;
}

export function clearRecentSearchItems(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/^#+/, ''))
    .filter((token) => token.length >= 1)
    .sort((a, b) => b.length - a.length);

  if (!text || tokens.length === 0) {
    return [{ text, matched: false }];
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern).filter((part) => part.length > 0);
  if (parts.length <= 1) {
    const isExactMatch = tokens.some((token) => token.toLowerCase() === text.toLowerCase());
    return [{ text, matched: isExactMatch }];
  }

  const lowerTokens = tokens.map((token) => token.toLowerCase());
  return parts.map((part) => ({
    text: part,
    matched: lowerTokens.includes(part.toLowerCase()),
  }));
}
