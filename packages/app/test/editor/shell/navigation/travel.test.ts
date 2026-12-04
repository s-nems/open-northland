import type { StepInfo } from '@open-northland/editor/history';
import type { StageId } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { flowHolds } from '../../../../src/editor/shell/navigation/travel.js';

/** The fixture's computer seat, and a second one given the same plan. */
const SEAT = 1;
const OTHER_SEAT = 2;

const stepOf = (stage: StageId): StepInfo => ({
  name: { key: 'shell.undo', params: {} },
  stage,
  subMap: null,
});

/** The script shown, which `edit` replaces as a step would. */
function shown() {
  const base = rulesScript();
  const [plan] = base.computer;
  if (plan === undefined) throw new Error('the fixture has a computer seat');
  let script: ScriptDocument = { ...base, computer: [plan, { ...plan, seat: OTHER_SEAT }] };
  return {
    read: () => script,
    edit: (next: (script: ScriptDocument) => ScriptDocument) => {
      script = next(script);
    },
  };
}

/** `script` with seat `seat`'s plan replaced by an equal one, as an edit of it leaves it. */
const planEdited = (seat: number) => (script: ScriptDocument) => ({
  ...script,
  computer: script.computer.map((plan) => (plan.seat === seat ? { ...plan } : plan)),
});

describe('an undo while „Przebieg” shows another stage', () => {
  it('stays on Reguły only for a step that changed the plan its pane holds', () => {
    const script = shown();
    const pane = { kind: 'plan', seat: SEAT } as const;
    const renamed = flowHolds('rules', pane, script.read);
    // A seat renamed or a relation changed leaves every plan as it was.
    script.edit((next) => ({ ...next, seats: [...next.seats] }));
    expect(renamed(stepOf('players'))).toBe(false);

    const otherPlan = flowHolds('rules', pane, script.read);
    script.edit(planEdited(OTHER_SEAT));
    expect(otherPlan(stepOf('players'))).toBe(false);

    const ownPlan = flowHolds('rules', pane, script.read);
    script.edit(planEdited(SEAT));
    expect(ownPlan(stepOf('players'))).toBe(true);

    // Without a plan in the pane every step of Gracze travels.
    const open = flowHolds('rules', { kind: 'open' }, script.read);
    script.edit(planEdited(SEAT));
    expect(open(stepOf('players'))).toBe(false);
  });

  it('stays on Gracze for a step of Reguły that changed the rules the window shows there', () => {
    const script = shown();
    const ruleEdited = (next: ScriptDocument) => ({
      ...next,
      folders: next.folders.map((folder, at) =>
        at === 0 ? { ...folder, rules: folder.rules.map((rule) => ({ ...rule })) } : folder,
      ),
    });
    const holds = (stage: StageId, flow: Parameters<typeof flowHolds>[1], edit = ruleEdited) => {
      const held = flowHolds(stage, flow, script.read);
      script.edit(edit);
      return held(stepOf('rules'));
    };
    expect(holds('players', { kind: 'open' })).toBe(true);
    expect(holds('players', { kind: 'plan', seat: SEAT })).toBe(true);
    expect(holds('players', { kind: 'closed' })).toBe(false);
    expect(holds('terrain', { kind: 'open' })).toBe(false);
    // A folder renamed or a place moved changes no rule the window shows.
    const renamed = (next: ScriptDocument) => ({
      ...next,
      folders: next.folders.map((folder) => ({ ...folder, label: 'Renamed' })),
    });
    expect(holds('players', { kind: 'open' }, renamed)).toBe(false);
    expect(holds('players', { kind: 'open' }, (next) => ({ ...next, places: [...next.places] }))).toBe(false);
  });
});
