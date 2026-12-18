import {
  type ButtonIcon,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  type Seat,
} from '@open-northland/data';
import { buttonReward, NEW_BUTTON_ICON } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { COST_BOUNDS, FIRST_COST } from '../signals/button-form.js';
import { createIconPicker } from '../signals/button-icon.js';
import { type AmountRow, amountRows } from './fields/amounts.js';
import { choiceField, numberField, type RecipeContext, switchField, textField } from './fields/form.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { formHeading } from './outcome.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** No wait between two presses, as the wait's field shows and takes it. */
const NO_WAIT = 0;
const ONCE = 'once';
const ALWAYS = 'always';

/** What the author set for a button that gives a reward, kept for the session. */
interface Draft {
  player: Seat | null;
  trigger: TriggerDraft;
  text: string;
  hint: string;
  icon: ButtonIcon;
  pinned: boolean;
  reward: RewardDraft;
  repeat: boolean;
  cooldown: number;
  /** The goods a press costs; none for a free button. */
  cost: AmountRow[];
}

const blank = (): Draft => ({
  player: null,
  trigger: blankTrigger('start'),
  text: '',
  hint: '',
  icon: NEW_BUTTON_ICON,
  pinned: false,
  reward: blankReward(),
  repeat: false,
  cooldown: NO_WAIT,
  cost: [],
});

/** „Przycisk: kliknij i dostań”: who gets the button, when it appears, its caption, hover text and
 *  picture, whether it stands on the shortcut row, the reward, whether each press gives it again, with a
 *  wait between presses, and what a press costs. */
export function createButtonForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.button;
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const other = (): Seat | null => computerSeat(ctx.scope, player());
  const playerField = seatField(ctx, 'recipe.button.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.button.trigger',
    recipe: own.names.button,
    draft: () => draft.trigger,
    seats: { player, other },
    label: said.when,
  });
  const language = { language: ctx.languageTag };
  const text = textField(
    ctx,
    'recipe.button.text',
    formatMessage(said.text, language),
    () => draft.text,
    (typed) => {
      draft.text = typed;
    },
  );
  const hint = textField(
    ctx,
    'recipe.button.hint',
    formatMessage(said.hint, language),
    () => draft.hint,
    (typed) => {
      draft.hint = typed;
    },
  );
  const icons = createIconPicker({
    key: 'recipe.button.icon',
    label: said.icon,
    names: ctx.words.rules.buttons.icons,
    pick: (icon) => {
      draft.icon = icon;
      icons.show(icon, true);
      ctx.changed();
    },
  });
  const iconField = element('div', 'editor-form__field');
  const iconLabel = element('span', 'editor-form__label');
  write(iconLabel, said.icon);
  iconField.append(iconLabel, icons.element);
  const pinned = switchField(
    ctx,
    'recipe.button.pinned',
    said.pinned,
    () => draft.pinned,
    (on) => {
      draft.pinned = on;
    },
  );
  const reward = rewardFields(ctx, { recipe: own.names.button, draft: () => draft.reward, player, other });
  const repeat = choiceField(
    ctx,
    'recipe.button.repeat',
    said.repeat,
    () => [
      { id: ONCE, label: said.once },
      { id: ALWAYS, label: said.always },
    ],
    () => (draft.repeat ? ALWAYS : ONCE),
    (id) => {
      draft.repeat = id === ALWAYS;
    },
  );
  const cooldown = numberField(ctx, {
    key: 'recipe.button.cooldown',
    label: said.cooldown,
    read: () => draft.cooldown,
    write: (seconds) => {
      draft.cooldown = seconds;
    },
    min: NO_WAIT,
    max: MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
    clock: true,
  });
  const buttonWords = ctx.words.rules.buttons;
  const cost = amountRows(ctx, {
    key: 'recipe.button.cost',
    caption: formatMessage(said.cost, { count: MISSION_BUTTON_MAX_COST_GOODS }),
    add: buttonWords.costAdd,
    remove: buttonWords.costRemove,
    amount: buttonWords.costAmount,
    choices: () => ctx.choices.tributeGoods,
    rows: () => draft.cost,
    bounds: COST_BOUNDS,
    fresh: FIRST_COST,
    most: MISSION_BUTTON_MAX_COST_GOODS,
  });
  const root = element('div', 'editor-recipe__fields');
  root.append(
    playerField.element,
    trigger.element,
    text.element,
    hint.element,
    iconField,
    pinned.element,
    formHeading(own.reward.title),
    reward.element,
    repeat.element,
    cooldown.element,
    cost.element,
  );

  return {
    players: false,
    element: root,
    show() {
      for (const control of [playerField, trigger, text, hint, pinned, reward, repeat, cooldown, cost])
        control.show();
      icons.show(draft.icon, true);
      // A button that gives once goes at its press, so it waits for no next one.
      setHidden(cooldown.element, !draft.repeat);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing: () => [
      ...(player() === null ? [said.parts.player] : []),
      ...trigger.missing(),
      ...(draft.text.trim() === '' ? [said.parts.text] : []),
      ...reward.missing(),
    ],
    write() {
      const seat = player();
      const when = trigger.trigger();
      const given = reward.reward(tribeOf(ctx, seat));
      if (seat === null || when === null || given === null)
        throw new Error('rules: the button recipe misses a field');
      const typedHint = draft.hint.trim();
      return buttonReward(
        ctx.model,
        ctx.scope.subMap,
        {
          player: seat,
          trigger: when,
          text: draft.text,
          ...(typedHint === '' ? {} : { hint: draft.hint }),
          icon: draft.icon,
          pinned: draft.pinned,
          reward: given,
          repeat: draft.repeat,
          cooldownSeconds: draft.repeat && draft.cooldown !== NO_WAIT ? draft.cooldown : null,
          cost: draft.cost.map(({ slug, amount }) => ({ good: slug, amount })),
        },
        { folder: own.names.button, opening: said.opening, pressed: said.pressed },
        ctx.reading.names.people,
      );
    },
    places: () => [...trigger.places(), ...reward.places()],
    reset() {
      draft = blank();
    },
  };
}
