import { writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { errorMessage } from '../../../log.js';
import { OOM_SCORE_FILE, type RerunJob, type RerunReport } from '../report.js';
import { rerun } from './rerun.js';

/** The first the kernel of a crowded machine ends, long before the server. */
const FIRST_TO_GO = '1000';

// Players wait for the server and nobody for this process. A system that refuses either runs it as it is.
try {
  setPriority(constants.priority.PRIORITY_LOW);
} catch {}
try {
  writeFileSync(OOM_SCORE_FILE, FIRST_TO_GO);
} catch {}

// One job, sent by `RerunProcess`; the process ends with it, or with its parent.
process.once('message', (job: RerunJob) => {
  const answer = (report: RerunReport): void => {
    process.send?.(report);
  };
  rerun(job).then(answer, (error: unknown) => answer({ kind: 'unfinished', note: errorMessage(error) }));
});
process.on('disconnect', () => process.exit());
