import {
  CIVILIAN_PROFESSION,
  HERO_PROFESSION,
  type PeopleIndex,
  type PeopleTable,
  type PersonIdentity,
  type PersonSex,
  type PersonStage,
  SOLDIER_PROFESSION,
} from '@open-northland/data';

/** A civilian's stage of life and sex as a map writes them: both absent for a grown man. */
export interface CivilianForm {
  readonly stage?: PersonStage | undefined;
  readonly sex?: PersonSex | undefined;
}

/** Who a person of one people may be, as the content offers it. */
export interface IdentityOffers {
  /** The professions, in the order of the content's people. */
  readonly professions: readonly string[];
  /** The weapon goods the people binds a soldier class it offers to, in the content's order. */
  readonly weapons: readonly string[];
  /** Whether it offers the soldier without a weapon. */
  readonly unarmed: boolean;
  /** The heroes a person of it may be. */
  readonly heroes: readonly string[];
  /** The stages of life and sexes of its civilians. */
  readonly civilians: readonly CivilianForm[];
}

/** What a pick of one of a person's identity controls names. */
export type IdentityPick =
  | { readonly profession: string }
  | { readonly weapon: string | undefined }
  | { readonly hero: string }
  | { readonly stage: PersonStage | undefined }
  | { readonly sex: PersonSex | undefined };

/**
 * What people `tribe` offers a person: the identity of each job its content row offers, a soldier's
 * class by the weapon the people binds it to; and the heroes `drawn` names where given, those its art
 * draws with the hero's own figure, else every hero its row offers. A tribe the content has no row for
 * offers nothing.
 */
export function identityOffers(
  table: Pick<PeopleTable, 'peoples'>,
  people: PeopleIndex,
  tribe: string,
  drawn?: readonly string[],
): IdentityOffers {
  const offered = table.peoples.find((row) => row.tribe === tribe)?.offers ?? [];
  const identities = offered.flatMap((job) => people.identityOf(job, tribe) ?? []);
  const soldiers = identities.filter((identity) => identity.profession === SOLDIER_PROFESSION);
  const named = new Set(
    drawn ?? identities.flatMap((identity) => (identity.hero === undefined ? [] : [identity.hero])),
  );
  const professions = new Set(identities.map((identity) => identity.profession));
  if (named.size > 0) professions.add(HERO_PROFESSION);
  return {
    professions: people.professions.filter((profession) => professions.has(profession)),
    weapons: soldiers.flatMap((identity) => (identity.weapon === undefined ? [] : [identity.weapon])),
    unarmed: soldiers.some((identity) => identity.weapon === undefined),
    heroes: people.heroes.filter((hero) => named.has(hero)),
    civilians: identities
      .filter((identity) => identity.profession === CIVILIAN_PROFESSION)
      .map(({ stage, sex }) => ({ stage, sex })),
  };
}

const sameForm = (a: CivilianForm, b: CivilianForm): boolean => a.stage === b.stage && a.sex === b.sex;

/** The civilian form `offers` has nearest `wanted`: itself, else the first that keeps its `kept` part,
 *  else the first. */
function offeredForm(wanted: CivilianForm, offers: IdentityOffers, kept: keyof CivilianForm): CivilianForm {
  const { civilians } = offers;
  return (
    civilians.find((form) => sameForm(form, wanted)) ??
    civilians.find((form) => form[kept] === wanted[kept]) ??
    civilians[0] ??
    wanted
  );
}

/** `identity` as a map writes it: only the fields it holds. */
export function writtenIdentity(identity: PersonIdentity): PersonIdentity {
  const { profession, hero, stage, sex, weapon } = identity;
  return {
    profession,
    ...(hero === undefined ? {} : { hero }),
    ...(stage === undefined ? {} : { stage }),
    ...(sex === undefined ? {} : { sex }),
    ...(weapon === undefined ? {} : { weapon }),
  };
}

/**
 * `held` after `pick`, among what `offers` offers: another profession clears what it does not hold and
 * starts at the first of its own (an unarmed soldier where the people offers one, else its first weapon;
 * its first hero; a grown man where offered), a weapon or a hero makes him a soldier or that hero, and a
 * stage or a sex keeps the other where the people offers both, a civilian's alone.
 */
export function pickedIdentity(
  held: PersonIdentity,
  pick: IdentityPick,
  offers: IdentityOffers,
): PersonIdentity {
  if ('profession' in pick) {
    const { profession } = pick;
    if (profession === held.profession) return writtenIdentity(held);
    if (profession === SOLDIER_PROFESSION) {
      const weapon = offers.unarmed ? undefined : offers.weapons[0];
      return writtenIdentity({ profession, weapon });
    }
    if (profession === HERO_PROFESSION) return writtenIdentity({ profession, hero: offers.heroes[0] });
    if (profession === CIVILIAN_PROFESSION)
      return writtenIdentity({ profession, ...offeredForm({}, offers, 'stage') });
    return { profession };
  }
  if ('weapon' in pick) return writtenIdentity({ profession: SOLDIER_PROFESSION, weapon: pick.weapon });
  if ('hero' in pick) return { profession: HERO_PROFESSION, hero: pick.hero };
  const was: CivilianForm = held.profession === CIVILIAN_PROFESSION ? held : {};
  const form =
    'stage' in pick
      ? offeredForm({ stage: pick.stage, sex: was.sex }, offers, 'stage')
      : offeredForm({ stage: was.stage, sex: pick.sex }, offers, 'sex');
  return writtenIdentity({ profession: CIVILIAN_PROFESSION, ...form });
}
