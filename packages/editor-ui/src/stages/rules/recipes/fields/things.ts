import type { GroupKind } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type Group,
  type GroupId,
  idNumber,
  type Rule,
  type RuleId,
  type TributeId,
} from '@open-northland/map-format';
import { button, element, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../../controls/control-key.js';
import { createNote } from '../../../../controls/note.js';
import { createPopover, type Popover } from '../../../../controls/popover.js';
import { shownLabel } from '../../../../reading/names.js';
import { type ChoiceEntry, choiceList } from '../../../../rule-lines/choice-list.js';
import { field } from '../../form/fields.js';
import { choiceField, type FormControl, type RecipeContext } from './form.js';

/** Why a rule field does not take `rule`, in a few words; null where it does. */
export type RuleRefusal = (rule: Rule) => string | null;

/** `rule` while the map holds it and `refusal` takes it: a rule another stage or an undo took away, or
 *  changed so it no longer fits, reads as not chosen. */
export function liveRule(ctx: RecipeContext, rule: RuleId | null, refusal: RuleRefusal): RuleId | null {
  if (rule === null) return null;
  const held = ctx.scope.script.folders.flatMap((folder) => folder.rules).find((each) => each.id === rule);
  return held !== undefined && refusal(held) === null ? rule : null;
}

/** Group `id` while the map holds it as a group of `kind`; a group that left reads as not chosen. */
export function liveGroup(ctx: RecipeContext, id: GroupId | null, kind: GroupKind): GroupId | null {
  if (id === null) return null;
  return ctx.reading.names.group(id)?.kind === kind ? id : null;
}

/** Tribute `id` while the map holds it. */
export function liveTribute(ctx: RecipeContext, id: TributeId | null): TributeId | null {
  return id !== null && ctx.scope.script.tributes.some((each) => each.id === id) ? id : null;
}

/** A group of the map of `kind`, by its name or number. */
export function groupField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly kind: GroupKind;
    readonly read: () => GroupId | null;
    readonly put: (id: GroupId) => void;
  },
): FormControl {
  const name = (group: Group) =>
    shownLabel(group.label) ??
    formatMessage(ctx.words.rules.slots.groupNumber, { number: idNumber(group.id) });
  return choiceField(
    ctx,
    options.key,
    options.label,
    () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...ctx.scope.script.groups
        .filter((group) => group.kind === options.kind)
        .map((group) => ({ id: group.id, label: name(group) })),
    ],
    () => liveGroup(ctx, options.read(), options.kind) ?? '',
    (id) => {
      const group = ctx.scope.script.groups.find((each) => each.id === id);
      if (group !== undefined) options.put(group.id);
    },
  );
}

/** A tribute of the map, by its name or number. */
export function tributeField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => TributeId | null,
  put: (id: TributeId) => void,
): FormControl {
  const { values } = ctx.words.rules.vocabulary;
  return choiceField(
    ctx,
    key,
    label,
    () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...ctx.scope.script.tributes.map((tribute) => ({
        id: tribute.id,
        label: shownLabel(tribute.label) ?? formatMessage(values.numbered, { number: idNumber(tribute.id) }),
      })),
    ],
    () => liveTribute(ctx, read()) ?? '',
    (id) => {
      const tribute = ctx.scope.script.tributes.find((each) => each.id === id);
      if (tribute !== undefined) put(tribute.id);
    },
  );
}

/**
 * A rule of the map, as a slot's rule list offers it: a button with the rule's
 * title opens the list with its search, each rule the field does not take shown with why, and
 * „Przejdź do tej reguły” for the rule chosen. The list is made as it opens, so a map of hundreds of
 * rules costs nothing while the author types in the form.
 */
export function ruleField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly read: () => RuleId | null;
    readonly put: (rule: RuleId) => void;
    readonly refusal: RuleRefusal;
  },
): FormControl {
  const { words, reading } = ctx;
  const held = () => liveRule(ctx, options.read(), options.refusal);
  const anchor = button('on-res-select-btn editor-recipe__rule');
  anchor.setAttribute(KEY_ATTRIBUTE, options.key);
  anchor.setAttribute('aria-label', options.label);
  let popover: Popover | null = null;
  const close = (): void => {
    popover?.close();
    popover?.dispose();
    popover = null;
  };
  anchor.addEventListener('click', () => {
    if (popover !== null) {
      close();
      return;
    }
    const opened = createPopover(ctx.frame(), anchor, 'editor-slot-menu', options.label, {
      hidden: () => {
        popover?.dispose();
        popover = null;
      },
    });
    popover = opened;
    const chosen = held();
    const entries: ChoiceEntry[] = ctx.scope.script.folders.flatMap((folder) =>
      folder.rules.map((rule) => {
        const refused = options.refusal(rule);
        return {
          label: reading.title(rule.id),
          chosen: rule.id === chosen,
          ...(refused === null ? {} : { refused }),
          pick: () => {
            options.put(rule.id);
            close();
            anchor.focus();
            ctx.changed();
          },
        };
      }),
    );
    const parts: HTMLElement[] = [choiceList(entries, words.rules.slots, options.label)];
    if (chosen !== null) {
      const go = button('on-button editor-recipe__go');
      write(go, words.rules.slots.goToRule);
      go.addEventListener('click', () => {
        close();
        ctx.openRule(chosen);
      });
      parts.push(go);
    }
    opened.body.append(...parts);
    // Esc closes the list alone and gives the keyboard back to its button, but one that emptied the
    // search or an input method takes leaves the list open.
    opened.body.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      anchor.focus();
    });
    opened.toggle();
    (
      opened.body.querySelector<HTMLElement>('input[type="search"]') ??
      opened.body.querySelector<HTMLElement>('[aria-pressed="true"]')
    )?.focus();
  });
  const holder = element('span', 'on-res-field editor-form__select');
  holder.append(anchor);
  return {
    element: field(options.label, holder, null, createNote()).element,
    show() {
      const rule = held();
      write(anchor, rule === null ? words.rules.recipes.field.choose : reading.title(rule));
    },
  };
}
