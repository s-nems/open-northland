import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import {
  decodeMapTransfer,
  encodeMapTransfer,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  verifyMapDocuments,
} from '@open-northland/content/transfer/index';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { decodeTerrain } from '@open-northland/map-format';
import { buildMapWorld } from '@open-northland/world/game/world/map-world';
import { expect, it } from 'vitest';
import { scriptDocument } from '../../../../content/test/support/catalog-maps.js';
import { authoredTerrainDocument } from '../../../../content/test/support/world-maps.js';
import { AUTHORED_ROWS } from '../../../../world/test/support/authored-entities.js';

it('boots transferred authored map and roster with the same world hash', async () => {
  const script = scriptDocument('island', {
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'yellow' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'cyan' },
    ],
    relations: [{ from: 0, to: 1, stance: 'friend' }],
    units: [
      { id: 'u1', kind: 'building', hx: 8, hy: 4, seat: 0, houseType: 'barracks', set: 'viking' },
      { id: 'u2', kind: 'person', hx: 3, hy: 5, seat: 0, profession: 'builder' },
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
