// @vitest-environment jsdom

import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import {
  ruleNumbers as numbers,
  openRulesStage as open,
  ruleRow as row,
  searchRules as search,
  stubRulesLayout,
} from '../../support/rules-stage.js';

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Rules stage', () => {
  it('opens the rule another stage names with the keyboard on the line it names', async () => {
    const { stage } = await open();
    stage.select('r4', { list: 'actions', index: 0 });
    expect(row(4).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:0:line');
  });

  it("reads the map's texts and meta document again when they change", async () => {
    const base = rulesScript();
    const seats = base.seats.map((seat) => (seat.seat === 2 ? { ...seat, name: 't1' as const } : seat));
    const { model } = await open(ScriptSchema.parse({ ...base, seats }));
    // r3 waits for seat 2, named by the text t1.
    search('(witaj)');
    expect(numbers()).toContain('3');
    const strings = model.main.texts;
    model.setDocument(null, 'texts', { ...strings, texts: { ...strings.texts, t1: { pol: 'Bjørn' } } }, [
      'texts',
    ]);
    search('(bjørn)');
    expect(numbers()).toContain('3');
  });

  it('draws what changed behind another stage once it opens again', async () => {
    const { stage, model } = await open();
    const drawn = numbers();
    const [folder, ...others] = model.main.script.folders;
    if (folder === undefined) throw new Error('fixture: no folder');
    stage.left();
    model.setDocument(
      null,
      'script',
      { ...model.main.script, folders: [{ ...folder, rules: folder.rules.slice(1) }, ...others] },
      ['rules'],
    );
    expect(numbers()).toEqual(drawn);
    stage.opened();
    expect(numbers()).toHaveLength(drawn.length - 1);
  });
});
