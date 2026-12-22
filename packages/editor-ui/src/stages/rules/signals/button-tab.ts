import { MISSION_BUTTONS } from '@open-northland/data';
import { freeLabel, type MapModel, type MapScopeModel } from '@open-northland/editor/model';
import {
  addButton,
  type ButtonSetting,
  type ButtonText,
  deleteButton,
  listedButtons,
  type ScriptEdit,
  type ScriptIndex,
  setButton,
  type TextScriptEdit,
  type ThingLine,
  writeButtonText,
} from '@open-northland/editor/rules';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  type Button,
  type ButtonId,
  type FolderId,
  idNumber,
  type ScriptDocument,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ContentChoice } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { UseCandidate } from '../list/use-candidates.js';
import { createThingTab, listChange, type ThingTab } from '../things/tab.js';
import { createButtonForm } from './button-form.js';
import { addLinedRule } from './lined-rule.js';

const KIND = 'button';
/** The list of a script without buttons, one array so two such scripts list the same. */
const NO_BUTTONS: readonly Button[] = [];

export interface ButtonsTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  /** The goods a button's cost may take. */
  readonly goods: readonly ContentChoice[];
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Show this part of „Akcje”, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
}

/**
 * „Przyciski” of the „Akcje” tab: the buttons of the map shown, with „Dodaj” and, per row, the name or
 * caption, its number and picture, and „14 reguł” or „bez reguł”; the chosen one's form beside them. A
 * new button reads „Przycisk n” until the author writes its caption.
 */
export function createButtonsTab(deps: ButtonsTabDeps): ThingTab<Button> {
  const { words, model, reading, index, scope } = deps;
  const own = words.rules.buttons;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const script = (): ScriptDocument => scope.script;
  const nameOf = (button: Button): string => reading.names.button(button.id)?.label ?? slots.buttonUnnamed;
  /** A button as running text names it: „„Pomoc””. */
  const quoted = (button: Button): string => formatMessage(values.quoted, { text: nameOf(button) });
  const full = formatMessage(own.full, { count: MISSION_BUTTONS });
  const lined = { ...deps, script };

  return createThingTab<typeof KIND, Button>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    // The tab lists nothing yet: what a button is.
    const intro = noteCard(own.part, own.lead);
    const form = createButtonForm({
      words: words.rules,
      reading,
      index,
      language: () => model.meta.language,
      languageTag: () => bcp47Tag(model.meta.language).toUpperCase(),
      texts: () => scope.texts,
      rename: actions.rename,
      delete: actions.delete,
      writeText,
      set: (id: ButtonId, change: ButtonSetting) => deps.commit(setButton(script(), id, change)),
      goods: () => deps.goods,
      open: deps.openLine,
      showAll: (button) => deps.showUsers({ referent: button.id, kind: KIND, name: nameOf(button) }),
      addShowing: (button) =>
        addLinedRule(
          lined,
          formatMessage(own.showingRuleName, { name: quoted(button) }),
          { list: 'actions', line: { kind: 'showButton', button: button.id, seat: null } },
          'showingRule',
        ),
      addPressed: (button) =>
        addLinedRule(
          lined,
          formatMessage(own.pressedRuleName, { name: quoted(button) }),
          { list: 'conditions', line: { kind: 'buttonPressed', button: button.id, seat: null } },
          'pressedRule',
        ),
    });
    detail.append(intro, form.element);

    /** Write the caption or the hover text typed; said in a toast once the text ids ran out. */
    function writeText(id: ButtonId, field: ButtonText, typed: string): void {
      const edit = writeButtonText(scope, id, field, model.meta.language, typed);
      if (edit.refused !== null) deps.toast(refusalText(words, edit.refused));
      else if (edit.script !== edit.base || edit.records.size > 0) deps.commitText(edit);
    }

    /** A new button captioned by the first „Przycisk n” no other reads. */
    function addThing(_kind: typeof KIND, note: Note, made: (id: ButtonId) => void): void {
      const named = listedButtons(script()).map((button) => ({
        label: reading.names.button(button.id)?.label,
      }));
      const caption = freeLabel(named, (number) => formatMessage(own.proposed, { number }));
      const edit = addButton(script(), scope.texts, model.meta.language, caption, { shownAtStart: true });
      if (edit.id === null) {
        if (edit.refused === 'listFull') note.say(full);
        else if (edit.refused !== null) deps.toast(refusalText(words, edit.refused));
        return;
      }
      deps.commitText(edit);
      made(edit.id);
    }

    return {
      label: own.part,
      kinds: [KIND],
      sections: {
        button: { title: own.part, add: { ...own.add, icon: THING_GLYPH.button }, none: own.none },
      },
      sources: (of) => [of.buttons ?? NO_BUTTONS],
      kindOf: () => KIND,
      row: (button) => ({
        name: nameOf(button),
        detail: formatMessage(own.detail, { slot: idNumber(button.id), icon: own.icons[button.icon] }),
      }),
      // A full list refuses „Dodaj”, its reason in the tooltip and in the note a press says.
      refusal: (of) => ((of.buttons?.length ?? 0) < MISSION_BUTTONS ? null : full),
      add: addThing,
      detail: {
        element: detail,
        show(button) {
          setHidden(intro, button !== null);
          setHidden(form.element, button === null);
          if (button !== null) form.show(button);
        },
        focusOpened: () => form.focusName(),
        focusName: () => form.focusName(),
        focusChanged: () => form.focusName(),
        focusRule: (rule) => form.focusRule(rule),
      },
      changed(before, now) {
        const was = before.buttons ?? NO_BUTTONS;
        const is = now.buttons ?? NO_BUTTONS;
        return was === is ? null : listChange(was, is);
      },
      deleting: (button) => ({
        title: formatMessage(own.deleting.title, { name: quoted(button) }),
        confirm: own.deleting.confirm,
        deleted: formatMessage(own.deleting.deleted, { name: quoted(button) }),
        lines: own.deleting.lines,
        notes: [],
      }),
      // The caption and the hover text go with the button where nothing else names them.
      commitDeletion: (button) => deps.commitText(deleteButton(scope, button.id)),
      documents: () => [scope.texts, model.meta],
    };
  });
}
