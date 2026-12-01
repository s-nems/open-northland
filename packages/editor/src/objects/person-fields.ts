import { PLACED_SCALE_FULL_PCT } from '@open-northland/data';
import {
  PERSON_TRAITS,
  type PersonBodyField,
  type PersonTrait,
  type ScriptDocument,
  type UnitId,
  withMaskName,
} from '@open-northland/data/map-format';

type Person = Extract<ScriptDocument['units'][number], { readonly kind: 'person' }>;

/** Whether a person of trade `job` may take a hit point pool and a drawn size of his own. */
export type BodyTakes = (job: string) => boolean;

/** What several people hold in one field: the same value for every one of them, or values that differ
 *  between them. */
export type SharedField<Value> =
  | { readonly kind: 'same'; readonly value: Value }
  | { readonly kind: 'mixed' };

function shared<Value>(
  people: readonly Person[],
  read: (person: Person) => Value,
  none: Value,
): SharedField<Value> {
  const values = new Set(people.map(read));
  if (values.size > 1) return { kind: 'mixed' };
  const [value = none] = values;
  return { kind: 'same', value };
}

/** The hit points or the size every one of `people` has of his own; undefined for his people's. */
export function sharedBody(
  people: readonly Person[],
  field: PersonBodyField,
): SharedField<number | undefined> {
  return shared(people, (person) => person[field], undefined);
}

/** Whether every one of `people` has trait `trait`. */
export function sharedTrait(people: readonly Person[], trait: PersonTrait): SharedField<boolean> {
  return shared(people, (person) => person.behavior?.includes(trait) === true, false);
}

/** `script` with each person of `ids` made by `edit`; the very script where no person changes. An id of
 *  no person is passed over. Its cost is a pass over the units. */
function editPeople(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  edit: (person: Person) => Person,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'person' || !ids.has(unit.id)) return unit;
    const next = edit(unit);
    if (next !== unit) changed = true;
    return next;
  });
  return changed ? { ...script, units } : script;
}

/** `person` holding `value` in `field`, the field left out for undefined; the very person where that
 *  changes nothing. */
function withField(person: Person, field: PersonBodyField, value: number | undefined): Person {
  if (person[field] === value) return person;
  const { hitpoints, scalePct, ...rest } = person;
  const held = { hitpoints, scalePct, [field]: value };
  return {
    ...rest,
    ...(held.hitpoints === undefined ? {} : { hitpoints: held.hitpoints }),
    ...(held.scalePct === undefined ? {} : { scalePct: held.scalePct }),
  };
}

/**
 * `script` with every person of `ids` whose trade takes one holding `value` in `field`, his people's for
 * undefined; full size is his people's too. The others are left as they were.
 */
export function setBody(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  field: PersonBodyField,
  value: number | undefined,
  takes: BodyTakes,
): ScriptDocument {
  const stored = field === 'scalePct' && value === PLACED_SCALE_FULL_PCT ? undefined : value;
  return editPeople(script, ids, (person) =>
    stored !== undefined && person.job !== undefined && !takes(person.job)
      ? person
      : withField(person, field, stored),
  );
}

/** `script` with trait `trait` given to or taken from every person of `ids`, the behavior left out
 *  once it holds no trait. */
export function setTrait(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  trait: PersonTrait,
  on: boolean,
): ScriptDocument {
  return editPeople(script, ids, (person) => {
    const held = person.behavior ?? [];
    if (held.includes(trait) === on) return person;
    const traits = withMaskName(PERSON_TRAITS, held, trait, on);
    const { behavior: _, ...rest } = person;
    return traits.length === 0 ? rest : { ...rest, behavior: traits };
  });
}

/** `person` without the hit points and the size trade `job` may not take. */
export function bodyOfJob(person: Person, job: string, takes: BodyTakes): Person {
  if (takes(job)) return person;
  return withField(withField(person, 'hitpoints', undefined), 'scalePct', undefined);
}

/** `script` with person `id` held to gather `good` alone, or whatever his trade gathers with undefined;
 *  the very script where that changes nothing. */
export function setGathers(script: ScriptDocument, id: UnitId, good: string | undefined): ScriptDocument {
  return editPeople(script, new Set([id]), (person) => {
    if (person.gathers === good) return person;
    const { gathers: _, ...rest } = person;
    return good === undefined ? rest : { ...rest, gathers: good };
  });
}

/** A track of a person's starting experience: a `jobExperience` slug, or a fight track's number. */
export type ExperienceTrack = NonNullable<Person['experience']>[number]['track'];

/** `script` with person `id` starting with `amount` on `track`, the track's row left out for 0 and the
 *  list once it holds none; the very script where that changes nothing. A track the map names in
 *  several rows keeps one. */
export function setExperience(
  script: ScriptDocument,
  id: UnitId,
  track: ExperienceTrack,
  amount: number,
): ScriptDocument {
  return editPeople(script, new Set([id]), (person) => {
    const rows = person.experience ?? [];
    const held = rows.filter((row) => row.track === track);
    if (held.length <= 1 && (held[0]?.amount ?? 0) === amount) return person;
    const at = rows.findIndex((row) => row.track === track);
    const others = rows.filter((row) => row.track !== track);
    const next =
      amount === 0
        ? others
        : at === -1
          ? [...rows, { track, amount }]
          : [
              ...rows.slice(0, at).filter((row) => row.track !== track),
              { track, amount },
              ...rows.slice(at + 1).filter((row) => row.track !== track),
            ];
    const { experience: _, ...rest } = person;
    return next.length === 0 ? rest : { ...rest, experience: next };
  });
}
