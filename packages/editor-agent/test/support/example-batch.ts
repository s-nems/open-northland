import { APPLY_EDITS_DESCRIPTION } from '../../src/edits/index.js';

const EXAMPLE_LINE = /^Example: (.+)$/m;

/** The batch the description of `apply_edits` shows the agent, as it reads it there. */
export const EXAMPLE_BATCH: Readonly<Record<string, unknown>> = JSON.parse(
  EXAMPLE_LINE.exec(APPLY_EDITS_DESCRIPTION)?.[1] ?? 'null',
);
