import { LANGUAGES, type Language } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import { commitTextEdit, type MapTexts, removeLanguage, textStep } from '@open-northland/editor/texts';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import type { Popover } from '../../../shell/popover.js';
import { createLanguageBar } from './bar.js';
import { openRemovalDialog } from './removal-dialog.js';

export interface LanguagesDeps {
  readonly words: EditorMessages['texts'];
  readonly model: MapModel;
  readonly history: History;
  readonly texts: MapTexts;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The one optional language shown beside the required one, a view choice of the session. */
  readonly beside: () => Language | null;
  readonly setBeside: (language: Language | null) => void;
  /** The paragraphs of converted pages a reader of `language` does not read in it. */
  readonly missingIn: (language: Language) => readonly unknown[];
  /** „Tylko brakujące” goes off with no language beside. */
  readonly settle: () => void;
  /** Run `change` as a commit of the stage's own, which the stage does not relist for. */
  readonly quietly: (change: () => void) => void;
  /** Draw the stage. */
  readonly render: () => void;
  /** List the rows anew and draw the stage. */
  readonly relist: () => void;
}

/** The language bar and the languages it lists: the map's, and those the author added for the session. */
export interface Languages {
  readonly element: HTMLElement;
  /** The optional languages the map's texts or the session hold. */
  optional(): Language[];
  show(): void;
  /** The dialog that asks before a language goes, while it is open. */
  dialog(): EditorDialog | null;
  /** „Dodaj język” while it is open. */
  openPopover(): Popover | undefined;
  dispose(): void;
}

export function createLanguages(deps: LanguagesDeps): Languages {
  const { words, model, history, texts, names } = deps;
  /** Languages the author added that no text carries yet; they last for the session. */
  const added = new Set<Language>();
  let dialog: EditorDialog | null = null;
  const required = (): Language => model.meta.language;
  const optional = (): Language[] => {
    const written = new Set<Language>([...texts.languages(), ...added]);
    return LANGUAGES.filter((language) => language !== required() && written.has(language));
  };

  function sessionChange(name: CatalogueText, apply: () => void, revert: () => void) {
    return { stage: 'texts', subMap: null, name, bytes: 0, apply, revert } as const;
  }

  const bar = createLanguageBar(words, names, deps.frame, {
    pick(language) {
      deps.setBeside(deps.beside() === language ? null : language);
      deps.relist();
    },
    remove: askToRemove,
    add(language) {
      const step = textStep('newLanguage', { language: names[language] });
      const previous = deps.beside();
      const put = (on: boolean) => {
        if (on) added.add(language);
        else added.delete(language);
        // Undoing the language shows beside what stood there before it.
        deps.setBeside(on ? language : previous);
        deps.render();
      };
      added.add(language);
      deps.setBeside(language);
      history.record(
        sessionChange(
          step,
          () => put(true),
          () => put(false),
        ),
      );
      deps.render();
    },
  });

  function askToRemove(language: Language): void {
    const removal = removeLanguage(model, language, names[language]);
    const run = (): void => {
      if (deps.beside() === language) deps.setBeside(null);
      deps.settle();
      const put = (on: boolean) => {
        if (on) added.delete(language);
        else added.add(language);
      };
      const wasAdded = added.has(language);
      deps.quietly(() => {
        history.begin(removal.edit.step);
        try {
          if (wasAdded) {
            put(true);
            history.record(
              sessionChange(
                removal.edit.step,
                () => put(true),
                () => put(false),
              ),
            );
          }
          commitTextEdit(model, history, removal.edit);
        } finally {
          history.end();
        }
      });
      deps.relist();
    };
    if (removal.texts + removal.pages + removal.voices === 0) {
      run();
      return;
    }
    dialog = openRemovalDialog({
      words: words.languages.dialog,
      language: names[language],
      removal,
      localeTag: deps.localeTag,
      scale: deps.scale(),
      confirm: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  return {
    element: bar.element,
    optional,
    show() {
      const main = required();
      const others = optional();
      bar.show({
        required: main,
        optional: others.map((language) => ({
          language,
          // A paragraph of a converted page emptied in the language shows the player nothing.
          missing: texts.missingCount(language) + deps.missingIn(language).length,
        })),
        pressed: deps.beside(),
        free: LANGUAGES.filter((language) => language !== main && !others.includes(language)),
      });
    },
    dialog: () => dialog,
    openPopover: () => bar.openPopover(),
    dispose() {
      dialog?.close();
      bar.dispose();
    },
  };
}
