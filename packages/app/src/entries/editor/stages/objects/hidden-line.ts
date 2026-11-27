import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { hiddenUnits } from '@open-northland/editor/objects';
import { button, element, setChildren, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';

/** The lines under the count that say what the view hides of closed players. */
export interface HiddenLine {
  readonly element: HTMLElement;
  /** Say what `script`'s closed players own, read again only when its units or seats are new lists. */
  show(script: ScriptDocument): void;
}

/**
 * What the view does not hold (UI.md "Eraser, find, count line"): a dashed line per closed player that owns
 * units, „Ukryte: 27 obiektów zamkniętego gracza 2. Gra ich nie tworzy.”, and the link „Otwórz etap
 * Gracze”, which opens that player there. Nothing while no closed player owns a unit.
 */
export function createHiddenLine(words: EditorMessages['objects'], open: (seat: Seat) => void): HiddenLine {
  const root = element('div', 'editor-objects__hidden');
  let read: { readonly units: ScriptDocument['units']; readonly seats: ScriptDocument['seats'] } | null =
    null;
  return {
    element: root,
    show(script) {
      if (read?.units === script.units && read.seats === script.seats) return;
      read = { units: script.units, seats: script.seats };
      const tag = bcp47Tag();
      const lines = [...hiddenUnits(script)].map(([seat, count]) => {
        const line = element('p', 'editor-note');
        const objects = formatMessage(pluralForm(count, words.hidden.objects, tag), { count });
        write(line, `${formatMessage(words.hidden.line, { objects, seat })} `);
        const link = button('editor-objects__link');
        write(link, words.hidden.open);
        link.addEventListener('click', () => open(seat));
        line.append(link);
        return line;
      });
      setChildren(root, lines);
      root.hidden = lines.length === 0;
    },
  };
}
