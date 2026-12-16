import { diag } from '@open-northland/platform/log';
import { alreadyReported, reportError, reportErrorOf } from '../../diag/capture/report-error.js';
import { reportProblem } from '../../diag/report/problem.js';

/** A frame threw, and its loop stopped for good: a frame that threw midway leaves the view half
 *  updated, and a failed driver throws again on every advance, so a loop going on would draw a broken
 *  world or report the same error sixty times a second. A worker's error that failed the driver was
 *  reported as that worker's. `stage` names the part of the frame that was running. */
export function frameFailed(error: unknown, stage: string): void {
  if (!alreadyReported(error)) {
    reportError('main', error, { facts: { frameStage: stage }, fatal: true });
    return;
  }
  // Reported already, perhaps as a worker's error the game outlived: the stop itself must still show.
  diag.error('crash', `the frame loop stopped in ${stage}`);
  reportProblem({
    trigger: 'error',
    error: reportErrorOf('main', error),
    facts: { frameStage: stage },
    fatal: true,
    reported: true,
  });
}
