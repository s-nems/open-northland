import type { Folder, FolderId, RuleId, ScriptDocument, TributeId } from '@open-northland/data/map-format';
import type { LabelRefusal, ScriptIndex, TributeOpening } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { TributeGoodChoice } from '../addons/choices.js';
import type { RuleReading } from '../reading.js';
import { createThingHead } from '../things/head.js';
import { rulesNaming, type ThingLine } from '../things/lines.js';
import { createUsesView, lackLine } from '../things/uses.js';
import { askWords, TRIBUTE_ROLES, tributeAsks, tributeLines } from './links.js';
import { createOpeningSection } from './opening.js';

type Tribute = ScriptDocument['tributes'][number];

export interface TributeFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly goods: readonly TributeGoodChoice[];
  readonly script: () => ScriptDocument;
  readonly languageTag: string;
  readonly rename: (id: TributeId, typed: string) => LabelRefusal | null;
  readonly delete: (id: TributeId) => void;
  readonly open: (line: ThingLine) => void;
  readonly showAll: (tribute: Tribute) => void;
  readonly folder: () => FolderId | undefined;
  readonly folderName: (folder: Folder, at: number) => string;
  readonly addOpening: (opening: TributeOpening, folder: FolderId) => RuleId | null;
  /** Add a rule that waits for the payment of `tribute`. */
  readonly addWaiting: (tribute: Tribute) => void;
}

export interface TributeForm {
  readonly element: HTMLElement;
  show(tribute: Tribute): void;
  focusName(): void;
  /** Put the keyboard on the opening rule's first field. */
  focusOpening(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
  /** Whether a rule opens the tribute shown. */
  opened(): boolean;
  /** Keep what the author filled in for `tribute`, which goes, apart from the tribute that may come
   *  under its id. */
  forget(tribute: Tribute): void;
}

/**
 * A tribute's form (RULES.md section 4 "Tributes and signals"): its name and number, what a tribute
 * does in the game, the lines of the rules that open it, ask goods of it, wait for its payment and
 * withdraw it, each a link, and „Dodaj regułę otwierającą”. Lines that wait for a tribute no rule opens
 * hear that it never shows; while no rule waits for its payment the form says the payment changes
 * nothing and offers a rule that waits for it.
 */
export function createTributeForm(deps: TributeFormDeps): TributeForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  let shown: Tribute | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
  });
  const lead = element('p', 'editor-note editor-thing__lead');
  write(lead, own.tributeLead);
  const warning = element('p', 'editor-thing__warning');
  write(warning, own.neverOpened);
  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });
  const opening = createOpeningSection({
    words,
    names: reading.names,
    goods: deps.goods,
    script: deps.script,
    languageTag: deps.languageTag,
    folder: deps.folder,
    folderName: deps.folderName,
    add: deps.addOpening,
    added: (rule) => {
      if (!uses.focusRule(rule)) root.focus();
    },
    title: reading.title,
    open: deps.open,
  });
  const unpaid = lackLine(own.unpaid, own.addPaidRule, () => {
    if (shown !== null) deps.addWaiting(shown);
  });
  root.append(head.element, lead, warning, uses.element, unpaid.element, opening.element);

  let opens = false;
  return {
    element: root,
    show(tribute) {
      shown = tribute;
      head.show({
        field: own.tributeName,
        label: tribute.label,
        // Without a name the head reads the goods asked, as the list titles the tribute.
        unnamed: tributeAsks(index, tribute.id, reading.names, askWords(words)) ?? words.slots.tributeUnnamed,
        number: formatMessage(words.slots.slot, { slot: tribute.slot }),
        about: formatMessage(own.aboutTribute, { slot: tribute.slot }),
      });
      const lines = tributeLines(index, tribute.id);
      opens = (lines.get('opens')?.length ?? 0) > 0;
      setHidden(warning, opens || lines.size === 0);
      unpaid.show((lines.get('paid')?.length ?? 0) === 0);
      uses.show(
        TRIBUTE_ROLES.map((role) => ({ title: own.tributeRoles[role], lines: lines.get(role) ?? [] })),
        rulesNaming(index, tribute.id),
        own.unusedTribute,
      );
      opening.show(tribute, lines.get('opens') ?? []);
    },
    focusName: () => head.focusName(),
    focusOpening: () => opening.focus(),
    focusRule: (rule) => uses.focusRule(rule),
    opened: () => opens,
    forget: (gone) => opening.forget(gone),
  };
}
