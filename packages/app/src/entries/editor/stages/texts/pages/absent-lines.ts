import type { Language } from '@open-northland/data';
import { button, element, setChildren, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';

/** A shown language a converted page holds no blocks in. */
export interface AbsentLanguage {
  readonly language: Language;
  /** The language the player reads the page in instead, whose layout a translation starts from; null
   *  for a page no language holds. */
  readonly from: Language | null;
}

export interface AbsentLines {
  readonly element: HTMLElement;
  show(absent: readonly AbsentLanguage[]): void;
}

/**
 * A line per shown language a converted page lacks: the language the player reads it in instead, and
 * the button that starts its translation from that one's layout. A line stays while its language does,
 * so a redraw keeps its button under the keyboard.
 */
export function createAbsentLines(
  words: EditorMessages['texts'],
  names: Readonly<Record<Language, string>>,
  start: (language: Language, from: Language) => void,
): AbsentLines {
  const own = words.pages;
  const root = element('div', 'editor-pages__absent');
  let lines = new Map<string, HTMLElement>();
  const lineOf = ({ language, from }: AbsentLanguage): HTMLElement => {
    const line = element('p', 'editor-pages__absentline');
    const said = element('span', '');
    write(
      said,
      from === null
        ? formatMessage(own.convertedAbsentAll, { language: names[language] })
        : formatMessage(own.convertedAbsent, { language: names[language], inShown: words.inLanguage[from] }),
    );
    line.append(said);
    if (from !== null) {
      const starts = button('on-button');
      write(starts, formatMessage(own.startTranslation, { language: names[from] }));
      starts.addEventListener('click', () => start(language, from));
      const after = element('small', 'editor-pages__absentafter');
      write(after, formatMessage(own.startTranslationNote, { inShown: words.inLanguage[from] }));
      line.append(starts, after);
    }
    return line;
  };
  return {
    element: root,
    show(absent) {
      const next = new Map<string, HTMLElement>();
      for (const each of absent) {
        const key = `${each.language}/${each.from ?? ''}`;
        next.set(key, lines.get(key) ?? lineOf(each));
      }
      lines = next;
      setChildren(root, [...next.values()]);
    },
  };
}
