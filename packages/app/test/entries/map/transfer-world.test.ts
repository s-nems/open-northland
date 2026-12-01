import { decodeTerrain } from '@open-northland/data/map-format';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { lowerMapTerrain } from '../../../src/content/map/loader.js';
import {
  decodeMapTransfer,
  encodeMapTransfer,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  verifyMapDocuments,
} from '../../../src/content/transfer/index.js';
import { buildMapWorld } from '../../../src/entries/map/world.js';
import { AUTHORED_ROWS } from '../../support/authored-entities.js';
import { scriptDocument } from '../../support/catalog-maps.js';
import { authoredTerrainDocument } from '../../support/world-maps.js';

it('boots transferred authored map and roster with the same world hash', async () => {
  const script = scriptDocument('island', {
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'yellow' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'cyan' },
    ],
    relations: [{ from: 0, to: 1, stance: 'friend' }],
    units: [
      { id: 'u1', kind: 'building', hx: 8, hy: 4, seat: 0, house: 'viking barracks', level: 0 },
      { id: 'u2', kind: 'person', hx: 3, hy: 5, seat: 0, tribe: 'viking', job: 'builder' },
    ],
  });
  const source = verifyMapDocuments('island', authoredTerrainDocument(), script);
  const received = await decodeMapTransfer(await encodeMapTransfer(source, { kind: 'user' }), {
    mapId: 'island',
    fingerprint: source.fingerprint,
    provenance: { kind: 'user' },
  });
  const worlds = [source, received].map((handle) => {
    const { map } = readVerifiedMapDocuments(handle);
    const ir = AUTHORED_ROWS as ContentIr;
    const lowered = lowerVerifiedMapScript(handle, ir);
    if (lowered === null) throw new Error('the script did not lower');
    const { script, entities } = lowered;
    return buildMapWorld({
      map: lowerMapTerrain(decodeTerrain(map), ir),
      entities,
      ir,
      content: {},
      seed: 7,
      machineSeats: [],
      assistantSeats: [],
      playerRoster: script.players,
      diplomacy: script.diplomacy,
      ...NO_RULE_OVERRIDES,
    });
  });
  const [creator, guest] = worlds;
  expect(creator?.kind).toBe('authored');
  expect(guest?.sim.hashState()).toBe(creator?.sim.hashState());
});
