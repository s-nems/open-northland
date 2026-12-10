import { type PersonIdentity, PLACED_SCALE_FULL_PCT } from '@open-northland/data';
import {
  equipmentOfJob,
  equipmentWith,
  heldAt,
  type NewMonster,
  type NewPerson,
  writtenIdentity,
} from '@open-northland/editor/objects';
import type { Monster, Person } from '@open-northland/map-format';
import { element, setChildren, setHidden } from '../../../../hud/dom/parts/dom.js';
import { focusedKey, focusFirstKey } from '../../../controls/control-key.js';
import { createNote } from '../../../controls/note.js';
import { type CatalogueEntry, isFigureEntry, type OwnedEntry } from '../catalogue/entries.js';
import { type PeopleTile, type PeopleTiles, sameIdentity, tileOffers } from '../catalogue/people.js';
import { inspectorSections, type SectionFolds } from '../inspector/parts.js';
import { behaviourRows, IGNORES_ORDERS } from './behaviour.js';
import { type BodyHolder, bodyBlock } from './body.js';
import { type EquipmentHolder, equipmentBlock } from './equipment.js';
import {
  droppedBy,
  gathersList,
  type IdentityHolder,
  type IdentityListsDeps,
  identityLists,
  weaponList,
} from './identity-lists.js';

/** What „Postaw” gives each person it places of his own: his goods but the weapon of his class, his hit
 *  points and size, the trait of „Nie słucha rozkazów” and the good he gathers, as the format writes them
 *  on a person. */
export type PersonKit = Pick<NewPerson, 'equipment' | 'hitpoints' | 'scalePct' | 'behavior' | 'gathers'>;

/** `equipment` without the weapon, which a soldier's class gives him; undefined once nothing is left. */
function goodsOf(equipment: PersonKit['equipment']): PersonKit['equipment'] {
  if (equipment === undefined) return undefined;
  const { weapon: _class, ...goods } = equipment;
  return Object.keys(goods).length === 0 ? undefined : goods;
}

/** The kit Alt + click takes off `unit`: a monster holds and gathers no goods. */
export function takenKit(unit: Person | Monster): PersonKit {
  return {
    equipment: unit.kind === 'person' ? goodsOf(unit.equipment) : undefined,
    hitpoints: unit.hitpoints,
    scalePct: unit.scalePct,
    behavior: unit.behavior?.filter((trait) => trait === IGNORES_ORDERS),
    gathers: unit.kind === 'person' ? unit.gathers : undefined,
  };
}

/** `unit` placed with `kit`: a soldier keeps the weapon of his class beside the kit's goods, and a
 *  monster takes no goods. */
export function withKit(unit: NewPerson | NewMonster, kit: PersonKit | undefined): NewPerson | NewMonster {
  if (kit === undefined) return unit;
  const { equipment, gathers, ...body } = kit;
  if (unit.kind === 'monster') return { ...unit, ...body };
  const weapon = unit.equipment?.weapon;
  const held = { ...(weapon === undefined ? {} : { weapon }), ...goodsOf(equipment) };
  const { equipment: _own, ...rest } = unit;
  return {
    ...rest,
    ...body,
    ...(gathers === undefined ? {} : { gathers }),
    ...(Object.keys(held).length === 0 ? {} : { equipment: held }),
  };
}

/** What „Postaw” gives the people it places, chosen per tile for as long as the stage is open. */
export interface PlacingKit {
  /** The choice of the kind shown, which the placing options hold. */
  readonly element: HTMLElement;
  /** Show the choice for `entry`; nothing for null and for a kind of no person. */
  show(entry: CatalogueEntry | null): void;
  /** What a person of `entry` is placed with, the same object until the kit changes; undefined for
   *  nothing and for a kind of no person. */
  of(entry: CatalogueEntry): PersonKit | undefined;
  /** `entry`'s tile places him from now on, by whichever way he was picked: the tile's kit is fitted to
   *  his trade, saying what it took away. */
  repicked(entry: OwnedEntry): void;
  /** Place people of `entry` with `kit` from now on, as Alt + click takes it off a person; what the kind's
   *  trade may not take is left out. */
  take(entry: OwnedEntry, kit: PersonKit | undefined): void;
}

/** The fold of the kit's „Wyposażenie”, apart from a placed person's. */
const EQUIPMENT_FOLD = 'placing.equipment';

export interface PlacingKitDeps extends IdentityListsDeps {
  /** Which sections the author folded, kept with the inspector's. */
  readonly folds: SectionFolds;
  /** The tiles of „Ludzie”, the persons of each sharing one kit. */
  readonly people: Pick<PeopleTiles, 'tileOf'>;
  /** Place `entry` from now on, as a list of his tile picked him. */
  readonly choose: (entry: OwnedEntry) => void;
}

/** Whether a person of `entry` is placed with goods of his own: a monster fights with what its body has,
 *  as the shipped maps place every one, without goods. */
const armed = (entry: OwnedEntry): boolean => entry.kind !== 'monster';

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
    ...(kit.gathers === undefined ? {} : { gathers: kit.gathers }),
  };
  return Object.keys(held).length === 0 ? undefined : held;
}

/** How many goods `equipment` holds besides the weapon. */
const goodsIn = (equipment: PersonKit['equipment']): number =>
  [equipment?.armor, equipment?.boots, equipment?.tool].filter((good) => good !== undefined).length +
  (equipment?.misc?.length ?? 0);

/**
 * The kit choice of „Postaw”, the blocks of a placed person's properties for the armed kind: the lists of
 * his tile first, then his body, „Nie słucha rozkazów” and his goods, folded until the kit holds one. The
 * persons of a tile share one kit, which every pick of the tile fits to the trade picked; the good a
 * gatherer is held to is his trade's own. A kind on a tile of its own keeps its own kit.
 */
export function createPlacingKit(deps: PlacingKitDeps): PlacingKit {
  const root = element('div', 'editor-objects__kit');
  /** The kit of each tile, of a kind alone on its tile by its entry; without the good gathered. */
  const chosen = new Map<OwnedEntry | PeopleTile, PersonKit>();
  /** The good each gatherer's trade is held to. */
  const gathered = new Map<OwnedEntry, string>();
  /** What the last pick of a tile took away, under its list until the next pick or another tile. */
  let dropped: { readonly tile: PeopleTile; readonly text: string } | null = null;
  /** The kit each entry is placed with as composed last, which a placing trial knows again by identity. */
  const composed = new Map<OwnedEntry, PersonKit | undefined>();
  let shown: OwnedEntry | null = null;
  const ownerOf = (entry: OwnedEntry): OwnedEntry | PeopleTile => deps.people.tileOf(entry) ?? entry;
  const keep = (entry: OwnedEntry, kit: PersonKit | undefined): void => {
    const { gathers, ...rest } = kit ?? {};
    const shared = kitOf(rest);
    if (shared === undefined) chosen.delete(ownerOf(entry));
    else chosen.set(ownerOf(entry), shared);
    const goods = deps.choices.gatherGoods(entry.slug);
    if (gathers !== undefined && goods.some((good) => good.slug === gathers)) gathered.set(entry, gathers);
    else gathered.delete(entry);
    composed.clear();
  };
  const kitFor = (entry: OwnedEntry): PersonKit | undefined => {
    if (composed.has(entry)) return composed.get(entry);
    const kit = kitOf({ ...chosen.get(ownerOf(entry)), gathers: gathered.get(entry) });
    composed.set(entry, kit);
    return kit;
  };
  const change = (entry: OwnedEntry, fields: KitFields): void => {
    keep(entry, kitOf({ ...kitFor(entry), ...fields }));
    draw();
  };
  /** `kit` without what a person of `entry` may not take: the goods his trade does not hold and a body
   *  of his own where his trade takes none; and whether it took goods or a body away. */
  const fitted = (entry: OwnedEntry, kit: PersonKit | undefined) => {
    const job = entry.slug;
    const equipment = armed(entry)
      ? goodsOf(equipmentOfJob(kit?.equipment, job, deps.choices.equipment.holds))
      : undefined;
    const body = deps.choices.body.takes(job);
    const ownBody = kit?.hitpoints !== undefined || kit?.scalePct !== undefined;
    return {
      kit: kitOf({
        equipment,
        ...(body ? { hitpoints: kit?.hitpoints, scalePct: kit?.scalePct } : {}),
        behavior: kit?.behavior?.filter((trait) => trait === IGNORES_ORDERS),
        gathers: kit?.gathers,
      }),
      equipment: goodsIn(kit?.equipment) > goodsIn(equipment),
      body: !body && ownBody,
    };
  };
  /** The holder of the lists of `tile`, showing `identity`, whose pick places the person picked. A tile
   *  has one list of persons, which the note of its last pick stands under. */
  const holderOf = (identity: PersonIdentity, tile: PeopleTile): IdentityHolder => ({
    held: identity,
    offers: tileOffers(tile),
    pick(next) {
      const wanted = writtenIdentity(next);
      const picked = tile.picks.find(
        (each) => each.person !== null && sameIdentity(each.person.identity, wanted),
      );
      // The tile's offers name its persons alone, so every entry finds one.
      if (picked !== undefined) deps.choose(picked);
    },
    said() {
      const note = createNote();
      if (dropped?.tile === tile) note.say(dropped.text);
      return note.element;
    },
  });
  /** The lists of `entry`'s tile: „Broń” of a soldier, „Zawód” and „Zbiera” of a settler, „Płeć” of a
   *  child and a baby; none for a kind alone on its tile. */
  const listsOf = (entry: OwnedEntry): HTMLElement[] => {
    const tile = deps.people.tileOf(entry);
    if (tile === undefined || entry.person === null) return [];
    const holder = holderOf(entry.person.identity, tile);
    switch (tile.tile) {
      case 'soldier': {
        const weapon = weaponList(deps, holder);
        return weapon === null ? [] : [weapon];
      }
      case 'settler':
        return [
          // The tile's offers are the trades it places, so „Zawód” lists them all.
          ...identityLists(deps, holder, { job: () => true }),
          ...gathersList(deps, entry.slug, gathered.get(entry), (good) => change(entry, { gathers: good })),
        ];
      case 'child':
      case 'baby':
        return identityLists(deps, holder, { sex: true });
      case 'woman':
        return [];
    }
  };
  const equipmentOf = (entry: OwnedEntry): EquipmentHolder => {
    const equipment = kitFor(entry)?.equipment;
    return {
      jobs: [entry.slug],
      held: (place) => ({ kind: 'same', good: heldAt(equipment, place) }),
      carried: equipment?.misc?.length ?? 0,
      pick: (place, good) => change(entry, { equipment: equipmentWith(equipment, place, good) }),
    };
  };
  const bodyOf = (entry: OwnedEntry): BodyHolder => {
    const kit = kitFor(entry);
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
        held: () => ({ kind: 'same', value: kitFor(entry)?.behavior?.includes(IGNORES_ORDERS) === true }),
        set: (_only, on) => change(entry, { behavior: on ? [IGNORES_ORDERS] : undefined }),
      },
      new Set([IGNORES_ORDERS]),
    );
  /** „Wyposażenie” under a head that folds it, as a placed person's: most people are placed without. */
  const equipmentSection = (entry: OwnedEntry, weaponLine: boolean): HTMLElement[] => {
    const goods = goodsIn(kitFor(entry)?.equipment);
    return inspectorSections(
      [
        {
          id: EQUIPMENT_FOLD,
          title: deps.words.objects.properties.equipment.title,
          ...(goods > 0 ? { count: goods } : {}),
          rows: equipmentBlock(deps, equipmentOf(entry), { weaponLine }),
          startsFolded: goods === 0,
        },
      ],
      deps.folds,
    );
  };
  function draw(): void {
    const lists = shown === null ? [] : listsOf(shown);
    // „Broń” of a soldier's tile names his weapon, which „Wyposażenie” leaves to it.
    const weaponListed = shown?.person?.tile === 'soldier' && lists.length > 0;
    const nodes =
      shown === null
        ? []
        : [
            ...lists,
            ...bodyBlock(deps, bodyOf(shown)),
            ...behaviourOf(shown),
            ...(armed(shown) ? equipmentSection(shown, !weaponListed) : []),
          ];
    const key = focusedKey(root);
    setChildren(root, nodes);
    setHidden(root, nodes.length === 0);
    if (key !== null) focusFirstKey(root, [key], root);
  }
  return {
    element: root,
    show(entry) {
      const next = isFigureEntry(entry) ? entry : null;
      // A note stays with the tile whose pick said it.
      if (next === null || dropped?.tile !== ownerOf(next)) dropped = null;
      shown = next;
      draw();
    },
    of: (entry) => (isFigureEntry(entry) ? kitFor(entry) : undefined),
    repicked(entry) {
      const tile = deps.people.tileOf(entry);
      if (tile === undefined) return;
      const fit = fitted(entry, { ...chosen.get(tile), gathers: gathered.get(entry) });
      keep(entry, fit.kit);
      const text = droppedBy(deps.words, { ...fit, links: [], family: 0, crew: false });
      dropped = text === '' ? null : { tile, text };
    },
    take(entry, kit) {
      keep(entry, fitted(entry, kit).kit);
      dropped = null;
      if (shown !== null && ownerOf(entry) === ownerOf(shown)) draw();
    },
  };
}
