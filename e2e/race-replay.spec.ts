import { test, expect, type Page } from '@playwright/test';
import { enterAsGuest, enterAsMember, testSession } from './auth-fixtures';

const endpoint = '**/storage/v1/object/authenticated/fastf1-private/2024/1/R-replay.json';
const driver = {
  id:'AAA', name:'Driver A', team:'Ferrari', grid:1, end:[65,130], finish:130, retired:false, dns:false,
  pit:[], tyres:[[1,1,'M']], feed:[[0,1,null,null]], lapTimes:[65,65], samples:Buffer.alloc(521*8).toString('base64'),
};
const fixture = {
  version:1, season:'2024', round:'1', session:'R', duration:130, step:0.25,
  flags:[[12,35,'SC'],[40,53,'RED']], laps:[65,130],
  track:Array.from({length:40}, (_,i)=>[30+20*Math.cos(i/6),30+20*Math.sin(i/6)]), turns:[], pit:[],
  cars:[driver,{...driver,id:'BBB',grid:2,feed:[[0,2,null,null]]}],
};

async function calendar(page: Page) {
  await page.route('**/rest/v1/**', route=>route.fulfill({ json:[] }));
  await page.route('**/f1-api/**',route=>route.fulfill({json:{MRData:{
    total:/\/2024\.json/.test(route.request().url()) ? '1' : '0', RaceTable:{Races:[{season:'2024',round:'1',raceName:'Bahrain Grand Prix',
      date:'2024-03-02',time:'15:00:00Z',Circuit:{circuitId:'bahrain',circuitName:'Bahrain International Circuit',
        Location:{locality:'Sakhir',country:'Bahrain',lat:'26',long:'50'}}}]},
    SeasonTable:{Seasons:[{season:'2024'}]}, StandingsTable:{StandingsLists:[]},
  }}}));
}

test('guest sees a login prompt and never downloads a private replay', async ({page})=>{
  await enterAsGuest(page);
  await calendar(page);
  let requests = 0;
  await page.route(endpoint, route=>{ requests++; return route.abort(); });
  await page.goto('/races/1/replay?season=2024');
  await expect(page.getByRole('heading',{name:'登录后查看比赛回放'})).toBeVisible();
  expect(requests).toBe(0);
});

test('race replay loads on demand, retries missing or invalid snapshots and seeks by flag and lap', async ({page})=>{
  await enterAsMember(page);
  await calendar(page);
  let requests = 0;
  await page.route(endpoint, route=>{
    expect(route.request().headers().authorization).toBe('Bearer ' + testSession.access_token);
    requests++;
    if (requests === 1) return route.fulfill({status:204});
    if (requests === 2) return route.fulfill({json:{...fixture,round:'2'}});
    return route.fulfill({json:fixture});
  });
  await page.goto('/races/1/results?season=2024');
  const tab = page.getByRole('tab',{name:/比赛回放/});
  await expect(tab).toBeAttached();
  expect(requests).toBe(0);
  await tab.focus();
  await tab.press('Enter');
  await expect(page).toHaveURL(/\/races\/1\/replay\?season=2024/);
  await expect(page.getByText(/本站暂无完整/)).toBeVisible();
  await page.locator('.rp-status button').click();
  await expect(page.getByText(/回放读取失败/)).toBeVisible();
  await page.locator('.rp-status button').click();
  await expect(page.locator('.rp-track')).toBeVisible();
  await page.locator('.rp-events button').filter({hasText:'安全车'}).click();
  await expect(page.locator('.rp-signal')).toHaveText('安全车');
  await page.getByRole('button',{name:'下一圈'}).click();
  await expect(page.locator('.rp-lap strong')).toHaveText('02');
  await page.getByRole('button',{name:'播放',exact:true}).click();
  await page.getByRole('button',{name:'暂停'}).click();
  await page.locator('.rp-driver').last().click();
  await expect(page.locator('.rp-focus')).toHaveCount(1);
  await expect(page.locator('.race-command-snapshot')).toHaveCount(0);
  expect(requests).toBe(3);
});
