import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { seatNaming, seatText } from '../shell/seat-ink.js';
import { createPlanSeats, type PlanSeats } from '../shell/view-bar/plans.js';
import { type PlanMark, planMarks } from './plan-marks.js';
import type { PlanTaskMarks } from './plan-tasks.js';

export interface RulePlansDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The scope the stages edit, whose script holds the plans. */
  readonly scope: MapScopeModel;
  readonly ownerColour: (player: number) => number;
  /** The layer the Reguły stage draws the plans on. */
  readonly layer: PlanTaskMarks;
  readonly frame: HTMLElement;
  readonly place: (control: HTMLButtonElement) => (shown: boolean) => void;
}

export interface RulePlans extends PlanSeats {
  /** Draw `marks` alone in place of the picked plans while the author rests on a plan elsewhere; null
   *  draws the picked plans again. */
  preview(marks: readonly PlanMark[] | null): void;
}

/**
 * The plans the Reguły stage draws: those of the seats „Plany komputera” picks, drawn again when the
 * pick or the scope's script changes, never per frame. A plan that would draw nothing is not offered.
 */
export function createRulePlans(deps: RulePlansDeps): RulePlans {
  const { words, model, scope } = deps;
  const markWords = { map: words.players.plan.map, vocabulary: words.rules.vocabulary };
  const marksOf = (plan: (typeof scope.script.computer)[number]) =>
    planMarks(plan, scope.script, deps.ownerColour(plan.seat), markWords);
  const seats = createPlanSeats({
    words: words.shell.plans,
    frame: deps.frame,
    seats: () => {
      const names = { script: model.main.script, texts: model.main.texts, language: model.meta.language };
      return scope.script.computer.flatMap((plan) =>
        marksOf(plan).length === 0
          ? []
          : [
              {
                seat: plan.seat,
                label: seatText(words.shell, plan.seat, seatNaming(names, plan.seat)),
                colour: deps.ownerColour(plan.seat),
              },
            ],
      );
    },
    changed: () => draw(),
    place: deps.place,
  });
  let previewed: readonly PlanMark[] | null = null;
  /** The picked plans draw on Reguły alone; elsewhere the layer shows a plan „Przebieg” rests on. */
  let pickedShown = false;
  function draw(): void {
    const picked = pickedShown ? seats.picked() : new Set();
    deps.layer.show(
      previewed ?? scope.script.computer.flatMap((plan) => (picked.has(plan.seat) ? marksOf(plan) : [])),
    );
  }
  const stop = model.listen((change) => {
    const script = change.kind === 'document' && change.document === 'script';
    if (script && change.subMap === scope.subMap && seats.picked().size > 0) draw();
  });
  return {
    ...seats,
    setShown(shown) {
      seats.setShown(shown);
      pickedShown = shown;
      draw();
    },
    preview(marks) {
      previewed = marks;
      draw();
    },
    dispose() {
      stop();
      seats.dispose();
    },
  };
}
