import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Stands in for the re-run program: `job.match` says how this one behaves.
const PLAYS = {
  looksAround: ({ recording }) => {
    const tried = [
      () => readFileSync(recording) && 'recording',
      () => readdirSync(dirname(recording)),
      () => execFileSync(process.execPath, ['--version']),
    ];
    const note = tried.map((look) => {
      try {
        return look();
      } catch ({ code }) {
        return code;
      }
    });
    process.send({ kind: 'refused', note: note.join(', ') });
  },
  answers: () => process.send({ kind: 'refused', note: JSON.stringify(process.env) }),
  crashes: () => process.exit(3),
  isKilled: () => process.kill(process.pid, 'SIGKILL'),
  neverEnds: () => {
    for (;;);
  },
  fillsItsHeap: () => {
    const held = [];
    for (;;) held.push({ more: held.length, and: [held.length] });
  },
};
process.once('message', (job) => PLAYS[job.match](job));
