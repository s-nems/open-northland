import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import { blankMode, setModeOf, setModeText, switchMode } from '../../../src/rules/modules/mode.js';
import { commitEndingEdit } from '../../../src/rules/script/edit.js';
import { openedFixture } from '../../fixtures/map.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };
const meta = () => openedFixture().map.meta;

describe('mode of this map', () => {
  it('names the map it was copied from, or none until the author picks one, with this map’s title', () => {
    expect(blankMode(meta())).toEqual({ of: '', name: { pol: 'Dolina' } });
    expect(blankMode(meta(), 'fjord').of).toBe('fjord');
    const copy = { ...meta(), origin: { kind: 'editor' as const, copyOf: 'forteca' } };
    expect(blankMode(copy).of).toBe('forteca');
    expect(() => switchMode(rulesScript(), meta(), blankMode(meta()))).toThrow(RangeError);
  });

  it('switches on and off in the meta document as one undo step, the script as it was', () => {
    const { model, stored } = openWithScript(rulesScript());
    const history = createHistory();
    const mode = blankMode(model.meta, 'fjord');
    const on = switchMode(model.main.script, model.meta, mode);
    expect(on.script).toBe(on.base);
    expect(on.meta.listing.mode).toEqual(mode);
    expect(on.step.key).toBe('rules.addons.mode.steps.on');
    commitEndingEdit(model, history, on);
    expect(model.meta.listing.mode?.of).toBe('fjord');
    history.undo();
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
  });

  it('keeps the last language of the name, and drops an emptied line with its last language', () => {
    const script = rulesScript();
    const on = switchMode(script, meta(), { of: 'fjord', name: { pol: 'Ragnarök' } }).meta;
    expect(setModeText(script, on, 'name', 'pol', ' ').refused).toBe('nameNeeded');
    const both = setModeText(script, on, 'name', 'eng', 'Ragnarok').meta;
    expect(setModeText(script, both, 'name', 'pol', '').meta.listing.mode?.name).toEqual({ eng: 'Ragnarok' });
    const line = setModeText(script, on, 'detail', 'pol', 'Trudniej.').meta;
    expect(line.listing.mode?.detail).toEqual({ pol: 'Trudniej.' });
    expect(setModeText(script, line, 'detail', 'pol', '').meta.listing.mode).toEqual({
      of: 'fjord',
      name: { pol: 'Ragnarök' },
    });
    expect(setModeText(script, on, 'name', 'pol', 'Ragnarök').meta).toBe(on);
  });

  it("keeps an imported base map's own rules as a mode of no map until the author picks one", () => {
    const script = rulesScript();
    const own = switchMode(script, meta(), { name: { pol: 'Bitwa' } }).meta;
    expect(own.listing.mode).toEqual({ name: { pol: 'Bitwa' } });
    expect(setModeText(script, own, 'name', 'pol', 'Wojna').meta.listing.mode).toEqual({
      name: { pol: 'Wojna' },
    });
    expect(setModeOf(script, own, 'forteca').meta.listing.mode).toEqual({
      of: 'forteca',
      name: { pol: 'Bitwa' },
    });
  });

  it('refuses to be a mode of itself or of no map', () => {
    const script = rulesScript();
    const on = switchMode(script, meta(), { of: 'fjord', name: { pol: 'Ragnarök' } }).meta;
    expect(setModeOf(script, on, 'forteca').meta.listing.mode?.of).toBe('forteca');
    expect(() => setModeOf(script, on, on.identity.id)).toThrow(RangeError);
    expect(() => setModeOf(script, on, 'Not A Map')).toThrow(RangeError);
  });
});
