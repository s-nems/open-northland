import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { pictureSlot } from '@open-northland/ui/static-picture';
import type { ToolCard } from '../../../controls/tool-card/card.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ToolId } from '../tools/keys.js';
import { choiceSection, type PlaceChoice } from './kind-picker.js';

/** The title of the card for `choice`: its name, a person of a tile's lists under the tile's. */
const titleOf = (choice: PlaceChoice): string =>
  (choice.thing === 'owned' ? choice.person?.picked : undefined) ?? choice.label;

/** The head of the settings card: what „Postaw” has armed, with its picture and its place in the
 *  catalogue, or the tool by its name. `paint` draws a choice's picture; false where it has none. */
export function createCardHead(
  words: EditorMessages['objects'],
  card: Pick<ToolCard<string>, 'art' | 'name'>,
  paint: (choice: PlaceChoice, image: HTMLImageElement) => Promise<boolean>,
): { show(tool: ToolId, choice: PlaceChoice): void } {
  /** The choice the head pictures, so the picture is drawn once a choice. */
  let pictured: PlaceChoice | null = null;
  return {
    show(tool, choice) {
      if (tool !== 'place') {
        pictured = null;
        setHidden(card.art, true);
        card.name({ title: tool === 'pointer' ? '' : words.tools[tool], kind: null });
        return;
      }
      const place = words.sections[choiceSection(choice)].label;
      card.name({
        title: titleOf(choice),
        kind: choice.thing === 'assortment' ? formatMessage(words.card.set, { place }) : place,
      });
      setHidden(card.art, false);
      if (pictured === choice) return;
      pictured = choice;
      const image = pictureSlot();
      card.art.replaceChildren(image);
      void paint(choice, image).then((drawn) => {
        if (!drawn) image.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
      });
    },
  };
}
