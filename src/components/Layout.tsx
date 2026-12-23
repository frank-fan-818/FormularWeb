import { Suspense, lazy, useEffect, useState, type CSSProperties } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from '@/i18n';
import { useSeasonRacesCached, useSeasonsCached } from '@/hooks/useSeasonDataCached';
import { useRacesByStatus } from '@/hooks/useRaceStatus';
import { useAppStore } from '@/store';
import { useAuthSession } from '@/hooks/useAuthSession';
import { buildRaceSeasonLocation, getRaceSeasonFromSearch } from '@/utils/raceRoute';
import SiteCredit from '@/components/SiteCredit';
import { PitwallMark, PitwallWordmark } from '@/components/PitwallMark';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import './Layout.css';

const preloadRoute = (pathname: string) => {
  void import('@/utils/routePreload').then((module) => module.preloadRoute(pathname));
};

const GlobalSearchBox = lazy(() => import('@/components/GlobalSearchBox'));
const RaceWeekendSignal = lazy(() => import('@/components/RaceWeekendSignal')
  .then((module) => ({ default: module.RaceWeekendSignal })));

type IconName =
  | 'home' | 'news' | 'season' | 'race' | 'pit' | 'driver'
  | 'constructor' | 'circuit' | 'setting' | 'fold' | 'unfold'
  | 'sun' | 'moon' | 'system' | 'search';

const ICON_PATHS: Record<IconName, string> = {
  home: 'M3 11.5 12 4l9 7.5M6.5 10.5V20h11V10.5M10 20v-5.5h4V20',
  news: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h3M14 16h2',
  season: 'M6.5 5h11A2.5 2.5 0 0 1 20 7.5v10A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-10A2.5 2.5 0 0 1 6.5 5ZM8 3.5V7M16 3.5V7M4 10h16M8 13.5h3M13 13.5h3',
  race: 'M7.5 6.5h9l1.2 4.2H6.3l1.2-4.2ZM5.5 10.7h13l1 3.8H4.5l1-3.8ZM9.8 8.2h4.4M9.3 17.2a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0ZM18.3 17.2a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0Z',
  pit: 'M10 2h4M12 14l3-3M12 6a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM18.5 5.5l1.5 1.5',
  driver: 'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6.5 19.5a5.5 5.5 0 0 1 11 0M5 12.5h3M16 12.5h3',
  constructor: 'M6 17.5V9.2A2.2 2.2 0 0 1 8.2 7h7.6A2.2 2.2 0 0 1 18 9.2v8.3M9 17.5V12h6v5.5M4.5 17.5h15M8.5 7V4.5M15.5 7V4.5',
  circuit: 'M6 16.5c0-4.5 4.5-1 4.5-5.2S7 7.5 10.5 7.5 15 9 15 11.3s3 .9 3 3.7c0 1.9-1.6 3.5-3.5 3.5S11 17 9.2 17H8.5',
  setting: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  fold: 'M4 6.5h9M4 12h9M4 17.5h9m3-9.5 4 4-4 4',
  unfold: 'M11 6.5h9M11 12h9M11 17.5h9M8 8l-4 4 4 4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41m14.14-14.14-1.41 1.41',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
  system: 'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 21h8M12 17v4',
  search: 'M16.2 11a5.2 5.2 0 1 1-10.4 0 5.2 5.2 0 0 1 10.4 0ZM15 15l4.2 4.2',
};

const ShellIcon = ({ name, className }: { name: IconName; className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={ICON_PATHS[name]} />
  </svg>
);

const resolveActiveNavKey = (pathname: string) => {
  if (pathname === '/') return '/';
  if (pathname.startsWith('/history/drivers') || pathname.startsWith('/drivers')) return '/drivers';
  if (pathname.startsWith('/history/constructors') || pathname.startsWith('/constructors')) return '/constructors';
  if (pathname.startsWith('/circuits')) return '/circuits';
  if (pathname.startsWith('/races')) return '/races';
  if (pathname.startsWith('/seasons')) return '/seasons';
  if (pathname === '/news' || pathname.startsWith('/news/')) return '/news';
  if (pathname === '/pit-stops') return '/pit-stops';
  if (pathname.startsWith('/settings')) return '/settings';
  return '';
};

const LayoutComponent = () => {
  const { session } = useAuthSession();
  const accountLabel = session ? '我的账号' : '游客 · 登录';
  const navigate = useNavigate();
  const location = useLocation();
  const { i18n, t } = useTranslation();
  const currentSeason = useAppStore((state) => state.currentSeason);
  const setCurrentSeason = useAppStore((state) => state.setCurrentSeason);
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [touchStartX, setTouchStartX] = useState(0);
  const [touchEndX, setTouchEndX] = useState(0);
  const [searchActivated, setSearchActivated] = useState(false);
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [hoveredNavIndex, setHoveredNavIndex] = useState<number | null>(null);
  const isApplePlatform = typeof navigator !== 'undefined'
    && /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isApplePlatform ? '⌘K' : 'Ctrl K';
  const text = {
    searching: t('searchLoading'),
    searchPlaceholder: t('searchPlaceholder'),
    appName: t('appName'),
    currentSeason: t('currentSeason'),
    account: t('loginTitle'),
  };
  const navItems: Array<{ key: string; icon: IconName; label: string }> = [
    { key: '/', icon: 'home', label: t('home') },
    { key: '/news', icon: 'news', label: t('newsTitle') },
    { key: '/seasons', icon: 'season', label: t('seasonStandings') },
    { key: '/races', icon: 'race', label: t('races') },
    { key: '/pit-stops', icon: 'pit', label: i18n.language === 'en' ? 'Pit stops' : '进站榜' },
    { key: '/drivers', icon: 'driver', label: t('drivers') },
    { key: '/constructors', icon: 'constructor', label: t('constructors') },
    { key: '/circuits', icon: 'circuit', label: t('circuits') },
    { key: '/settings', icon: 'setting', label: t('settings') },
  ];
  const language = i18n.resolvedLanguage === 'en' || i18n.language === 'en' ? 'en' : 'zh-CN';
  const { seasons } = useSeasonsCached();
  const activeNavKey = resolveActiveNavKey(location.pathname);
  const activeNavIndex = navItems.findIndex((item) => item.key === activeNavKey);
  const displayedSeason = location.pathname.startsWith('/races/')
    ? getRaceSeasonFromSearch(location.search, currentSeason)
    : currentSeason;
  const { races: shellRaces } = useSeasonRacesCached(displayedSeason);
  const { ongoingRace: shellOngoingRace, nextRace: shellNextRace } = useRacesByStatus(shellRaces);
  const shellFocusRace = shellOngoingRace ?? shellNextRace;

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);
    setMounted(true);
    void import('@/utils/hoverInteractions').then((m) => m.initHoverInteractions()).catch(() => {});

    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchActivated(true);
        setSearchFocusSignal((count) => count + 1);
      }
    };

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const handleMenuClick = (key: string) => {
    navigate(key);
    if (isMobile) {
      setMobileSidebarOpen(false);
    }
  };

  const handleTouchEnd = () => {
    const swipeThreshold = 100;
    if (touchEndX < touchStartX - swipeThreshold && mobileSidebarOpen) {
      setMobileSidebarOpen(false);
    }
    setTouchStartX(0);
    setTouchEndX(0);
  };

  const preloadSearch = () => {
    void import('@/components/GlobalSearchBox');
    void import('@/hooks/useGlobalSearch')
      .then((module) => module.preloadGlobalSearchIndex())
      .catch(() => undefined);
  };

  const activateSearch = () => {
    setSearchActivated(true);
    setSearchFocusSignal((count) => count + 1);
  };

  const searchTrigger = (
    <button
      type="button"
      className={`search-trigger ${isMobile ? 'mobile-search-trigger' : ''}`}
      onClick={activateSearch}
      onFocus={activateSearch}
      onMouseEnter={preloadSearch}
      aria-label={text.searchPlaceholder}
    >
      <ShellIcon name="search" className="search-trigger-icon" />
      <span className="search-trigger-text">{text.searchPlaceholder}</span>
      {!isMobile ? <kbd className="search-shortcut-pill" aria-hidden="true">{shortcutLabel}</kbd> : null}
    </button>
  );

  const searchBox = searchActivated ? (
    <Suspense fallback={<div className="search-loading-shell">{text.searching}</div>}>
      <GlobalSearchBox
        autoFocus
        focusSignal={searchFocusSignal}
        shortcutLabel={shortcutLabel}
        mobileOptimized={isMobile}
        onDismiss={isMobile ? () => setSearchActivated(false) : undefined}
      />
    </Suspense>
  ) : searchTrigger;

  const seasonSwitcher = (
    <label className="season-switcher">
      <span className="season-label">{text.currentSeason}</span>
      <select
        value={displayedSeason}
        onChange={(event) => {
          const nextSeason = event.target.value;
          setCurrentSeason(nextSeason);
          const currentPathname = window.location.pathname;
          if (currentPathname.startsWith('/races/')) {
            const nextLocation = buildRaceSeasonLocation(
              currentPathname,
              window.location.search,
              nextSeason,
            );
            if (nextLocation) navigate(nextLocation, { replace: true });
          }
        }}
        className="season-select-native"
      >
        {seasons.map((season) => (
          <option key={season.season} value={season.season}>
            {season.season}
          </option>
        ))}
      </select>
    </label>
  );

  const langSwitcher = (
    <label className="season-switcher lang-switcher">
      <select
        value={language}
        onChange={(event) => {
          const nextLanguage = event.target.value === 'en' ? 'en' : 'zh-CN';
          void i18n.changeLanguage(nextLanguage);
        }}
        className="season-select-native"
        aria-label={t('settingsLanguage')}
      >
        <option value="zh-CN">中文</option>
        <option value="en">EN</option>
      </select>
    </label>
  );

  const cycleTheme = () => {
    const order: Array<'system' | 'light' | 'dark'> = ['system', 'light', 'dark'];
    const currentIndex = order.indexOf(theme);
    const nextTheme = order[(currentIndex + 1) % order.length];
    setTheme(nextTheme);
  };

  const themeIcon = theme === 'dark'
    ? <ShellIcon name="moon" />
    : theme === 'light'
      ? <ShellIcon name="sun" />
      : <ShellIcon name="system" />;

  const themeToggle = (
    <button
      type="button"
      onClick={cycleTheme}
      className="theme-toggle-btn"
      aria-label={`${t('settingsTheme')}: ${
        theme === 'dark' ? t('settingsDark') : theme === 'light' ? t('settingsLight') : t('settingsSystem')
      }`}
    >
      {themeIcon}
    </button>
  );

  const handleAuthAction = () => {
    navigate('/login', {
      state: { from: `${location.pathname}${location.search}` },
    });
  };

  const authButton = (
    <button
      type="button"
      className="auth-trigger-btn"
      onClick={handleAuthAction}
      aria-label={accountLabel}
      title={session?.user.email || accountLabel}
    >
      {accountLabel}
    </button>
  );

  const menuButton = (
    <button
      type="button"
      onClick={isMobile ? () => setMobileSidebarOpen((previous) => !previous) : toggleSidebar}
      className="menu-toggle-btn"
      aria-label={mobileSidebarOpen || !sidebarCollapsed
        ? t('collapseSidebar')
        : t('expandSidebar')}
    >
      {isMobile
        ? (mobileSidebarOpen ? <ShellIcon name="fold" className="menu-toggle-icon" /> : <ShellIcon name="unfold" className="menu-toggle-icon" />)
        : (sidebarCollapsed ? <ShellIcon name="unfold" className="menu-toggle-icon" /> : <ShellIcon name="fold" className="menu-toggle-icon" />)}
    </button>
  );

  return (
    <div className="app-layout">
      <a className="skip-to-content" href="#main-content">跳转到主要内容</a>
      {isMobile && mounted ? (
        <div
          className={`sidebar-overlay ${mobileSidebarOpen ? 'visible' : ''}`}
          onClick={() => setMobileSidebarOpen(false)}
        />
      ) : null}

      {mounted ? (
        <aside
          className={`sidebar ${!isMobile ? 'desktop-mounted' : ''} ${!isMobile && sidebarCollapsed ? 'collapsed' : ''} ${isMobile && mobileSidebarOpen ? 'mobile-open' : ''}`}
          onTouchStart={(event) => setTouchStartX(event.touches[0].clientX)}
          onTouchMove={(event) => setTouchEndX(event.touches[0].clientX)}
          onTouchEnd={handleTouchEnd}
        >
          <button
            type="button"
            className="sidebar-logo"
            onClick={() => handleMenuClick('/')}
            aria-label={text.appName}
          >
            <PitwallMark />
            <PitwallWordmark compact={!isMobile && sidebarCollapsed} />
          </button>

          <nav
            className="sidebar-nav"
            aria-label={text.appName}
            onPointerLeave={() => setHoveredNavIndex(null)}
          >
            <span
              className="sidebar-nav-hover-pill"
              aria-hidden="true"
              data-visible={hoveredNavIndex !== null && hoveredNavIndex !== activeNavIndex ? 'true' : 'false'}
              style={{ '--hover-index': hoveredNavIndex ?? Math.max(0, activeNavIndex) } as CSSProperties}
            />
            {activeNavIndex >= 0 ? (
              <span
                className="sidebar-nav-indicator"
                aria-hidden="true"
                style={{ '--active-index': activeNavIndex } as CSSProperties}
              />
            ) : null}
            {navItems.map((item, index) => {
              const isActive = activeNavKey === item.key;

              return (
                <button
                  key={item.key}
                  type="button"
                  className={`sidebar-nav-button ${isActive ? 'is-active' : ''}`}
                  onClick={() => handleMenuClick(item.key)}
                  onPointerEnter={() => {
                    setHoveredNavIndex(index);
                    preloadRoute(item.key);
                  }}
                  onPointerDown={() => preloadRoute(item.key)}
                  onFocus={() => preloadRoute(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <ShellIcon name={item.icon} className="sidebar-nav-icon" />
                  <span className="sidebar-nav-label">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>
      ) : null}

      <div
        className={`main-layout ${!mounted ? 'sidebar-hidden' : ''} ${mounted && !isMobile && sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
      >
        <header className={`header ${isMobile ? 'mobile-header' : ''}`}>
          <div className="header-main">
            <div className="header-left">
              {isMobile ? (
                <>
                  {seasonSwitcher}
                  {langSwitcher}
                  <div className="header-mobile-actions">
                    {authButton}
                    {themeToggle}
                    {!searchActivated ? searchTrigger : null}
                    {menuButton}
                  </div>
                </>
              ) : (
                <>
                  {menuButton}
                  {seasonSwitcher}
                  {langSwitcher}
                  {themeToggle}
                  {authButton}
                </>
              )}
            </div>

            {!isMobile ? (
              <div className="header-search-slot">
                {searchBox}
              </div>
            ) : null}
          </div>

          {isMobile && searchActivated ? (
            <div className="header-mobile-search">
              {searchBox}
            </div>
          ) : null}
        </header>

        {location.pathname !== '/' && shellFocusRace ? (
          <Suspense fallback={null}>
            <RaceWeekendSignal race={shellFocusRace} ongoing={Boolean(shellOngoingRace)} />
          </Suspense>
        ) : null}

        <main className="content" id="main-content" tabIndex={-1}>
          <div className="content-inner">
            <div className="motion-route-shell" key={location.pathname}>
              <ErrorBoundary>
                <Outlet />
              </ErrorBoundary>
            </div>
          </div>
        </main>
        <footer className="site-footer"><SiteCredit /></footer>
      </div>
    </div>
  );
};

export default LayoutComponent;
