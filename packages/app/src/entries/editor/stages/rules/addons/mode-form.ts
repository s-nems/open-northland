import { MAX_DESCRIPTION_CHARS, MAX_TITLE_CHARS, MapId } from '@open-northland/data/map-format';
import {
  blankMode,
  type Mode,
  type ModeRefusal,
  setModeOf,
  setModeText,
  switchMode,
} from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { MapChoice } from './choices.js';
import { createNote, field, selectControl, textControl } from './fields.js';
import { type AddonForm, type AddonFormDeps, createAddonForm, type FormContext } from './form.js';
import { grid, section } from './parts.js';

/** The key of the map the mode is of, which the form marks while it picked one for the author. */
const OF_KEY = 'mode.of';

/**
 * The „Tryb tej mapy” form (RULES.md section 7, FORMAT.md `listing.mode`): the map this one is a mode
 * of, picked by title from the maps the game lists, and the mode's name and one line about it in the
 * map's language. It edits the meta document; the menu lists a mode with the map it is of.
 */
export function createModeForm(deps: AddonFormDeps & { readonly maps: readonly MapChoice[] }): AddonForm {
  const words = deps.words.mode;
  const { model } = deps;
  // A map a mode names is a map id of the format; an installed map's id may not be one.
  const others = deps.maps.filter(
    (map) => map.id !== model.meta.identity.id && MapId.safeParse(map.id).success,
  );
  return createAddonForm<Mode, ModeRefusal>(deps, {
    key: 'mode',
    name: deps.words.kinds.mode.name,
    note: deps.words.kinds.mode.note,
    read: () => model.meta.listing.mode,
    blank: () =>
      blankMode(
        model.meta,
        others.map((map) => map.id),
      ),
    watched: () => [],
    switchOn: (mode) => switchMode(model.main.script, model.meta, mode),
    switchOff: () => switchMode(model.main.script, model.meta, null),
    filled: (mode) => (mode.of === model.meta.origin.copyOf ? [] : [OF_KEY]),
    refusal: (refused) => words.refusals[refused],
    sections: (ctx) => [
      {
        shape: (_mode, on) => String(on),
        build: () => modeSection(ctx, deps, others),
      },
    ],
    needs: { text: words.needsMaps },
    writesTexts: true,
  });
}

function modeSection(
  ctx: FormContext<Mode, ModeRefusal>,
  deps: AddonFormDeps,
  maps: readonly MapChoice[],
): HTMLElement {
  const words = deps.words.mode;
  const root = section(words.sections.mode, words.sectionNotes.mode);
  const ofNote = createNote();
  const of = ctx.control(
    selectControl<Mode>({
      key: OF_KEY,
      label: words.fields.of,
      read: (mode) => mode.of,
      choices: () => maps.map((map) => ({ id: map.id, label: map.title, detail: map.id })),
      write: (id) => {
        if (ctx.commit(setModeOf(ctx.script(), ctx.meta(), id), ofNote)) ctx.settle(OF_KEY);
      },
      unset: { now: () => ctx.unset(OF_KEY), mark: words.unset },
    }),
  );
  const line = (which: 'name' | 'detail', longest: number) => {
    const note = createNote();
    const label = formatMessage(words.fields[which], { language: ctx.languageTag });
    const control = ctx.control(
      textControl<Mode>({
        key: `mode.${which}`,
        label,
        read: (mode) => {
          const text = mode[which]?.[ctx.language] ?? '';
          return { text, fallback: text === '' ? (localizedMapText(mode[which], ctx.language) ?? '') : '' };
        },
        open: () => true,
        waits: '',
        note,
        emptied: null,
        longest,
        write: (text) => ctx.commit(setModeText(ctx.script(), ctx.meta(), which, ctx.language, text), note),
      }),
    );
    return field(label, control.element, null, note).element;
  };
  // The line about the mode takes the form's width, as a description does.
  root.append(
    grid(field(words.fields.of, of.element, null, ofNote).element, line('name', MAX_TITLE_CHARS)),
    line('detail', MAX_DESCRIPTION_CHARS),
  );
  return root;
}
