import { SIEGE_BOUNDS } from '@open-northland/data/map-format';
import {
  blankSiege,
  blankSiegePart,
  type Siege,
  type SiegePart,
  type SiegeRefusal,
  setSiegePart,
  siegePlace,
  switchSiege,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Note } from '../../../shell/note.js';
import {
  type AddonForm,
  type AddonFormDeps,
  createAddonForm,
  type FormContext,
  type FormPoint,
} from './form.js';
import { afterLandingDeleted, afterTargetDeleted, KEEP_POINT, marchKey, PORTER_POINT } from './point-keys.js';
import { siegeSections } from './siege-sections.js';
import { createSiegeTimeline } from './timeline.js';

export type SiegeWords = EditorMessages['rules']['addons']['siege'];

/** How the siege form's groups reach the map, the session and the siege's words. */
export interface SiegeFormContext extends FormContext<Siege, SiegeRefusal> {
  readonly words: SiegeWords;
  /** A part switched on, with the values it held before it was switched off in this session. */
  partOn(part: SiegePart, note: Note): void;
  partOff(part: SiegePart, note: Note): void;
  /** The marks of the points of a deleted target or landing go, and the later ones move up. */
  targetDeleted(target: number): void;
  landingDeleted(target: number, row: number): void;
}

/** The parts of a siege the form keeps while they are off, for the editor session. */
type KeptParts = { -readonly [Part in SiegePart]?: NonNullable<Siege[Part]> };
const PARTS: readonly SiegePart[] = ['landings', 'catapults', 'builders', 'porters', 'towerGarrison'];

/**
 * The „Oblężenie” form: the timeline of the first hour under its switch, then five groups of fields,
 * shown unchangeable while the siege is locked. A part switched off keeps its values for the session.
 */
export function createSiegeForm(deps: AddonFormDeps & { readonly openPlayers: () => void }): AddonForm {
  const words = deps.words.siege;
  const { scope } = deps;
  const cells = { width: scope.terrain.width, height: scope.terrain.height };
  const keptParts: KeptParts = {};
  return createAddonForm<Siege, SiegeRefusal>(deps, {
    key: 'siege',
    name: deps.words.kinds.siege.name,
    note: deps.words.kinds.siege.note,
    read: () => scope.script.modules.siege,
    blank: () => blankSiege(scope.script, cells),
    watched: () => [scope.strings, scope.script.seats],
    switchOn: (siege) => switchSiege(scope.script, siege),
    switchOff: () => switchSiege(scope.script, null),
    filled: () => [KEEP_POINT, marchKey(0)],
    refusal(refused, params) {
      const menCap = refused === 'menCap' ? { max: SIEGE_BOUNDS.launchMen } : {};
      return formatMessage(words.refusals[refused], { ...params, ...menCap });
    },
    sections: (base) =>
      siegeSections({
        ...base,
        words,
        partOn(part, note) {
          const siege = scope.script.modules.siege;
          if (siege === undefined) return;
          const value = keptParts[part];
          const took = base.commit(
            setSiegePart(scope.script, part, value ?? blankSiegePart(siege, part)),
            note,
          );
          if (took && value === undefined && part === 'porters') base.markUnset([PORTER_POINT]);
        },
        partOff(part, note) {
          base.commit(setSiegePart(scope.script, part, null), note);
        },
        targetDeleted: (target) => base.shiftUnset((keys) => afterTargetDeleted(keys, target)),
        landingDeleted: (target, row) => base.shiftUnset((keys) => afterLandingDeleted(keys, target, row)),
      }),
    needs: {
      text: words.needsSeats,
      action: { label: deps.words.form.toPlayers, run: deps.openPlayers },
    },
    points: (siege) => siegePoints(words, siege),
    writesTexts: true,
    locked: words.frozen,
    top: createSiegeTimeline(words),
    remember(siege) {
      for (const part of PARTS) {
        const value = siege[part];
        if (value !== undefined) Object.assign(keptParts, { [part]: value });
      }
    },
  });
}

/** The points of a siege, each named as its field is. */
function siegePoints(words: SiegeWords, siege: Siege): readonly FormPoint[] {
  const placed: FormPoint[] = [];
  for (const place of [KEEP_POINT, PORTER_POINT] as const) {
    const point = siegePlace(siege, place);
    if (point !== undefined) placed.push({ label: words.fields[place], point });
  }
  siege.attacks.targets.forEach((target, at) => {
    const n = at + 1;
    placed.push({ label: `${words.columns.march} ${n}`, point: { x: target.x, y: target.y } });
    target.landings.forEach((landing, row) => {
      const where = `${n}.${row + 1}`;
      placed.push({
        label: `${words.columns.sea} ${where}`,
        point: { x: landing.spawnX, y: landing.spawnY },
      });
      placed.push({ label: `${words.columns.shore} ${where}`, point: { x: landing.x, y: landing.y } });
    });
  });
  return placed;
}
