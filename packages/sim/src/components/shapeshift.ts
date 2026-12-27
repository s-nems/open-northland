import { defineComponent, type Entity, type World } from '../ecs/world.js';
import type { NodeId } from '../nav/terrain/index.js';
import type { MilitaryMode } from '../systems/readviews/stances.js';
import type { Armor, Health, Stance } from './combat.js';
import type { EquipmentData } from './equipment.js';
import type { Female } from './family.js';
import type { Frost, FrostBlows } from './frost.js';
import type { ScriptedLook, ScriptedName, VisualScale } from './missions/mission.js';
import type { NoRegeneration } from './needs.js';
import { Owner } from './players/ownership.js';
import {
  type Age,
  type Hero,
  type Monster,
  type NameIdentity,
  type NeedDrain,
  Settler,
  type SettlerNeeds,
  type SettlerProgress,
} from './settler.js';

/** Marks a person changed by a script into an animal: the body stays the same entity, with an animal
 *  {@link Settler} and this marker, while the person lives on in {@link StashedPerson}. */
export const AnimalForm = defineComponent<{
  readonly animal: true;
  /** The stashed person's generated or scripted name, so a selected animal form reads as the person. */
  readonly name?: { readonly pool: string; readonly name: string } | undefined;
  readonly scriptedName?: { readonly stringId: number } | undefined;
}>('AnimalForm', 'settlers');

type SettlerState = NonNullable<(typeof Settler)['__value']>;
type NeedsState = NonNullable<(typeof SettlerNeeds)['__value']>;
type ProgressState = NonNullable<(typeof SettlerProgress)['__value']>;
type AgeState = NonNullable<(typeof Age)['__value']>;
type FemaleState = NonNullable<(typeof Female)['__value']>;
type HeroState = NonNullable<(typeof Hero)['__value']>;
type MonsterState = NonNullable<(typeof Monster)['__value']>;
type NameState = NonNullable<(typeof NameIdentity)['__value']>;
type ScriptedNameState = NonNullable<(typeof ScriptedName)['__value']>;
type ScriptedLookState = NonNullable<(typeof ScriptedLook)['__value']>;
type VisualScaleState = NonNullable<(typeof VisualScale)['__value']>;
type HealthState = NonNullable<(typeof Health)['__value']>;
type ArmorState = NonNullable<(typeof Armor)['__value']>;
type StanceState = NonNullable<(typeof Stance)['__value']>;
type NoRegenerationState = NonNullable<(typeof NoRegeneration)['__value']>;
type FrostState = NonNullable<(typeof Frost)['__value']>;
type FrostBlowsState = NonNullable<(typeof FrostBlows)['__value']>;

/** Everything a person carries that an animal body cannot hold. `simOnly`: the app never reads the
 *  stash; it only needs the visible {@link AnimalForm} marker. */
export const StashedPerson = defineComponent<{
  readonly settler: SettlerState;
  readonly needs: NeedsState;
  /** The original needs drain, kept apart from the frozen bars the stash holds while the form lasts. */
  readonly needsDrain?: NeedDrain | undefined;
  readonly needsDrainPct?: number | undefined;
  readonly progress: ProgressState;
  readonly health: HealthState;
  readonly stance: { readonly mode: MilitaryMode; readonly anchorCell: NodeId | null };
  readonly age?: AgeState | undefined;
  readonly female?: FemaleState | undefined;
  readonly hero?: HeroState | undefined;
  readonly monster?: MonsterState | undefined;
  readonly name?: NameState | undefined;
  readonly scriptedName?: ScriptedNameState | undefined;
  readonly scriptedLook?: ScriptedLookState | undefined;
  readonly visualScale?: VisualScaleState | undefined;
  readonly equipment?: EquipmentData | undefined;
  readonly armor?: ArmorState | undefined;
  readonly noRegeneration?: NoRegenerationState | undefined;
  readonly frost?: FrostState | undefined;
  readonly frostBlows?: FrostBlowsState | undefined;
}>('StashedPerson', 'settlers', { simOnly: true });

export type StashedPersonState = NonNullable<(typeof StashedPerson)['__value']>;

/** Whether `e` is a person scripted into an animal body. */
export function isAnimalForm(world: World, e: Entity): boolean {
  return world.has(e, AnimalForm);
}

/** Whether `e` is an animal body a player controls: a scripted animal form of an owned person. */
export function isControlledAnimal(world: World, e: Entity): boolean {
  return world.has(e, AnimalForm) && world.has(e, Settler) && world.has(e, Owner);
}

export type { StanceState };
