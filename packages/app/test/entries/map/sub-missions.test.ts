import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import type { ContentIr } from '@open-northland/content/ir/rows';
import * as mapLoader from '@open-northland/content/map/loader';
import * as mapsIndex from '@open-northland/content/map/maps-index';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { SUB_MAP_CAMPAIGN_ID } from '@open-northland/map-format';
import {
  exportSaveGame,
  parseSaveGame,
  type SaveGame,
  savedMissionCounters,
  serializeSaveGame,
  withMissionCounters,
} from '@open-northland/sim';
import { sessionMapScript } from '@open-northland/world/game/match/seat-tribes';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorld, restoreMapWorld } from '@open-northland/world/game/world/map-world';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { metaDocument, TINY_FINGERPRINT } from '../../../../content/test/support/catalog-maps.js';
import {
  AUTHORED_MAP_SIDE,
  authoredMapFile,
  decodedTerrain,
} from '../../../../content/test/support/world-maps.js';
import {
  AUTHORED_ENTITIES,
  AUTHORED_ROWS,
  scriptEntities,
} from '../../../../world/test/support/authored-entities.js';
import { loweredScript } from '../../../../world/test/support/lowered-script.js';
import {
  freshSubMission,
  mapSubMissionLoader,
  SubMissionRefused,
  validateSavedMap,
} from '../../../src/entries/map/sub-missions.js';

const inputs = {
  ir: AUTHORED_ROWS as ContentIr,
  content: {},
  params: new URLSearchParams('map=parent&lang=pl'),
};
const source = {
  script: loweredScript({ players: [], diplomacy: [], missions: [] }),
  entities: scriptEntities(AUTHORED_ENTITIES),
};
function parentSave() {
  const { sim } = buildMapWorld({
    ...inputs,
    map: authoredMapFile(),
    entities: scriptEntities(AUTHORED_ENTITIES),
    seed: 7,
    machineSeats: [],
    assistantSeats: [],
    ...NO_RULE_OVERRIDES,
    missions: null,
    progression: null,
  });
  sim.run(5);
  return exportSaveGame(sim, { mapId: 'parent', entry: '?map=parent&lang=pl' });
}

beforeEach(() => {
  vi.spyOn(mapsIndex, 'loadMapList').mockResolvedValue([
    {
      id: 'child',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      campaign: { campaignId: 0, missionId: 91 },
    },
  ]);
  vi.spyOn(mapLoader, 'loadTerrainMap').mockResolvedValue(
    decodedTerrain(AUTHORED_MAP_SIDE, AUTHORED_MAP_SIDE),
  );
  vi.spyOn(mapLoader, 'loadMapScript').mockResolvedValue(source);
});
afterEach(() => vi.restoreAllMocks());

describe('map sub-mission worlds', () => {
  it('resolves campaign zero, embeds a detached parent and returns to its complete save after serialization', async () => {
    const parent = parentSave();
    const load = mapSubMissionLoader(inputs);
    const child = await load({ kind: 'start', campaignId: 0, mapId: 91, mission: 0 }, parent);
    expect(child.header).toMatchObject({ mapId: 'child', mapRulesFingerprint: TINY_FINGERPRINT });
    expect(child.parent).toEqual(parent);
    expect(child.parent).not.toBe(parent);
    const saved = parseSaveGame(JSON.parse(serializeSaveGame(child)));
    const returned = await load({ kind: 'end', mission: 1 }, saved);
    expect(returned).toEqual(parent);
    expect(returned.parent).toBeUndefined();
  });

  it('restarts a sub-mission as its entry started it, the parent kept as it was frozen', async () => {
    const parent = parentSave();
    const child = await mapSubMissionLoader(inputs)(
      { kind: 'start', campaignId: 0, mapId: 91, mission: 0 },
      parent,
    );
    const childPage = { ...inputs, params: new URLSearchParams('map=child&lang=pl') };
    const restarted = await freshSubMission(
      childPage,
      { mapId: 'child', subMapId: null },
      child.header.seed,
      child.parent ?? parent,
    );
    expect(serializeSaveGame(restarted)).toBe(serializeSaveGame(child));
  });

  it('refuses ambiguous or missing target pairs, missing parents and changed terrain before handover', async () => {
    const load = mapSubMissionLoader(inputs);
    const parent = parentSave();
    await expect(load({ kind: 'start', campaignId: 2, mapId: 91, mission: 0 }, parent)).rejects.toThrow(
      'found 0',
    );
    const pair = { campaignId: 0, missionId: 91 };
    vi.mocked(mapsIndex.loadMapList).mockResolvedValue([
      { id: 'child', fingerprint: TINY_FINGERPRINT, minimap: false, campaign: pair },
      { id: 'twin', fingerprint: TINY_FINGERPRINT, minimap: false, campaign: pair },
    ]);
    await expect(load({ kind: 'start', campaignId: 0, mapId: 91, mission: 0 }, parent)).rejects.toThrow(
      'found 2',
    );
    await expect(load({ kind: 'end', mission: 0 }, parent)).rejects.toThrow('No parent');
    await expect(
      validateSavedMap(inputs, { ...parent, header: { ...parent.header, mapFingerprint: 'bad' } }),
    ).rejects.toThrow('mapFingerprint');
  });

  it('refuses a save taken before its map was listed with other rules as one of a changed map', async () => {
    vi.mocked(mapsIndex.loadMapList).mockResolvedValue([
      { id: 'parent', fingerprint: TINY_FINGERPRINT, minimap: false },
    ]);
    const parent = parentSave();
    const takenOn = (mapRulesFingerprint: string) => ({
      ...parent,
      header: { ...parent.header, mapRulesFingerprint },
    });
    await expect(validateSavedMap(inputs, takenOn('e1'.repeat(32)))).rejects.toBeInstanceOf(
      MapChangedSinceSave,
    );
    await expect(validateSavedMap(inputs, takenOn(TINY_FINGERPRINT))).resolves.toBeUndefined();
  });

  it('refuses the return to a parent save taken before its map changed as such', async () => {
    const pair = { campaignId: 0, missionId: 91 };
    vi.mocked(mapsIndex.loadMapList).mockResolvedValue([
      { id: 'child', fingerprint: TINY_FINGERPRINT, minimap: false, campaign: pair },
      { id: 'parent', fingerprint: 'e2'.repeat(32), minimap: false },
    ]);
    const saved = parentSave();
    const parent = { ...saved, header: { ...saved.header, mapRulesFingerprint: TINY_FINGERPRINT } };
    const load = mapSubMissionLoader(inputs);
    const child = await load({ kind: 'start', campaignId: 0, mapId: 91, mission: 0 }, parent);
    await expect(load({ kind: 'end', mission: 1 }, child)).rejects.toBeInstanceOf(MapChangedSinceSave);
  });

  it('passes a scene save without fetching map content: a scene builds its world from code', async () => {
    const parent = parentSave();
    await expect(
      validateSavedMap(inputs, { ...parent, header: { ...parent.header, mapId: 'scene:goods-catalog' } }),
    ).resolves.toBeUndefined();
    expect(mapLoader.loadTerrainMap).not.toHaveBeenCalled();
  });

  describe('a sub-map of the running map', () => {
    const SUB_MAPS = ['s1', 's2'] as const;
    const start = (place: number) =>
      ({ kind: 'start', campaignId: SUB_MAP_CAMPAIGN_ID, mapId: place, mission: 0 }) as const;
    beforeEach(() => {
      vi.spyOn(mapLoader, 'loadMapMeta').mockResolvedValue(
        metaDocument('parent', { subMaps: SUB_MAPS.map((id) => ({ id, title: { pol: id } })) }),
      );
    });

    it('plays the sub-map its place names inside the map, and returns to the map', async () => {
      const parent = parentSave();
      const load = mapSubMissionLoader(inputs);
      const child = await load(start(2), parent);
      expect(child.header).toMatchObject({ mapId: 'parent', subMapId: 's2' });
      expect(new URLSearchParams(child.header.entry ?? '')).toEqual(
        new URLSearchParams('map=parent&lang=pl&subMap=s2'),
      );
      expect(mapLoader.loadTerrainMap).toHaveBeenLastCalledWith('parent', expect.any(Function), 's2');
      expect(mapLoader.loadMapScript).toHaveBeenLastCalledWith(
        'parent',
        inputs.ir,
        expect.any(Function),
        's2',
      );
      await validateSavedMap(inputs, child);
      expect(mapLoader.loadTerrainMap).toHaveBeenLastCalledWith('parent', expect.any(Function), 's2');
      expect(
        await load({ kind: 'end', mission: 1 }, parseSaveGame(JSON.parse(serializeSaveGame(child)))),
      ).toEqual(parent);
      expect(mapLoader.loadTerrainMap).toHaveBeenLastCalledWith('parent', expect.any(Function), null);
    });

    it('refuses a place the map lists no sub-map at, and a start of a world already running', async () => {
      const load = mapSubMissionLoader(inputs);
      const parent = parentSave();
      const refusal = (promise: Promise<unknown>) =>
        promise.then(
          () => null,
          (err: unknown) => (err instanceof SubMissionRefused ? err.reason : err),
        );
      expect(await refusal(load(start(SUB_MAPS.length + 1), parent))).toBe('unlistedSubMap');
      const first = await load(start(1), parent);
      const second = await load(start(2), first);
      expect(await refusal(load(start(1), second))).toBe('running');
      expect(await refusal(load(start(2), second))).toBe('running');
      vi.mocked(mapsIndex.loadMapList).mockResolvedValue([
        {
          id: 'parent',
          fingerprint: TINY_FINGERPRINT,
          minimap: false,
          campaign: { campaignId: 0, missionId: 92 },
        },
      ]);
      expect(await refusal(load({ kind: 'start', campaignId: 0, mapId: 92, mission: 0 }, parent))).toBe(
        'running',
      );
    });

    describe('with counters the map shares', () => {
      const COUNT = 0;
      const BONUS = 1;
      /** Each script's own counter stands after the shared ones. */
      const OWN = 2;
      const SHIELD = 2;
      const TICKS_PAST_TWO_PASSES = 80;
      const travel = (place: number) =>
        ({ opcode: 'StartSubMission', campaignId: SUB_MAP_CAMPAIGN_ID, mapId: place }) as const;
      const counterIs = (counter: number, value: number) =>
        ({ opcode: 'CounterIs', counter, comparison: 'equal', value }) as const;
      const setCounter = (counter: number, value: number) =>
        ({ opcode: 'SetCounter', counter, value }) as const;
      const SCRIPTS = {
        main: [{ active: true, goals: [], results: [travel(1), setCounter(COUNT, 5), setCounter(OWN, 1)] }],
        // The cave names the count alone, and goes on only with the one the main map sent.
        s1: [
          {
            active: true,
            goals: [counterIs(COUNT, 5)],
            results: [{ opcode: 'AddToCounter', counter: COUNT, amount: 1 }, travel(2)],
          },
          { active: true, goals: [counterIs(BONUS, SHIELD)], results: [{ opcode: 'EndSubMission' }] },
        ],
        s2: [
          {
            active: true,
            goals: [counterIs(COUNT, 6)],
            results: [setCounter(BONUS, SHIELD), setCounter(OWN, 9), { opcode: 'EndSubMission' }],
          },
        ],
      } as const;
      beforeEach(() => {
        vi.mocked(mapLoader.loadMapScript).mockImplementation(async (_id, _ir, _fetch, subMap = null) => ({
          ...source,
          script: {
            ...loweredScript({ players: [], diplomacy: [], missions: SCRIPTS[(subMap ?? 'main') as 'main'] }),
            counters: [0, 0, 0],
            sharedCounters: 2,
          },
        }));
      });

      /** `save` played on to its next hand-over, as the save the page takes there. */
      async function playedOn(save: SaveGame) {
        const subMap = save.header.subMapId as 's1' | 's2' | null;
        const lowered = await mapLoader.loadMapScript('parent', inputs.ir, undefined, subMap);
        if (lowered === null) throw new Error('no script');
        const { sim } = restoreMapWorld(
          {
            ...inputs,
            map: authoredMapFile(),
            entities: source.entities,
            script: sessionMapScript(mapSession(inputs.params, []), lowered.script, inputs.ir).world,
            ...(save.header.mapRulesFingerprint === null
              ? {}
              : { mapRulesFingerprint: save.header.mapRulesFingerprint }),
          },
          parseSaveGame(JSON.parse(serializeSaveGame(save))),
        );
        for (let tick = 0; tick < TICKS_PAST_TWO_PASSES; tick++) {
          sim.step();
          const event = sim.events.current().find((each) => each.kind === 'missionSubMission');
          if (event === undefined) continue;
          const taken = exportSaveGame(sim, {
            mapId: 'parent',
            ...(subMap === null ? {} : { subMapId: subMap }),
            entry: save.header.entry ?? '',
            ...(save.parent === undefined ? {} : { parent: save.parent }),
          });
          return { transition: event.transition, save: taken };
        }
        throw new Error(`${subMap ?? 'the main map'} hands over to nothing`);
      }

      async function started() {
        const session = mapSession(inputs.params, []);
        const lowered = await mapLoader.loadMapScript('parent', inputs.ir);
        if (lowered === null) throw new Error('no script');
        const { sim } = buildMapWorld({
          ...inputs,
          map: authoredMapFile(),
          entities: source.entities,
          script: sessionMapScript(session, lowered.script, inputs.ir).world,
          seed: 7,
          machineSeats: [],
          assistantSeats: [],
          ...NO_RULE_OVERRIDES,
          progression: null,
        });
        return playedOn(exportSaveGame(sim, { mapId: 'parent', entry: '?map=parent&lang=pl' }));
      }

      it('carries them down through nested sub-maps and back up, and leaves each script its own', async () => {
        const load = mapSubMissionLoader(inputs);
        const main = await started();
        expect(savedMissionCounters(main.save)).toEqual([5, 0, 1]);
        const cave = await playedOn(await load(main.transition, main.save));
        const deeper = await playedOn(await load(cave.transition, cave.save));
        const backInCave = await load(deeper.transition, deeper.save);
        expect(savedMissionCounters(backInCave)).toEqual([6, SHIELD, 0]);
        const end = await playedOn(backInCave);
        const backHome = await load(end.transition, end.save);
        expect(savedMissionCounters(backHome)).toEqual([6, SHIELD, 1]);
        expect(backHome.header).toEqual(main.save.header);
      });

      it('starts a sub-map played again from the values it was entered with', async () => {
        const main = await started();
        const child = await mapSubMissionLoader(inputs)(main.transition, main.save);
        const { save } = await playedOn(child);
        if (save.parent === undefined) throw new Error('the cave keeps its parent');
        const again = await freshSubMission(
          inputs,
          { mapId: 'parent', subMapId: 's1' },
          child.header.seed,
          save.parent,
        );
        expect(serializeSaveGame(again)).toBe(serializeSaveGame(child));
      });

      it('leaves a separate map the counters of its own script', async () => {
        const main = await started();
        const pair = { kind: 'start', campaignId: 0, mapId: 91, mission: 0 } as const;
        const child = await mapSubMissionLoader(inputs)(pair, withMissionCounters(main.save, [5, SHIELD]));
        const { save } = await playedOn(child);
        expect(savedMissionCounters(save)).toEqual([5, 0, 1]);
      });
    });

    it('refuses a save that names no sub-map id', async () => {
      const parent = parentSave();
      await expect(
        validateSavedMap(inputs, { ...parent, header: { ...parent.header, subMapId: '../maps/x' } }),
      ).rejects.toThrow('names no sub-map');
    });
  });
});
