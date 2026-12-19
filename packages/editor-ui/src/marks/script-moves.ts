import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { type ScriptMovement, scriptMovements } from '@open-northland/editor/rules';
import type { RuleId, ScriptDocument } from '@open-northland/map-format';
import { button, setAttribute, setTip } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../i18n/index.js';
import { GOLD, PARCHMENT } from '../layers/map-label.js';
import { MOVES_GLYPH } from '../shell/view-bar/glyphs.js';
import type { PlanMark } from './plan-marks.js';
import type { PlanTaskMarks } from './plan-tasks.js';
import { routeHit } from './route-hit.js';

export interface ScriptMovesDeps {
  readonly words: EditorMessages['shell']['moves'];
  readonly model: MapModel;
  /** The scope the stages edit, whose script orders the movements. */
  readonly scope: MapScopeModel;
  /** The layer the Reguły stage draws the movements on. */
  readonly layer: Pick<PlanTaskMarks, 'show'>;
  /** Put the toggle on the view bar; what it gives shows or hides it there. */
  readonly place: (control: HTMLButtonElement) => (shown: boolean) => void;
}

/** „Ruchy ze skryptu” on the view bar and the arrows it draws on the Reguły stage. */
export interface ScriptMoves {
  readonly control: HTMLButtonElement;
  /** Light the movements rule `id` orders, which draw whether the toggle is on or not; null for none. */
  light(rule: RuleId | null): void;
  /** The drawn movement that passes node `(hx, hy)`, the lit rule's before another's; null for none. */
  at(hx: number, hy: number): ScriptMovement | null;
  setShown(shown: boolean): void;
  dispose(): void;
}

/** A movement as the plan layer's marks draw it: an arrow per leg, solid for a march and dashed for a
 *  jump, and a ring on each node a route leads through. */
function marksOf(move: ScriptMovement, colour: number): PlanMark[] {
  const look = move.walked ? 'standing' : 'conditional';
  const legs = move.path.flatMap((from, at): PlanMark[] => {
    const to = move.path[at + 1];
    return to === undefined ? [] : [{ kind: 'arrow', from, to: { ...to, range: 0 }, colour, look }];
  });
  const [first] = move.path;
  const last = move.path[move.path.length - 1];
  // A round closes back onto the first node of the route itself, past the way that led to it.
  const start = move.path[move.origin === null ? 0 : 1];
  if (move.end === 'loop' && start !== undefined && last !== undefined && move.path.length > 2)
    legs.push({ kind: 'arrow', from: last, to: { ...start, range: 0 }, colour, look });
  const stops = move.path.flatMap((node): PlanMark[] =>
    node === first || node === last
      ? []
      : [{ kind: 'point', role: 'rally', ...node, colour, look, label: null, badge: null }],
  );
  return [...legs, ...stops];
}

/**
 * The movements the script orders, drawn on the Reguły stage: those of the open rule always, lit, and
 * with the toggle on every other one pale under them. They are read again when the script changes, the
 * toggle flips or another rule opens, never per frame. The toggle is the session's view, never a step
 * and never saved.
 */
export function createScriptMoves(deps: ScriptMovesDeps): ScriptMoves {
  const { words, model, scope } = deps;
  const control = button('on-button editor-viewbar__layer editor-viewbar__moves', MOVES_GLYPH);
  control.setAttribute('aria-label', words.name);
  setTip(control, `${words.name}\n${words.tip}`);
  const show = deps.place(control);
  let all = false;
  let lit: RuleId | null = null;
  let onStage = false;
  let read: { readonly script: ScriptDocument; readonly moves: readonly ScriptMovement[] } | null = null;
  let drawn: readonly ScriptMovement[] = [];

  const moves = (): readonly ScriptMovement[] => {
    if (read?.script !== scope.script) read = { script: scope.script, moves: scriptMovements(scope.script) };
    return read.moves;
  };
  function draw(): void {
    if (!onStage || (!all && lit === null)) {
      drawn = [];
      deps.layer.show([]);
      return;
    }
    const pale = all ? moves().filter((move) => move.rule !== lit) : [];
    const bright = moves().filter((move) => move.rule === lit);
    // The lit rule's last, over the others and first under a click.
    drawn = [...bright, ...pale];
    deps.layer.show([
      ...pale.flatMap((move) => marksOf(move, PARCHMENT)),
      ...bright.flatMap((move) => marksOf(move, GOLD)),
    ]);
  }
  control.addEventListener('click', () => {
    all = !all;
    setAttribute(control, 'aria-pressed', String(all));
    draw();
  });
  setAttribute(control, 'aria-pressed', 'false');
  const stop = model.listen((change) => {
    const script = change.kind === 'document' && change.document === 'script';
    if (script && change.subMap === scope.subMap) draw();
  });
  return {
    control,
    light(rule) {
      if (rule === lit) return;
      lit = rule;
      draw();
    },
    at: (hx, hy) => drawn.find((move) => routeHit(move.path, { hx, hy }) !== null) ?? null,
    setShown(shown) {
      onStage = shown;
      show(shown);
      draw();
    },
    dispose() {
      stop();
    },
  };
}
