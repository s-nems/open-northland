import { formatMessage, type Messages } from '@open-northland/i18n';
import { seatNumber } from '@open-northland/world/game/match/seat-names';
import type { DebugAction } from './actions-catalog.js';
import type { AnimalEntry, CreaturePreset, HeroPreset } from './spawn-catalog.js';

export interface AdminLabels {
  /** The live localized name, else the catalog id. */
  readonly good: (entry: { readonly good: number; readonly id: string }) => string;
  readonly creature: (preset: CreaturePreset) => string;
  readonly hero: (preset: HeroPreset) => string;
  /** The localized species name, falling back to the content tribe slug. */
  readonly animal: (entry: AnimalEntry) => string;
  readonly action: (action: DebugAction) => string;
  /** The seat's slot number and the name of the colour it wears. */
  readonly player: (player: number) => string;
}

export function createAdminLabels(
  messages: Messages,
  goodLabel: ((typeId: number) => string | undefined) | undefined,
  seatColourOf: (player: number) => number = (player) => player,
): AdminLabels {
  const copy = messages.admin;
  const goodNames = messages.goods;

  const goodLabelOf = (good: number, fallback: string): string => goodLabel?.(good) ?? fallback;
  const localizedGood = (entry: { readonly good: number; readonly id: string }): string =>
    goodLabelOf(entry.good, goodNames[entry.id as keyof Messages['goods']] ?? entry.id);
  const actionLabel = (action: DebugAction): string => copy.actions[action.id];
  const creatureLabel = (preset: CreaturePreset): string =>
    copy.creaturesCatalog[preset.id as keyof typeof copy.creaturesCatalog] ?? preset.id;
  const heroLabel = (preset: HeroPreset): string =>
    preset.id === 'ykol' ? copy.heroYkol : messages.heroNames[preset.id];
  const animalLabel = (entry: AnimalEntry): string =>
    copy.wildlifeCatalog[entry.tribe as keyof typeof copy.wildlifeCatalog] ?? entry.id.replace(/_/g, ' ');
  const playerName = (player: number): string => {
    const colour = seatColourOf(player);
    return formatMessage(copy.ownerName, {
      player: seatNumber(player),
      name: messages.animation.playerColors[colour] ?? String(colour),
    });
  };

  return {
    good: localizedGood,
    creature: creatureLabel,
    hero: heroLabel,
    animal: animalLabel,
    action: actionLabel,
    player: playerName,
  };
}
