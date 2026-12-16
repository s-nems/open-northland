import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { decodeTerrainDocument } from '@open-northland/content/map/ground';
import * as mapLoader from '@open-northland/content/map/loader';
import { mapLobbySlots, type SubMapId } from '@open-northland/data';
import { type LoweredScript, SUB_MAP_CAMPAIGN_ID } from '@open-northland/map-format';
import { components, exportSaveGame, type SaveGame, type Simulation } from '@open-northland/sim';
import { sessionSeating } from '@open-northland/world/game/match/seat-tribes';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { worldTribes } from '@open-northland/world/game/world-tribes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapSubMissionLoader, validateSavedMap } from '../../../src/entries/map/sub-missions.js';
import {
  contentDir,
  hasRealIr,
  loadContentUnderTest,
  rawIrUnderTest,
  servedStem,
  servedTerrain,
} from '../helpers.js';
import { realLoweredScript, realMapMeta } from '../real-map-world.js';

/** The main map's script opens its one sub-map (`StartSubMission` of `s1`) and it ends back home. */
const PARENT = 'wilczy_lad';
const CHILD: SubMapId = 's1';
/** The place of the child in the map's sub-maps, which the lowered start names it by. */
const CHILD_PLACE = 1;
const HUMAN_SEAT = 0;
const VIKING = 1;
const FRANK = 2;
const BYZANTINE = 3;
/** The heroes by their `sethuman` mission ids; Siegfried joins in the sub-mission only. */
const BJARNI = 100;
const XENA = 101;
const SIEGFRIED = 102;
const OPENING_TICKS = 5;

function readScript(mapId: string): LoweredScript {
  const lowered = realLoweredScript(mapId);
  if (lowered === null) throw new Error(`${mapId} ships no script`);
  return lowered;
}

function heroTribes(sim: Simulation): ReadonlyMap<number, number> {
  const { MissionObjectId, Settler } = components;
  const tribes = new Map<number, number>();
  for (const e of sim.world.query(Settler, MissionObjectId)) {
    tribes.set(sim.world.get(e, MissionObjectId).id, sim.world.get(e, Settler).tribe);
  }
  return tribes;
}

function seatSettlerTribes(sim: Simulation, player: number): ReadonlySet<number> {
  const { Owner, Settler } = components;
  return new Set(
    [...sim.world.query(Settler, Owner)]
      .filter((e) => sim.world.get(e, Owner).player === player)
      .map((e) => sim.world.get(e, Settler).tribe),
  );
}

describe.runIf(hasRealIr())(`${PARENT} played as franks through its sub-mission`, () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.spyOn(mapLoader, 'loadTerrainMap').mockImplementation(async (id, _files, subMap = null) =>
      decodeTerrainDocument(
        JSON.parse(
          readFileSync(resolve(contentDir(), 'maps', `${servedStem(id, subMap)}.terrain.json`), 'utf8'),
        ),
      ),
    );
    vi.spyOn(mapLoader, 'loadMapScript').mockImplementation(async (id, _ir, _files, subMap = null) =>
      readScript(servedStem(id, subMap)),
    );
    vi.spyOn(mapLoader, 'loadMapMeta').mockImplementation(async (id) => realMapMeta(id));
  });

  it('carries the chosen civilization into the sub-mission and back, heroes keeping their own', async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const { merge } = await loadContentUnderTest();
    const entry = `map=${PARENT}&player=${HUMAN_SEAT}&tribes=${HUMAN_SEAT}:${FRANK}`;
    const params = new URLSearchParams(entry);
    const build = (mapId: string, search: URLSearchParams, save: SaveGame | null) => {
      const { script, entities } = readScript(mapId);
      return buildMapWorldFromInputs({
        map: servedTerrain(mapId),
        ir,
        script,
        entities,
        content: merge.content,
        session: mapSession(search, mapLobbySlots(script)),
        missions: null,
        save,
      }).sim;
    };
    const sim = build(PARENT, params, null);
    sim.run(OPENING_TICKS);
    const parentSave = exportSaveGame(sim, { mapId: PARENT, entry: `?${entry}` });

    const inputs = { ir, content: { content: sim.content }, params };
    // Loading a save from the in-game panel checks it against the script its own entry seats.
    await expect(validateSavedMap(inputs, parentSave)).resolves.toBeUndefined();
    const load = mapSubMissionLoader(inputs);
    const child = await load(
      { kind: 'start', campaignId: SUB_MAP_CAMPAIGN_ID, mapId: CHILD_PLACE, mission: 0 },
      parentSave,
    );
    expect(child.header).toMatchObject({ mapId: PARENT, subMapId: CHILD });
    const childEntry = child.header.entry ?? '';
    const childSearch = new URLSearchParams(childEntry.slice(1));
    expect([childSearch.get('map'), childSearch.get('subMap')]).toEqual([PARENT, CHILD]);
    expect(childSearch.get('tribes')).toBe(`${HUMAN_SEAT}:${FRANK}`);
    // The relaunch restores the child from its save and loads the art its entry's seats field.
    const childStem = servedStem(PARENT, CHILD);
    const childSim = build(childStem, childSearch, child);
    expect(heroTribes(childSim)).toEqual(
      new Map([
        [XENA, BYZANTINE],
        [BJARNI, VIKING],
        [SIEGFRIED, FRANK],
      ]),
    );
    const { script: childScript, entities: childEntities } = readScript(childStem);
    const seating = sessionSeating(mapSession(childSearch, mapLobbySlots(childScript)), childScript, ir);
    expect(seating.players.find((row) => row.player === HUMAN_SEAT)?.tribeId).toBe(FRANK);
    expect(worldTribes(seating, childEntities, ir, seating.remap)).toEqual(
      expect.arrayContaining([VIKING, FRANK, BYZANTINE]),
    );

    const returned = await load(
      { kind: 'end', mission: 1 },
      exportSaveGame(childSim, { mapId: PARENT, subMapId: CHILD, entry: childEntry, parent: parentSave }),
    );
    expect(returned.header.entry).toBe(`?${entry}`);
    const home = build(PARENT, params, returned);
    expect(seatSettlerTribes(home, HUMAN_SEAT)).toEqual(new Set([FRANK, VIKING, BYZANTINE]));
    expect(heroTribes(home).get(BJARNI)).toBe(VIKING);
    expect(home.hashState()).toBe(sim.hashState());
  });
});
