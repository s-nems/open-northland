import { userInfo } from 'node:os';
import { join } from 'node:path';
import { AccountStore } from '../auth/accounts.js';
import { DELETED_ACCOUNTS_NAME, DeletedAccounts } from '../auth/deleted-accounts.js';
import { apiConfigFromEnvironment } from '../config.js';
import { DATABASE_FILE } from '../db/database.js';
import { errorMessage, type Log } from '../log.js';
import { Ranked } from '../ranked/ranked.js';
import { RANKED_SETTINGS_NAME, RankedSettingsSource } from '../ranked/settings.js';
import { openServedDatabase } from './open.js';
import { runCommand, usage } from './run.js';

/** `node packages/api/dist/admin/main.js <command>`: the operator's commands, on the database of a server
 *  that may run meanwhile. */
const complain = (message: string): void => {
  process.stderr.write(`${message}\n`);
};
const print = (lines: readonly string[]): void => {
  process.stdout.write(lines.map((line) => `${line}\n`).join(''));
};

async function run(argv: readonly string[]): Promise<void> {
  const config = apiConfigFromEnvironment(process.env, process.cwd());
  const { dbDir } = config.accounts;
  const database = openServedDatabase(join(dbDir, DATABASE_FILE));
  const tell: Log = (event, fields) => complain(`${event}: ${JSON.stringify(fields)}`);
  try {
    const settingsPath = join(dbDir, RANKED_SETTINGS_NAME);
    const ranked = new Ranked({
      database,
      settings: new RankedSettingsSource(settingsPath, tell),
    });
    const deletedAccounts = new DeletedAccounts(join(dbDir, DELETED_ACCOUNTS_NAME), tell);
    const accounts = new AccountStore(database, ranked.now, deletedAccounts);
    const { recordingsDir, reruns } = config.ranked;
    const desk = { database, ranked, settingsPath, recordingsDir, accounts, reruns: reruns !== null };
    print(await runCommand(desk, argv, process.env.API_OPERATOR?.trim() || userInfo().username));
  } finally {
    database.close();
  }
}

const argv = process.argv.slice(2);
try {
  if (argv.length === 0 || argv[0] === 'help') print(usage());
  else await run(argv);
} catch (error) {
  complain(errorMessage(error));
  process.exitCode = 1;
}
