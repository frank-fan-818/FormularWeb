import { formatDriverSearchSubtitle, formatNationality } from '@/utils/formatNationality';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from '@/i18n';
import { useNavigate } from 'react-router-dom';
import { useGlobalSearch } from '@/hooks/useGlobalSearch';
import type { SearchEntityType, SearchIndexEntry } from '@/types';
import { isSafeInternalRoute } from '@/utils/safeNavigation';
import { getTeamColor } from '@/utils/teamColors';
import {
  clearRecentSearchItems,
  loadRecentSearchItems,
  saveRecentSearchItem,
  splitHighlightSegments,
  type RecentSearchItem,
} from '@/utils/searchHistory';
import './GlobalSearchBox.css';

interface GlobalSearchBoxProps {
  autoFocus?: boolean;
  mobileOptimized?: boolean;
  focusSignal?: number;
  shortcutLabel?: string;
  onDismiss?: () => void;
}

const LISTBOX_ID = 'global-search-listbox';
const FILTERED_RESULT_LIMIT = 20;

const SearchIcon = () => (
  <svg
    className="global-search-icon"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="11" cy="11" r="5.2" />
    <path d="m15 15 4.2 4.2" />
  </svg>
);

const CloseIcon = () => (
  <svg
    className="global-search-clear-icon"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M17 7 7 17M7 7l10 10" />
  </svg>
);

const HighlightedText = ({ text, query }: { text: string; query: string }) => {
  const segments = splitHighlightSegments(text, query);
  return (
    <>
      {segments.map((segment, index) => (
        segment.matched ? (
          <mark className="global-search-highlight" key={`${index}:${segment.text}`}>
            {segment.text}
          </mark>
        ) : (
          <span key={`${index}:${segment.text}`}>{segment.text}</span>
        )
      ))}
    </>
  );
};

function formatOptionSubtitle(item: Pick<SearchIndexEntry, 'type' | 'subtitle'>): string {
  if (!item.subtitle) {
    return '';
  }
  if (item.type === 'driver') {
    return formatDriverSearchSubtitle(item.subtitle);
  }
  if (item.type === 'constructor') {
    return formatNationality(item.subtitle);
  }
  return item.subtitle;
}

const GlobalSearchBox = ({
  autoFocus = false,
  mobileOptimized = false,
  focusSignal = 0,
  shortcutLabel,
  onDismiss,
}: GlobalSearchBoxProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const blurTimeoutRef = useRef<number | null>(null);
  const autoFocusHandledRef = useRef(false);
  const lastFocusSignalRef = useRef(focusSignal);

  const [searchValue, setSearchValue] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeCategory, setActiveCategory] = useState<SearchEntityType | 'all'>('all');
  const [categoryCounts, setCategoryCounts] = useState<Partial<Record<SearchEntityType, number>>>({});
  const [activeIndex, setActiveIndex] = useState(-1);
  const [savedItems, setRecentItems] = useState<RecentSearchItem[]>(() => loadRecentSearchItems());

  const {
    groups,
    index,
    loading: searchLoading,
    error: searchError,
    settledQuery,
    ensureLoaded,
    runSearch,
    reset,
  } = useGlobalSearch(isFocused && dropdownOpen);

  const recentItems = useMemo(() => savedItems.map(item =>
    index?.find(({ entry }) => entry.type === item.type && entry.id === item.id)?.entry ?? item
  ), [index, savedItems]);

  useEffect(() => {
    if (!autoFocus || autoFocusHandledRef.current) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      autoFocusHandledRef.current = true;
      inputRef.current?.focus();
      setDropdownOpen(true);
      void ensureLoaded().catch(() => undefined);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [autoFocus, ensureLoaded]);

  useEffect(() => {
    if (focusSignal <= 0 || focusSignal === lastFocusSignalRef.current) {
      return;
    }
    lastFocusSignalRef.current = focusSignal;
    inputRef.current?.focus();
    inputRef.current?.select?.();
    setDropdownOpen(true);
    void ensureLoaded().catch(() => undefined);
  }, [ensureLoaded, focusSignal]);

  useEffect(() => {
    const query = searchValue.trim();
    if (!query) {
      setDebouncedQuery('');
      setActiveCategory('all');
      setCategoryCounts({});
      setActiveIndex(-1);
      reset();
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setDebouncedQuery(query);
      if (activeCategory === 'all') {
        void runSearch(query);
      } else {
        void runSearch(query, {
          filterType: activeCategory,
          limitPerGroup: FILTERED_RESULT_LIMIT,
        });
      }
    }, 120);

    return () => window.clearTimeout(timeoutId);
  }, [activeCategory, reset, runSearch, searchValue]);

  useEffect(() => {
    if (activeCategory === 'all') {
      const counts: Partial<Record<SearchEntityType, number>> = {};
      groups.forEach((group) => {
        counts[group.type] = group.totalCount ?? group.items.length;
      });
      setCategoryCounts(counts);
    }
  }, [activeCategory, groups]);

  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current !== null) {
        window.clearTimeout(blurTimeoutRef.current);
      }
    };
  }, []);

  const trimmedQuery = searchValue.trim();
  const hasQuery = trimmedQuery.length > 0;
  const querySettled = debouncedQuery === trimmedQuery
    && (settledQuery === undefined || settledQuery === trimmedQuery);

  const showResults = dropdownOpen && hasQuery && groups.length > 0;
  const showEmptyResult = querySettled && !searchLoading && !searchError && groups.length === 0;
  const showFeedback = dropdownOpen && hasQuery && (
    searchLoading
    || Boolean(searchError)
    || showEmptyResult
  );
  const showRecent = dropdownOpen && !hasQuery && !searchLoading && !searchError && recentItems.length > 0;

  const flatOptions = useMemo<SearchIndexEntry[]>(() => {
    if (showResults) {
      return groups.flatMap((group) => group.items);
    }
    if (showRecent) {
      return recentItems.map((item) => ({ ...item, keywords: [] }));
    }
    return [];
  }, [groups, recentItems, showRecent, showResults]);

  useEffect(() => {
    if (flatOptions.length === 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((previous) => {
      if (previous >= 0 && previous < flatOptions.length) {
        return previous;
      }
      return showResults ? 0 : -1;
    });
  }, [flatOptions, showResults]);

  useEffect(() => {
    if (activeIndex < 0) {
      return;
    }
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const handleSelect = (item: SearchIndexEntry) => {
    setRecentItems(saveRecentSearchItem(item));
    navigate(isSafeInternalRoute(item.route) ? item.route : '/');
    setSearchValue('');
    setDebouncedQuery('');
    setActiveCategory('all');
    setActiveIndex(-1);
    setDropdownOpen(false);
    reset();
    onDismiss?.();
  };

  const handleRetry = () => {
    if (!trimmedQuery) {
      return;
    }
    setDebouncedQuery(trimmedQuery);
    void runSearch(trimmedQuery);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (dropdownOpen) {
        setDropdownOpen(false);
        setActiveIndex(-1);
      } else if (searchValue) {
        setSearchValue('');
        setDebouncedQuery('');
        reset();
      }
      inputRef.current?.blur();
      onDismiss?.();
      return;
    }

    if (flatOptions.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!dropdownOpen) {
        setDropdownOpen(true);
      }
      setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!dropdownOpen) {
        setDropdownOpen(true);
      }
      setActiveIndex((prev) => (prev <= 0 ? flatOptions.length - 1 : prev - 1));
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(flatOptions.length - 1);
      return;
    }

    if (event.key === 'Enter' && dropdownOpen) {
      event.preventDefault();
      const targetIndex = activeIndex >= 0 && activeIndex < flatOptions.length ? activeIndex : 0;
      const target = flatOptions[targetIndex];
      if (target) {
        handleSelect(target);
      }
    }
  };

  const groupLabels: Record<SearchEntityType, string> = {
    driver: t('searchGroupDrivers'),
    constructor: t('searchGroupConstructors'),
    circuit: t('searchGroupCircuits'),
    race: t('searchGroupRaces'),
  };

  const availableCategories = (['driver', 'constructor', 'circuit', 'race'] as SearchEntityType[])
    .filter((type) => (categoryCounts[type] || 0) > 0);
  const showCategoryTabs = showResults && (availableCategories.length > 1 || activeCategory !== 'all');
  const activeOption = activeIndex >= 0 ? flatOptions[activeIndex] : undefined;
  const activeOptionId = activeOption ? `global-search-opt-${activeOption.type}-${activeOption.id}` : undefined;
  const isExpanded = showResults || showFeedback || showRecent;

  let flatCursor = 0;

  return (
    <div className={`global-search ${mobileOptimized ? 'is-mobile-optimized' : ''}`}>
      <div className="global-search-row">
        <div className={`global-search-input-wrap ${hasQuery && searchError ? 'has-error' : ''}`}>
          <SearchIcon />
          <input
            ref={inputRef}
            className="global-search-input"
            value={searchValue}
            placeholder={t('searchPlaceholder')}
            onChange={(event) => {
              setSearchValue(event.target.value);
              setActiveCategory('all');
              setActiveIndex(0);
              setDropdownOpen(true);
              if (searchError) {
                reset();
              }
            }}
            onFocus={() => {
              if (blurTimeoutRef.current !== null) {
                window.clearTimeout(blurTimeoutRef.current);
                blurTimeoutRef.current = null;
              }
              setIsFocused(true);
              setDropdownOpen(true);
              if (searchError) {
                reset();
              }
              void ensureLoaded().catch(() => undefined);
            }}
            onBlur={() => {
              setIsFocused(false);
              blurTimeoutRef.current = window.setTimeout(() => {
                setDropdownOpen(false);
              }, 140);
            }}
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-expanded={isExpanded}
            aria-controls={isExpanded ? LISTBOX_ID : undefined}
            aria-activedescendant={isExpanded ? activeOptionId : undefined}
            aria-autocomplete="list"
            aria-label={t('searchPlaceholder')}
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          {searchValue ? (
            <button
              type="button"
              className="global-search-clear"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setSearchValue('');
                setDebouncedQuery('');
                setActiveCategory('all');
                setActiveIndex(-1);
                reset();
                inputRef.current?.focus();
              }}
              aria-label={t('clearSearch')}
            >
              <CloseIcon />
            </button>
          ) : (
            !mobileOptimized && !isFocused && shortcutLabel ? (
              <kbd className="global-search-shortcut-hint" aria-hidden="true">{shortcutLabel}</kbd>
            ) : null
          )}
        </div>
        {mobileOptimized && onDismiss ? (
          <button
            type="button"
            className="global-search-cancel"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setSearchValue('');
              setDebouncedQuery('');
              setDropdownOpen(false);
              reset();
              onDismiss();
            }}
          >
            {t('searchCancel')}
          </button>
        ) : null}
      </div>

      {showResults ? (
        <div className="global-search-dropdown" id={LISTBOX_ID} role="listbox">
          {showCategoryTabs ? (
            <div className="global-search-tabs" role="tablist" aria-label={t('searchPlaceholder')}>
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === 'all'}
                className={`global-search-tab ${activeCategory === 'all' ? 'is-active' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setActiveCategory('all');
                  setActiveIndex(0);
                }}
              >
                {t('searchAll')}
              </button>
              {availableCategories.map((type) => (
                <button
                  type="button"
                  key={type}
                  role="tab"
                  aria-selected={activeCategory === type}
                  className={`global-search-tab ${activeCategory === type ? 'is-active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setActiveCategory(type);
                    setActiveIndex(0);
                  }}
                >
                  <span>{groupLabels[type]}</span>
                  <span className="global-search-tab-count">{categoryCounts[type]}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="global-search-scroll">
            {groups.map((group) => (
              <div className="global-search-group" key={group.type}>
                <div className="search-group-header">
                  <span className="search-group-label">{groupLabels[group.type]}</span>
                  {group.totalCount && group.totalCount > group.items.length ? (
                    <span className="search-group-count">
                      {group.items.length}/{group.totalCount}
                    </span>
                  ) : null}
                </div>
                {group.items.map((item) => {
                  const optionIndex = flatCursor++;
                  const isActive = optionIndex === activeIndex;
                  const optionId = `global-search-opt-${item.type}-${item.id}`;
                  const subtitle = formatOptionSubtitle(item);
                  const accentColor = item.type === 'constructor' ? getTeamColor(item.id) : undefined;

                  return (
                    <button
                      ref={(node) => { optionRefs.current[optionIndex] = node; }}
                      type="button"
                      id={optionId}
                      key={`${item.type}:${item.id}`}
                      className={`global-search-option ${isActive ? 'is-active' : ''}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(optionIndex)}
                      onClick={() => handleSelect(item)}
                      role="option"
                      aria-selected={isActive}
                    >
                      <span className="global-search-option-main">
                        <span className="global-search-option-title-row">
                          {accentColor ? (
                            <span
                              className="global-search-team-dot"
                              style={{ backgroundColor: accentColor }}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="global-search-option-title">
                            <HighlightedText text={item.title} query={trimmedQuery} />
                          </span>
                        </span>
                        {subtitle ? (
                          <span className="global-search-option-subtitle">{subtitle}</span>
                        ) : null}
                      </span>
                      {item.badge ? (
                        <span className="global-search-option-badge">{item.badge}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {!mobileOptimized ? (
            <div className="global-search-footer" aria-hidden="true">
              <span><kbd>↑↓</kbd> {t('searchHintNavigate')}</span>
              <span><kbd>↵</kbd> {t('searchHintOpen')}</span>
              <span><kbd>Esc</kbd> {t('searchHintClose')}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {showRecent ? (
        <div className="global-search-dropdown" id={LISTBOX_ID} role="listbox">
          <div className="global-search-group">
            <div className="search-group-header">
              <span className="search-group-label">{t('searchRecent')}</span>
              <button
                type="button"
                className="global-search-clear-recent"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  clearRecentSearchItems();
                  setRecentItems([]);
                }}
              >
                {t('searchClearRecent')}
              </button>
            </div>
            {recentItems.map((item, index) => {
              const isActive = index === activeIndex;
              const optionId = `global-search-opt-${item.type}-${item.id}`;
              const subtitle = formatOptionSubtitle(item);
              const accentColor = item.type === 'constructor' ? getTeamColor(item.id) : undefined;

              return (
                <button
                  ref={(node) => { optionRefs.current[index] = node; }}
                  type="button"
                  id={optionId}
                  key={`recent:${item.type}:${item.id}`}
                  className={`global-search-option ${isActive ? 'is-active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => handleSelect({ ...item, keywords: [] })}
                  role="option"
                  aria-selected={isActive}
                >
                  <span className="global-search-option-main">
                    <span className="global-search-option-title-row">
                      {accentColor ? (
                        <span
                          className="global-search-team-dot"
                          style={{ backgroundColor: accentColor }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="global-search-option-title">{item.title}</span>
                    </span>
                    {subtitle ? (
                      <span className="global-search-option-subtitle">{subtitle}</span>
                    ) : null}
                  </span>
                  <span className="global-search-option-badge">
                    {item.badge || groupLabels[item.type]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {showFeedback ? (
        <div className={`global-search-dropdown global-search-feedback ${searchError ? 'error' : ''}`}>
          {searchLoading ? (
            <>
              <span className="global-search-spinner" />
              <span>{t('searching')}</span>
            </>
          ) : searchError ? (
            <>
              <span>{t('searchUnavailable')}</span>
              <button
                type="button"
                className="global-search-retry-btn"
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleRetry}
              >
                {t('searchRetry')}
              </button>
            </>
          ) : (
            <span>{t('noSearchResults')}</span>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default GlobalSearchBox;
