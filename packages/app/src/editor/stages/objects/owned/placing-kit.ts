import { PLACED_SCALE_FULL_PCT } from '@open-northland/data';
import {
  equipmentOfJob,
  equipmentWith,
  heldAt,
  type NewMonster,
  type NewPerson,
} from '@open-northland/editor/objects';
import type { Monster, Person } from '@open-northland/map-format';
import { element, setChildren, setHidden } from '../../../../hud/dom/parts/dom.js';
import { focusedKey, focusFirstKey } from '../../../controls/control-key.js';
import { type CatalogueEntry, isPersonEntry, type OwnedEntry } from '../catalogue/entries.js';
import { behaviourRows, IGNORES_ORDERS } from './behaviour.js';
import { type BodyBlockDeps, type BodyHolder, bodyBlock } from './body.js';
import { type EquipmentBlockDeps, type EquipmentHolder, equipmentBlock } from './equipment.js';

/** What „Postaw” gives each person it places of his own: his goods but the weapon of his class, his hit
 *  points and size, and the trait of „Nie słucha rozkazów”, as the format writes them on a person. */
export type PersonKit = Pick<NewPerson, 'equipment' | 'hitpoints' | 'scalePct' | 'behavior'>;

/** `equipment` without the weapon, which a soldier's class gives him; undefined once nothing is left. */
function goodsOf(equipment: PersonKit['equipment']): PersonKit['equipment'] {
  if (equipment === undefined) return undefined;
  const { weapon: _class, ...goods } = equipment;
  return Object.keys(goods).length === 0 ? undefined : goods;
}

/** The kit Alt + click takes off `unit`: a monster holds no goods. */
export function takenKit(unit: Person | Monster): PersonKit {
  return {
    equipment: unit.kind === 'person' ? goodsOf(unit.equipment) : undefined,
    hitpoints: unit.hitpoints,
    scalePct: unit.scalePct,
    behavior: unit.behavior?.filter((trait) => trait === IGNORES_ORDERS),
  };
}

/** `unit` placed with `kit`: a soldier keeps the weapon of his class beside the kit's goods, and a
 *  monster takes none. */
export function withKit(unit: NewPerson | NewMonster, kit: PersonKit | undefined): NewPerson | NewMonster {
  if (kit === undefined) return unit;
  const { equipment, ...body } = kit;
  if (unit.kind === 'monster') return { ...unit, ...body };
  const weapon = unit.equipment?.weapon;
  const held = { ...(weapon === undefined ? {} : { weapon }), ...goodsOf(equipment) };
  const { equipment: _own, ...rest } = unit;
  return { ...rest, ...body, ...(Object.keys(held).length === 0 ? {} : { equipment: held }) };
}

/** What „Postaw” gives the people it places, chosen per kind for as long as the stage is open. */
export interface PlacingKit {
  /** The choice of the kind shown, which the placing options hold. */
  readonly element: HTMLElement;
  /** Show the choice for `entry`; nothing for null and for a kind of no person. */
  show(entry: CatalogueEntry | null): void;
  /** What a person of `entry` is placed with; undefined for nothing and for a kind of no person. */
  of(entry: CatalogueEntry): PersonKit | undefined;
  /** Place people of `entry` with `kit` from now on, as Alt + click takes it off a person; what the kind's
   *  trade may not take is left out. */
  take(entry: OwnedEntry, kit: PersonKit | undefined): void;
}

/** Whether a person of `entry` is placed with goods of his own: a monster fights with what its body has,
 *  as the shipped maps place every one, without goods. */
const armed = (entry: OwnedEntry): boolean => entry.group !== 'monster';

/** A kit's fields, any of them standing for nothing with undefined. */
type KitFields = { readonly [Field in keyof PersonKit]?: PersonKit[Field] | undefined };

/** `kit` with every field left out that holds nothing; undefined once none holds anything. */
function kitOf(kit: KitFields): PersonKit | undefined {
  const held: PersonKit = {
    ...(kit.equipment === undefined ? {} : { equipment: kit.equipment }),
    ...(kit.hitpoints === undefined ? {} : { hitpoints: kit.hitpoints }),
    ...(kit.scalePct === undefined || kit.scalePct === PLACED_SCALE_FULL_PCT
      ? {}
      : { scalePct: kit.scalePct }),
    ...(kit.behavior === undefined || kit.behavior.length === 0 ? {} : { behavior: kit.behavior }),
  };
  return Object.keys(held).length === 0 ? undefined : held;
}

/** The kit choice of „Postaw”, the blocks of a placed person's properties for the armed kind. Each kind
 *  keeps its own, so a soldier's goods never reach a kind that cannot hold them. */
export function createPlacingKit(deps: EquipmentBlockDeps & BodyBlockDeps): PlacingKit {
  const root = element('div', 'editor-objects__kit');
  const chosen = new Map<OwnedEntry, PersonKit>();
  let shown: OwnedEntry | null = null;
  const keep = (entry: OwnedEntry, kit: PersonKit | undefined): void => {
    if (kit === undefined) chosen.delete(entry);
    else chosen.set(entry, kit);
  };
  const change = (entry: OwnedEntry, fields: KitFields): void => {
    keep(entry, kitOf({ ...chosen.get(entry), ...fields }));
    draw();
  };
  const equipmentOf = (entry: OwnedEntry): EquipmentHolder => {
    const equipment = chosen.get(entry)?.equipment;
    return {
      jobs: [entry.slug],
      held: (place) => ({ kind: 'same', good: heldAt(equipment, place) }),
      carried: equipment?.misc?.length ?? 0,
      pick: (place, good) => change(entry, { equipment: equipmentWith(equipment, place, good) }),
    };
  };
  const bodyOf = (entry: OwnedEntry): BodyHolder => {
    const kit = chosen.get(entry);
    return {
      jobs: [entry.slug],
      tribes: [entry.tribe],
      placing: true,
      held: (field) => ({ kind: 'same', value: kit?.[field] }),
      set: (field, value) =>
        change(entry, field === 'hitpoints' ? { hitpoints: value } : { scalePct: value }),
    };
  };
  /** „Nie słucha rozkazów”, the one behaviour a kind is placed with; the others are a placed person's. */
  const behaviourOf = (entry: OwnedEntry): HTMLElement[] =>
    behaviourRows(
      deps.words,
      {
        held: (trait) => ({ kind: 'same', value: chosen.get(entry)?.behavior?.includes(trait) === true }),
        set: (trait, on) => change(entry, { behavior: on ? [trait] : undefined }),
      },
      new Set([IGNORES_ORDERS]),
    );
  function draw(): void {
    const nodes =
      shown === null
        ? []
        : [
            ...bodyBlock(deps, bodyOf(shown)),
            ...behaviourOf(shown),
            ...(armed(shown) ? equipmentBlock(deps, equipmentOf(shown)) : []),
          ];
    const key = focusedKey(root);
    setChildren(root, nodes);
    setHidden(root, nodes.length === 0);
    if (key !== null) focusFirstKey(root, [key], root);
  }
  return {
    element: root,
    show(entry) {
      shown = isPersonEntry(entry) ? entry : null;
      draw();
    },
    of: (entry) => (isPersonEntry(entry) ? chosen.get(entry) : undefined),
    take(entry, kit) {
      const body = deps.choices.body.takes(entry.slug);
      const behavior = kit?.behavior?.filter((trait) => trait === IGNORES_ORDERS);
      keep(
        entry,
        kitOf({
          equipment: armed(entry)
            ? goodsOf(equipmentOfJob(kit?.equipment, entry.slug, deps.choices.equipment.holds))
            : undefined,
          ...(body ? { hitpoints: kit?.hitpoints, scalePct: kit?.scalePct } : {}),
          behavior,
        }),
      );
      if (entry === shown) draw();
    },
  };
}
