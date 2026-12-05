import type { ContentSet, SpeciesType } from '@open-northland/data';
import { Monster } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';

/** The species row `e` is a monster of, or undefined for anyone but a monster. */
export function speciesOf(world: World, content: ContentSet, e: Entity): SpeciesType | undefined {
  const species = world.tryGet(e, Monster)?.species;
  return species === undefined ? undefined : contentIndex(content).species.get(species);
}

/** Whether `e` is a monster with a hide: blows on it land on a weapon's monster column. */
export function hasMonsterHide(world: World, content: ContentSet, e: Entity): boolean {
  return speciesOf(world, content, e)?.hide === true;
}

/** Whether `tribeType` is a monster tribe, whose people are monsters of its species. */
export function isMonsterTribe(content: ContentSet, tribeType: number): boolean {
  return contentIndex(content).tribes.get(tribeType)?.kind === 'monster';
}
