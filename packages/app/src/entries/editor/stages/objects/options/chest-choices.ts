import type { EditorMessages } from '../../../../../i18n/editor/index.js';

/** The kinds of reward a chest hands out itself, in the order „Zawartość skrzyni” groups them. */
export const CHEST_REWARD_KINDS = ['goods', 'papers', 'settlers', 'animals', 'vehicles'] as const;
export type ChestRewardKind = (typeof CHEST_REWARD_KINDS)[number];

/** What one contents type hands out: its kind of reward and its words. */
export interface ChestRewardName {
  readonly kind: ChestRewardKind;
  readonly label: string;
}

/** One choice of „Zawartość skrzyni”: its words, its group (none for the empty chest) and the contents
 *  type a pick of it writes. */
export interface ChestChoice {
  readonly label: string;
  readonly group: string | null;
  readonly contents: number;
}

/**
 * The choices for a chest holding contents type `held`, out of `types`, the types the game's chest table
 * has a row for, ascending: each reward once under its words, grouped by its kind, and first one empty
 * chest for the types that hand out nothing, whose rule pays. A choice that stands for `held` writes
 * `held` itself, so a chest loaded from a map keeps its number, whichever of the alike types it holds,
 * a type the table lacks included; another writes its first type.
 */
export function chestChoices(
  words: EditorMessages['objects']['options'],
  types: readonly number[],
  held: number,
  reward: (contents: number) => ChestRewardName | null,
): ChestChoice[] {
  const groups = new Map<ChestRewardKind, Map<string, number>>(
    CHEST_REWARD_KINDS.map((kind) => [kind, new Map()]),
  );
  let empty: number | null = reward(held) === null ? held : null;
  for (const contents of types) {
    const named = reward(contents);
    if (named === null) {
      empty ??= contents;
      continue;
    }
    const alike = groups.get(named.kind);
    if (alike !== undefined && (!alike.has(named.label) || contents === held))
      alike.set(named.label, contents);
  }
  const groupWords: Readonly<Record<ChestRewardKind, string>> = {
    goods: words.chestGroupGoods,
    papers: words.chestGroupPapers,
    settlers: words.chestGroupSettlers,
    animals: words.chestGroupAnimals,
    vehicles: words.chestGroupVehicles,
  };
  return [
    ...(empty === null ? [] : [{ label: words.chestEmpty, group: null, contents: empty }]),
    ...CHEST_REWARD_KINDS.flatMap((kind) =>
      [...(groups.get(kind) ?? [])].map(([label, contents]) => ({
        label,
        group: groupWords[kind],
        contents,
      })),
    ),
  ];
}
