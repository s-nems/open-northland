import { EQUIP_MISC_PLACES } from '@open-northland/data';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { ArmingChoice } from '../addons/choices.js';
import type { FormControl, RecipeContext } from './fields/form.js';

/** The list entry that only names the pick. */
const PROMPT = '';

/**
 * „Uzbrojenie” of the troop of trade `job`: the goods each of its men is given as he comes, by name, each
 * with its removal, and a pick of one more of those his trade takes. A good of a slot one holds takes
 * its place; the carried goods fill up to the places a man has.
 */
export function armingControl(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly job: string;
    /** The trade's name, which the caption says. */
    readonly name: string;
    readonly read: () => readonly string[];
    readonly write: (goods: readonly string[]) => void;
  },
): FormControl {
  const said = ctx.words.rules.recipes.waves;
  const goods = () => ctx.choices.arming(options.job);
  const slotOf = (slug: string) => goods().find((good) => good.slug === slug)?.slot;
  const nameOf = (slug: string) => goods().find((good) => good.slug === slug)?.name ?? slug;
  const put = (next: readonly string[]) => {
    options.write(next);
    ctx.changed();
  };
  const root = element('div', 'editor-recipe__arming');
  const caption = element('span', 'editor-recipe__arming-caption');
  write(caption, formatMessage(said.arming, { name: options.name }));
  const held = element('span', 'editor-recipe__arming-goods');
  const add = dropdownControl<string>({
    label: said.addArming,
    className: 'on-res-select',
    entries: [],
    active: PROMPT,
    onPick: (slug) => put(armedWith(options.read(), slug, slotOf)),
  });
  add.button.setAttribute(KEY_ATTRIBUTE, `${options.key}.add`);
  root.append(caption, held, add.root);
  return {
    element: root,
    show() {
      const armed = options.read();
      held.replaceChildren(
        ...armed.map((slug, at) => {
          const chip = element('span', 'editor-recipe__arming-good');
          const name = element('span', '');
          write(name, nameOf(slug));
          const label = formatMessage(said.removeArming, { name: nameOf(slug) });
          const remove = button('editor-addon__remove', GLYPH.close);
          remove.setAttribute('aria-label', label);
          remove.setAttribute(KEY_ATTRIBUTE, `${options.key}.${at}`);
          setTip(remove, label);
          remove.addEventListener('click', () => {
            put(armed.filter((_, each) => each !== at));
            add.button.focus();
          });
          chip.append(name, remove);
          return chip;
        }),
      );
      const carried = armed.filter((slug) => slotOf(slug) === 'misc').length;
      const offered = goods().filter((good) => good.slot !== 'misc' || carried < EQUIP_MISC_PLACES);
      add.setEntries([
        { id: PROMPT, label: said.addArming, disabled: true },
        ...offered.map((good: ArmingChoice) => ({ id: good.slug, label: good.name })),
      ]);
      add.setActive(PROMPT);
    },
  };
}

/** `armed` given `slug` too: in place of the good of its slot, or after the others for a carried good
 *  or a slot none holds. */
function armedWith(
  armed: readonly string[],
  slug: string,
  slotOf: (slug: string) => ArmingChoice['slot'] | undefined,
): readonly string[] {
  const slot = slotOf(slug);
  const at = slot === 'misc' ? -1 : armed.findIndex((each) => slotOf(each) === slot);
  return at < 0 ? [...armed, slug] : armed.map((each, index) => (index === at ? slug : each));
}
