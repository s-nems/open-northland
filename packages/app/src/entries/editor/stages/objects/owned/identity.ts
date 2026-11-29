import type { Language } from '@open-northland/data';
import type { TextId, UnitId } from '@open-northland/data/map-format';
import type { DocumentSwap } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  nameShares,
  type OwnedUnit,
  ownName,
  type PersonNameEdit,
  personName,
  removePersonName,
  setPersonName,
} from '@open-northland/editor/objects';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { writeStored } from '../../../shell/stored-text.js';
import { createSharedTextLine } from '../../rules/shared-text.js';
import {
  type InspectorNotes,
  inspectorLine,
  inspectorNote,
  inspectorRow,
  type Section,
} from '../inspector/parts.js';
import type { OwnedNames } from './names.js';

type Person = Extract<OwnedUnit, { kind: 'person' }>;

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  name: 'unit.name',
  remove: 'unit.name.remove',
  texts: 'unit.name.texts',
} as const;

export interface IdentityDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly names: OwnedNames;
  /** The languages the map's texts are written in. */
  readonly languages: () => readonly Language[];
  /** Put `swaps` in place as one undo step named `step` of `unit`. */
  readonly commitSwaps: (swaps: readonly DocumentSwap[], step: 'name', unit: OwnedUnit) => void;
  /** Open text `text`'s row in Teksty i pliki, where its other languages are written. */
  readonly openText: (text: TextId) => void;
}

/** How the editor calls unit `id` of `scope`: a person by his name in `language` where he has one,
 *  else as `names` calls what it is. */
export function unitCalled(scope: MapScopeModel, names: OwnedNames, language: Language, id: UnitId): string {
  const unit = scope.script.units.find((each) => each.id === id);
  if (unit === undefined || unit.kind === 'animal') return id;
  const name = personName(scope.script, id);
  const text =
    name?.kind === 'named' ? localizedMapText(scope.strings.texts[name.text], language) : undefined;
  return text ?? names.unitName(unit);
}

/**
 * „Tożsamość” of a placed person: „Imię”, the name the game shows at him, written in the map's required
 * language with Enter or as the field is left, Esc putting back what the map holds; × or an emptied field
 * removes it. Under it the translations it lacks with the way to them in Teksty i pliki, and a text other
 * places share, with „Użyj osobnego tekstu”. Original behavior: the first person of a group's number
 * carries the group's name, so another of the group can have none, which the row says instead.
 */
export function identitySection(deps: IdentityDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const own = deps.words.objects.properties.identity;
  const { scope } = deps;
  const required = (): Language => deps.model.meta.language;

  const commit = (unit: OwnedUnit, edit: PersonNameEdit): void => {
    if (edit.refused !== null)
      notes.tell(KEYS.name, edit.refused === 'listFull' ? own.groupsFull : deps.words.shell.noFreeId);
    else deps.commitSwaps(edit.swaps, 'name', unit);
  };

  const called = (id: UnitId): string => unitCalled(scope, deps.names, required(), id);

  function nameRow(person: Person): HTMLElement | null {
    const name = personName(scope.script, person.id);
    if (name === null) return null;
    const caption = formatMessage(own.name, { language: bcp47Tag(required()).toUpperCase() });
    if (name.kind === 'second')
      return inspectorRow(caption, [inspectorNote(formatMessage(own.second, { first: called(name.first) }))]);
    const record = name.kind === 'named' ? scope.strings.texts[name.text] : undefined;
    const written = record?.[required()] ?? '';
    const field = quietTextField(element('input', 'editor-textfield'));
    field.type = 'text';
    field.setAttribute('aria-label', caption);
    field.setAttribute(KEY_ATTRIBUTE, KEYS.name);
    setTip(field, own.nameTip);
    // A name the map holds in other languages only shows as the player would read it.
    field.placeholder = (written === '' ? localizedMapText(record, required()) : undefined) ?? own.noName;
    writeStored(field, written);
    /** Set once × took the name: the field, taken off as the section is drawn anew, writes nothing. */
    let removed = false;
    field.addEventListener('change', () => {
      if (!removed) commit(person, setPersonName(deps.model, scope.subMap, person.id, field.value));
    });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || field.value === written) return;
      event.stopPropagation();
      event.preventDefault();
      writeStored(field, written);
      field.select();
    });
    const parts: HTMLElement[] = [field];
    if (name.kind === 'named') {
      const drop = button('on-button editor-objects__link-remove', '×');
      drop.setAttribute('aria-label', own.removeName);
      setTip(drop, own.removeNameTip);
      drop.setAttribute(KEY_ATTRIBUTE, KEYS.remove);
      // The field keeps the keyboard, so a name typed and not taken yet is not written before it goes.
      drop.addEventListener('mousedown', (event) => event.preventDefault());
      drop.addEventListener('click', () => {
        removed = true;
        commit(person, removePersonName(deps.model, scope.subMap, person.id));
      });
      parts.push(drop);
    }
    const line = inspectorLine(...parts);
    line.classList.add('editor-inspector__line--fill');
    const rows: HTMLElement[] = [line, notes.said(KEYS.name)];
    if (name.kind === 'named') rows.push(...translations(person, name.text), ...shared(person));
    return inspectorRow(caption, rows);
  }

  /** The languages of the map the name lacks, and the way to them in Teksty i pliki; nothing on a map
   *  of one language. */
  function translations(person: Person, text: TextId): HTMLElement[] {
    const others = deps.languages().filter((language) => language !== required());
    if (others.length === 0) return [];
    const record = scope.strings.texts[text] ?? {};
    const missing = others.filter((language) => record[language] === undefined);
    const line = element('p', 'editor-note');
    if (missing.length > 0) {
      const names = messages().mainMenu.settings.languageNames;
      const list = missing.map((language) => names[language]).join(own.joint);
      line.append(`${formatMessage(own.missing, { languages: list })} `);
    }
    const open = button('editor-link');
    write(open, own.translate);
    open.setAttribute(KEY_ATTRIBUTE, KEYS.texts);
    open.addEventListener('click', () => {
      const now = personName(scope.script, person.id);
      if (now?.kind === 'named') deps.openText(now.text);
    });
    line.append(open);
    return [line];
  }

  /** The line saying other places show the same text, with the copy of its own. */
  function shared(person: Person): HTMLElement[] {
    const places = nameShares(deps.model, scope.subMap, person.id);
    if (places < 2) return [];
    const line = createSharedTextLine(deps.words.rules.opened.shared, () =>
      commit(person, ownName(deps.model, scope.subMap, person.id)),
    );
    line.show(places);
    return [line.element];
  }

  return (unit) => {
    if (unit.kind !== 'person') return null;
    const name = nameRow(unit);
    return name === null ? null : { id: 'identity', title: own.title, rows: [name] };
  };
}
