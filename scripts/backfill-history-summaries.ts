import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { preserveVerifiedDriverSummaries } from '../src/utils/verifiedDriverAdditions.ts';
import { buildHistorySummaryPayloads } from '../src/utils/historySummaryAggregation.ts';
import { loadSummarySourceData, upsertInBatches } from './history-source.ts';

function printHelp(): void {
  console.log(`
Usage:
  npm run backfill:history-summaries
  npm run backfill:history-summaries -- --driver max_verstappen
  npm run backfill:history-summaries -- --constructor ferrari
  npm run backfill:history-summaries -- --driver max_verstappen --constructor ferrari --dry-run

Flags:
  --driver <id>         Refresh only the given driver_id, repeatable
  --constructor <id>    Refresh only the given constructor_id, repeatable
  --dry-run             Build payloads without writing to Supabase
  --help                Show this help message

Environment:
  SUPABASE_URL or VITE_SUPABASE_URL
  SUPABASE_SERVICE_ROLE_KEY (required; never use a browser anon key)
`);
}

function parseArgs(args: string[]): {
  driverIds: string[];
  constructorIds: string[];
  dryRun: boolean;
  help: boolean;
} {
  const driverIds: string[] = [];
  const constructorIds: string[] = [];
  let dryRun = false;
  let help = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--driver') {
      const value = args[index + 1];
      if (value) {
        driverIds.push(value);
        index += 1;
      }
      continue;
    }

    if (arg === '--constructor') {
      const value = args[index + 1];
      if (value) {
        constructorIds.push(value);
        index += 1;
      }
      continue;
    }

    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      help = true;
    }
  }

  return {
    driverIds: [...new Set(driverIds)],
    constructorIds: [...new Set(constructorIds)],
    dryRun,
    help,
  };
}

function createSupabaseAdminClient() {
  const envSupabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const envSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!envSupabaseUrl || !envSupabaseKey) {
    throw new Error('Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running this script.');
  }

  return createClient(envSupabaseUrl, envSupabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function filterDriverSummaries<T extends { driver_id: string }>(rows: T[], driverIds: string[]): T[] {
  if (driverIds.length === 0) {
    return rows;
  }

  const idSet = new Set(driverIds);
  return rows.filter((row) => idSet.has(row.driver_id));
}

function filterConstructorSummaries<T extends { constructor_id: string }>(rows: T[], constructorIds: string[]): T[] {
  if (constructorIds.length === 0) {
    return rows;
  }

  const idSet = new Set(constructorIds);
  return rows.filter((row) => idSet.has(row.constructor_id));
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  const client = createSupabaseAdminClient();

  console.log('Loading source data from Supabase...');
  const sourceData = await loadSummarySourceData(client);
  console.log(`Loaded drivers=${sourceData.drivers.length} constructors=${sourceData.constructors.length} races=${sourceData.races.length} race_results=${sourceData.raceResults.length} qualifying_results=${sourceData.qualifyingResults.length}`);
  console.log(`Loaded official standings drivers=${sourceData.officialDriverStandings?.length || 0} constructors=${sourceData.officialConstructorStandings?.length || 0}`);

  const payloads = buildHistorySummaryPayloads(sourceData);
  payloads.driverSummaries = preserveVerifiedDriverSummaries(payloads.driverSummaries,
    JSON.parse(readFileSync(new URL('../data/reference/verified-driver-additions.json', import.meta.url), 'utf8')));
  const driverSummaries = filterDriverSummaries(payloads.driverSummaries, options.driverIds);
  const constructorSummaries = filterConstructorSummaries(payloads.constructorSummaries, options.constructorIds);

  console.log(`Built driver summaries=${driverSummaries.length} constructor summaries=${constructorSummaries.length}`);

  if (options.dryRun) {
    console.log('Dry run mode, no writes will be sent.');
    console.log('driver sample:', driverSummaries.slice(0, 2).map((item) => item.driver_id));
    console.log('constructor sample:', constructorSummaries.slice(0, 2).map((item) => item.constructor_id));
    return;
  }

  console.log('Writing driver_history_summary...');
  await upsertInBatches(client, 'driver_history_summary', driverSummaries, 'driver_id');

  console.log('Writing constructor_history_summary...');
  await upsertInBatches(client, 'constructor_history_summary', constructorSummaries, 'constructor_id');

  console.log('History summary refresh completed.');
}

main().catch((error) => {
  console.error('History summary refresh failed:');
  console.error(error);
  process.exitCode = 1;
});
