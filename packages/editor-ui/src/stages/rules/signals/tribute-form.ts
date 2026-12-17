import {
  type LabelRefusal,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
  TRIBUTE_ROLES,
  type TributeOpening,
  tributeLines,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type Folder,
  type FolderId,
  idNumber,
  type RuleId,
  type ScriptDocument,
  type TributeId,
} from '@open-northland/map-format';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import type { TributeGoodChoice } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { askWords, tributeAsks } from '../../../reading/tribute-asks.js';
import { createThingHead } from '../things/head.js';
import { createUsesView, lackLine } from '../things/uses.js';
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
  /** Give each player a tribute of his own, or make it one tribute again. */
  readonly perSeat: (id: TributeId, on: boolean) => void;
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

/** A tribute's form: its name and number, the lines of the rules that open it, ask goods of it, wait
 *  for its payment and withdraw it, each a link, and „Dodaj regułę otwierającą”. */
export function createTributeForm(deps: TributeFormDeps): TributeForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  let shown: Tribute | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
    perSeat: {
      label: words.things.perSeat,
      tip: words.things.perSeatTip,
      set: (on) => {
        if (shown !== null) deps.perSeat(shown.id, on);
      },
    },
  });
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
  });
  const unpaid = lackLine(own.unpaid, own.addPaidRule, () => {
    if (shown !== null) deps.addWaiting(shown);
  });
  root.append(head.element, warning, uses.element, unpaid.element, opening.element);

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
        number: formatMessage(words.slots.slot, { slot: idNumber(tribute.id) }),
        about: [
          own.tributeLead,
          own.opening.once,
          formatMessage(own.aboutTribute, { slot: idNumber(tribute.id) }),
        ],
        perSeat: { on: tribute.perSeat === true },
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
      opening.show(tribute, opens);
    },
    focusName: () => head.focusName(),
    focusOpening: () => opening.focus(),
    focusRule: (rule) => uses.focusRule(rule),
    opened: () => opens,
    forget: (gone) => opening.forget(gone),
  };
}
