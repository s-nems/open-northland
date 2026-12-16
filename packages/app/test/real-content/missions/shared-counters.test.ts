import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import * as mapLoader from '@open-northland/content/map/loader';
import { mapLobbySlots, type SubMapId } from '@open-northland/data';
import { exportSaveGame, parseSaveGame, type SaveGame, serializeSaveGame } from '@open-northland/sim';
import { writeMapOptionsParam } from '@open-northland/world/game/match/map-options';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapSubMissionLoader } from '../../../src/entries/map/sub-missions.js';
import { hasRealIr, loadContentUnderTest, rawIrUnderTest } from '../helpers.js';
import { createLog, personsOf, run, SECOND, teleport } from '../playtest/drive.js';
import {
  CAVE,
  COUNTER,
  GUARDS,
  PEOPLE_AT_ENTRANCE,
  REWARD_MEN,
  sharedCountersMap,
} from './shared-counters-map.js';

const MAP = 'wspolne_liczniki';
const PERSON = 0;
const GUARD_SEAT = 1;
/** Seconds a room may take to hand over once its rule's condition holds. */
const HANDOVER_SECONDS = 15;

describe.runIf(hasRealIr())('a map whose rooms share counters', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends who went in to the cave and the reward chosen there back, over a save in between', async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const { merge } = await loadContentUnderTest();
    const documents = sharedCountersMap(ir, MAP);
    const { meta } = documents;
    const scopeOf = (subMap: SubMapId | null) => {
      const scope = subMap === null ? documents.main : documents.subMaps.get(subMap);
      if (scope === undefined) throw new Error(`no sub-map ${subMap}`);
      return scope;
    };
    const lowered = (subMap: SubMapId | null) => {
      const { script, texts } = scopeOf(subMap);
      return mapLoader.lowerMapScript(script, ir, { texts, meta, mainScript: documents.main.script });
    };
    const terrain = (subMap: SubMapId | null) => scopeOf(subMap).terrain;
    vi.spyOn(mapLoader, 'loadTerrainMap').mockImplementation(async (_id, _files, subMap = null) =>
      terrain(subMap),
    );
    vi.spyOn(mapLoader, 'loadMapScript').mockImplementation(async (_id, _ir, _files, subMap = null) =>
      lowered(subMap),
    );
    vi.spyOn(mapLoader, 'loadMapMeta').mockResolvedValue(meta);

    const params = new URLSearchParams({ map: MAP, missions: 'on', seed: '7' });
    writeMapOptionsParam(params, { [COUNTER.guards]: GUARDS.many });
    const world = (subMap: SubMapId | null, save: SaveGame | null) => {
      const { script, entities } = lowered(subMap);
      return buildMapWorldFromInputs({
        map: lowerMapTerrain(terrain(subMap), ir),
        ir,
        script,
        entities,
        content: merge.content,
        session: mapSession(params, mapLobbySlots(script)),
        missions: null,
        // Every hand-over below plays on from a save written out and read back.
        save: save === null ? null : parseSaveGame(JSON.parse(serializeSaveGame(save))),
      }).sim;
    };
    type Sim = ReturnType<typeof world>;
    const load = mapSubMissionLoader({ ir, content: { content: merge.content }, params });
    const log = createLog();
    const handedOver = async (sim: Sim, subMap: SubMapId | null, parent?: SaveGame) => {
      run(sim, log, HANDOVER_SECONDS * SECOND, (event) => event.kind === 'missionSubMission');
      const event = sim.events.current().find((each) => each.kind === 'missionSubMission');
      if (event === undefined) throw new Error(`${subMap ?? 'the main map'} hands over to nothing`);
      return load(
        event.transition,
        exportSaveGame(sim, {
          mapId: MAP,
          ...(subMap === null ? {} : { subMapId: subMap }),
          entry: `?${params}`,
          ...(parent === undefined ? {} : { parent }),
        }),
      );
    };

    const main = world(null, null);
    const entered = await handedOver(main, null);
    const cave = world(CAVE, entered);
    run(cave, log, 3 * SECOND);
    const party = personsOf(cave, PERSON);
    expect(party).toHaveLength(PEOPLE_AT_ENTRANCE);
    expect(personsOf(cave, GUARD_SEAT)).toHaveLength(GUARDS.many);
    teleport(cave, log, party.slice(0, 1), 60, 40);
    const back = world(null, await handedOver(cave, CAVE, entered.parent));
    run(back, log, 3 * SECOND);
    expect(personsOf(back, PERSON, 'soldier_unarmed', 'bow_short')).toHaveLength(REWARD_MEN);
    expect(personsOf(back, PERSON, 'soldier_unarmed', 'sword_short')).toHaveLength(0);
  });
});
