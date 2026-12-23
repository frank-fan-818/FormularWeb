import { expect, test } from '@playwright/test';
import { enterAsMember } from './auth-fixtures';

test('global search keeps empty input idle while preloading and after clearing', async ({ page }, testInfo) => {
  await enterAsMember(page);
  const errors: string[] = [];
  const failedRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(request.url()));
  let preloadStarted = false;
  let releasePreload!: () => void;
  const preloadGate = new Promise<void>(resolve => { releasePreload = resolve; });
  await page.route('**/rest/v1/**', async route => {
    const isDrivers = new URL(route.request().url()).pathname.endsWith('/drivers');
    if (isDrivers) {
      preloadStarted = true;
      await preloadGate;
    }
    await route.fulfill({ json: isDrivers ? [{
      driver_id: 'max_verstappen', first_name: 'Max', last_name: 'Verstappen', code: 'VER', nationality: 'Dutch',
    }] : [] });
  });
  await page.route('**/f1-api/**', route => route.fulfill({ json: { MRData: {
    total: '0', DriverTable: { Drivers: [] }, ConstructorTable: { Constructors: [] },
    CircuitTable: { Circuits: [] }, RaceTable: { Races: [] }, SeasonTable: { Seasons: [] },
    StandingsTable: { StandingsLists: [] },
  } } }));

  try {
    await page.goto('/settings');
    const label = '搜索车手、车队、赛道或赛事';
    await page.getByRole('button', { name: label }).click();
    const input = page.getByRole('combobox', { name: label });
    await expect(input).toBeFocused();
    await expect.poll(() => preloadStarted).toBe(true);
    await expect(page.locator('.global-search-dropdown')).toHaveCount(0);
    await expect(input).toHaveAttribute('aria-expanded', 'false');

    await input.fill('Max');
    await expect(page.locator('.global-search-feedback')).toContainText('搜索中');
    await page.getByRole('button', { name: '清空搜索' }).click();
    await expect(page.locator('.global-search-dropdown')).toHaveCount(0);
    await expect(input).toHaveAttribute('aria-expanded', 'false');

    releasePreload();
    await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('global-search-index-v8')))).toBe(true);
    await expect(page.locator('.global-search-dropdown')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('search-idle.png'), fullPage: true });
    await input.fill('Max');
    await expect(page.getByRole('option', { name: /Max Verstappen/ })).toBeVisible();
    await page.getByRole('button', { name: '清空搜索' }).click();
    await expect(page.locator('.global-search-dropdown')).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(failedRequests).toEqual([]);
  } finally {
    releasePreload();
  }
});

test('global search refreshes a visible result when next-round standings arrive', async ({ page }, testInfo) => {
  await enterAsMember(page);
  const errors: string[] = [];
  const failedRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(request.url()));
  let round = '1';
  let catalogRequests = 0;
  await page.route('**/rest/v1/**', async route => {
    const isDrivers = new URL(route.request().url()).pathname.endsWith('/drivers');
    if (isDrivers) catalogRequests += 1;
    await route.fulfill({ json: isDrivers ? [{
      driver_id: 'charles_leclerc', first_name: 'Charles', last_name: 'Leclerc', code: 'LEC',
      nationality: 'monaco', date_of_birth: '1997-10-16',
    }] : [] });
  });
  await page.route('**/f1-api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const season = path.match(/\/(\d{4})\/driverStandings\.json$/)?.[1];
    const standings = season && round === '2' ? [{
      position: '1', points: '25', wins: '1', Constructors: [],
      Driver: {
        driverId: 'leclerc', givenName: 'Charles', familyName: 'Leclerc', code: 'LEC',
        nationality: 'Monegasque', permanentNumber: '16', dateOfBirth: '1997-10-16',
      },
    }] : [];
    await route.fulfill({ json: { MRData: {
      total: String(standings.length), DriverTable: { Drivers: [] }, ConstructorTable: { Constructors: [] },
      CircuitTable: { Circuits: [] }, RaceTable: { Races: [] }, SeasonTable: { Seasons: [] },
      StandingsTable: { StandingsLists: season ? [{ season, round, DriverStandings: standings }] : [] },
    } } });
  });

  await page.goto('/settings');
  const label = '搜索车手、车队、赛道或赛事';
  await page.getByRole('button', { name: label }).click();
  const input = page.getByRole('combobox', { name: label });
  await input.fill('Charles');
  const option = page.getByRole('option', { name: /Charles Leclerc/ });
  await expect(option).toBeVisible();
  await expect(option).not.toContainText('#16');
  round = '2';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(option).toContainText('#16 LEC');
  await expect(option).toHaveAttribute('id', 'global-search-opt-driver-charles_leclerc');
  expect(catalogRequests).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('search-next-round.png'), fullPage: true });
  expect(errors).toEqual([]);
  expect(failedRequests).toEqual([]);
});
