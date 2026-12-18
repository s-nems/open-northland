import type { ButtonIcon, PeopleIndex, Seat, SubMapId } from '@open-northland/data';
import type { MapContent } from '../../model/index.js';
import type { CostGood } from '../script/buttons.js';
import { type Reward, rewardLines } from './rewards.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type FolderChoice, type RecipeEdit, type RecipeText, writeRecipe } from './writer.js';

/**
 * What „Przycisk: kliknij i dostań” asks: the player who presses, when the button appears, its caption,
 * hover text and picture, whether it also stands on the shortcut row, the reward, whether each press
 * gives it again, and what a press costs. A button that gives once goes from the player at the press; one
 * that gives again stays, `cooldownSeconds` (null for none) apart. A button without a `cost` is free.
 */
export interface ButtonReward {
  readonly player: Seat;
  readonly trigger: Trigger;
  readonly text: RecipeText;
  readonly hint?: RecipeText;
  readonly icon: ButtonIcon;
  readonly pinned: boolean;
  readonly reward: Reward;
  readonly repeat: boolean;
  readonly cooldownSeconds: number | null;
  readonly cost?: readonly CostGood[];
}

/** The names the recipe writes in the author's language: its folder's, the rule that shows the button
 *  and the rule that rewards its press. */
interface ButtonNames {
  readonly folder: FolderChoice;
  readonly opening: string;
  readonly pressed: string;
}

/**
 * „Przycisk: kliknij i dostań”: a rule on at start shows a new button to the player once the trigger
 * holds and switches on a second rule, which rewards the player's press of it, at each press where it
 * repeats. Throws for a cooldown on a button that gives once, which it would never wait for, and for a
 * cost the format cannot hold.
 */
export function buttonReward(
  map: MapContent,
  subMap: SubMapId | null,
  values: ButtonReward,
  names: ButtonNames,
  people: PeopleIndex,
): RecipeEdit {
  const { player, repeat, cooldownSeconds } = values;
  if (!repeat && cooldownSeconds !== null)
    throw new RangeError('rules: a button that gives once waits for no next press');
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const [opening, pressed] = writer.ruleIds(2) ?? [];
    const button = writer.button({
      text: values.text,
      ...(values.hint === undefined ? {} : { hint: values.hint }),
      icon: values.icon,
      pinned: values.pinned,
      once: !repeat,
      cooldownSeconds,
      cost: values.cost ?? [],
    });
    const reward = rewardLines(writer, player, values.reward, people);
    if (conditions === null || opening === undefined || pressed === undefined) return [];
    if (button === null || reward === null) return [];
    return [
      {
        id: opening,
        label: names.opening,
        active: true,
        conditions,
        actions: [
          { kind: 'showButton', button, seat: player },
          { kind: 'switchOnRule', rule: pressed },
        ],
      },
      {
        id: pressed,
        label: names.pressed,
        active: false,
        conditions: [{ kind: 'buttonPressed', button, seat: player }],
        actions: reward,
        ...(repeat ? { repeat: true } : {}),
      },
    ];
  });
}
