import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { ofNoPeople } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import { type LatticeNode, type OwnedUnit, setJob, setOwner } from '@open-northland/editor/objects';
import { setStock } from '@open-northland/editor/players';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import { button, element, setChildren, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { createNumberField } from '../../../controls/number-field.js';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { createNote } from '../../../shell/note.js';
import { nodePlace, type ShowPlace, showOnMapButton } from '../../../shell/show-on-map.js';
import { createOffersBlock } from '../../../units/offers.js';
import { stockList } from '../../../units/stock.js';
import type { PlayerChoices } from '../../players/choices.js';
import { controlName } from '../../players/seat-row.js';
import { buildingName, contentName } from '../../players/view.js';
import { type OwnerChoice, paintOwnerChip } from '../options.js';
import { bodyBlock, IGNORES_ORDERS, peopleBody } from './body.js';
import { type EquipmentBlockDeps, equipmentBlock, peopleHolder } from './equipment.js';
import type { OwnedNames } from './names.js';
import type { LinkNotes, PeopleLinks } from './people-links.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];

/** The keys of the properties' controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  owner: 'unit.owner',
  level: 'unit.level',
  job: 'unit.job',
  x: 'unit.x',
  y: 'unit.y',
  stock: 'unit.stock',
} as const;
/** What a unit carries from the map that no field edits, in the order the line names it. */
const KEPT_FIELDS = ['crew', 'experience', 'behaviour', 'gathers', 'load'] as const;
type KeptField = (typeof KEPT_FIELDS)[number];

/** The edits of a unit's properties, each an undo step of its own name. */
export type UnitStep =
  | 'owner'
  | 'level'
  | 'job'
  | 'stock'
  | 'offer'
  | 'link'
  | 'addWorker'
  | 'equipment'
  | 'hitpoints'
  | 'scale'
  | 'orders';

/** What the properties read and do. */
export interface OwnedPropertiesDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units it edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly goodIcons: GoodIconPainter;
  /** The players a unit may belong to, by script number. */
  readonly owners: () => readonly OwnerChoice[];
  /** The levels the chain of house record `house` has, from the lowest. */
  readonly houseLevels: (house: string) => readonly number[];
  /** Put `next` in place as one undo step named `step` of the unit `unit`; `placed`, the units it put on
   *  a node they did not hold, show until the world has them. */
  readonly commit: (next: ScriptDocument, step: UnitStep, unit: OwnedUnit, placed?: readonly Unit[]) => void;
  /** The rows „Grupy” and „Używają go reguły” of `unit`. */
  readonly links: (unit: Unit) => readonly HTMLElement[];
  /** A building's people and a person's home and workplace. */
  readonly peopleLinks: Pick<PeopleLinks, 'rows'>;
  /** Move `unit` to node `to` as a drag of it does, asking first where a rule's group holds it; why not
   *  in words, or null once it moved or a question asks first. */
  readonly move: (unit: OwnedUnit, to: LatticeNode) => string | null;
  readonly showPlace: ShowPlace;
}

/** The properties of the selected unit. */
export interface OwnedProperties {
  readonly element: HTMLElement;
  /** Show `unit`'s properties, or nothing with null. */
  show(unit: OwnedUnit | null): void;
}

/** The fields `unit` carries from the map that no control edits. */
export function keptFields(unit: OwnedUnit): readonly KeptField[] {
  const held: Readonly<Record<KeptField, boolean>> = {
    crew: unit.kind === 'person' && unit.crews !== undefined,
    experience: unit.kind === 'person' && (unit.experience?.length ?? 0) > 0,
    // „Nie słucha rozkazów” edits one bit of the mask.
    behaviour: unit.kind === 'person' && ((unit.behaviour ?? 0) & ~IGNORES_ORDERS) !== 0,
    gathers: unit.kind === 'person' && unit.gathers !== undefined,
    load: unit.kind === 'vehicle' && (unit.stock?.length ?? 0) > 0,
  };
  return KEPT_FIELDS.filter((field) => held[field]);
}

/**
 * The properties of one building, person, vehicle or signpost: its
 * title with its kind; „Właściciel”, the players' chips, with „20 dzikie” pressed for a converted unit of
 * player 20, which can be given to a player and not back; a building's level, a person's trade;
 * „Pozycja (hexy)”, whose typed node moves the unit as the map lets it; a building's people and a
 * person's „Dom” and „Praca” ({@link PeopleLinks}); a building's „Zapasy w budynku”
 * and „Oferty handlowe”; „Grupy” and „Używają go reguły”; and the line „Z mapy: …” naming what the unit
 * keeps that no field edits. Each edit is one undo step; a refused move or level says why beside its
 * control.
 */
export function createOwnedProperties(deps: OwnedPropertiesDeps): OwnedProperties {
  const { scope } = deps;
  const own = deps.words.objects.properties;
  const root = element('section', 'editor-objects__properties');
  // Holds the keyboard where the control it was on is gone.
  root.tabIndex = -1;
  const body = element('div', 'editor-objects__props');
  root.append(body);
  /** What a control's last edit said, until the next edit. */
  const notices = new Map<string, string>();
  let shown: OwnedUnit | null = null;
  let drawnScript: ScriptDocument | null = null;
  /** Set while the properties are drawn: a control the drawing takes away commits as it loses the
   *  keyboard, and the drawing its edit asks for waits until this one is done. */
  let drawing = false;
  let again = false;
  const offers = createOffersBlock({
    words: deps.words,
    script: () => scope.script,
    commit: (_seat, next) => {
      if (shown !== null) deps.commit(next, 'offer', shown);
    },
    goods: deps.choices.goods,
    goodIcons: deps.goodIcons,
    buildingName: (building) => buildingName(deps, building),
    trades: (building) => !deps.choices.isVehicleHouse(building.house, building.level),
    controlName: (control) => controlName(deps, control),
    tell: (at, text) => notices.set(at, text),
    told: (at) => notices.get(at) ?? '',
  });
  const equipment: EquipmentBlockDeps = {
    words: deps.words,
    choices: deps.choices,
    goodIcons: deps.goodIcons,
  };
  const ownerChips = element('div', 'editor-objects__owners');
  ownerChips.setAttribute('role', 'radiogroup');
  ownerChips.setAttribute('aria-label', deps.words.objects.options.owner);
  let chips: HTMLButtonElement[] = [];
  const roving = rovingGrid(ownerChips, (): GridLines => [chips]);

  const field = (caption: string, ...controls: HTMLElement[]): HTMLElement => {
    const row = element('div', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, caption);
    row.append(label, ...controls);
    return row;
  };
  /** `unit` standing as `next` does on another level, or why not beside control `at`. */
  const restand = (next: OwnedUnit, step: 'level', at: string): void => {
    const trial = deps.placing.restand(next);
    if ('refusal' in trial) {
      notices.set(at, formatMessage(own.refused, { reason: trial.refusal }));
      draw(true);
      return;
    }
    deps.commit(trial.script, step, next, trial.placed);
  };

  function ownerRow(unit: OwnedUnit): HTMLElement {
    const owners = deps.owners();
    const wild = unit.seat === 'wild';
    chips = owners.map((choice) => {
      const chip = button('on-button editor-objects__owner');
      chip.setAttribute('role', 'radio');
      paintOwnerChip(deps.words.objects, chip, choice);
      chip.setAttribute('aria-checked', String(choice.seat === unit.seat));
      chip.addEventListener('click', () =>
        deps.commit(setOwner(scope.script, new Set([unit.id]), choice.seat), 'owner', unit),
      );
      return chip;
    });
    // A converted unit of player 20 shows its owner, which no other unit is offered.
    if (wild) {
      const chip = button('on-button editor-objects__owner');
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', 'true');
      write(chip, own.wild);
      setTip(chip, own.wildTip);
      chips = [chip, ...chips];
    }
    for (const [at, chip] of chips.entries()) chip.setAttribute(KEY_ATTRIBUTE, `${KEYS.owner}.${at}`);
    setChildren(ownerChips, chips);
    roving.rest();
    return field(deps.words.objects.options.owner, ownerChips, ...crewNote(unit));
  }

  function levelRow(unit: Extract<OwnedUnit, { kind: 'building' }>): HTMLElement | null {
    const levels = deps.houseLevels(unit.house);
    if (levels.length <= 1) return null;
    const pick = dropdownControl<string>({
      label: own.level,
      className: 'on-res-select',
      entries: levels.map((level) => ({
        id: String(level),
        label: buildingName(deps, { house: unit.house, level }),
      })),
      active: String(unit.level),
      onPick: (id) => restand({ ...unit, level: Number(id) }, 'level', KEYS.level),
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.level);
    return field(own.level, pick.root, said(KEYS.level));
  }

  function jobRow(unit: Extract<OwnedUnit, { kind: 'person' }>): HTMLElement {
    // A man of no people has no trade a tribe holds: he keeps his name, as no pick would write him whole.
    if (ofNoPeople(unit.tribe, unit.job)) {
      const value = element('span', 'editor-objects__fixed');
      write(value, own.noPeople);
      const note = element('p', 'editor-note');
      write(note, own.noPeopleNote);
      return field(own.job, value, note);
    }
    // A person may become one of his people's heroes, as a placed hero may take up a trade.
    const jobs = [...deps.choices.people, ...deps.choices.heroesOf(unit.tribe)];
    const known = jobs.some((job) => job.slug === unit.job);
    const rules = { holds: deps.choices.equipment.holds, takesBody: deps.choices.body.takes };
    const pick = dropdownControl<string>({
      label: own.job,
      className: 'on-res-select',
      entries: [
        ...jobs.map((job) => ({
          id: job.slug,
          label: job.name,
          ...(job.detail === undefined ? {} : { detail: job.detail }),
        })),
        ...(known ? [] : [{ id: unit.job, label: contentName(deps.words, deps.choices, 'job', unit.job) }]),
      ],
      active: unit.job,
      onPick: (job) => deps.commit(setJob(scope.script, unit.id, job, rules), 'job', unit),
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.job);
    return field(own.job, pick.root);
  }

  function positionRow(unit: OwnedUnit): HTMLElement {
    const { terrain } = scope;
    const width = terrain.width * HALF_CELLS_PER_CELL;
    const height = terrain.height * HALF_CELLS_PER_CELL;
    const axis = (
      key: string,
      label: string,
      most: number,
      value: number,
      moved: (to: number) => LatticeNode,
    ) => {
      const number = createNumberField(
        label,
        own.positionTip,
        { least: 0, most },
        formatMessage(own.positionRange, { most }),
        (to) => {
          const refusal = deps.move(unit, moved(to));
          if (refusal === null) return;
          notices.set(KEYS.x, formatMessage(own.refused, { reason: refusal }));
          draw(true);
        },
      );
      // A typed node moves the unit on the map: it is an edit, which waits for the field's commit.
      delete number.input.dataset.toolSetting;
      number.input.setAttribute(KEY_ATTRIBUTE, key);
      number.show(value);
      return number;
    };
    const x = axis(KEYS.x, own.x, width - 1, unit.hx, (hx) => ({ hx, hy: unit.hy }));
    const y = axis(KEYS.y, own.y, height - 1, unit.hy, (hy) => ({ hx: unit.hx, hy }));
    const pair = element('span', 'editor-objects__position');
    const show = showOnMapButton(deps.words.shell, () => deps.showPlace(nodePlace(unit.hx, unit.hy)));
    pair.append(x.input, y.input, show);
    return field(own.position, pair, x.note, y.note, said(KEYS.x));
  }

  /** What an owner change does to the crew `unit` is in or holds: the game seats in a vehicle only people
   *  of its owner, so the edit leaves out the ties another owner breaks. Nothing without a crew. */
  function crewNote(unit: OwnedUnit): HTMLElement[] {
    const note = element('p', 'editor-note');
    if (unit.kind === 'person' && unit.crews !== undefined) write(note, own.crewPerson);
    else if (unit.kind === 'vehicle') {
      const count = scope.script.units.filter(
        (each) => each.kind === 'person' && each.crews?.vehicle === unit.id,
      ).length;
      if (count === 0) return [];
      write(note, formatMessage(pluralForm(count, own.crewVehicle, bcp47Tag()), { count }));
    } else return [];
    note.classList.add('editor-objects__crew');
    return [note];
  }

  /** The words the last edit of control `at` said beside it; nothing while it said none. */
  function said(at: string): HTMLElement {
    const note = createNote();
    const text = notices.get(at);
    if (text !== undefined) note.say(text);
    return note.element;
  }

  function keptLine(unit: OwnedUnit): HTMLElement | null {
    const kept = keptFields(unit);
    if (kept.length === 0) return null;
    const line = element('p', 'editor-note editor-objects__kept');
    write(
      line,
      formatMessage(own.fromMap, { fields: kept.map((each) => own.kept[each]).join(own.separator) }),
    );
    setTip(line, own.fromMapTip);
    return line;
  }

  const linkNotes: LinkNotes = {
    tell(at, text) {
      notices.set(at, text);
      draw(true);
    },
    said,
  };

  /** Draw the properties of the unit shown; `keep` keeps what the last edit said beside its control. */
  function draw(keep = false): void {
    if (drawing) {
      again = true;
      return;
    }
    drawing = true;
    try {
      drawNow(keep);
    } finally {
      drawing = false;
    }
    if (again) {
      again = false;
      draw();
    }
  }
  function drawNow(keep: boolean): void {
    const unit = shown;
    setHidden(root, unit === null);
    if (unit === null) return;
    if (!keep) drawnScript = scope.script;
    const key = focusedKey(root);
    const title = element('h4', 'editor-objects__title');
    write(title, deps.names.unitName(unit));
    const kind = element('small', 'editor-note');
    write(kind, own.kinds[unit.kind]);
    title.append(' ', kind);
    const nodes: (HTMLElement | null)[] = [
      title,
      ownerRow(unit),
      unit.kind === 'building' ? levelRow(unit) : null,
      unit.kind === 'person' ? jobRow(unit) : null,
      positionRow(unit),
      ...deps.peopleLinks.rows(unit, linkNotes),
    ];
    if (unit.kind === 'person') {
      const body = peopleBody(
        [unit],
        deps.choices,
        () => scope.script,
        (next, step) => deps.commit(next, step, unit),
      );
      nodes.push(...bodyBlock(deps, body));
      const holder = peopleHolder(
        [unit],
        own.equipment.nothing,
        () => scope.script,
        (next) => deps.commit(next, 'equipment', unit),
      );
      if (holder !== null) nodes.push(...equipmentBlock(equipment, holder));
    }
    if (unit.kind === 'building') {
      nodes.push(
        ...stockList({
          words: deps.words,
          title: own.stock,
          key: KEYS.stock,
          stock: unit.stock ?? [],
          enabled: true,
          goods: deps.choices.goods,
          slots: deps.choices.stockSlots(unit.house, unit.level),
          goodName: (good) => contentName(deps.words, deps.choices, 'good', good),
          goodIcons: deps.goodIcons,
          told: (at) => notices.get(at) ?? '',
          set(good, count, at, note) {
            deps.commit(setStock(scope.script, unit.id, good, count), 'stock', unit);
            if (note !== '') notices.set(at, note);
            return null;
          },
        }),
      );
      const seat =
        unit.seat === 'wild' ? undefined : scope.script.seats.find((row) => row.seat === unit.seat);
      if (seat !== undefined) {
        offers.show(scope.script, { seat, building: unit });
        nodes.push(offers.element);
      }
    }
    nodes.push(...deps.links(unit), keptLine(unit));
    setChildren(
      body,
      nodes.filter((node): node is HTMLElement => node !== null),
    );
    if (key !== null) focusFirstKey(root, [key], root);
  }

  return {
    element: root,
    show(unit) {
      const script = scope.script;
      // An edit clears what the edits before it said.
      if (script !== drawnScript) notices.clear();
      if (unit === shown && script === drawnScript) return;
      shown = unit;
      draw();
    },
  };
}
