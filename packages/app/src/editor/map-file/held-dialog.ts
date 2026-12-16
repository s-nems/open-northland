import { localizedMapText } from '@open-northland/content/map/strings';
import { mapVersionText } from '@open-northland/content/map/version-text';
import type { MapTextLanguage } from '@open-northland/data';
import { formatMessage } from '@open-northland/i18n';
import type { MapCopyFacts } from '@open-northland/map-import/map-compare';
import { element, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { type DialogAction, type DialogActions, openEditorDialog } from '../controls/dialog.js';
import { noteLine } from '../controls/note.js';
import type { HeldMap } from '../library/protocol.js';
import { shownMapText } from '../shell/map-text.js';
import { LOADING_DIALOG_WIDTH } from './choose-dialog.js';

/** What the author chose about a map the library already holds: put the file in its place, keep the
 *  file as a map of its own beside it, open the held map, or leave both as they are. */
export type HeldChoice = 'replace' | 'keepBoth' | 'open' | 'cancel';

export interface HeldQuestionDeps {
  readonly words: EditorMessages;
  readonly scale: number;
  readonly held: HeldMap;
  /** Whether the held map is the one open in the editor, which saves first and opens again. */
  readonly open: boolean;
  readonly tag: string;
  readonly language: MapTextLanguage;
}

/** One side's facts in a line: its label, revision, saved date in the reader's locale and author. */
function factsText(facts: MapCopyFacts, words: EditorMessages, tag: string): string {
  const own = words.mapFile.held;
  const dated = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' });
  return [
    facts.version === null ? own.noVersion : mapVersionText(facts.version, words.versions.changed),
    formatMessage(own.revision, { revision: facts.revision }),
    ...(facts.savedAt === null
      ? []
      : [formatMessage(own.saved, { date: dated.format(new Date(facts.savedAt)) })]),
    ...(facts.author === null ? [] : [formatMessage(own.author, { author: facts.author })]),
  ].join(' · ');
}

function factsList(deps: HeldQuestionDeps): HTMLElement {
  const own = deps.words.mapFile.held;
  const { comparison } = deps.held;
  const list = element('ul', 'editor-mapfile__choices');
  for (const [side, facts] of [
    [own.incoming, comparison.incoming],
    [own.yours, comparison.held],
  ] as const) {
    const item = element('li', 'editor-mapfile__choice');
    const name = element('b', '');
    write(name, side);
    const line = element('span', '');
    write(line, factsText(facts, deps.words, deps.tag));
    item.append(name, line);
    list.append(item);
  }
  return list;
}

/** The lines below the facts: what a replace does and costs, each said only where it holds. */
function warnings(deps: HeldQuestionDeps): string[] {
  const own = deps.words.mapFile.held;
  const { held } = deps;
  if (!held.replaceable) return [own.notReplaceable];
  const { verdict, rulesDiffer } = held.comparison;
  return [
    ...(verdict === 'older' ? [own.olderWarning] : verdict === 'diverged' ? [own.divergedWarning] : []),
    ...(rulesDiffer ? [own.savedGames] : []),
    ...(held.binned ? [own.binned] : []),
    ...(deps.open ? [own.open] : []),
    own.kept,
  ];
}

/** How the file stands to the held map, in a sentence naming it. */
export function verdictText(held: HeldMap, words: EditorMessages, language: MapTextLanguage): string {
  const own = words.mapFile.held;
  const name = shownMapText(localizedMapText(held.title, language) ?? own.unnamed);
  return formatMessage(own.verdict[held.comparison.verdict], { name });
}

/**
 * The question before a file replaces a map the library holds under its id: both sides' label,
 * revision, saved date and author, worded for how the file stands to the held map, with „Zastąp”,
 * „Zachowaj obie” and „Anuluj”. „Zastąp” is the default only for a newer file; a held download or
 * conversion offers no replace. A file identical to a map out of the bin only says it is here and
 * offers to open it. Answers the choice once the dialog closed.
 */
export function askAboutHeld(deps: HeldQuestionDeps): Promise<HeldChoice> {
  const own = deps.words.mapFile.held;
  const { held } = deps;
  const name = shownMapText(localizedMapText(held.title, deps.language) ?? own.unnamed);
  const { verdict } = held.comparison;
  return new Promise((resolve) => {
    let chosen = false;
    const choose = (choice: HeldChoice): void => {
      if (chosen) return;
      chosen = true;
      resolve(choice);
    };
    const action = (label: string, choice: HeldChoice): DialogAction => ({
      label,
      run: () => choose(choice),
    });
    const here = verdict === 'identical' && !held.binned;
    const replace = action(own.replace, 'replace');
    const keepBoth = action(own.keepBoth, 'keepBoth');
    const replaceFirst = verdict === 'newer' || verdict === 'identical';
    const actions: DialogActions = here
      ? { cancel: own.close, primary: action(own.openHeld, 'open') }
      : !held.replaceable
        ? { cancel: own.cancel, primary: keepBoth }
        : replaceFirst
          ? { cancel: own.cancel, choices: [keepBoth], primary: replace }
          : { cancel: own.cancel, choices: [replace], primary: keepBoth };
    const dialog = openEditorDialog({
      title: own.title,
      subtitle: name,
      width: LOADING_DIALOG_WIDTH,
      scale: deps.scale,
      // An action closes the dialog before it runs: the choice it makes comes first.
      closed: () => queueMicrotask(() => choose('cancel')),
      actions,
    });
    dialog.body.append(
      noteLine(verdictText(held, deps.words, deps.language)),
      factsList(deps),
      ...(here ? [] : warnings(deps).map((line) => noteLine(line))),
    );
  });
}
