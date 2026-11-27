import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES, MAP_ID, storedFiles } from '../../../../editor/test/fixtures/map.js';
import { refusalText } from '../../../src/content/map/refusal-text.js';
import {
  decodeMapTransfer,
  encodeMapTransfer,
  roomCopyRefusal,
  type VerifiedMapDocuments,
  verifyMapDocuments,
} from '../../../src/content/transfer/index.js';
import { setActiveLocale } from '../../../src/i18n/index.js';

/** The editor fixture's main map as a room holds it, its script edited by `script`. */
function roomCopy(script: (value: Record<string, unknown>) => unknown = (value) => value) {
  const { documents } = storedFiles();
  const read = (text: string | undefined): unknown => JSON.parse(text ?? 'null');
  return verifyMapDocuments(
    MAP_ID,
    read(documents.terrain),
    script(read(documents.script) as Record<string, unknown>),
    { strings: read(documents.strings), briefing: read(documents.briefing), meta: read(documents.meta) },
  );
}

describe("a room copy's check", () => {
  it('passes a map the game plays, whose sub-maps a room never holds', () => {
    expect(roomCopyRefusal(roomCopy(), CONTENT_NAMES)).toBeNull();
  });

  it('gives every member one verdict on the same documents, which only its words tell apart', async () => {
    /** The copy as a member receives it from the creator's: through the room's envelope. */
    const received = async (handle: VerifiedMapDocuments) =>
      decodeMapTransfer(await encodeMapTransfer(handle, { kind: 'user' }), {
        mapId: MAP_ID,
        fingerprint: handle.fingerprint,
        provenance: { kind: 'user' },
      });
    const creator = roomCopy((script) => ({ ...script, units: [] }));
    const here = roomCopyRefusal(creator, CONTENT_NAMES);
    const there = roomCopyRefusal(await received(creator), CONTENT_NAMES);
    expect(there).toEqual(here);
    expect(roomCopyRefusal(await received(roomCopy()), CONTENT_NAMES)).toBeNull();
    expect(here).toMatchObject({ stage: 'playable', refusals: [{ params: { seat: 0 } }] });
    if (here === null) throw new Error('the copy was not refused');
    setActiveLocale('pol');
    expect(refusalText(here)).toBe('Gracz 0 nie ma żadnej jednostki.');
    setActiveLocale('eng');
    expect(refusalText(here)).toBe('Player 0 has no unit.');
  });

  it('refuses a copy without its words or with a name the content lacks', () => {
    const { documents } = storedFiles();
    const wordless = verifyMapDocuments(
      MAP_ID,
      JSON.parse(documents.terrain ?? 'null'),
      JSON.parse(documents.script ?? 'null'),
    );
    const refused = roomCopyRefusal(wordless, CONTENT_NAMES);
    expect([refused?.stage, refused?.refusals[0]?.reason]).toEqual(['parse', 'parse.missingDocument']);
    const troll = roomCopy((script) => ({
      ...script,
      seats: (script.seats as Record<string, unknown>[]).map((seat) => ({ ...seat, tribe: 'troll' })),
    }));
    expect(roomCopyRefusal(troll, CONTENT_NAMES)).toMatchObject({
      stage: 'contentNames',
      refusals: [{ reason: 'contentNames.missing', params: { kind: 'tribe', name: 'troll' } }],
    });
  });
});
