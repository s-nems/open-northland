import { describe, expect, it } from 'vitest';
import { type Reopening, reopenView, scopeRequests } from '../../../../src/entries/editor/view/reopen.js';

const NEXT: Reopening = {
  subMap: null,
  camera: { x: 10, y: 20, scale: 1 },
  notice: { text: 'grown', undo: true },
  landing: null,
};
const RESTORED: Reopening = {
  subMap: null,
  camera: { x: 5, y: 5, scale: 1 },
  notice: { text: 'taken back', undo: false },
  landing: null,
};

/** What a reopening did, in order, with the builds answering from `builds`: true, false, or a throw. */
async function reopened(builds: readonly (boolean | 'throws')[]) {
  const done: string[] = [];
  let at = 0;
  const stands = await reopenView(NEXT, RESTORED, {
    show: async (reopening) => {
      done.push(`show ${reopening.notice?.text}`);
      const build = builds[at++];
      if (build === 'throws') throw new Error('no world');
      return build ?? true;
    },
    takeBack: () => done.push('take back'),
    halt: () => done.push('halt'),
    warn: () => done.push('warn'),
  });
  return { stands, done };
}

describe('a view built anew', () => {
  it('opens where the step put the terrain, and answers a boot the content halted', async () => {
    expect(await reopened([true])).toEqual({ stands: true, done: ['show grown'] });
    expect(await reopened([false])).toEqual({ stands: false, done: ['show grown'] });
  });

  it('takes the step back when its build fails, and builds the map before it, which says so', async () => {
    expect(await reopened(['throws', true])).toEqual({
      stands: true,
      done: ['show grown', 'warn', 'take back', 'show taken back'],
    });
  });

  it('halts when the map before fails to build too', async () => {
    expect(await reopened(['throws', 'throws'])).toEqual({
      stands: false,
      done: ['show grown', 'warn', 'take back', 'show taken back', 'warn', 'halt'],
    });
  });
});

describe('requests to build the view anew', () => {
  it('build the last request of a task once it ends, and none made after the build began', async () => {
    const built: string[] = [];
    const requests = scopeRequests((asked: string) => built.push(asked));
    requests.ask('first');
    requests.ask('deleted, with undo');
    expect(built).toEqual([]);
    await new Promise((done) => setTimeout(done));
    requests.ask('too late');
    await new Promise((done) => setTimeout(done));
    expect(built).toEqual(['deleted, with undo']);
  });

  it("take the view's own word that its sub-map went only while nothing else is asked", async () => {
    const built: string[] = [];
    const named = scopeRequests((asked: string) => built.push(asked));
    named.ask('undone: new sub-map');
    named.askUnlessAsked('gone');
    const plain = scopeRequests((asked: string) => built.push(asked));
    plain.askUnlessAsked('gone');
    await new Promise((done) => setTimeout(done));
    expect(built).toEqual(['undone: new sub-map', 'gone']);
  });
});
