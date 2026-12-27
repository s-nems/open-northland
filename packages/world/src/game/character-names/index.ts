import { localizedName } from '@open-northland/content/gui/localized-names';
import type { ContentSet } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { heroOfComponents, isNameLocked, num, type SnapshotEntity } from '../snapshot/index.js';
import { type NamedSettler, petNames } from './pet-names.js';

export interface NameContext {
  readonly jobs: readonly ContentSet['jobs'][number][];
  readonly mapText?: ((id: number) => string | undefined) | undefined;
}

function nonblank(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** The job a hero is played as, whose row names him: the job whose person lane plays his hero. */
function heroJobOf(ctx: NameContext, ent: SnapshotEntity): ContentSet['jobs'][number] | undefined {
  const hero = heroOfComponents(ent.components);
  return hero === undefined ? undefined : ctx.jobs.find((j) => j.plays?.hero === hero);
}

type FormNameFields = {
  readonly name?: { readonly pool?: unknown; readonly name?: unknown } | undefined;
  readonly scriptedName?: { readonly stringId?: unknown } | undefined;
};

function animalFormFields(ent: SnapshotEntity): FormNameFields | undefined {
  return ent.components.AnimalForm as FormNameFields | undefined;
}

/** The settler as its player's names know it: the entity and the generated name it carries. A settler
 *  of a tribe without a name pool has an empty one. A person in animal form keeps its name on the
 *  visible form marker, since the sim stashes the person's identity away. */
export function namedSettlerOf(ent: SnapshotEntity): NamedSettler {
  const identity = (ent.components.NameIdentity ?? animalFormFields(ent)?.name) as
    | { pool?: unknown; name?: unknown }
    | undefined;
  return {
    entity: ent.id,
    pool: typeof identity?.pool === 'string' ? identity.pool : '',
    raw: typeof identity?.name === 'string' ? identity.name : '',
  };
}

/** Whether the player may give `ent` a name of their own: a person, not an animal they keep, and not a
 *  hero, who keeps its job's name, a scripted character, who keeps the map's, or one a script locked.
 *  Whose settler it is, the order gate decides. */
export function isRenamable(ent: SnapshotEntity): boolean {
  return (
    ent.components.Person !== undefined &&
    ent.components.ScriptedName === undefined &&
    !isNameLocked(ent) &&
    heroOfComponents(ent.components) === undefined
  );
}

/** The name the player gave `ent`, or an empty string when they gave none. */
export function givenNameOf(ent: SnapshotEntity): string {
  return petNames().get(namedSettlerOf(ent)) ?? '';
}

/** One identity on every surface, including departed snapshots used by death notices. */
export function settlerName(ctx: NameContext, ent: SnapshotEntity): string {
  const scripted = (ent.components.ScriptedName ?? animalFormFields(ent)?.scriptedName) as
    | { stringId?: unknown }
    | undefined;
  const stringId = num(scripted?.stringId);
  // A scripted name is the map author's, which a name the player gave does not outrank.
  const mapName = stringId === undefined ? undefined : nonblank(ctx.mapText?.(stringId));
  if (mapName !== undefined) return mapName;
  return personalName(namedSettlerOf(ent), heroJobOf(ctx, ent)?.id);
}

/** What a person is called before and after the player names him: the hero's own name, the locale's
 *  translation of the raw name, or that raw name, the player's own name leading it. */
function personalName(settler: NamedSettler, heroJobId: string | undefined): string {
  const raw = nonblank(settler.raw);
  const heroes: Readonly<Record<string, string | undefined>> = messages().heroNames;
  const hero = heroJobId === undefined ? undefined : heroes[heroJobId];
  const known = hero ?? (raw === undefined ? undefined : localizedName(settler.pool, raw)) ?? raw;
  const given = petNames().get(settler);
  // The player's own name leads and the generated one rides beside it, so players who talk about a
  // settler still share a name for it.
  if (given !== undefined) return known === undefined ? given : `${given} (${known})`;
  return known ?? `${messages().userMessages.unnamed.person} #${settler.entity}`;
}

/** The fields of a dead person's record that name him. */
export interface RecordedPerson {
  readonly settler: number;
  readonly name?: { readonly pool: string; readonly name: string } | undefined;
  readonly jobType: number | null;
}

/** A dead person's name off his death record, as {@link settlerName} named him alive. A record keeps no
 *  scripted name, so a map character reads under his generated one; a hero is told by his job. */
export function recordedName(ctx: NameContext, person: RecordedPerson): string {
  const hero = ctx.jobs.find((job) => job.typeId === person.jobType && job.plays?.hero !== undefined);
  return personalName(
    { entity: person.settler, pool: person.name?.pool ?? '', raw: person.name?.name ?? '' },
    hero?.id,
  );
}
