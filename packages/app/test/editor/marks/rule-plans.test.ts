// @vitest-environment jsdom
import { scopeOf } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../editor/test/fixtures/rules.js';
import type { PlanMark } from '../../../src/editor/marks/plan-marks.js';
import { createRulePlans } from '../../../src/editor/marks/rule-plans.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';

const RED = 0xc4161c;
/** The fixture's one computer seat, which defends area a2 on signal sg1 and places people at p1. */
const SEAT = 1;

/** The plans drawn over the fixture, and every set of marks the layer was given, the last one last. */
function opened() {
  const { model } = openWithScript(rulesScript());
  const scope = scopeOf(model, null);
  const shown: (readonly PlanMark[])[] = [];
  const plans = createRulePlans({
    words: editorMessages,
    model,
    scope,
    ownerColour: () => RED,
    layer: {
      container: new Container(),
      show: (marks) => shown.push(marks),
      frame: () => undefined,
      setShown: () => undefined,
      dispose: () => undefined,
    },
    frame: document.body,
    place: () => () => undefined,
  });
  /** The script with seat 1's plan as `edit` leaves it. */
  const editPlan = (
    edit: (plan: ScriptDocument['computer'][number]) => ScriptDocument['computer'][number],
  ) => {
    const script = scope.script;
    const computer = script.computer.map((plan) => (plan.seat === SEAT ? edit(plan) : plan));
    model.setDocument(null, 'script', { ...script, computer }, ['seats']);
  };
  const pick = (): void => {
    plans.control.click();
    const row = plans.list.body.querySelector<HTMLButtonElement>('.editor-viewbar__row');
    row?.click();
  };
  return { plans, shown, editPlan, pick };
}

describe('the plans drawn on the Reguły stage', () => {
  it('draws a plan the author rests on as the script stands after an edit or an undo', () => {
    const { plans, shown, editPlan } = opened();
    plans.preview({ seat: SEAT, only: null });
    const kinds = () => shown.at(-1)?.map((mark) => mark.kind);
    expect(kinds()).toEqual(['area', 'area', 'point']);
    // Without its tasks the plan draws its post alone.
    editPlan((plan) => ({ ...plan, tasks: [] }));
    expect(kinds()).toEqual(['area']);
  });

  it("stops pressing the toggle once no picked seat's plan draws anything", () => {
    const { plans, editPlan, pick } = opened();
    plans.setShown(true);
    pick();
    expect(plans.control.getAttribute('aria-pressed')).toBe('true');
    editPlan(({ idleArea: _, ...plan }) => ({ ...plan, tasks: [] }));
    expect(plans.control.getAttribute('aria-pressed')).toBe('false');
  });

  it("leaves out the plan the open plan's own layer draws, picked or rested on", () => {
    const { plans, shown, pick } = opened();
    plans.setShown(true);
    pick();
    expect(shown.at(-1)).not.toEqual([]);
    plans.hold(SEAT);
    expect(shown.at(-1)).toEqual([]);
    plans.preview({ seat: SEAT, only: null });
    expect(shown.at(-1)).toEqual([]);
    plans.hold(null);
    expect(shown.at(-1)).not.toEqual([]);
  });
});
