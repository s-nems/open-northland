import type { Finding } from '@open-northland/editor/check';
import { commitDocumentEdit, createHistory } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT, openMapModel, type TerrainEdit } from '@open-northland/editor/model';
import { isRefusalReason } from '@open-northland/map-format';
import { describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../../../editor/test/fixtures/map.js';
import { CHECK_WORKER_REST_MS, createGameStageCheck } from '../../../../src/editor/check/worker/link.js';
import { FIXTURE_CHECK_CONTENT, inThreadCheck } from '../../support/map-check.js';

/** A node of the fixture's lattice with no object, and a height a cell is raised to. */
const OBJECT_NODE = 2;
const RAISED = 7;
const OTHER_PATTERN = 1;

/** The game's own refusals among what the worker found. */
const refusals = (findings: readonly Finding[]) =>
  findings.filter((finding) => isRefusalReason(finding.check));

function takeUnits(model: MapModel): void {
  commitDocumentEdit(model, createHistory(), {
    stage: 'players',
    subMap: null,
    step: { key: 'players.steps.deleteUnits', params: {} },
    swaps: [
      {
        document: 'script',
        subMap: null,
        base: model.main.script,
        next: { ...model.main.script, units: [] },
        parts: ['units'],
      },
    ],
  });
}

describe('the check worker', () => {
  it("reads the map through the game's stages, kept up with what changed since the last check", async () => {
    const model = openMapModel(openedFixture().map);
    const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, inThreadCheck);
    await check.check();
    expect([refusals(check.findings), check.checkedAt]).toEqual([[], model.generation]);
    takeUnits(model);
    await check.check();
    expect(refusals(check.findings).map((finding) => [finding.check, finding.subject])).toEqual([
      ['playable.personSeatWithoutUnit', { subMap: null, thing: { kind: 'seat', seat: 0 } }],
    ]);
    expect(check.checkedAt).toBe(model.generation);
  });

  it('starts a worker that died again with the map as it stands, and keeps the last findings meanwhile', async () => {
    const model = openMapModel(openedFixture().map);
    const links: { failed: (error: Error) => void }[] = [];
    const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, () => {
      const link = inThreadCheck();
      return {
        ...link,
        listen(take, failed) {
          link.listen(take, failed);
          links.push({ failed });
        },
      };
    });
    takeUnits(model);
    await check.check();
    links[0]?.failed(new Error('gone'));
    await check.check();
    expect([links.length, refusals(check.findings).map((finding) => finding.check)]).toEqual([
      2,
      ['playable.personSeatWithoutUnit'],
    ]);
  });

  it('ends its worker once the map rests, and starts one with the map as it stands at the next check', async () => {
    vi.useFakeTimers();
    try {
      const model = openMapModel(openedFixture().map);
      let starts = 0;
      let ends = 0;
      const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, () => {
        starts += 1;
        return {
          ...inThreadCheck(),
          close: () => {
            ends += 1;
          },
        };
      });
      await check.check();
      vi.advanceTimersByTime(CHECK_WORKER_REST_MS - 1);
      await check.check();
      vi.advanceTimersByTime(CHECK_WORKER_REST_MS - 1);
      expect([starts, ends]).toEqual([1, 0]);
      vi.advanceTimersByTime(1);
      expect(ends).toBe(1);
      takeUnits(model);
      await check.check();
      expect([starts, refusals(check.findings).map((finding) => finding.check)]).toEqual([
        2,
        ['playable.personSeatWithoutUnit'],
      ]);
      check.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the editor as it was when no worker starts, says the check did not run, and starts one later', async () => {
    const model = openMapModel(openedFixture().map);
    let starts = 0;
    const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, () => {
      starts += 1;
      if (starts === 1) throw new Error('the host dropped the worker');
      return inThreadCheck();
    });
    await check.check();
    expect([check.failed, check.findings, check.checkedAt]).toEqual([true, [], null]);
    await check.check();
    expect([check.failed, check.checkedAt]).toEqual([false, model.generation]);
  });

  it('ends the checks a worker still held once a post to it is refused', async () => {
    const model = openMapModel(openedFixture().map);
    let checks = 0;
    // A worker that never answers, and whose second check the browser refuses to post.
    const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, () => ({
      post(request) {
        if (request.kind === 'check' && ++checks === 2) throw new Error('could not be cloned');
      },
      listen: () => undefined,
      close: () => undefined,
    }));
    const ended: string[] = [];
    void check.check().then(() => ended.push('held'));
    await check.check().then(() => ended.push('refused'));
    expect([ended, check.failed]).toEqual([['held', 'refused'], true]);
  });

  it('finds after terrain edits what a worker opened on the edited map finds', async () => {
    const model = openMapModel(openedFixture().map);
    const check = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, inThreadCheck);
    await check.check();
    const step = { name: { key: 'terrain.steps.paint', params: {} }, stage: 'terrain' } as const;
    const edits: readonly ((edit: TerrainEdit) => void)[] = [
      // An object the content does not know, its node's level, then the object taken off again.
      (edit) => edit.set('objectType', OBJECT_NODE, edit.nameIndex('objects', 'mystery 01')),
      (edit) => edit.set('objectLevel', OBJECT_NODE, 2),
      (edit) => edit.set('elevation', 0, RAISED),
      (edit) => edit.set('groundA', 0, OTHER_PATTERN),
      (edit) => edit.set('objectType', OBJECT_NODE, NO_OBJECT),
    ];
    for (const [at, write] of edits.entries()) {
      const edit = model.editTerrain(null);
      write(edit);
      edit.finish(step);
      await check.check();
      const fresh = createGameStageCheck(model, FIXTURE_CHECK_CONTENT, inThreadCheck);
      await fresh.check();
      expect(check.findings, `edit ${at}`).toEqual(fresh.findings);
    }
  });

  it('finds after a stroke of a new water pattern and its undo what a worker opened on the map finds', async () => {
    const model = openMapModel(openedFixture().map);
    const content = {
      ...FIXTURE_CHECK_CONTENT,
      ground: {
        patterns: [{ editName: SEA, logicType: WATER_TYPE }],
        triangleTypes: [{ type: WATER_TYPE, isWater: true, humanCanWalkOn: false }],
      },
    };
    const check = createGameStageCheck(model, content, inThreadCheck);
    await check.check();
    const history = createHistory();
    const step = { name: { key: 'terrain.steps.paint', params: {} }, stage: 'terrain' } as const;
    const edit = model.editTerrain(null);
    const sea = edit.nameIndex('patterns', SEA);
    for (const cell of SEA_CELLS) {
      edit.set('groundA', cell, sea);
      edit.set('groundB', cell, sea);
    }
    const change = edit.finish(step);
    if (change === null) throw new Error('the stroke changes the map');
    history.record(change);
    for (const moment of ['painted', 'undone', 'redone']) {
      if (moment === 'undone') history.undo();
      if (moment === 'redone') history.redo();
      await check.check();
      const fresh = createGameStageCheck(model, content, inThreadCheck);
      await fresh.check();
      expect(check.findings, moment).toEqual(fresh.findings);
    }
  });
});

/** A water pattern the fixture's map does not name yet, its logic type, and the cells it is painted on. */
const SEA = 'sea 01';
const WATER_TYPE = 9;
const SEA_CELLS = [0, 1, 2, 3];
