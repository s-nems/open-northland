import type { MapScopeModel } from '@open-northland/editor/model';
import { type ErasedObjects, erasedGroups } from '@open-northland/editor/objects';
import { scriptIndex } from '@open-northland/editor/rules';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';

/** The question's width in design px. An editor design value. */
const DIALOG_WIDTH = 460;

export interface GroupQuestionDeps {
  readonly words: EditorMessages;
  readonly scope: MapScopeModel;
  readonly erased: ErasedObjects;
  /** How many objects `erased` holds. */
  readonly count: number;
  /** The interface scale of the editor's plane. */
  readonly scale: number;
  /** Take `erased`, `count` objects, off the map as one step. */
  readonly erase: (erased: ErasedObjects, count: number) => void;
  /** The question closed, or none was asked: the marks go. */
  readonly closed: () => void;
}

/**
 * Erase what a stroke marked, asking first when a rule's group holds one of its animals (UI.md
 * "Selection and properties"): „Usunąć obiekty z grup?” with one line per group, how many of its members
 * are marked, how many rules use it and whether it is left empty, the subtitle only where a rule names a
 * group, and „Anuluj”, „Tylko te spoza grup” and „Usuń wszystkie”. Without such an animal it erases at
 * once.
 */
export function askAboutGroups(deps: GroupQuestionDeps): void {
  const { scope, erased } = deps;
  const groups = erasedGroups(scope, erased);
  if (groups.size === 0) {
    deps.erase(erased, deps.count);
    deps.closed();
    return;
  }
  const words = deps.words.objects.groupQuestion;
  const tag = bcp47Tag();
  const index = scriptIndex(scope);
  const members = new Map<string, number>();
  for (const unit of scope.script.units) {
    const group = unit.kind === 'signpost' ? undefined : unit.group;
    if (group !== undefined) members.set(group, (members.get(group) ?? 0) + 1);
  }
  const lines = element('ul', 'editor-objects__groups');
  let named = false;
  for (const [id, held] of groups) {
    const group = scope.script.groups.find((candidate) => candidate.id === id);
    const name =
      group?.label === undefined
        ? formatMessage(words.numbered, { number: group?.number ?? id })
        : formatMessage(words.labelled, { label: group.label });
    const rules = new Set(index.usesOf(id).flatMap((use) => (use.where === 'computer' ? [] : [use.rule])))
      .size;
    named ||= rules > 0;
    const used =
      rules === 0 ? words.noRules : formatMessage(pluralForm(rules, words.rules, tag), { count: rules });
    const total = members.get(id) ?? held;
    const told = formatMessage(words.line, { group: name, held, total, rules: used });
    // A group the stroke leaves without members still stands in the rules that name it.
    const line = element('li', '');
    write(line, held === total && rules > 0 ? formatMessage(words.emptied, { line: told }) : told);
    lines.append(line);
  }
  const note = element('p', 'editor-note');
  write(note, words.note);
  const grouped = new Set(
    scope.script.units.flatMap((unit) =>
      unit.kind === 'animal' && unit.group !== undefined && groups.has(unit.group) ? [unit.id] : [],
    ),
  );
  const outside: ErasedObjects = {
    ...erased,
    animals: new Set([...erased.animals].filter((id) => !grouped.has(id))),
  };
  const dialog = openEditorDialog({
    title: words.title,
    ...(named ? { subtitle: words.subtitle } : {}),
    width: DIALOG_WIDTH,
    closeLabel: messages().hud.shell.close,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      choices: [
        {
          label: words.outside,
          run: () => deps.erase(outside, deps.count - (erased.animals.size - outside.animals.size)),
        },
      ],
      primary: { label: words.all, run: () => deps.erase(erased, deps.count) },
      startOn: 'cancel',
    },
  });
  dialog.body.append(lines, note);
}
