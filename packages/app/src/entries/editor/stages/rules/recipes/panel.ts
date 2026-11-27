import type { FolderId, RuleId } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { commitDocumentEdit } from '@open-northland/editor/history';
import type { RecipeEdit } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setDisabled, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import type { ContentNames } from '../content-names.js';
import { noteLine } from '../listing.js';
import { refusalText } from '../things/tab.js';
import { createAttitudeForm } from './attitude.js';
import { createDefeatForm } from './defeat.js';
import type { RecipeContext } from './fields.js';
import { createObjectiveForm } from './objective.js';
import { createOpeningForm } from './opening.js';
import { createPassageForm } from './passage.js';
import { recipePicture } from './pictures.js';
import { createRecipePreview } from './preview.js';
import { createReachForm } from './reach.js';
import { createReinforcementsForm } from './reinforcements.js';
import { createRevealForm } from './reveal.js';
import { createShopForm } from './shop.js';
import { createUnlockForm } from './unlock.js';
import { RECIPES, type RecipeId, type RecipeView } from './view.js';
import { createVillageForm } from './village.js';
import { createWavesForm } from './waves.js';
import './recipes.css';

/** Seats a recipe that names players waits for (UI.md "Points, areas, groups, recipes"). */
const MIN_PLAYERS = 2;

/** Each recipe's form. */
const FORMS: Readonly<Record<RecipeId, (ctx: RecipeContext) => RecipeView>> = {
  opening: createOpeningForm,
  defeat: createDefeatForm,
  waves: createWavesForm,
  objective: createObjectiveForm,
  shop: createShopForm,
  reach: createReachForm,
  reveal: createRevealForm,
  attitude: createAttitudeForm,
  village: createVillageForm,
  unlock: createUnlockForm,
  passage: createPassageForm,
  reinforcements: createReinforcementsForm,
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
  places(): readonly PlaceMark[];
}

/**
 * The list of recipes with their pictures (RULES.md section 5) and each recipe's form: a live preview
 * of the sentences it writes, and „Utwórz reguły”, which waits naming what is missing and writes the
 * rules as one undo step into a new folder. A recipe that names players asks for them first. What the
 * author set in a form stays for the editor session.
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
  const pickRule = noteLine(own.pickRule, 'editor-recipes__pick');
  const title = element('h3', 'on-section');
  write(title, own.title);
  const lead = noteLine(own.lead);
  const cards = element('div', 'editor-recipes__cards');
  cards.setAttribute('role', 'list');
  cards.setAttribute('aria-label', own.listLabel);
  for (const id of RECIPES) {
    const card = button('editor-recipes__card');
    card.setAttribute('role', 'listitem');
    card.dataset.recipe = id;
    const name = element('b', '');
    write(name, own.names[id]);
    const note = element('span', '');
    write(note, own.notes[id]);
    card.append(recipePicture(id), name, note);
    card.addEventListener('click', () => open(id, true));
    cards.append(card);
  }
  list.append(pickRule, title, lead, cards);

  // ---------- a form ----------
  const form = element('article', 'editor-recipe');
  const head = element('header', 'editor-recipe__head');
  const name = element('h3', 'editor-recipe__title');
  const back = button('on-button');
  write(back, own.back);
  back.addEventListener('click', () => open(null, true));
  head.append(name, back);
  const note = element('p', 'editor-note');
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
  const folderNote = element('p', 'editor-note');
  const create = button('on-button on-button--primary editor-recipe__create');
  write(create, own.create);
  const missing = element('p', 'editor-recipe__missing');
  missing.setAttribute('role', 'status');
  const refused = element('p', 'editor-fieldnote');
  refused.setAttribute('role', 'status');
  const foot = element('div', 'editor-recipe__foot');
  foot.append(create, missing);
  const written = element('div', 'editor-recipe__written');
  written.append(previewTitle, rules, folderNote, foot, refused);
  form.append(head, note, players, fields, written);
  create.addEventListener('click', () => {
    const view = recipe === null ? undefined : views.get(recipe);
    if (view === undefined || recipe === null) return;
    if (view.missing().length > 0) {
      view.focus();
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
    commitDocumentEdit(model, deps.history, edit.edit);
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
  /** Whether the map has the seats a recipe that names players needs. */
  function hasPlayers(): boolean {
    return scope.script.seats.filter((row) => row.type !== 'none').length >= MIN_PLAYERS;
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
      fields.replaceChildren(view.element);
    }
    refresh();
    if (!focus) return;
    if (view === undefined) cards.querySelector<HTMLElement>('button')?.focus();
    else if (view.players && !hasPlayers()) openPlayers.focus();
    else view.focus();
  }
  /** The open form as the map and its draft stand: its fields, the preview and the button. */
  function refresh(): void {
    setHidden(
      pickRule,
      scope.script.folders.every((folder) => folder.rules.length === 0),
    );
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
    write(missing, gaps.length === 0 ? '' : formatMessage(own.missing, { parts: gaps.join(own.joiner) }));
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
    write(
      folderNote,
      formatMessage(own.folderNote, {
        folder: formatMessage(words.rules.vocabulary.values.quoted, { text: own.names[recipe] }),
      }),
    );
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
  return formatMessage(pluralForm(count, words.rules.recipes.made, bcp47Tag()), { count, folder });
}
