import type { History } from '@open-northland/editor/history';
import { commitRecipe, type RecipeEdit } from '@open-northland/editor/rules';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import type { FolderId, RuleId } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setDisabled, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { PlaceMark, RouteMark } from '../../../marks/layer.js';
import type { ContentNames } from '../../../reading/content-names.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { createAttitudeForm } from './attitude.js';
import { createButtonForm } from './button.js';
import { createChestForm } from './chest.js';
import { createDefeatForm } from './defeat.js';
import type { RecipeContext } from './fields/form.js';
import { createDefeatedForm, createKilledForm, createMessageForm } from './follow-ups.js';
import { createJoinsForm } from './joins.js';
import { createLairForm } from './lair.js';
import { createMeetingForm } from './meeting.js';
import { createObjectiveForm } from './objective.js';
import { createOpeningForm } from './opening.js';
import { createPassageForm } from './passage.js';
import { recipePicture } from './pictures.js';
import { createRecipePreview } from './preview.js';
import { createReinforcementsForm } from './reinforcements.js';
import { createSubMapForm } from './sub-map.js';
import { createTributeForm } from './tribute.js';
import { createVictoryForm } from './victory.js';
import { RECIPE_GROUPS, type RecipeGroup, type RecipeId, type RecipeView } from './view.js';
import { createVillageForm } from './village.js';
import { createWavesForm } from './waves.js';
import { createWeatherForm } from './weather.js';
import './recipes.css';

/** Seats a recipe that names players waits for. */
const MIN_PLAYERS = 2;

/** Each recipe's form. */
const FORMS: Readonly<Record<RecipeId, (ctx: RecipeContext) => RecipeView>> = {
  opening: createOpeningForm,
  objective: createObjectiveForm,
  victory: createVictoryForm,
  defeated: createDefeatedForm,
  message: createMessageForm,
  defeat: createDefeatForm,
  button: createButtonForm,
  reinforcements: createReinforcementsForm,
  joins: createJoinsForm,
  killed: createKilledForm,
  waves: createWavesForm,
  tribute: createTributeForm,
  meeting: createMeetingForm,
  attitude: createAttitudeForm,
  village: createVillageForm,
  weather: createWeatherForm,
  passage: createPassageForm,
  subMap: createSubMapForm,
  chest: createChestForm,
  lair: createLairForm,
};

export interface RecipePanelDeps {
  readonly context: Omit<RecipeContext, 'changed'>;
  readonly history: History;
  readonly content: ContentNames;
  /** After a recipe wrote `rules` into `folder`: open the first of them. */
  readonly made: (rules: readonly RuleId[], folder: FolderId, edit: RecipeEdit) => void;
  readonly openPlayers: () => void;
  /** The places the open form names changed: the map draws them. */
  readonly marked: () => void;
}

/** „Gotowe reguły” in the right column while no rule is open. */
export interface RecipePanel {
  readonly element: HTMLElement;
  /** Show the list, or recipe `recipe`'s form, the keyboard on it where `focus`. */
  open(recipe: RecipeId | null, focus?: boolean): void;
  /** Read the map again: the open form's lists, preview and button follow it. */
  show(): void;
  /** The open recipe, which an armed pick of its form belongs to; null on the list. */
  readonly current: () => RecipeId | null;
  /** The places the open form names, as the map draws them. */
  places(): readonly (PlaceMark | RouteMark)[];
}

/**
 * The list of recipes under their headings, each with its picture, and each recipe's form: first the
 * word that the form cannot be opened again once it wrote its rules, then its fields, a live preview of
 * the sentences it writes, and „Utwórz reguły”, which waits naming what is missing and writes the rules
 * as one undo step into a new folder. A recipe that names players asks for them first. What the author
 * set in a form stays for the editor session.
 */
export function createRecipePanel(deps: RecipePanelDeps): RecipePanel {
  const { words, model, scope } = deps.context;
  const own = words.rules.recipes;
  const ctx: RecipeContext = { ...deps.context, changed: () => refresh() };
  const preview = createRecipePreview(model, scope, deps.context.reading, deps.content, words);
  const views = new Map<RecipeId, RecipeView>();
  let recipe: RecipeId | null = null;

  const root = element('section', 'editor-recipes');
  // ---------- the list ----------
  const list = element('div', 'editor-recipes__list');
  const title = element('h3', 'on-section');
  write(title, own.title);
  const lead = noteLine(own.lead);
  const cards = element('div', 'editor-recipes__groups');
  cards.setAttribute('aria-label', own.listLabel);
  for (const [group, ids] of Object.entries(RECIPE_GROUPS) as [RecipeGroup, readonly RecipeId[]][]) {
    const heading = element('h4', 'editor-recipes__group');
    write(heading, own.groups[group]);
    const row = element('div', 'editor-recipes__cards');
    row.setAttribute('role', 'list');
    row.setAttribute('aria-label', own.groups[group]);
    for (const id of ids) {
      const card = button('editor-recipes__card');
      card.setAttribute('role', 'listitem');
      card.dataset.recipe = id;
      const name = element('b', '');
      write(name, own.names[id]);
      const note = element('span', '');
      write(note, own.notes[id]);
      card.append(recipePicture(id), name, note);
      card.addEventListener('click', () => open(id, true));
      row.append(card);
    }
    cards.append(heading, row);
  }
  list.append(title, lead, cards);

  // ---------- a form ----------
  const form = element('article', 'editor-recipe');
  const head = element('header', 'editor-recipe__head');
  const name = element('h3', 'editor-recipe__title');
  const back = button('on-button');
  write(back, own.back);
  back.addEventListener('click', () => open(null, true));
  head.append(name, back);
  const note = element('p', 'editor-note');
  // Before the author fills anything: the form writes ordinary rules once, and never opens on them again.
  const once = element('p', 'editor-recipe__once');
  const fields = element('div', 'editor-recipe__body');
  const players = element('div', 'editor-recipe__players');
  const playersTitle = element('b', '');
  write(playersTitle, own.needPlayers.title);
  const openPlayers = button('on-button on-button--primary', GLYPH.arrow);
  openPlayers.prepend(own.needPlayers.open);
  openPlayers.addEventListener('click', deps.openPlayers);
  players.append(playersTitle, noteLine(own.needPlayers.text), openPlayers);
  const previewTitle = element('h4', 'on-section');
  write(previewTitle, own.preview);
  const rules = element('ul', 'editor-recipe__preview');
  const create = button('on-button on-button--primary editor-recipe__create');
  write(create, own.create);
  const missing = element('p', 'editor-recipe__missing');
  missing.setAttribute('role', 'status');
  const refused = element('p', 'editor-fieldnote');
  refused.setAttribute('role', 'status');
  const foot = element('div', 'editor-recipe__foot');
  foot.append(create, missing);
  const written = element('div', 'editor-recipe__written');
  written.append(previewTitle, rules, foot, refused);
  form.append(head, note, once, players, fields, written);
  create.addEventListener('click', () => {
    const view = recipe === null ? undefined : views.get(recipe);
    if (view === undefined || recipe === null) return;
    if (view.missing().length > 0) {
      focusFirst(view);
      return;
    }
    const edit = view.write();
    if (edit.refused !== null || edit.folder === null) {
      const why = edit.refused ?? 'noFreeId';
      write(
        refused,
        why === 'gone' || why === 'unfit' || why === 'empty'
          ? own.refused[why]
          : refusalText(words, why, words.rules.slots.noFreeTribute),
      );
      setHidden(refused, false);
      return;
    }
    commitRecipe(model, deps.history, edit);
    view.reset();
    deps.made(edit.rules, edit.folder, edit);
  });
  root.append(list, form);

  function viewOf(id: RecipeId): RecipeView {
    const known = views.get(id);
    if (known !== undefined) return known;
    const made = FORMS[id](ctx);
    views.set(id, made);
    return made;
  }
  /** The keyboard on the first field of `view`. */
  function focusFirst(view: RecipeView): void {
    view.element.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus();
  }
  /** Whether the map has the seats a recipe that names players needs. */
  function hasPlayers(): boolean {
    return scope.script.seats.filter((row) => row.control !== 'none').length >= MIN_PLAYERS;
  }
  function open(next: RecipeId | null, focus = false): void {
    recipe = next;
    const view = recipe === null ? undefined : viewOf(recipe);
    setHidden(list, view !== undefined);
    setHidden(form, view === undefined);
    setHidden(refused, true);
    if (recipe !== null && view !== undefined) {
      write(name, own.names[recipe]);
      write(note, own.notes[recipe]);
      write(
        once,
        formatMessage(own.once, {
          folder: formatMessage(words.rules.vocabulary.values.quoted, { text: own.names[recipe] }),
        }),
      );
      fields.replaceChildren(view.element);
    }
    refresh();
    if (!focus) return;
    if (view === undefined) cards.querySelector<HTMLElement>('button')?.focus();
    else if (view.players && !hasPlayers()) openPlayers.focus();
    else focusFirst(view);
  }
  /** The open form as the map and its draft stand: its fields, the preview and the button. */
  function refresh(): void {
    const view = recipe === null ? undefined : views.get(recipe);
    if (recipe === null || view === undefined) {
      deps.marked();
      return;
    }
    const waits = view.players && !hasPlayers();
    setHidden(players, !waits);
    setHidden(fields, waits);
    setHidden(written, waits);
    if (waits) {
      deps.marked();
      return;
    }
    view.show();
    const gaps = view.missing();
    setDisabled(create, gaps.length > 0);
    write(
      missing,
      gaps.length === 0 ? '' : formatMessage(own.missing, { parts: gaps.join(words.shell.listJoiner) }),
    );
    setHidden(missing, gaps.length === 0);
    const edit = gaps.length === 0 ? view.write() : null;
    const shown = edit === null || edit.refused !== null ? [] : preview(edit);
    rules.replaceChildren(
      ...shown.map((rule) => {
        const item = element('li', '');
        const label = element('b', '');
        write(label, rule.label);
        const sentence = element('span', '');
        write(sentence, rule.sentence);
        item.append(label, sentence);
        if (rule.goal !== null) {
          const goal = element('small', '');
          write(goal, formatMessage(own.previewGoal, { text: rule.goal }));
          item.append(goal);
        }
        return item;
      }),
    );
    setHidden(rules, shown.length === 0);
    deps.marked();
  }

  // The list shows until a recipe opens.
  setHidden(form, true);

  return {
    element: root,
    open,
    show: () => refresh(),
    current: () => recipe,
    places: () => (recipe === null ? [] : (views.get(recipe)?.places() ?? [])),
  };
}

/** How the made toast counts the rules. */
export function madeText(words: RecipePanelDeps['context']['words'], count: number, folder: string): string {
  return countText(words.rules.recipes.made, count, bcp47Tag(), { folder });
}
