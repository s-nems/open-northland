import { CHEST_TYPES, type ChestKind, HALF_CELLS_PER_CELL, type MapNode } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type CopiedLandscape,
  copiedLandscape,
  editLandscapeObject,
  familyOf,
  type LandscapeKind,
  setShoalFish,
} from '@open-northland/editor/objects';
import { compareLabels, formatMessage } from '@open-northland/i18n';
import type { GroundTable } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { KEY_ATTRIBUTE, keepingKeyFocus } from '../../../controls/control-key.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import {
  type HerdEntry,
  type LandscapeEntry,
  offered,
  type ShoalEntry,
  shownLevel,
  writtenFields,
} from '../catalogue/entries.js';
import {
  createInspectorFrame,
  inspectorHeader,
  inspectorRow,
  inspectorSections,
  type SectionFolds,
  type SectionView,
} from '../inspector/parts.js';
import { positionRow } from '../inspector/position-row.js';
import type { ChestRewardName } from '../options/chest-choices.js';
import { createPlaceOptions, type OwnerChoice } from '../options/options.js';
import { animalBehaviourSection } from './animal-behaviour.js';
import { animalIdentitySection } from './animal-identity.js';
import { animalOwnerRow } from './animal-owner.js';
import { createChestRules } from './chest-rules.js';
import { holdsThing, type Thing, thingSet } from './hit.js';
import type { RuleLinks } from './rule-links.js';

/** The keys of the properties' controls, which the keyboard finds again once they are drawn anew. */
const KEYS = { kind: 'object.kind', x: 'object.x', y: 'object.y' } as const;

export interface ObjectPropertiesDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly grounds: GroundTable;
  /** Every landscape kind of the content by name. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The catalogue's landscape kinds, and its shoal. */
  readonly landscape: readonly LandscapeEntry[];
  readonly shoal: ShoalEntry | null;
  /** The catalogue's animal species by slug. */
  readonly herds: ReadonlyMap<string, HerdEntry>;
  /** The game's name of an animal species by its slug. */
  readonly speciesLabel: (species: string) => string;
  /** The players a wall, a gate or an animal may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** What a chest of `kind` with contents type `contents` hands out, null for nothing. */
  readonly chestReward: (kind: ChestKind, contents: number) => ChestRewardName | null;
  readonly links: RuleLinks;
  /** Which sections the author folded. */
  readonly folds: SectionFolds;
  /** Paint the picture of a landscape kind, an animal species or the shoal; false where it has none. */
  readonly pictures: {
    landscape(image: HTMLImageElement, entry: LandscapeEntry): Promise<boolean>;
    animal(image: HTMLImageElement, species: string): boolean;
    shoal(image: HTMLImageElement): boolean;
  };
  /** Move the thing on node `from` to node `to`; why not in words, or null once it moved. */
  readonly move: (thing: Thing, to: MapNode) => string | null;
  readonly showPlace: ShowPlace;
}

/** The properties of one landscape object, shoal or animal. */
export interface ObjectProperties {
  readonly element: HTMLElement;
  /** Show `thing`'s properties, or nothing with null or a building, a person, a vehicle or a signpost. */
  show(thing: Thing | null): void;
}

/**
 * The inspector of one landscape object, the shoals on a node or an animal: the header with its picture,
 * name and kind, and „Podstawy”: for a landscape object „Rodzaj”, the kinds of its family, the owner of a
 * wall or a gate and its level under its own word as „Postaw” offers them, a shoal's fish, and „Pozycja
 * (hexy)”, whose typed node moves it as the map lets it; then a chest's „Po otwarciu” and an animal's
 * „Zachowanie” and „Skrypty”, under an animal's „Tożsamość” first. Each edit is one undo step; a refused one says why beside its control.
 */
export function createObjectProperties(deps: ObjectPropertiesDeps): ObjectProperties {
  const { model, scope, words } = deps;
  const own = words.objects.select;
  const root = element('section', 'editor-objects__properties editor-inspector');
  root.tabIndex = -1;
  const frame = createInspectorFrame();
  root.append(frame.element);
  const byName = new Map(deps.landscape.map((entry) => [entry.kind.name, entry]));
  const animalBehaviour = animalBehaviourSection({ words, model, scope, history: deps.history });
  const animalOwner = animalOwnerRow(deps);
  const animalIdentity = animalIdentitySection({
    words,
    model,
    scope,
    history: deps.history,
    herds: [...deps.herds.values()],
    speciesLabel: deps.speciesLabel,
  });
  const chestRules = createChestRules({ words, model, scope, history: deps.history, links: deps.links });
  /** What the last edit of a control said beside it, until the next edit. */
  const notices = new Map<string, string>();
  let shown: Thing | null = null;
  const nodeWidth = (): number => scope.terrain.width * HALF_CELLS_PER_CELL;
  const step = (kind: string) =>
    ({ name: { key: 'objects.steps.object', params: { kind } }, stage: 'objects' }) as const;
  /** A landscape object's fields written anew, or why not beside control `at`. */
  const edit = (node: number, next: CopiedLandscape, at: string): void => {
    notices.clear();
    const label = byName.get(next.name)?.label ?? next.name;
    const refusal = editLandscapeObject(
      model,
      deps.history,
      scope.subMap,
      deps.grounds,
      deps.kinds,
      node,
      next,
      step(label),
    );
    if (refusal !== null && refusal !== 'gone')
      notices.set(
        at,
        formatMessage(words.objects.properties.refused, { reason: words.objects.refusals[refusal] }),
      );
    draw();
  };
  const options = createPlaceOptions({
    words: words.objects,
    owners: deps.owners,
    chestReward: deps.chestReward,
    onLevel(level) {
      const thing = shown;
      if (thing?.kind === 'shoal') {
        notices.clear();
        const at = nodeOf(thing.node);
        const name = { key: 'objects.steps.fish', params: { count: level } };
        setShoalFish(model, deps.history, scope.subMap, at.hx, at.hy, level, { name, stage: 'objects' });
        draw();
        return;
      }
      const held = thing?.kind === 'landscape' ? fieldsAt(thing.node) : null;
      const kind = held === null ? undefined : deps.kinds.get(held.name);
      if (thing?.kind === 'landscape' && held !== null && kind !== undefined)
        edit(thing.node, { ...held, ...writtenFields(kind, level) }, 'level');
    },
    onOwner(owner) {
      const held = shown?.kind === 'landscape' ? fieldsAt(shown.node) : null;
      if (shown?.kind === 'landscape' && held !== null) edit(shown.node, { ...held, owner }, 'owner');
    },
    onInfinite(infinite) {
      const held = shown?.kind === 'landscape' ? fieldsAt(shown.node) : null;
      const kind = held === null ? undefined : deps.kinds.get(held.name);
      if (shown?.kind === 'landscape' && held !== null && kind !== undefined) {
        edit(
          shown.node,
          {
            ...held,
            ...(infinite ? writtenFields(kind, kind.highest) : {}),
            infinite,
          },
          'level',
        );
      }
    },
  });
  const nodeOf = (node: number): MapNode => ({
    hx: node % nodeWidth(),
    hy: Math.floor(node / nodeWidth()),
  });
  const fieldsAt = (node: number): CopiedLandscape | null => {
    const { lanes, names } = scope.terrain;
    const name = names.objects[lanes.objectType[node] ?? NO_OBJECT];
    return name === undefined ? null : copiedLandscape(lanes, name, node);
  };
  const said = (at: string): HTMLElement => {
    const note = createNote();
    const text = notices.get(at);
    if (text !== undefined) note.say(text);
    return note.element;
  };
  /** „Rodzaj”: the kinds of the catalogue of the family of `name`; null where it has no other. */
  const kindRow = (node: number, held: CopiedLandscape): HTMLElement | null => {
    const family = familyOf(held.name);
    // A kind „Postaw” does not offer stays for the object that holds it, never as another's choice.
    const alike = deps.landscape
      .filter(
        (entry) => familyOf(entry.kind.name) === family && (offered(entry) || entry.kind.name === held.name),
      )
      .sort((a, b) => compareLabels()(a.label, b.label));
    if (alike.length <= 1 || !alike.some((entry) => entry.kind.name === held.name)) return null;
    const pick = dropdownControl<string>({
      label: own.kind,
      className: 'on-res-select',
      entries: alike.map((entry) => ({ id: entry.kind.name, label: entry.label })),
      active: held.name,
      onPick(name) {
        const kind = deps.kinds.get(name);
        // Read as the object stands now: another tool may have tinted it since the row was drawn.
        const now = fieldsAt(node);
        if (kind === undefined || now === null) return;
        // The new kind keeps the level as far as it grows, a chest's contents, which a chest made of
        // another kind holds none of, an owner only where it takes one, and its tint.
        const keepInfinite = now.infinite === true && byName.get(name)?.level.kind === 'amount';
        const fields = kind.chest
          ? writtenFields(kind, now.chest ?? CHEST_TYPES.empty)
          : writtenFields(kind, keepInfinite ? kind.highest : Math.min(Math.max(now.level, 1), kind.highest));
        edit(
          node,
          {
            name,
            ...fields,
            owner: kind.ownable ? now.owner : null,
            tint: now.tint,
            ...(keepInfinite ? { infinite: true } : {}),
          },
          KEYS.kind,
        );
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.kind);
    return inspectorRow(own.kind, [pick.root, said(KEYS.kind)]);
  };
  const position = (thing: Thing, at: MapNode): HTMLElement =>
    positionRow({
      words,
      terrain: scope.terrain,
      at,
      keys: KEYS,
      move(to) {
        notices.clear();
        const refusal = deps.move(thing, to);
        if (refusal !== null)
          notices.set(KEYS.x, formatMessage(words.objects.properties.refused, { reason: refusal }));
        draw();
      },
      showPlace: deps.showPlace,
      said: said(KEYS.x),
    });
  const basics = (rows: readonly (HTMLElement | null)[]): SectionView => ({
    id: 'basics',
    title: words.objects.properties.basics,
    rows: rows.filter((row): row is HTMLElement => row !== null),
  });

  function draw(): void {
    const thing = shown;
    const parts = thing === null ? null : partsOf(thing);
    keepingKeyFocus(root, () => {
      setHidden(root, parts === null);
      if (parts !== null) frame.lay(parts.header, parts.rest);
    });
  }
  /** The header and the sections of `thing`; null for a thing this inspector does not show. */
  function partsOf(thing: Thing): { header: HTMLElement; rest: HTMLElement[] } | null {
    const { script } = scope;
    const lay = (header: HTMLElement, sections: readonly (SectionView | null)[]) => ({
      header,
      rest: inspectorSections(sections, deps.folds),
    });
    if (thing.kind === 'unit') {
      const unit = script.units.find((each) => each.id === thing.id);
      if (unit?.kind !== 'animal') return null;
      const owner = deps.owners().find((choice) => choice.seat === unit.seat);
      return lay(
        inspectorHeader({
          title: deps.speciesLabel(unit.species),
          kind: own.kinds.animal,
          ...(owner === undefined ? {} : { owner }),
          paint: (image) => deps.pictures.animal(image, unit.species),
        }),
        [
          animalIdentity(unit),
          basics([animalOwner([unit], words.objects.options.owner), position(thing, unit)]),
          animalBehaviour([unit]),
          deps.links.of(unit),
        ],
      );
    }
    const at = nodeOf(thing.node);
    if (thing.kind === 'shoal') {
      const shoal = scope.terrain.fish.find(({ hx, hy }) => hx === at.hx && hy === at.hy);
      if (shoal === undefined || deps.shoal === null) return null;
      options.show(deps.shoal, {
        level: shoal.count,
        owner: null,
        placing: null,
        infinite: false,
        random: null,
      });
      return lay(
        inspectorHeader({
          title: deps.shoal.label,
          kind: own.kinds.landscape,
          paint: deps.pictures.shoal,
        }),
        [basics([options.element, position(thing, at)])],
      );
    }
    const held = fieldsAt(thing.node);
    if (held === null) return null;
    const entry = byName.get(held.name);
    const chest = entry?.level.kind === 'chest';
    const rows: (HTMLElement | null)[] = [kindRow(thing.node, held)];
    if (entry !== undefined) {
      options.show(entry, {
        level: shownLevel(held),
        owner: held.owner,
        placing: null,
        infinite: held.infinite === true,
        random: null,
      });
      rows.push(options.element, said('level'), said('owner'));
      if (chest) rows.push(noteLine(own.chestWayReward));
    }
    rows.push(position(thing, at));
    const owner =
      entry?.kind.ownable !== true
        ? undefined
        : (deps.owners().find((choice) => choice.seat === held.owner) ?? words.objects.options.nobody);
    return lay(
      inspectorHeader({
        title: entry?.label ?? held.name,
        kind: own.kinds.landscape,
        ...(owner === undefined ? {} : { owner }),
        ...(entry === undefined ? {} : { paint: (image) => deps.pictures.landscape(image, entry) }),
      }),
      [basics(rows), chest ? chestRules.section(at) : null],
    );
  }

  let drawnScript: object | null = null;
  return {
    element: root,
    show(thing) {
      // What an edit said goes with the next edit, and with the thing it was said of.
      const same = shown !== null && thing !== null && holdsThing(thingSet(shown), thing);
      if (!same || scope.script !== drawnScript) notices.clear();
      drawnScript = scope.script;
      shown = thing;
      draw();
    },
  };
}
