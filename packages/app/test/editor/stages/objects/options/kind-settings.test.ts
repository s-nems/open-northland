import { openMapModel } from '@open-northland/editor/model';
import type { TextId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { shownMapText } from '../../../../../src/editor/shell/map-text.js';
import { ownerChoices } from '../../../../../src/editor/stages/objects/options/kind-settings.js';

/** Right-to-left override: a raw name holding it reorders the words after it. */
const RTL_OVERRIDE = '‮';
/** Longer than any name the interface shows whole. */
const LONG_NAME_CHARS = 5000;

describe('the owners a placement offers', () => {
  it('names a player by its authored name as the Players stage shows it: hidden characters marked, capped', () => {
    const model = openMapModel(openedFixture().map);
    const { script, texts } = model.main;
    const named: Record<number, TextId> = { 0: 't8', 1: 't9' };
    const long = 'x'.repeat(LONG_NAME_CHARS);
    model.setDocument(
      null,
      'texts',
      { ...texts, texts: { ...texts.texts, t8: { pol: `${RTL_OVERRIDE}abc` }, t9: { pol: long } } },
      ['texts'],
    );
    model.setDocument(
      null,
      'script',
      { ...script, seats: script.seats.map((seat) => ({ ...seat, name: named[seat.seat] })) },
      ['seats'],
    );

    const names = ownerChoices(model.main, model.meta.language, { ownerColour: () => 0 }).map(
      (owner) => owner.name,
    );

    expect(names).toEqual([shownMapText(`${RTL_OVERRIDE}abc`), shownMapText(long)]);
    expect(names[0]).not.toContain(RTL_OVERRIDE);
    expect(names[1]?.length).toBeLessThan(LONG_NAME_CHARS);
  });
});
