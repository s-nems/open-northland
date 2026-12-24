// Stands in for the re-run program: `job.match` says how this one behaves.
const PLAYS = {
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
process.once('message', ({ match }) => PLAYS[match]());
