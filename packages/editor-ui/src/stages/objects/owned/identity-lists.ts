import {
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  HERO_PROFESSION,
  PERSON_STAGES,
  type PersonIdentity,
  type PersonSex,
  type PersonStage,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import {
  type IdentityOffers,
  type IdentityPick,
  type PeopleChange,
  pickedIdentity,
} from '@open-northland/editor/objects';
import { setTip } from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { contentName } from '../../../units/names.js';
import { inspectorRow } from '../inspector/parts.js';

/** The keys of the lists, which the keyboard finds again once they are drawn anew. */
const IDENTITY_KEYS = {
  job: 'unit.job',
  weapon: 'unit.weapon',
  hero: 'unit.hero',
  stage: 'unit.stage',
  sex: 'unit.sex',
  gathers: 'unit.gathers',
} as const;
/** The dropdown entry that frees a gatherer to take whatever his trade gathers; no good's slug is empty. */
const ANY_GOOD = '';
/** The entries of an unarmed soldier, a grown civilian and a man, which no content name is. */
const UNARMED = '';
const GROWN = 'adult';
const MALE = 'male';
/** The stages and sexes in the order their lists offer them, eldest first and a man before a woman. */
const STAGE_WORDS: readonly (PersonStage | typeof GROWN)[] = [GROWN, ...[...PERSON_STAGES].reverse()];
const SEX_WORDS: readonly (PersonSex | typeof MALE)[] = [MALE, FEMALE_SEX];
const FORMAT_PROFESSIONS: readonly string[] = [CIVILIAN_PROFESSION, SOLDIER_PROFESSION, HERO_PROFESSION];
/** Whether `profession` is one of the format's own words, a trade's slug otherwise. */
const isFormatProfession = (
  profession: string,
): profession is typeof CIVILIAN_PROFESSION | typeof SOLDIER_PROFESSION | typeof HERO_PROFESSION =>
  FORMAT_PROFESSIONS.includes(profession);
/** The stage an entry names, a grown one for an entry that names none. */
const stageWord = (id: string): PersonStage | typeof GROWN =>
  STAGE_WORDS.find((stage) => stage === id) ?? GROWN;
const grownOr = (stage: PersonStage | typeof GROWN): PersonStage | undefined =>
  stage === GROWN ? undefined : stage;

export interface IdentityListsDeps {
  readonly words: EditorMessages;
  readonly choices: PlayerChoices;
  readonly goodIcons: GoodIconPainter;
}

/** Who a person's lists show and what their picks do: a placed person, or the tile „Postaw” places. */
export interface IdentityHolder {
  readonly held: PersonIdentity;
  /** What his people offers him. */
  readonly offers: IdentityOffers;
  /** Put identity `next` in place, as list `key` picked it. */
  pick(next: PersonIdentity, key: string): void;
  /** What the last pick of list `key` said, as a note under it. */
  said(key: string): HTMLElement;
}

/** The lists a host shows of those that apply to the person. */
export interface ShownLists {
  /** „Zawód” with the professions this takes of those his people offers, „Bohater” beside a hero's; none
   *  without it. */
  readonly job?: (profession: string) => boolean;
  /** „Wiek” and „Płeć” of a civilian. */
  readonly stage?: boolean;
  readonly sex?: boolean;
}

/** What names a person's lists' entries. */
type NameDeps = Pick<IdentityListsDeps, 'words' | 'choices'>;

/** The name of `profession` as „Zawód” lists it. */
export function professionName(deps: NameDeps, profession: string): string {
  return isFormatProfession(profession)
    ? deps.words.objects.properties.professions[profession]
    : contentName(deps.words, deps.choices, 'job', profession);
}

/** The name of `weapon` as „Broń” lists it, an unarmed soldier's with undefined. */
export function weaponName(deps: NameDeps, weapon: string | undefined): string {
  return weapon === undefined
    ? deps.words.objects.properties.unarmed
    : contentName(deps.words, deps.choices, 'good', weapon);
}

/**
 * „Zawód” and, where they apply, „Bohater” of a hero, „Wiek” and „Płeć” of a civilian, of those `shown`
 * asks for; a soldier's „Broń” is {@link weaponList}. A pick goes through the rule of
 * {@link pickedIdentity}, which clears what no longer applies.
 */
export function identityLists(
  deps: IdentityListsDeps,
  holder: IdentityHolder,
  shown: ShownLists,
): HTMLElement[] {
  const own = deps.words.objects.properties;
  const { held, offers } = holder;
  const { choices } = deps;
  const heroName = (hero: string): string => {
    const job = choices.played.jobOf({ profession: HERO_PROFESSION, hero });
    return job === undefined ? hero : contentName(deps.words, choices, 'job', job);
  };
  const lists: IdentityList[] = [];
  const { job } = shown;
  if (job !== undefined) {
    lists.push({
      key: IDENTITY_KEYS.job,
      label: own.job,
      tip: own.professionTip,
      entries: listed(offers.professions.filter(job), held.profession, (id) => professionName(deps, id)),
      active: held.profession,
      pick: (profession) => ({ profession }),
    });
    if (held.profession === HERO_PROFESSION && held.hero !== undefined) {
      lists.push({
        key: IDENTITY_KEYS.hero,
        label: own.hero,
        tip: own.heroTip,
        entries: listed(offers.heroes, held.hero, heroName),
        active: held.hero,
        pick: (hero) => ({ hero }),
      });
    }
  }
  if (held.profession === CIVILIAN_PROFESSION && shown.stage === true) {
    const stage = held.stage ?? GROWN;
    const stages = STAGE_WORDS.filter((each) =>
      offers.civilians.some((form) => (form.stage ?? GROWN) === each),
    );
    lists.push({
      key: IDENTITY_KEYS.stage,
      label: own.stage,
      tip: own.stageTip,
      entries: listed(stages, stage, (id) => own.stages[stageWord(id)]),
      active: stage,
      pick: (id) => ({ stage: grownOr(stageWord(id)) }),
    });
  }
  if (held.profession === CIVILIAN_PROFESSION && shown.sex === true) {
    const sex = held.sex ?? MALE;
    const sexes = SEX_WORDS.filter((each) =>
      offers.civilians.some((form) => form.stage === held.stage && (form.sex ?? MALE) === each),
    );
    // A child and a baby are a boy or a girl, a grown civilian a man or a woman.
    const young = (held.stage ?? GROWN) !== GROWN;
    const words = young ? own.childSexes : own.sexes;
    lists.push({
      key: IDENTITY_KEYS.sex,
      label: own.sex,
      tip: young ? own.childSexTip : own.sexTip,
      entries: listed(sexes, sex, (id) => words[id === FEMALE_SEX ? FEMALE_SEX : MALE]),
      active: sex,
      pick: (id) => ({ sex: id === FEMALE_SEX ? FEMALE_SEX : undefined }),
    });
  }
  return lists.map((list) => identityPicker(holder, list));
}

/** „Broń” of a soldier, the weapon the map gives him, which sets his class; the people's weapons are
 *  listed. Null for anyone else. */
export function weaponList(deps: IdentityListsDeps, holder: IdentityHolder): HTMLElement | null {
  const { held, offers } = holder;
  if (held.profession !== SOLDIER_PROFESSION) return null;
  const own = deps.words.objects.properties;
  const weapons = offers.unarmed ? [UNARMED, ...offers.weapons] : offers.weapons;
  const weapon = held.weapon ?? UNARMED;
  return identityPicker(holder, {
    key: IDENTITY_KEYS.weapon,
    label: own.weapon,
    tip: own.weaponTip,
    entries: listed(weapons, weapon, (id) => weaponName(deps, id === UNARMED ? undefined : id)),
    active: weapon,
    pick: (id) => ({ weapon: id === UNARMED ? undefined : id }),
  });
}

/** „Zbiera”: the one good a gatherer of trade `job` is held to, `held`, or whatever his trade gathers;
 *  `pick` takes the author's choice. Shown for a trade the game holds to a good, and for a person whose
 *  map names a good anyway, which says the game follows it only at a workplace that makes it. */
export function gathersList(
  deps: IdentityListsDeps,
  job: string | undefined,
  held: string | undefined,
  pick: (good: string | undefined) => void,
): HTMLElement[] {
  const own = deps.words.objects.properties;
  const goods = job === undefined ? [] : deps.choices.gatherGoods(job);
  const ignored = held !== undefined && !goods.some((good) => good.slug === held);
  if (goods.length === 0 && held === undefined) return [];
  const control = dropdownControl<string>({
    label: own.gathers,
    className: 'on-res-select',
    entries: [
      { id: ANY_GOOD, label: own.gathersAny },
      ...goods.map(({ slug, name }) => ({ id: slug, label: name, goodId: slug })),
      ...(ignored
        ? [{ id: held, label: contentName(deps.words, deps.choices, 'good', held), goodId: held }]
        : []),
    ],
    active: held ?? ANY_GOOD,
    icons: deps.goodIcons,
    onPick: (good) => pick(good === ANY_GOOD ? undefined : good),
  });
  control.button.setAttribute(KEY_ATTRIBUTE, IDENTITY_KEYS.gathers);
  setTip(control.button, own.gathersTip);
  return [inspectorRow(own.gathers, [control.root, ...(ignored ? [noteLine(own.gathersIgnored)] : [])])];
}

/** What a change of a person's identity took away, in sentences; empty where it took nothing. */
export function droppedBy(
  words: EditorMessages,
  change: Pick<PeopleChange, 'equipment' | 'body' | 'links' | 'family' | 'crew'>,
): string {
  const said = words.objects.properties.identity;
  return joinSentences(words.shell, [
    change.equipment ? said.droppedEquipment : '',
    change.body ? said.droppedBody : '',
    change.links.length > 0 ? said.droppedLinks : '',
    change.family > 0 ? said.droppedFamily : '',
    change.crew ? said.droppedCrewPlace : '',
  ]);
}

/** What one list of a person shows and what its pick names. */
interface IdentityList {
  readonly key: string;
  readonly label: string;
  readonly tip: string;
  readonly entries: readonly { readonly id: string; readonly label: string }[];
  readonly active: string;
  readonly pick: (id: string) => IdentityPick;
}

/** `ids` by name, and `heldId` beside them where the people does not offer it. */
function listed(ids: readonly string[], heldId: string, name: (id: string) => string) {
  return [
    ...ids.map((id) => ({ id, label: name(id) })),
    ...(ids.includes(heldId) ? [] : [{ id: heldId, label: name(heldId) }]),
  ];
}

/** The dropdown of one list, whose pick hands the holder the identity it makes. */
function identityPicker(holder: IdentityHolder, list: IdentityList): HTMLElement {
  const control = dropdownControl<string>({
    label: list.label,
    className: 'on-res-select',
    entries: list.entries,
    active: list.active,
    onPick(id) {
      if (id !== list.active)
        holder.pick(pickedIdentity(holder.held, list.pick(id), holder.offers), list.key);
    },
  });
  control.button.setAttribute(KEY_ATTRIBUTE, list.key);
  setTip(control.button, list.tip);
  return inspectorRow(list.label, [control.root, holder.said(list.key)]);
}
