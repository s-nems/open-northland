import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  editLandscapeObject,
  type LandscapeKind,
  type LatticeNode,
  setShoalFish,
} from '@open-northland/editor/objects';
import type { ChestKind } from '@open-northland/sim';
import { element, setChildren, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { compareLabels, formatMessage } from '../../../../../i18n/index.js';
import { createNumberField } from '../../../controls/number-field.js';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote } from '../../../shell/note.js';
import { nodePlace, type ShowPlace, showOnMapButton } from '../../../shell/show-on-map.js';
import type { LandscapeEntry, ShoalEntry } from '../catalogue.js';
import type { ChestRewardName } from '../chest-choices.js';
import { familyOf } from '../names.js';
import { createPlaceOptions, type OwnerChoice } from '../options.js';
import { createChestRules } from './chest-rules.js';
import type { Thing } from './hit.js';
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
  /** The game's name of an animal species by its slug. */
  readonly speciesLabel: (species: string) => string;
  /** The players a wall or a gate may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** What a chest of `kind` with contents type `contents` hands out, null for nothing. */
  readonly chestReward: (kind: ChestKind, contents: number) => ChestRewardName | null;
  readonly links: RuleLinks;
  /** Move the thing on node `from` to node `to`; why not in words, or null once it moved. */
  readonly move: (thing: Thing, to: LatticeNode) => string | null;
  readonly showPlace: ShowPlace;
}

/** The properties of one landscape object, shoal or animal. */
export interface ObjectProperties {
  readonly element: HTMLElement;
  /** Show `thing`'s properties, or nothing with null or a building, a person, a vehicle or a signpost. */
  show(thing: Thing | null): void;
}

/**
 * The properties of one landscape object, the shoals on a node or an animal: the title with the kind; for a
 * landscape object „Rodzaj”, the kinds of its family, the owner of a wall or a gate and its level under its
 * own word as „Postaw” offers them, and for a chest the rules that wait for its opening; a shoal's fish; an animal's „Grupy” and „Używają go reguły”; and „Pozycja
 * (hexy)”, whose typed node moves it as the map lets it. Each edit is one undo step; a refused one says why
 * beside its control.
 */
export function createObjectProperties(deps: ObjectPropertiesDeps): ObjectProperties {
  const { model, scope, words } = deps;
  const own = words.objects.select;
  const root = element('section', 'editor-objects__properties');
  root.tabIndex = -1;
  const body = element('div', 'editor-objects__props');
  root.append(body);
  const byName = new Map(deps.landscape.map((entry) => [entry.kind.name, entry]));
  const chestRules = createChestRules({ words, model, scope, history: deps.history, links: deps.links });
  /** What the last edit of a control said beside it, until the next edit. */
  const notices = new Map<string, string>();
  let shown: Thing | null = null;
  const nodeWidth = (): number => scope.terrain.width * HALF_CELLS_PER_CELL;
  const step = (kind: string) =>
    ({ name: { key: 'objects.steps.object', params: { kind } }, stage: 'objects' }) as const;
  /** A landscape object's fields written anew, or why not beside control `at`. */
  const edit = (
    node: number,
    next: { name: string; level: number; owner: number | null },
    at: string,
  ): void => {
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
        const at = nodeOf(thing.node);
        const name = { key: 'objects.steps.fish', params: { count: level } };
        setShoalFish(model, deps.history, scope.subMap, at.hx, at.hy, level, { name, stage: 'objects' });
        draw();
        return;
      }
      const held = thing?.kind === 'landscape' ? fieldsAt(thing.node) : null;
      if (thing?.kind === 'landscape' && held !== null) edit(thing.node, { ...held, level }, 'level');
    },
    onOwner(owner) {
      const held = shown?.kind === 'landscape' ? fieldsAt(shown.node) : null;
      if (shown?.kind === 'landscape' && held !== null) edit(shown.node, { ...held, owner }, 'owner');
    },
  });
  const nodeOf = (node: number): LatticeNode => ({
    hx: node % nodeWidth(),
    hy: Math.floor(node / nodeWidth()),
  });
  const fieldsAt = (node: number): { name: string; level: number; owner: number | null } | null => {
    const { lanes, names } = scope.terrain;
    const name = names.objects[lanes.objectType[node] ?? NO_OBJECT];
    if (name === undefined) return null;
    const owner = lanes.objectOwner[node] ?? NO_OWNER;
    return { name, level: lanes.objectLevel[node] ?? 0, owner: owner === NO_OWNER ? null : owner };
  };
  const said = (at: string): HTMLElement => {
    const note = createNote();
    const text = notices.get(at);
    if (text !== undefined) note.say(text);
    return note.element;
  };
  const field = (caption: string, ...controls: HTMLElement[]): HTMLElement => {
    const row = element('div', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, caption);
    row.append(label, ...controls);
    return row;
  };
  const titleOf = (text: string, kind: string | null): HTMLElement => {
    const title = element('h4', 'editor-objects__title');
    write(title, text);
    if (kind !== null) {
      const small = element('small', 'editor-note');
      write(small, kind);
      title.append(' ', small);
    }
    return title;
  };
  /** „Rodzaj”: the kinds of the catalogue of the family of `name`; null where it has no other. */
  const kindRow = (
    node: number,
    held: { name: string; level: number; owner: number | null },
  ): HTMLElement | null => {
    const family = familyOf(held.name);
    const alike = deps.landscape
      .filter((entry) => familyOf(entry.kind.name) === family)
      .sort((a, b) => compareLabels()(a.label, b.label));
    if (alike.length <= 1 || !alike.some((entry) => entry.kind.name === held.name)) return null;
    const pick = dropdownControl<string>({
      label: own.kind,
      className: 'on-res-select',
      entries: alike.map((entry) => ({ id: entry.kind.name, label: entry.label })),
      active: held.name,
      onPick(name) {
        const kind = deps.kinds.get(name);
        if (kind === undefined) return;
        // The new kind keeps the level as far as it grows and an owner only where it takes one.
        const level = Math.min(Math.max(held.level, 1), kind.highest);
        edit(node, { name, level, owner: kind.ownable ? held.owner : null }, KEYS.kind);
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.kind);
    return field(own.kind, pick.root, said(KEYS.kind));
  };
  const positionRow = (thing: Thing, at: LatticeNode): HTMLElement => {
    const { terrain } = scope;
    const props = words.objects.properties;
    const axis = (
      key: string,
      label: string,
      most: number,
      value: number,
      moved: (to: number) => LatticeNode,
    ) => {
      const number = createNumberField(
        label,
        props.positionTip,
        { least: 0, most },
        formatMessage(props.positionRange, { most }),
        (to) => {
          const refusal = deps.move(thing, moved(to));
          if (refusal !== null) notices.set(KEYS.x, formatMessage(props.refused, { reason: refusal }));
          draw();
        },
      );
      delete number.input.dataset.toolSetting;
      number.input.setAttribute(KEY_ATTRIBUTE, key);
      number.show(value);
      return number;
    };
    const x = axis(KEYS.x, props.x, terrain.width * HALF_CELLS_PER_CELL - 1, at.hx, (hx) => ({ ...at, hx }));
    const y = axis(KEYS.y, props.y, terrain.height * HALF_CELLS_PER_CELL - 1, at.hy, (hy) => ({ ...at, hy }));
    const pair = element('span', 'editor-objects__position');
    const show = showOnMapButton(words.shell, () => deps.showPlace(nodePlace(at.hx, at.hy)));
    pair.append(x.input, y.input, show);
    return field(props.position, pair, x.note, y.note, said(KEYS.x));
  };

  function draw(): void {
    const thing = shown;
    const key = focusedKey(root);
    const parts = thing === null ? [] : partsOf(thing);
    setHidden(root, parts.length === 0);
    setChildren(body, parts);
    if (key !== null) focusFirstKey(root, [key], root);
  }
  function partsOf(thing: Thing): HTMLElement[] {
    const { script } = scope;
    if (thing.kind === 'unit') {
      const unit = script.units.find((each) => each.id === thing.id);
      if (unit?.kind !== 'animal') return [];
      return [
        titleOf(deps.speciesLabel(unit.species), own.kinds.animal),
        positionRow(thing, unit),
        ...deps.links.of(unit),
      ];
    }
    const at = nodeOf(thing.node);
    if (thing.kind === 'shoal') {
      const shoal = scope.terrain.fish.find(({ hx, hy }) => hx === at.hx && hy === at.hy);
      if (shoal === undefined || deps.shoal === null) return [];
      options.show(deps.shoal, shoal.count, null, false);
      return [titleOf(deps.shoal.label, null), options.element, positionRow(thing, at)];
    }
    const held = fieldsAt(thing.node);
    if (held === null) return [];
    const entry = byName.get(held.name);
    const parts: (HTMLElement | null)[] = [
      titleOf(entry?.label ?? held.name, own.kinds.landscape),
      kindRow(thing.node, held),
    ];
    if (entry !== undefined) {
      options.show(entry, held.level, held.owner, false);
      parts.push(options.element, said('level'), said('owner'));
      if (entry.level.kind === 'chest') parts.push(...chestRules.parts(at));
    }
    parts.push(positionRow(thing, at));
    return parts.filter((part): part is HTMLElement => part !== null);
  }

  let drawnScript: object | null = null;
  return {
    element: root,
    show(thing) {
      // An edit clears what the edits before it said.
      if (scope.script !== drawnScript) notices.clear();
      drawnScript = scope.script;
      shown = thing;
      draw();
    },
  };
}
