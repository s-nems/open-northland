import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { editorTerrainOf } from '@open-northland/editor/model';
import type { ElevationField, WorldRenderer } from '@open-northland/render';
import { expect, it } from 'vitest';
import { decodedTerrain } from '../../../../content/test/support/world-maps.js';
import {
  AUTHORED_ENTITIES,
  AUTHORED_ROWS,
  scriptEntities,
} from '../../../../world/test/support/authored-entities.js';
import { loweredScript } from '../../../../world/test/support/lowered-script.js';
import { createDrawnWorld } from '../../../src/editor/view/drawn-world.js';
import type { DrawnLandscape } from '../../../src/editor/view/landscape.js';
import { buildEditorWorld } from '../../../src/editor/view/world/build.js';

const SIDE = 6;
const IR = AUTHORED_ROWS as ContentIr;
/** The owner of a map's wild animals. */
const WILD = 20;
/** A rain's density on the script's scale. */
const RAIN_DENSITY = 5000;
const SCRIPT = loweredScript({ players: [{ player: 0, type: 'human', tribeId: 1, colorId: 0 }] });
/** One animal record, where an ambient swarm stands. */
const UNITS = {
  ...scriptEntities(AUTHORED_ENTITIES),
  animals: [{ species: 'butterflies', player: WILD, hx: 2, hy: 2 }],
};
const NO_UNITS = { units: [], seats: [] };

const worldOf = (script: typeof SCRIPT) =>
  buildEditorWorld({
    map: lowerMapTerrain(decodedTerrain(SIDE, SIDE), IR),
    script,
    entities: UNITS,
    ir: IR,
    content: null,
  }).world;

/** The tasks an ambient lay waits on, its answer included. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

it('lays the weather and the swarms again only for a world whose own differ, and the swarms on new heights', async () => {
  const laid = { weather: 0, ambient: 0 };
  const renderer = {
    worldReplaced() {},
    setWeatherField: (field: unknown) => field === null && laid.weather++,
    addMapObjects: () => laid.ambient++,
    removeMapObject() {},
    setSceneLight() {},
    applyTerrainVertexColors() {},
  } as unknown as WorldRenderer;
  const drawn = createDrawnWorld(
    {
      renderer,
      terrain: editorTerrainOf(decodedTerrain(SIDE, SIDE)),
      elevation: { liftAtNode: () => 0 } as unknown as ElevationField,
      landscape: { setBare() {} } as unknown as DrawnLandscape,
      showLooks() {},
      ir: IR,
      content: null,
      pack: null,
      params: new URLSearchParams(),
      placed: () => NO_UNITS,
    },
    worldOf(SCRIPT),
    { terrain: null, script: SCRIPT, entities: UNITS },
    NO_UNITS,
  );
  // A world of the same weather and animals arriving while the first world's swarms still load.
  drawn.show(worldOf(SCRIPT), { terrain: null, script: SCRIPT, entities: { ...UNITS } }, NO_UNITS);
  await settled();
  expect(laid).toEqual({ weather: 1, ambient: 1 });
  const rain = {
    weather: 'rain' as const,
    min: { hx: 0, hy: 0 },
    max: { hx: 2, hy: 2 },
    density: RAIN_DENSITY,
  };
  const raining = { ...SCRIPT, weather: [rain] };
  drawn.show(worldOf(raining), { terrain: null, script: raining, entities: UNITS }, NO_UNITS);
  await settled();
  expect(laid).toEqual({ weather: 2, ambient: 1 });
  drawn.heightsChanged();
  await settled();
  expect(laid).toEqual({ weather: 2, ambient: 2 });
});
