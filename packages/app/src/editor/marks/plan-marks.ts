import type { Seat } from '@open-northland/data';
import {
  type PlanDrawing,
  planDrawings,
  type SoldierBounds,
  type TaskHold,
} from '@open-northland/editor/players';
import { conditionNames, GAP } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { ComputerSeat, ConditionRef, ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';

/** How a plan mark is drawn: a standing order solid, a conditional one dashed with its condition's
 *  badge, the idle soldiers' post faint. */
export type PlanLook = 'standing' | 'conditional' | 'post';

/** A node of the map. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** What one plan draws on the map, in its seat's colour. */
export type PlanMark =
  | (Node & {
      readonly kind: 'area';
      /** The id of the area outlined. */
      readonly place: string;
      readonly range: number;
      readonly colour: number;
      readonly look: PlanLook;
      readonly label: string | null;
      readonly badge: string | null;
    })
  | (Node & {
      readonly kind: 'point';
      /** Where people are placed, or where a band gathers, walks through on its round or goes ashore. */
      readonly role: 'spawn' | 'rally';
      readonly colour: number;
      readonly look: PlanLook;
      readonly label: string | null;
      readonly badge: string | null;
    })
  | {
      readonly kind: 'arrow';
      readonly from: Node;
      /** The target area, which the arrow stops at the edge of. */
      readonly to: Node & { readonly range: number };
      readonly colour: number;
      readonly look: PlanLook;
    };

/** A plan the author rests on: `seat`'s, only the tasks that wait for condition `only` where it is set. */
export interface PlanPreview {
  readonly seat: Seat;
  readonly only: ConditionRef | null;
}

export interface PlanMarkWords {
  readonly map: EditorMessages['players']['plan']['map'];
  readonly vocabulary: EditorMessages['rules']['vocabulary'];
}

/** A condition's name on a badge is cut to this many characters. An editor design value. */
export const BADGE_MAX_CHARS = 18;

/** A task's soldier bounds as its label shows them: „2-4”, or „2+” without a cap. */
function boundsText(words: PlanMarkWords, soldiers: SoldierBounds): string {
  return soldiers.max === undefined
    ? formatMessage(words.map.soldiersFrom, { min: soldiers.min })
    : formatMessage(words.map.soldiers, { min: soldiers.min, max: soldiers.max });
}

/**
 * The marks of `plan` over the places of `script`, in `colour`. A task that never runs draws nothing,
 * so a busy plan shows only what may happen; the post comes first, under the tasks. With `only`, just
 * the tasks that wait for the condition it names draw.
 */
export function planMarks(
  plan: ComputerSeat,
  script: Pick<ScriptDocument, 'places'>,
  colour: number,
  words: PlanMarkWords,
  only?: ConditionRef,
): PlanMark[] {
  const named = conditionNames(plan, { vocabulary: words.vocabulary });
  const lookOf = (hold: TaskHold): PlanLook | null =>
    hold.kind === 'inactive' ? null : hold.kind === 'standing' ? 'standing' : 'conditional';
  const badgeOf = (hold: TaskHold): string | null => {
    if (hold.kind !== 'conditional') return null;
    const name = (hold.condition === null ? undefined : named(hold.condition)) ?? GAP;
    return name.length > BADGE_MAX_CHARS ? `${name.slice(0, BADGE_MAX_CHARS - GAP.length)}${GAP}` : name;
  };
  const marksOf = (drawing: PlanDrawing): PlanMark[] => {
    if (drawing.kind === 'idleArea') {
      const { place, hx, hy, range } = drawing.area;
      return [{ kind: 'area', place, hx, hy, range, colour, look: 'post', label: null, badge: null }];
    }
    const look = lookOf(drawing.hold);
    if (look === null) return [];
    const badge = badgeOf(drawing.hold);
    switch (drawing.kind) {
      case 'defend': {
        const { place, hx, hy, range } = drawing.area;
        const label = boundsText(words, drawing.soldiers);
        return [{ kind: 'area', place, hx, hy, range, colour, look, label, badge }];
      }
      case 'attack': {
        const { target, rally } = drawing;
        const label = boundsText(words, drawing.soldiers);
        const area: PlanMark = {
          kind: 'area',
          place: target.place,
          hx: target.hx,
          hy: target.hy,
          range: target.range,
          colour,
          look,
          label,
          badge,
        };
        if (rally === null) return [area];
        return [
          area,
          {
            kind: 'arrow',
            from: { hx: rally.hx, hy: rally.hy },
            to: { hx: target.hx, hy: target.hy, range: target.range },
            colour,
            look,
          },
          {
            kind: 'point',
            role: 'rally',
            hx: rally.hx,
            hy: rally.hy,
            colour,
            look,
            label: null,
            badge: null,
          },
        ];
      }
      case 'spawnPeople': {
        const { hx, hy } = drawing.point;
        const label = formatMessage(words.map.spawn, { count: drawing.count });
        return [{ kind: 'point', role: 'spawn', hx, hy, colour, look, label, badge }];
      }
      case 'attackSeat': {
        const { hx, hy } = drawing.rally;
        const label = boundsText(words, drawing.soldiers);
        return [{ kind: 'point', role: 'rally', hx, hy, colour, look, label, badge }];
      }
      case 'landing': {
        const { target, rally, landAt } = drawing;
        const stops = [rally, landAt].flatMap((stop) => stop ?? []);
        const area: PlanMark = {
          kind: 'area',
          place: target.place,
          hx: target.hx,
          hy: target.hy,
          range: target.range,
          colour,
          look,
          label: boundsText(words, drawing.soldiers),
          badge,
        };
        // The way the band goes: from the rally point over the sea to its shore, then on to the area.
        const legs = [...stops, target].flatMap((to, at, way): PlanMark[] => {
          const from = at === 0 ? undefined : way[at - 1];
          if (from === undefined) return [];
          return [
            {
              kind: 'arrow',
              from: { hx: from.hx, hy: from.hy },
              to: { hx: to.hx, hy: to.hy, range: to.range },
              colour,
              look,
            },
          ];
        });
        const points = stops.map(
          (stop): PlanMark => ({
            kind: 'point',
            role: 'rally',
            hx: stop.hx,
            hy: stop.hy,
            colour,
            look,
            label: null,
            badge: null,
          }),
        );
        return [area, ...legs, ...points];
      }
      case 'build': {
        const { place, hx, hy, range } = drawing.area;
        const label = formatMessage(words.map.build, { count: drawing.count });
        return [{ kind: 'area', place, hx, hy, range, colour, look, label, badge }];
      }
      case 'patrol': {
        const { points } = drawing;
        // The round closes back onto its first point.
        const legs: PlanMark[] =
          points.length < 2
            ? []
            : points.map((from, at) => {
                const to = points[(at + 1) % points.length] ?? from;
                return {
                  kind: 'arrow',
                  from: { hx: from.hx, hy: from.hy },
                  to: { hx: to.hx, hy: to.hy, range: to.range },
                  colour,
                  look,
                };
              });
        const stops = points.map(
          (point, at): PlanMark => ({
            kind: 'point',
            role: 'rally',
            hx: point.hx,
            hy: point.hy,
            colour,
            look,
            label: at === 0 ? boundsText(words, drawing.soldiers) : null,
            badge: at === 0 ? badge : null,
          }),
        );
        return [...legs, ...stops];
      }
    }
  };
  const kept = (drawing: PlanDrawing): boolean =>
    only === undefined ||
    (drawing.kind !== 'idleArea' && drawing.hold.kind === 'conditional' && drawing.hold.condition === only);
  return planDrawings(plan, script.places).filter(kept).flatMap(marksOf);
}
