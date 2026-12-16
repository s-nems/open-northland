import type { Check, Finding } from '@open-northland/editor/check';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../editor/test/fixtures/map.js';
import { createMapProblems } from '../../src/check/problems.js';
import type { GameStageCheck } from '../../src/check/worker/link.js';

const MAP_SUBJECT = { subMap: null, thing: { kind: 'map' } } as const;

/** The game's stages as a list the test sets, answering at once for the map as it stands, `omitted`
 *  findings past those they list. */
function gameOf(model: MapModel, findings: Finding[] = [], omitted = 0): GameStageCheck & { asked: number } {
  let checkedAt: number | null = null;
  return {
    asked: 0,
    get findings() {
      return findings;
    },
    get checkedAt() {
      return checkedAt;
    },
    omitted,
    failed: false,
    async check() {
      this.asked += 1;
      checkedAt = model.generation;
    },
    dispose: () => undefined,
  };
}

/** A warning on the map while its title has `word`, read on the page. */
const titled = (word: string): Check<MapModel> => ({
  ids: ['rules.endingFolderGone'],
  run: (model) =>
    Object.values(model.meta.title).some((title) => title?.includes(word))
      ? [
          {
            check: 'rules.endingFolderGone',
            subject: MAP_SUBJECT,
            message: { key: 'check.problems.rules.endingFolderGone', params: {} },
            fix: null,
          },
        ]
      : [],
});

function retitle(model: MapModel, title: string): void {
  model.setMeta({ ...model.meta, title: { pol: title } }, ['texts']);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the map problems', () => {
  it("lists the game's refusals beside the editor's own rows and reruns a check whose parts changed", async () => {
    const model = openMapModel(openedFixture().map);
    const refusal: Finding = {
      check: 'playable.noPersonSeat',
      subject: MAP_SUBJECT,
      message: { key: 'playable.noPersonSeat', params: {} },
      fix: null,
      stage: 'players',
    };
    const problems = createMapProblems({
      model,
      history: createHistory(),
      checks: [titled('Stara')],
      game: gameOf(model, [refusal]),
    });
    retitle(model, 'Stara mapa');
    const rows = await problems.settled();
    expect(rows.map((row) => [row.check, row.section])).toEqual([
      ['playable.noPersonSeat', 'blocks'],
      ['rules.endingFolderGone', 'warning'],
    ]);
    retitle(model, 'Nowa mapa');
    expect(problems.rows().map((row) => row.check)).toEqual(['playable.noPersonSeat']);
    problems.dispose();
  });

  it("asks the game's stages once the map rests, and settles at once when asked", async () => {
    vi.useFakeTimers();
    const model = openMapModel(openedFixture().map);
    const game = gameOf(model);
    const problems = createMapProblems({ model, history: createHistory(), checks: [], game });
    await vi.runAllTimersAsync();
    const opened = game.asked;
    retitle(model, 'A');
    retitle(model, 'B');
    expect(game.asked).toBe(opened);
    await vi.runAllTimersAsync();
    expect(game.asked).toBe(opened + 1);
    retitle(model, 'C');
    await problems.settled();
    expect([game.asked, game.checkedAt]).toEqual([opened + 2, model.generation]);
    problems.dispose();
  });

  it('keeps for a save the marks whose warning still fires, each once', async () => {
    const model = openMapModel(openedFixture().map);
    const problems = createMapProblems({
      model,
      history: createHistory(),
      checks: [titled('Stara')],
      game: gameOf(model),
    });
    retitle(model, 'Stara mapa');
    const firing = { check: 'rules.endingFolderGone', target: { kind: 'map' } } as const;
    const gone = { check: 'rules.endingFolderGone', target: { kind: 'id', id: 'r9' } } as const;
    expect(problems.keptMarks([firing, gone, firing])).toEqual([firing]);
    retitle(model, 'Nowa mapa');
    expect(problems.keptMarks([firing])).toEqual([]);
    problems.dispose();
  });

  it('keeps the marks of a check that cannot tell yet, as one before its measure ended', async () => {
    const model = openMapModel(openedFixture().map);
    let known = false;
    const problems = createMapProblems({
      model,
      history: createHistory(),
      checks: [{ ...titled('Stara'), known: () => known }],
      game: gameOf(model),
    });
    await problems.settled();
    const mark = { check: 'rules.endingFolderGone', target: { kind: 'map' } } as const;
    expect(problems.keptMarks([mark])).toEqual([mark]);
    known = true;
    expect(problems.keptMarks([mark])).toEqual([]);
    problems.dispose();
  });

  it("keeps a mark of the game's stages until their answer reads the map as it stands", async () => {
    const model = openMapModel(openedFixture().map);
    const misread = { check: 'rules.repeatWithoutPause', target: { kind: 'id', id: 'r5' } } as const;
    const game = gameOf(model);
    // The stages answer when the test lets them, as a worker answers after its round trip.
    let answer: () => void = () => undefined;
    const answered = gameOf(model);
    const late: GameStageCheck = {
      ...game,
      get findings() {
        return answered.findings;
      },
      get checkedAt() {
        return answered.checkedAt;
      },
      check: () =>
        new Promise<void>((resolve) => {
          answer = () => void answered.check().then(resolve);
        }),
    };
    const problems = createMapProblems({ model, history: createHistory(), checks: [], game: late });
    // A save right after opening, before the stages answered.
    expect(problems.keptMarks([misread])).toEqual([misread]);
    const settled = problems.settled();
    answer();
    await settled;
    expect(problems.keptMarks([misread])).toEqual([]);
    problems.dispose();
  });

  it('keeps every mark while the game lists fewer findings than it found, and says how many it left out', async () => {
    const model = openMapModel(openedFixture().map);
    const misread = { check: 'rules.repeatWithoutPause', target: { kind: 'id', id: 'r5' } } as const;
    const problems = createMapProblems({
      model,
      history: createHistory(),
      checks: [],
      game: gameOf(model, [], 7),
    });
    await problems.settled();
    expect([problems.keptMarks([misread]), problems.health()]).toEqual([
      [misread],
      { omitted: 7, failed: false },
    ]);
    problems.dispose();
  });

  it('marks a warning row intended in the map as one step, and the undo takes the mark back', async () => {
    const model = openMapModel(openedFixture().map);
    const history = createHistory();
    const problems = createMapProblems({ model, history, checks: [titled('Stara')], game: gameOf(model) });
    retitle(model, 'Stara mapa');
    const [warning] = await problems.settled();
    if (warning === undefined) throw new Error('no warning row');
    expect(problems.setIntended(warning, true)).toBe(true);
    expect([model.editor.intended, problems.rows().map((row) => row.section)]).toEqual([
      [{ check: 'rules.endingFolderGone', target: { kind: 'map' } }],
      ['intended'],
    ]);
    history.undo();
    expect([model.editor.intended, problems.rows().map((row) => row.section)]).toEqual([[], ['warning']]);
    problems.dispose();
  });
});
