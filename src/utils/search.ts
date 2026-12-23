import type { SearchEntityType, SearchIndexEntry, SearchResultGroup } from '@/types';
import {
  CIRCUIT_SEARCH_ALIASES,
  CONSTRUCTOR_SEARCH_ALIASES,
  DRIVER_SEARCH_ALIASES,
  MODERN_PRIORITY_DRIVERS,
  getRaceAliases,
} from './searchAliases';

export interface DriverSearchSource {
  driver_id: string;
  first_name: string;
  last_name: string;
  code?: string | null;
  permanent_number?: string | number | null;
  nationality?: string | null;
  date_of_birth?: string | null;
  aliases?: string[];
}

export interface ConstructorSearchSource {
  constructor_id: string;
  name: string;
  nationality?: string | null;
  aliases?: string[];
}

export interface CircuitSearchSource {
  circuit_id: string;
  name: string;
  locality?: string | null;
  location?: string | null;
  country?: string | null;
  aliases?: string[];
}

export interface RaceSearchSource {
  season: number | string;
  round: number | string;
  race_name: string;
  circuit_id?: string | null;
}

export interface SearchableEntry {
  entry: SearchIndexEntry;
  primaryKeywords: string[];
  aliasKeywords: string[];
  priorityBoost?: number;
  sortSeason?: number;
  sortRound?: number;
}

export interface SearchSources {
  drivers: DriverSearchSource[];
  constructors: ConstructorSearchSource[];
  circuits: CircuitSearchSource[];
  races: RaceSearchSource[];
  cacheable?: boolean;
}

export interface SearchIndexOptions {
  limitPerGroup?: number;
  filterType?: SearchEntityType | 'all';
}

const DEFAULT_RESULT_LIMIT_PER_GROUP = 5;
const ENTITY_ORDER: SearchEntityType[] = ['driver', 'constructor', 'circuit', 'race'];

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[#]+/g, ' ')
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLookupKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function uniqueNormalized(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => normalizeSearchText(value ?? '')).filter(Boolean))];
}

function parseBirthYear(dateOfBirth?: string | null): number {
  if (!dateOfBirth) {
    return 0;
  }
  const match = /^(\d{4})/.exec(dateOfBirth.trim());
  return match ? Number(match[1]) : 0;
}

function buildDriverEntry(driver: DriverSearchSource): SearchableEntry {
  const title = `${driver.first_name} ${driver.last_name}`.trim();
  const code = driver.code?.trim().toUpperCase() || '';
  const permanentNumber = driver.permanent_number != null ? String(driver.permanent_number).trim() : '';
  const subtitle = [driver.nationality, code || null].filter(Boolean).join(' | ');
  const badge = [permanentNumber ? `#${permanentNumber}` : null, code || null].filter(Boolean).join(' ');
  const lookupKey = normalizeLookupKey(driver.driver_id);
  const aliases = [
    ...(DRIVER_SEARCH_ALIASES[lookupKey] || []),
    ...(driver.aliases || []),
  ];

  const birthYear = parseBirthYear(driver.date_of_birth);
  let priorityBoost = 0;
  if (MODERN_PRIORITY_DRIVERS.has(lookupKey)) {
    priorityBoost += 40;
  } else if (permanentNumber || code) {
    priorityBoost += 15;
  }
  if (birthYear >= 1985) {
    priorityBoost += 10;
  } else if (birthYear >= 1970) {
    priorityBoost += 4;
  }

  const primaryInputs = [
    title,
    driver.first_name,
    driver.last_name,
    driver.driver_id,
    code || null,
    permanentNumber || null,
  ];

  return {
    entry: {
      type: 'driver',
      id: driver.driver_id,
      title,
      subtitle,
      route: `/history/drivers/${driver.driver_id}`,
      keywords: uniqueNormalized([...primaryInputs, ...aliases]),
      ...(badge ? { badge } : {}),
    },
    primaryKeywords: uniqueNormalized(primaryInputs),
    aliasKeywords: uniqueNormalized(aliases),
    priorityBoost,
  };
}

function buildConstructorEntry(constructor: ConstructorSearchSource): SearchableEntry {
  const lookupKey = normalizeLookupKey(constructor.constructor_id);
  const knownAliases = CONSTRUCTOR_SEARCH_ALIASES[lookupKey] || [];
  const aliases = [...knownAliases, ...(constructor.aliases || [])];

  return {
    entry: {
      type: 'constructor',
      id: constructor.constructor_id,
      title: constructor.name,
      subtitle: constructor.nationality || '',
      route: `/history/constructors/${constructor.constructor_id}`,
      keywords: uniqueNormalized([constructor.name, constructor.constructor_id, ...aliases]),
    },
    primaryKeywords: uniqueNormalized([constructor.name, constructor.constructor_id]),
    aliasKeywords: uniqueNormalized(aliases),
    priorityBoost: knownAliases.length > 0 ? 15 : 0,
  };
}

function buildCircuitEntry(circuit: CircuitSearchSource): SearchableEntry {
  const lookupKey = normalizeLookupKey(circuit.circuit_id);
  const knownAliases = CIRCUIT_SEARCH_ALIASES[lookupKey] || [];
  const aliases = [...knownAliases, ...(circuit.aliases || [])];
  const locality = circuit.locality || circuit.location || '';
  const subtitle = [locality, circuit.country].filter(Boolean).join(', ');

  return {
    entry: {
      type: 'circuit',
      id: circuit.circuit_id,
      title: circuit.name,
      subtitle,
      route: `/circuits/${circuit.circuit_id}`,
      keywords: uniqueNormalized([
        circuit.name,
        circuit.circuit_id,
        circuit.locality,
        circuit.location,
        circuit.country,
        ...aliases,
      ]),
    },
    primaryKeywords: uniqueNormalized([
      circuit.name,
      circuit.circuit_id,
      circuit.locality,
      circuit.location,
      circuit.country,
    ]),
    aliasKeywords: uniqueNormalized(aliases),
    priorityBoost: knownAliases.length > 0 ? 15 : 0,
  };
}

function buildRaceEntry(race: RaceSearchSource): SearchableEntry {
  const season = String(race.season);
  const round = String(race.round);
  const seasonNum = Number(race.season) || 0;
  const roundNum = Number(race.round) || 0;
  const circuitLookup = race.circuit_id ? normalizeLookupKey(race.circuit_id) : '';
  const aliases = getRaceAliases(race.race_name, season, circuitLookup);

  const primaryInputs = [
    race.race_name,
    race.circuit_id,
    season,
    round,
    `r${round}`,
    `${season} ${race.race_name}`,
    `${race.race_name} ${season}`,
  ];

  return {
    entry: {
      type: 'race',
      id: `${season}-${round}`,
      title: race.race_name,
      subtitle: `${season} \u00b7 R${round}`,
      route: `/races/${encodeURIComponent(round)}/info?season=${encodeURIComponent(season)}`,
      keywords: uniqueNormalized([...primaryInputs, ...aliases]),
      badge: `${season} R${round}`,
    },
    primaryKeywords: uniqueNormalized(primaryInputs),
    aliasKeywords: uniqueNormalized(aliases),
    sortSeason: seasonNum,
    sortRound: roundNum,
  };
}

// Reuse unchanged archive rows when only the live calendar or standings change.
export function buildSearchIndex(
  params: SearchSources,
  entries?: WeakMap<object, SearchableEntry>,
): SearchableEntry[] {
  function cached<T extends object>(build: (row: T) => SearchableEntry) {
    if (!entries) return build;
    return (row: T) => {
      const existing = entries.get(row);
      if (existing) return existing;
      const entry = build(row);
      entries.set(row, entry);
      return entry;
    };
  }
  return [
    ...params.drivers.map(cached(buildDriverEntry)),
    ...params.constructors.map(cached(buildConstructorEntry)),
    ...params.circuits.map(cached(buildCircuitEntry)),
    ...params.races.map(cached(buildRaceEntry)),
  ];
}

function getPrimaryKeywordScore(keyword: string, query: string): number {
  if (!keyword || !query) {
    return 0;
  }

  if (keyword === query) {
    return 1200;
  }

  if (keyword.startsWith(query)) {
    return 1000 - Math.min(Math.max(keyword.length - query.length, 0), 150);
  }

  const words = keyword.split(' ');
  if (words.some((word) => word.startsWith(query))) {
    return 800 - Math.min(keyword.indexOf(query), 150);
  }

  if (keyword.includes(query)) {
    return 600 - Math.min(keyword.indexOf(query), 150);
  }

  return 0;
}

function getAliasKeywordScore(keyword: string, query: string): number {
  if (!keyword || !query) {
    return 0;
  }

  if (keyword === query) {
    return 560;
  }

  if (keyword.startsWith(query)) {
    return 480 - Math.min(Math.max(keyword.length - query.length, 0), 80);
  }

  const words = keyword.split(' ');
  if (words.some((word) => word.startsWith(query))) {
    return 380 - Math.min(keyword.indexOf(query), 80);
  }

  if (keyword.includes(query)) {
    return 280 - Math.min(keyword.indexOf(query), 80);
  }

  return 0;
}

// Fast O(n) check for Damerau-Levenshtein distance <= 1 (single insert/delete/sub/adjacent swap).
function isWithinEditDistanceOne(source: string, target: string): boolean {
  const lenA = source.length;
  const lenB = target.length;
  if (Math.abs(lenA - lenB) > 1) {
    return false;
  }

  if (lenA === lenB) {
    let diff = 0;
    for (let i = 0; i < lenA; i += 1) {
      if (source[i] !== target[i]) {
        if (
          diff === 0
          && i + 1 < lenA
          && source[i] === target[i + 1]
          && source[i + 1] === target[i]
        ) {
          diff += 1;
          i += 1;
          continue;
        }
        diff += 1;
        if (diff > 1) return false;
      }
    }
    return diff === 1;
  }

  const shorter = lenA < lenB ? source : target;
  const longer = lenA < lenB ? target : source;
  let i = 0;
  let j = 0;
  let diff = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      diff += 1;
      if (diff > 1) return false;
      j += 1;
    }
  }
  return true;
}

function getFuzzyTokenScore(keywords: string[], token: string, baseScore: number): number {
  if (token.length < 4 || !/^[a-z]+$/.test(token)) {
    return 0;
  }

  for (const keyword of keywords) {
    const words = keyword.split(' ');
    for (const word of words) {
      if (word.length >= 4 && isWithinEditDistanceOne(word, token)) {
        return baseScore;
      }
    }
  }

  return 0;
}

function scoreSingleToken(entry: SearchableEntry, token: string): number {
  let bestPrimary = 0;
  for (const keyword of entry.primaryKeywords) {
    const score = getPrimaryKeywordScore(keyword, token);
    if (score > bestPrimary) bestPrimary = score;
  }

  let bestAlias = 0;
  for (const keyword of entry.aliasKeywords) {
    const score = getAliasKeywordScore(keyword, token);
    if (score > bestAlias) bestAlias = score;
  }

  const direct = Math.max(bestPrimary, bestAlias);
  if (direct > 0) {
    return direct;
  }

  const fuzzyPrimary = getFuzzyTokenScore(entry.primaryKeywords, token, 220);
  if (fuzzyPrimary > 0) {
    return fuzzyPrimary;
  }

  return getFuzzyTokenScore(entry.aliasKeywords, token, 120);
}

function scoreEntry(entry: SearchableEntry, query: string, tokens: string[]): number {
  const directFull = scoreSingleToken(entry, query);

  if (tokens.length <= 1) {
    return directFull > 0 ? directFull + (entry.priorityBoost || 0) : 0;
  }

  let tokenSum = 0;
  for (const token of tokens) {
    const tokenScore = scoreSingleToken(entry, token);
    if (tokenScore <= 0) {
      return directFull > 0 ? directFull + (entry.priorityBoost || 0) : 0;
    }
    tokenSum += tokenScore;
  }

  const multiTokenScore = Math.round((tokenSum / tokens.length) * 0.92);
  return Math.max(directFull, multiTokenScore) + (entry.priorityBoost || 0);
}

export function searchIndex(
  entries: SearchableEntry[],
  rawQuery: string,
  options?: SearchIndexOptions,
): SearchResultGroup[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return [];
  }

  const limitPerGroup = options?.limitPerGroup ?? DEFAULT_RESULT_LIMIT_PER_GROUP;
  const filterType = options?.filterType ?? 'all';
  const tokens = query.split(' ').filter(Boolean);

  interface ScoredMatch {
    entry: SearchIndexEntry;
    score: number;
    sortSeason: number;
    sortRound: number;
  }

  const matches: ScoredMatch[] = [];
  for (const item of entries) {
    if (filterType !== 'all' && item.entry.type !== filterType) {
      continue;
    }
    const score = scoreEntry(item, query, tokens);
    if (score > 0) {
      matches.push({
        entry: { ...item.entry, score },
        score,
        sortSeason: item.sortSeason || 0,
        sortRound: item.sortRound || 0,
      });
    }
  }

  matches.sort((left, right) => {
    const scoreDiff = right.score - left.score;
    if (scoreDiff !== 0) {
      return scoreDiff;
    }

    // For races, show most recent seasons and rounds first instead of 1950s entries.
    if (left.entry.type === 'race' && right.entry.type === 'race') {
      const seasonDiff = right.sortSeason - left.sortSeason;
      if (seasonDiff !== 0) {
        return seasonDiff;
      }
      const roundDiff = right.sortRound - left.sortRound;
      if (roundDiff !== 0) {
        return roundDiff;
      }
    }

    const titleDiff = left.entry.title.localeCompare(right.entry.title, 'en');
    if (titleDiff !== 0) {
      return titleDiff;
    }

    return left.entry.id.localeCompare(right.entry.id, 'en');
  });

  const grouped = new Map<SearchEntityType, SearchIndexEntry[]>();
  const totals = new Map<SearchEntityType, number>();
  const topScoreByGroup = new Map<SearchEntityType, number>();

  for (const match of matches) {
    const type = match.entry.type;
    totals.set(type, (totals.get(type) || 0) + 1);
    if (!topScoreByGroup.has(type)) {
      topScoreByGroup.set(type, match.score);
    }
    const group = grouped.get(type) || [];
    if (group.length < limitPerGroup) {
      group.push(match.entry);
      grouped.set(type, group);
    }
  }

  const orderedTypes = [...ENTITY_ORDER]
    .filter((type) => (grouped.get(type)?.length || 0) > 0)
    .sort((left, right) => {
      const scoreDiff = (topScoreByGroup.get(right) || 0) - (topScoreByGroup.get(left) || 0);
      // Only reorder groups when one group is a clearly stronger match tier.
      if (Math.abs(scoreDiff) >= 120) {
        return scoreDiff;
      }
      return ENTITY_ORDER.indexOf(left) - ENTITY_ORDER.indexOf(right);
    });

  return orderedTypes.map((type) => ({
    type,
    items: grouped.get(type) || [],
    totalCount: totals.get(type) || 0,
  }));
}
