import {
  blankMode,
  type Mode,
  type ModeRefusal,
  setModeOf,
  setModeText,
  switchMode,
} from '@open-northland/editor/rules';
import { MAX_DESCRIPTION_CHARS, MAX_TITLE_CHARS, MapId } from '@open-northland/map-format';
import { localizedMapText } from '../../../../game/map/strings.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createNote } from '../../../controls/note.js';
import type { MapChoice } from '../../../reading/map-choices.js';
import { type Control, field, selectControl, textControl } from '../form/fields.js';
import { type AddonForm, type AddonFormDeps, createAddonForm, type FormContext } from '../form/form.js';
import { grid, section } from '../form/parts.js';

/**
 * The „Tryb tej mapy” form (MAP-FORMAT.md `listing.mode`): the map this one is a mode
 * of, picked by title from the maps the game lists, and the mode's name and one line about it in the
 * map's language. It edits the meta document; the menu lists a mode with the map it is of. A map that
 * is no copy waits for the author to pick the map: picking it switches the mode on. A base map whose
 * import named its own rules among its modes shows that as its pick until the author picks a map.
 */
export function createModeForm(deps: AddonFormDeps & { readonly maps: readonly MapChoice[] }): AddonForm {
  const words = deps.words.mode;
  const { model } = deps;
  // A map a mode names is a map id of the format; an installed map's id may not be one.
  const others = deps.maps.filter(
    (map) => map.id !== model.meta.header.map && MapId.safeParse(map.id).success,
  );
  const copied = model.meta.origin.copyOf !== undefined;
  return createAddonForm<Mode, ModeRefusal>(deps, {
    key: 'mode',
    name: deps.words.kinds.mode.name,
    note: deps.words.kinds.mode.note,
    read: () => model.meta.listing.mode,
    blank: () => (copied || others.length > 0 ? blankMode(model.meta) : null),
    watched: () => [],
    waits: (mode) => (mode.of === '' ? words.waits : null),
    switchOn: (mode) => switchMode(model.main.script, model.meta, mode),
    switchOff: () => switchMode(model.main.script, model.meta, null),
    filled: () => [],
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
  const placeholder = { id: '', label: words.pick, disabled: true };
  const ownRules = { id: '', label: words.ownRules, disabled: true };
  const choices = maps.map((map) => ({ id: map.id, label: map.title, detail: map.id }));
  const select = selectControl<Mode>({
    key: 'mode.of',
    label: words.fields.of,
    read: (mode) => mode.of ?? '',
    choices: (mode) => {
      if (mode.of === undefined) return [ownRules, ...choices];
      return mode.of === '' ? [placeholder, ...choices] : choices;
    },
    unknown: (name) => formatMessage(ctx.form.missingName, { name }),
    write: (id) => {
      const meta = ctx.meta();
      // While the mode is off, picking its map switches it on.
      const edit =
        meta.listing.mode === undefined
          ? switchMode(ctx.script(), meta, blankMode(meta, id))
          : setModeOf(ctx.script(), meta, id);
      ctx.commit(edit, ofNote);
    },
  });
  // A mode waiting for its map takes the pick while it is off.
  const of = ctx.control<Control<Mode>>({
    element: select.element,
    show: (mode, enabled) => select.show(mode, enabled || mode.of === ''),
  });
  const line = (which: 'title' | 'description', longest: number) => {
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
    grid(field(words.fields.of, of.element, null, ofNote).element, line('title', MAX_TITLE_CHARS)),
    line('description', MAX_DESCRIPTION_CHARS),
  );
  return root;
}
