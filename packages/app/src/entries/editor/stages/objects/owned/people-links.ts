import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  freePosts,
  isOwnedUnit,
  type LinkRefusal,
  type LinkRole,
  linkIndex,
  linkTo,
  type NewOwnedUnit,
  type OwnedUnit,
  unlink,
} from '@open-northland/editor/objects';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { MapPress } from '../../../shell/armed.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { nodePlace, showOnMapButton } from '../../../shell/show-on-map.js';
import type { PlayerChoices } from '../../players/choices.js';
import { contentName } from '../../players/view.js';
import type { ObjectsMap } from '../map.js';
import { ownedOn } from './hit.js';
import type { OwnedNames } from './names.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<OwnedUnit, { kind: 'person' }>;
type Building = Extract<OwnedUnit, { kind: 'building' }>;

/** How far from a building's door „Dodaj pracownika” looks for a free node, in node rings. An editor
 *  design value: past it the door is walled in and the author places the person by hand. */
const WORKER_RINGS = 6;

/** The keys of the links' controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  assign: 'unit.links.assign',
  add: 'unit.links.add',
  remove: 'unit.links.remove',
  home: 'unit.links.home',
  work: 'unit.links.work',
  ignored: 'unit.links.ignored',
} as const;

/** What a link's edit commits: the script, the unit its step names and the units it put on a node. */
export type LinkCommit = (
  next: ScriptDocument,
  step: 'link' | 'addWorker',
  unit: OwnedUnit,
  placed?: readonly Unit[],
) => void;

export interface PeopleLinksDeps {
  readonly words: EditorMessages;
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly map: Pick<ObjectsMap, 'arm' | 'unitAt' | 'buildingOn' | 'marks' | 'showPlace'>;
  readonly commit: LinkCommit;
}

/** What the rows say beside a control, owned by the properties that draw them. */
export interface LinkNotes {
  /** Say `text` beside control `at` and draw the properties again. */
  tell(at: string, text: string): void;
  /** The words the last edit of control `at` said, as a note. */
  said(at: string): HTMLElement;
}

/** The home and workplace links of the Obiekty stage's properties. */
export interface PeopleLinks {
  /** A building's „Pracownicy” or „Mieszkańcy”, a person's „Dom” and „Praca”; none for another unit. */
  rows(unit: OwnedUnit, notes: LinkNotes): HTMLElement[];
  /** Draw the lines between `unit` and the units it is linked with; none with null. */
  marks(unit: OwnedUnit | null): void;
  /** Whether a link's pick waits for a click on the map, which no selection then takes. */
  picking(): boolean;
}

export function createPeopleLinks(deps: PeopleLinksDeps): PeopleLinks {
  const { scope, choices, map } = deps;
  const own = deps.words.objects.properties.links;
  const rules = choices.linkRules;
  const unitOf = (id: UnitId): Unit | undefined => scope.script.units.find((each) => each.id === id);
  let picking = false;
  /** The Esc that cancels a pick reaches the selection's own keys after the pick: it waits a task, so
   *  that Esc does not also let the selection go. */
  const endPick = (): void => {
    setTimeout(() => {
      picking = false;
    });
  };
  let lines: readonly { readonly from: Unit; readonly to: Unit }[] = [];
  const showLines = (marked: Unit | null): void =>
    map.marks.links(lines.length === 0 && marked === null ? null : { lines, marked });

  const refusalText = (refused: LinkRefusal | 'notPerson'): string =>
    formatMessage(deps.words.objects.properties.refused, { reason: own.refusals[refused] });

  /** The person or building of the kind `kind` drawn under a press on the map, else standing on node
   *  `(hx, hy)` or, a building, with its walls there. */
  const pickedUnit = (
    kind: 'person' | 'building',
    hx: number,
    hy: number,
    press: MapPress | null,
  ): Unit | null => {
    const drawn = press === null ? null : map.unitAt(press.clientX, press.clientY);
    const unit = drawn === null ? undefined : unitOf(drawn);
    if (unit?.kind === kind) return unit;
    const standing = ownedOn(scope, map, hx, hy);
    return standing?.kind === kind ? standing : null;
  };

  /** A row naming `unit`, which marks it on the map while hovered or focused, with the button that shows it
   *  and its remove button. */
  function linkedRow(unit: Unit, label: string, key: string, remove: () => void): HTMLElement {
    const row = element('div', 'editor-objects__link');
    const name = element('span', 'editor-objects__link-name');
    write(name, label);
    const drop = button('on-button editor-objects__link-remove', '×');
    drop.setAttribute('aria-label', formatMessage(own.removeLabel, { name: label }));
    setTip(drop, own.removeTip);
    drop.setAttribute(KEY_ATTRIBUTE, key);
    drop.addEventListener('click', remove);
    for (const [on, marked] of [
      ['pointerenter', unit],
      ['pointerleave', null],
      ['focusin', unit],
      ['focusout', null],
    ] as const)
      row.addEventListener(on, () => showLines(marked));
    const show = showOnMapButton(deps.words.shell, () => map.showPlace(nodePlace(unit.hx, unit.hy)), label);
    row.append(name, show, drop);
    return row;
  }

  const caption = (text: string): HTMLElement => {
    const label = element('span', 'editor-objects__caption');
    write(label, text);
    return label;
  };
  const note = (text: string): HTMLElement => {
    const line = element('p', 'editor-note');
    write(line, text);
    return line;
  };

  function buildingRows(building: Building, notes: LinkNotes): HTMLElement[] {
    const kind = rules.building(building.house, building.level);
    if (kind === undefined) return [];
    const role: LinkRole = kind.kind === 'home' ? 'home' : 'work';
    const index = linkIndex(scope.script, rules);
    const held = index.at(building.id).filter((each) => each.role === role);
    if (kind.kind === 'work' && kind.posts.size === 0 && held.length === 0) return [];
    const block = element('div', 'editor-objects__field editor-objects__links');
    block.append(caption(role === 'home' ? own.residents : own.workers));
    if (held.length === 0) block.append(note(role === 'home' ? own.noResidents : own.noWorkers));
    for (const [at, { person }] of held.entries())
      block.append(
        linkedRow(person, deps.names.unitName(person), `${KEYS.remove}.${at}`, () =>
          deps.commit(unlink(scope.script, person.id, role, rules), 'link', building),
        ),
      );
    if (kind.kind === 'home')
      block.append(
        note(formatMessage(own.homeFree, { count: kind.families - held.length, most: kind.families })),
      );
    const free = freePosts(scope.script, building.id, rules).filter(({ job }) => rules.person(job).work);
    if (kind.kind === 'work' && kind.posts.size > 0) {
      const list = free.map(({ job, posts }) =>
        formatMessage(own.freeItem, {
          job: jobName(job),
          count: posts - index.held(building.id, 'work', job),
        }),
      );
      block.append(
        note(list.length === 0 ? own.allTaken : formatMessage(own.free, { list: list.join(', ') })),
      );
    }
    const actions = element('div', 'editor-objects__link-actions');
    const assign = button('on-button');
    write(assign, own.assign);
    setTip(assign, role === 'home' ? own.assignResidentTip : own.assignWorkerTip);
    assign.setAttribute(KEY_ATTRIBUTE, KEYS.assign);
    assign.addEventListener('click', () => pickPerson(building, role, notes));
    actions.append(assign);
    if (building.seat !== 'wild')
      for (const [at, { job }] of free.entries()) {
        const add = button('on-button');
        write(add, free.length === 1 ? own.addWorker : formatMessage(own.addAs, { job: jobName(job) }));
        setTip(add, formatMessage(own.addWorkerTip, { job: jobName(job) }));
        add.setAttribute(KEY_ATTRIBUTE, `${KEYS.add}.${at}`);
        add.addEventListener('click', () => addWorker(building, job, notes));
        actions.append(add);
      }
    block.append(actions, notes.said(KEYS.assign));
    return [block];
  }

  const jobName = (job: string): string => contentName(deps.words, choices, 'job', job);

  function personRows(person: Person, notes: LinkNotes): HTMLElement[] {
    const can = rules.person(person.job);
    const links = linkIndex(scope.script, rules).of(person.id);
    const rows: HTMLElement[] = [];
    for (const role of ['home', 'work'] as const) {
      if (!(role === 'home' ? can.home : can.work)) continue;
      const row = element('div', 'editor-objects__field editor-objects__links');
      row.append(caption(role === 'home' ? own.home : own.work));
      const taken = links.find((link) => link.role === role && link.refused === null);
      const building = taken === undefined ? undefined : unitOf(taken.building);
      if (building !== undefined && isOwnedUnit(building))
        row.append(
          linkedRow(building, deps.names.unitName(building), `${KEYS[role]}.remove`, () =>
            deps.commit(unlink(scope.script, person.id, role, rules), 'link', person),
          ),
        );
      else row.append(note(role === 'home' ? own.noHome : own.noWork));
      const assign = button('on-button');
      write(assign, own.assign);
      setTip(assign, role === 'home' ? own.assignHomeTip : own.assignWorkTip);
      assign.setAttribute(KEY_ATTRIBUTE, KEYS[role]);
      assign.addEventListener('click', () => pickBuilding(person, role, notes));
      row.append(assign, notes.said(KEYS[role]));
      rows.push(row);
    }
    const ignored = links.filter((link) => link.refused !== null);
    if (ignored.length > 0) {
      const row = element('div', 'editor-objects__field editor-objects__links');
      const reasons = [...new Set(ignored.map((link) => own.refusals[link.refused ?? 'notBuilding']))];
      row.append(note(formatMessage(own.ignored, { reasons: reasons.join(', ') })));
      const drop = button('on-button');
      write(drop, own.dropIgnored);
      drop.setAttribute(KEY_ATTRIBUTE, KEYS.ignored);
      drop.addEventListener('click', () =>
        deps.commit(unlink(scope.script, person.id, 'ignored', rules), 'link', person),
      );
      row.append(drop);
      rows.push(row);
    }
    return rows;
  }

  /** „Przypisz…” of a building: the next click on a person links him to it. */
  function pickPerson(building: Building, role: LinkRole, notes: LinkNotes): void {
    const purpose = role === 'home' ? own.banners.resident : own.banners.worker;
    armLink(
      { purpose: formatMessage(purpose, { building: deps.names.unitName(building) }), kind: 'person' },
      KEYS.assign,
      notes,
      (person) => ({ person: person.id, building: building.id, step: building }),
    );
  }

  /** „Przypisz…” of a person's home or workplace: the next click on a building links him to it. */
  function pickBuilding(person: Person, role: LinkRole, notes: LinkNotes): void {
    const purpose = role === 'home' ? own.banners.home : own.banners.work;
    armLink(
      { purpose: formatMessage(purpose, { person: deps.names.unitName(person) }), kind: 'building' },
      KEYS[role],
      notes,
      (building) => ({ person: person.id, building: building.id, step: person }),
    );
  }

  /** Arm the map for a link's pick of a unit of `kind`, by a click or Enter on the banner at the middle
   *  of the view; why not is said beside control `key`. */
  function armLink(
    pick: { readonly purpose: string; readonly kind: 'person' | 'building' },
    key: string,
    notes: LinkNotes,
    link: (picked: Unit) => { readonly person: UnitId; readonly building: UnitId; readonly step: OwnedUnit },
  ): void {
    const take = (at: Tile, press: MapPress | null): void => {
      picking = false;
      const picked = pickedUnit(pick.kind, at.col, at.row, press);
      if (picked === null) {
        notes.tell(key, pick.kind === 'person' ? own.noPerson : own.noBuilding);
        return;
      }
      const { person, building, step } = link(picked);
      const change = linkTo(scope.script, person, building, rules);
      if ('refused' in change) notes.tell(key, refusalText(change.refused));
      else if (change.script !== scope.script) deps.commit(change.script, 'link', step);
    };
    picking = true;
    map.arm({
      purpose: pick.purpose,
      mouse: pick.kind === 'person' ? own.mice.person : own.mice.building,
      drag: null,
      stays: false,
      picked: (at, _size, press) => take(at, press),
      enter: (at) => take(at, null),
      cancelled: endPick,
    });
  }

  /** „Dodaj pracownika”: a person of trade `job` on the free node nearest the building's door, linked to
   *  it, in one step. */
  function addWorker(building: Building, job: string, notes: LinkNotes): void {
    const seat = building.seat;
    const tribe = seat === 'wild' ? undefined : scope.script.seats.find((row) => row.seat === seat)?.tribe;
    if (seat === 'wild' || tribe === undefined) return;
    const door = choices.footprint(building.house, building.level, building)?.door ?? building;
    const width = scope.terrain.width * HALF_CELLS_PER_CELL;
    const height = scope.terrain.height * HALF_CELLS_PER_CELL;
    const worker: NewOwnedUnit = { kind: 'person', seat, tribe, job, attachedTo: [building.id] };
    for (let ring = 1; ring <= WORKER_RINGS; ring++)
      for (let dy = -ring; dy <= ring; dy++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const at = { hx: door.hx + dx, hy: door.hy + dy };
          if (at.hx < 0 || at.hy < 0 || at.hx >= width || at.hy >= height) continue;
          if (deps.placing.refusalAt(worker, at) !== null) continue;
          const trial = deps.placing.place(worker, at);
          if ('refusal' in trial) continue;
          deps.commit(trial.script, 'addWorker', building, trial.placed);
          return;
        }
    notes.tell(KEYS.assign, own.noRoom);
  }

  return {
    picking: () => picking,
    rows(unit, notes) {
      if (unit.kind === 'building') return buildingRows(unit, notes);
      if (unit.kind === 'person') return personRows(unit, notes);
      return [];
    },
    marks(unit) {
      const script = scope.script;
      if (unit === null) lines = [];
      else if (unit.kind === 'person')
        lines = (unit.attachedTo ?? []).flatMap((id) => {
          const building = unitOf(id);
          return building === undefined ? [] : [{ from: unit, to: building }];
        });
      else if (unit.kind === 'building')
        lines = script.units.flatMap((each) =>
          each.kind === 'person' && each.attachedTo?.includes(unit.id) === true
            ? [{ from: each, to: unit }]
            : [],
        );
      else lines = [];
      showLines(null);
    },
  };
}
