import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  addChild,
  dropIgnoredFamily,
  type FamilyChange,
  type FamilyRefusal,
  familyIndex,
  type IgnoredLine,
  marry,
  type OwnedUnit,
  removeChild,
  unmarry,
} from '@open-northland/editor/objects';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { nodePlace, type ShowPlace, showOnMapButton } from '../../../shell/show-on-map.js';
import type { PlayerChoices } from '../../players/choices.js';
import {
  type InspectorNotes,
  inspectorLine,
  inspectorNote,
  inspectorRow,
  type Section,
} from '../inspector/parts.js';
import { unitCalled } from './identity.js';
import type { OwnedNames } from './names.js';
import type { PeopleLinks } from './people-links.js';

type Person = Extract<OwnedUnit, { kind: 'person' }>;
type Words = EditorMessages['objects']['properties']['family'];
/** A row of the section: whom it names, and the pick that fills it. */
type Relation = 'spouse' | 'child' | 'mother';

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  spouse: 'unit.family.spouse',
  child: 'unit.family.child',
  mother: 'unit.family.mother',
  ignored: 'unit.family.ignored',
} as const;

export interface FamilyDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: Pick<PlayerChoices, 'familyRules'>;
  readonly names: OwnedNames;
  readonly peopleLinks: Pick<PeopleLinks, 'pickPerson'>;
  /** Put `next` in place as one undo step of `unit`. */
  readonly commit: (next: ScriptDocument, step: 'family', unit: OwnedUnit) => void;
  /** Select unit `id`, as a click on it would. */
  readonly select: (id: UnitId) => void;
  readonly showPlace: ShowPlace;
}

/** Why the game takes no line of `kind`, in words: a wife who is no woman and a mother who is none differ. */
function reasonOf(own: Words, refused: FamilyRefusal, kind: 'marry' | 'childOf'): string {
  return kind === 'childOf' && refused === 'notWoman' ? own.refusals.notMother : own.refusals[refused];
}

/**
 * „Rodzina” of a placed person as the game binds the map's lines: a grown person's wife or husband and the
 * couple's child, a child's mother and father, each a link that selects that person, with the button
 * that shows him and × that takes the tie away; „Wybierz…” arms the map for a click on the person to tie,
 * and a pair the game would not take is refused in words beside its row. Lines of the map the game leaves
 * out are named with why, and „Usuń pominięte” takes them off. Original behavior: a soldier, a hero and a
 * scout never wed, and a couple raises one child at a time.
 */
export function familySection(deps: FamilyDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties.family;
  const rules = deps.choices.familyRules;
  const called = (id: UnitId): string => unitCalled(scope, deps.names, deps.model.meta.language, id);

  const said = (refused: FamilyRefusal, kind: 'marry' | 'childOf', by: UnitId | undefined): string => {
    const reason = reasonOf(own, refused, kind);
    const named = by === undefined ? reason : formatMessage(own.refusalBy, { reason, name: called(by) });
    return formatMessage(deps.words.objects.properties.refused, { reason: named });
  };
  const apply = (person: Person, key: string, kind: 'marry' | 'childOf', change: FamilyChange): void => {
    if ('refused' in change) notes.tell(key, said(change.refused, kind, change.by));
    else if (change.script !== scope.script) deps.commit(change.script, 'family', person);
  };

  /** A row naming person `id`: his name, a link that selects him, the button that shows him and, with
   *  `remove`, × that takes the tie away. */
  function linked(id: UnitId, key: string, remove: (() => void) | null): HTMLElement {
    const row = element('div', 'editor-objects__linked');
    const label = called(id);
    const name = button('editor-link editor-objects__link-name');
    write(name, label);
    setTip(name, own.selectTip);
    name.setAttribute(KEY_ATTRIBUTE, `${key}.select`);
    name.addEventListener('click', () => deps.select(id));
    const unit = scope.script.units.find((each) => each.id === id);
    const show = showOnMapButton(
      deps.words.shell,
      () => {
        if (unit !== undefined) deps.showPlace(nodePlace(unit.hx, unit.hy));
      },
      label,
    );
    row.append(name, show);
    if (remove !== null) {
      const drop = button('on-button editor-objects__link-remove', '×');
      drop.setAttribute('aria-label', formatMessage(own.removeLabel, { name: label }));
      setTip(drop, own.removeTip);
      drop.setAttribute(KEY_ATTRIBUTE, `${key}.remove`);
      drop.addEventListener('click', remove);
      row.append(drop);
    }
    return row;
  }

  /** „Wybierz…” or „Zmień…” of a row, which arms the map for the person to tie. */
  function pickButton(person: Person, relation: Relation, held: boolean): HTMLElement {
    const pick = button('on-button');
    write(pick, held ? own.change : own.pick);
    setTip(pick, own.pickTips[relation]);
    pick.setAttribute(KEY_ATTRIBUTE, KEYS[relation]);
    pick.addEventListener('click', () => {
      const female = rules.person(person.job)?.female === true;
      const banner =
        relation === 'spouse' ? (female ? own.banners.husband : own.banners.wife) : own.banners[relation];
      deps.peopleLinks.pickPerson(
        formatMessage(banner, { person: called(person.id) }),
        KEYS[relation],
        notes,
        (picked) => tie(person, relation, picked),
      );
    });
    return pick;
  }

  /** Tie `picked` to `person` as `relation` names, or say why the game would not take it. */
  function tie(person: Person, relation: Relation, picked: Extract<OwnedUnit, { kind: 'person' }>): void {
    const { script } = scope;
    const key = KEYS[relation];
    if (relation === 'spouse') apply(person, key, 'marry', marry(script, person.id, picked.id, rules));
    else if (relation === 'child')
      apply(person, key, 'childOf', addChild(script, person.id, picked.id, rules));
    else if (rules.person(picked.job)?.female !== true)
      notes.tell(key, said('notWoman', 'childOf', undefined));
    else apply(person, key, 'childOf', addChild(script, picked.id, person.id, rules));
  }

  /** A row of `caption`: the person tied, or none, beside its pick; `pick` false leaves the pick out. */
  function relationRow(
    person: Person,
    relation: Relation,
    caption: string,
    held: UnitId | null,
    remove: () => ScriptDocument,
    pick = true,
    none: string = own.none,
  ): HTMLElement {
    const key = KEYS[relation];
    const shown =
      held === null ? inspectorNote(none) : linked(held, key, () => deps.commit(remove(), 'family', person));
    const line = pick
      ? inspectorLine(shown, pickButton(person, relation, held !== null))
      : inspectorLine(shown);
    line.classList.add('editor-inspector__line--fill');
    return inspectorRow(caption, [line, notes.said(key)]);
  }

  /** The lines naming `person` that the game leaves out, with why, and „Usuń pominięte”. */
  function ignoredRows(person: Person, ignored: readonly IgnoredLine[]): HTMLElement[] {
    if (ignored.length === 0) return [];
    const items = ignored.map(({ line, refused }) => {
      const other = line.kind === 'marry' ? (line.woman === person.id ? line.man : line.woman) : null;
      const kin = line.kind === 'childOf' ? (line.child === person.id ? line.woman : line.child) : other;
      return formatMessage(own.ignoredItem, {
        name: kin === null ? '' : called(kin),
        reason: reasonOf(own, refused, line.kind),
      });
    });
    const drop = button('on-button');
    write(drop, own.dropIgnored);
    setTip(drop, own.dropIgnoredTip);
    drop.setAttribute(KEY_ATTRIBUTE, KEYS.ignored);
    drop.addEventListener('click', () =>
      deps.commit(dropIgnoredFamily(scope.script, person.id, rules), 'family', person),
    );
    const actions = element('div', 'editor-objects__link-actions');
    actions.append(drop);
    return [inspectorNote(formatMessage(own.ignored, { list: items.join(own.joint) })), actions];
  }

  return (unit) => {
    if (unit.kind !== 'person') return null;
    const role = rules.person(unit.job);
    const index = familyIndex(scope.script, rules);
    const ignored = ignoredRows(unit, index.ignored(unit.id));
    // A soldier, a hero, a scout and a trade the game lacks have no family to show but lines it skips.
    if (role === undefined || role.fighter)
      return ignored.length === 0 ? null : { id: 'family', title: own.title, rows: ignored };
    const rows: HTMLElement[] = [];
    if (role.grown) {
      const spouse = index.spouse(unit.id);
      rows.push(
        relationRow(unit, 'spouse', role.female ? own.husband : own.wife, spouse, () =>
          unmarry(scope.script, unit.id, rules),
        ),
      );
      const child = index.child(unit.id);
      rows.push(
        relationRow(
          unit,
          'child',
          own.child,
          child,
          () => (child === null ? scope.script : removeChild(scope.script, child, rules)),
          spouse !== null,
          spouse === null ? own.childNeedsCouple : own.none,
        ),
      );
    } else {
      const mother = index.mother(unit.id);
      rows.push(
        relationRow(unit, 'mother', own.mother, mother, () => removeChild(scope.script, unit.id, rules)),
      );
      const father = mother === null ? null : index.spouse(mother);
      const line = inspectorLine(
        father === null ? inspectorNote(own.none) : linked(father, 'unit.family.father', null),
      );
      line.classList.add('editor-inspector__line--fill');
      rows.push(inspectorRow(own.father, [line]));
    }
    return { id: 'family', title: own.title, rows: [...rows, ...ignored] };
  };
}
