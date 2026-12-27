import { LANGUAGES, type Language } from '@open-northland/data';
import type { CatalogueText } from '@open-northland/editor/model';
import { commitTextEdit, type MapTexts, removeLanguage, textStep } from '@open-northland/editor/texts';
import type { EditorDialog } from '../../../controls/dialog.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { TextsStageDeps } from '../stage.js';
import { createLanguageBar, type LanguageBar } from './bar.js';
import { openRemovalDialog } from './removal-dialog.js';

export interface LanguagesDeps extends Pick<TextsStageDeps, 'model' | 'history' | 'frame' | 'scale'> {
  readonly words: EditorMessages['texts'];
  readonly texts: MapTexts;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  /** How many paragraphs of converted pages a reader of `language` does not read in it. */
  readonly missingCount: (language: Language) => number;
  /** Run `change` as a commit of the stage's own, which the stage does not relist for. */
  readonly quietly: (change: () => void) => void;
  readonly render: () => void;
  readonly relist: () => void;
}

export interface Languages extends Pick<LanguageBar, 'element' | 'openPopover' | 'dispose'> {
  /** The one optional language shown beside the required one, whatever the tab; a view choice of the
   *  session, none at the start. */
  beside(): Language | null;
  showBeside(language: Language | null): void;
  optional(): Language[];
  show(): void;
  dialog(): EditorDialog | null;
}

export function createLanguages(deps: LanguagesDeps): Languages {
  const { words, model, history, texts, names } = deps;
  /** Languages the author added that no text carries yet; they last for the session. */
  const added = new Set<Language>();
  let beside: Language | null = null;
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
      beside = beside === language ? null : language;
      deps.relist();
    },
    remove: askToRemove,
    add(language) {
      const step = textStep('newLanguage', { language: names[language] });
      const previous = beside;
      const put = (on: boolean) => {
        if (on) added.add(language);
        else added.delete(language);
        // Undoing the language shows beside what stood there before it.
        beside = on ? language : previous;
        deps.render();
      };
      added.add(language);
      beside = language;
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
      if (beside === language) beside = null;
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
      model,
      scale: deps.scale(),
      confirm: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  return {
    element: bar.element,
    beside: () => beside,
    showBeside(language) {
      beside = language;
    },
    optional,
    show() {
      const main = required();
      const others = optional();
      bar.show({
        required: main,
        optional: others.map((language) => ({
          language,
          // A paragraph of a converted page emptied in the language shows the player nothing.
          missing: texts.missingCount(language) + deps.missingCount(language),
        })),
        pressed: beside,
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
