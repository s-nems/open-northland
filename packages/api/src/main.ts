import { join } from 'node:path';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { loadTranslationOverlays } from '@open-northland/translations';
import { AUTH_PREFIX, Auth } from './auth/auth.js';
import { DELETED_ACCOUNTS_NAME, DeletedAccounts } from './auth/deleted-accounts.js';
import { outsideProviders } from './auth/outside/providers.js';
import { normalizeRecords } from './catalog/normalize.js';
import { parseCatalog } from './catalog/snapshot.js';
import { CatalogSync, downloadsOf } from './catalog/sync.js';
import { apiConfigFromEnvironment } from './config.js';
import { ConversionService } from './conversion/service.js';
import { ConversionStore } from './conversion/store.js';
import { viewConverter } from './conversion/view.js';
import { WorkerArchiveConverter } from './conversion/worker-converter.js';
import { DATABASE_FILE, openDatabase } from './db/database.js';
import { JsonRoutes } from './http/json-routes.js';
import { PublicReads } from './http/public-reads.js';
import { errorMessage, logLine } from './log.js';
import { LogMailer } from './mail/log-mailer.js';
import { ResendMailer } from './mail/resend.js';
import { WatchedMailer } from './mail/watched-mailer.js';
import { NEWS_FILE_NAME } from './news/document.js';
import { NewsFile } from './news/news-file.js';
import { OnlineCount } from './online/online-count.js';
import { RANKED_MAX_AGE_SECONDS, RANKED_PREFIX, RANKED_READS, Ranked } from './ranked/ranked.js';
import { bundledRerunner } from './ranked/rerun/program.js';
import { RankedService } from './ranked/service.js';
import { closedSettings, RANKED_SETTINGS_NAME, RankedSettingsSource } from './ranked/settings.js';
import { ReportEndpoint } from './reports/endpoint.js';
import { type ApiServer, startApiServer } from './server.js';
import { DataStore } from './store.js';

let stopAll: () => Promise<void>;
try {
  const config = apiConfigFromEnvironment(process.env, process.cwd());
  const { database, migrated } = openDatabase(join(config.accounts.dbDir, DATABASE_FILE));
  if (migrated.length > 0) logLine('database migrated', { steps: migrated });
  const deletedAccounts = new DeletedAccounts(join(config.accounts.dbDir, DELETED_ACCOUNTS_NAME), logLine);
  deletedAccounts.catchUp(database);
  const { enabled: accounts, outside, mail } = config.accounts;
  const sender = mail === 'log' ? new LogMailer(logLine) : mail && new ResendMailer(mail, fetch);
  const mailer = sender && new WatchedMailer(sender);
  const auth = new Auth({
    ...config.accounts,
    trustForwardedFor: config.clients.trustForwardedFor,
    providers: outsideProviders(outside, fetch),
    mailer,
    database,
    deletedAccounts,
    log: logLine,
  });
  const settings = new RankedSettingsSource(join(config.accounts.dbDir, RANKED_SETTINGS_NAME), logLine);
  const ranked = new RankedService({
    ...config.ranked,
    ranked: new Ranked({ database, settings: accounts ? settings : closedSettings(settings) }),
    auth,
    keyDir: config.accounts.dbDir,
    rerunner: bundledRerunner(),
    fetch,
    log: logLine,
  });
  await ranked.start();
  const routes = new JsonRoutes({
    ...config.clients,
    prefixes: [AUTH_PREFIX],
    routes: [...auth.routes, ...ranked.routes],
    log: logLine,
  });
  const reads = new PublicReads({
    prefix: RANKED_PREFIX,
    reads: ranked.reads,
    maxAgeSeconds: RANKED_MAX_AGE_SECONDS,
    budget: RANKED_READS,
    trustForwardedFor: config.clients.trustForwardedFor,
  });
  const store = new DataStore(config.dataDir);
  await store.init();
  const { maps: mapOverlays } = await loadTranslationOverlays();
  const converter = await viewConverter(
    config.dataDir,
    IR_VERSION,
    (view) => new WorkerArchiveConverter(view, config.convertTimeoutMs),
    logLine,
  );
  let server: ApiServer | null = null;
  const conversions = new ConversionService({
    store: new ConversionStore(config.dataDir, { irVersion: IR_VERSION, mapFormat: MAP_FORMAT_VERSION }),
    fetch,
    converter,
    mapOverlays,
    concurrency: config.convertConcurrency,
    publish: (snapshot) => server?.publish(snapshot),
    log: logLine,
  });
  await conversions.init();
  const reports = await ReportEndpoint.open({ ...config.clients, ...config.reports }, logLine);
  server = await startApiServer({
    ...config,
    store,
    content: conversions,
    files: conversions,
    reports,
    mail: mailer,
    news: new NewsFile(join(config.dataDir, NEWS_FILE_NAME), logLine),
    online: new OnlineCount(config.relayHealthUrls, fetch, logLine),
    routes,
    reads,
    ranked,
    log: logLine,
  });
  // The last good catalogue serves at once and converts from the kept archives; the first sync
  // replaces it when it completes. Its download URLs come from the raw pages it was made from.
  const stored = await store.readCatalog();
  if (stored !== null) {
    try {
      const catalog = parseCatalog(stored.text);
      const updatedAt = new Map(catalog.map((entry) => [entry.id, entry.updatedAt]));
      const records = normalizeRecords(await store.readRawRecords(), config.upstream).records.filter(
        ({ entry }) => updatedAt.get(entry.id) === entry.updatedAt,
      );
      conversions.setCatalog({ catalog, downloads: downloadsOf(records), syncedAt: stored.writtenAt });
    } catch (error) {
      logLine('stored catalogue refused', { error: errorMessage(error) });
    }
  }
  const sync = new CatalogSync(
    { fetch, upstream: config.upstream, store, log: logLine },
    config.syncIntervalMs,
    (synced) => conversions.setCatalog(synced),
  );
  sync.start();
  logLine('started', {
    dataDir: config.dataDir,
    upstream: config.upstream,
    relays: config.relayHealthUrls,
    syncIntervalMs: config.syncIntervalMs,
    convertConcurrency: config.convertConcurrency,
    reportsDir: config.reports.dir,
    dbDir: config.accounts.dbDir,
    accounts,
    outsideLogins: Object.keys(outside?.clients ?? {}),
    mail: mail === null || mail === 'log' ? mail : 'resend',
    recordingsDir: config.ranked.recordingsDir,
    rankedRelays: config.ranked.relays.map(({ id }) => id),
    rankedNotices: config.ranked.notices !== null,
    rankedReruns: config.ranked.reruns !== null,
    trustForwardedFor: config.clients.trustForwardedFor,
    irVersion: IR_VERSION,
    mapFormat: MAP_FORMAT_VERSION,
    overlaidMaps: mapOverlays.size,
  });
  const running = server;
  stopAll = async () => {
    await Promise.all([running.close(), sync.stop(), conversions.stop()]);
    await reports.close();
    await Promise.all([routes.idle(), ranked.link.idle(), ranked.close()]);
    database.close();
  };
} catch (error) {
  logLine('start failed', { error: errorMessage(error) });
  process.exit(1);
}

const stop = (signal: string): void => {
  logLine('stopping', { signal });
  stopAll().then(
    () => process.exit(0),
    (error: unknown) => {
      logLine('stop failed', { error: errorMessage(error) });
      process.exit(1);
    },
  );
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
