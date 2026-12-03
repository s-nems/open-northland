import { type BuildingHouse, houseText } from '@open-northland/editor/objects';
import type { SeatControl } from '@open-northland/editor/players';
import { type Group, idNumber, type Monster as MonsterUnit, type Person } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage, messages } from '../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import type { BuildingSetChoice, Monster, NamedKind, PlayerChoices } from './choices.js';

/** A content name as the game names it, or one the content lacks as „<slug> (nie ma w grze)”. */
export function contentName(
  words: EditorMessages,
  choices: PlayerChoices,
  kind: NamedKind,
  slug: string,
): string {
  return choices.name(kind, slug) ?? formatMessage(words.rules.addons.form.missingName, { name: slug });
}

/** A monster by its people's name, a form that is not the people's own with the trade it is played as. */
export function monsterName(words: Pick<EditorMessages, 'objects'>, monster: Monster): string {
  return monster.form === undefined
    ? monster.name
    : formatMessage(words.objects.properties.monsterForm, { people: monster.name, form: monster.form });
}

/** A person by trade as the game names it, a monster by the monster's name; a man of no people by that
 *  name, and one the content has no job for by his profession. */
export function personName(
  words: EditorMessages,
  choices: PlayerChoices,
  person: Person | MonsterUnit,
): string {
  if (person.kind === 'monster') {
    const monster = choices.monsters.find(({ species }) => species === person.species);
    return monster === undefined
      ? formatMessage(words.rules.addons.form.missingName, { name: person.species })
      : monsterName(words, monster);
  }
  if (person.noPeople === true) return words.objects.properties.noPeople;
  return contentName(words, choices, 'job', choices.jobOf(person) ?? person.profession);
}

/** A placed building as the game names its type, or as the map spells its house where the content
 *  lacks it. */
export function buildingName(
  ctx: { readonly words: EditorMessages; readonly choices: PlayerChoices },
  building: BuildingHouse,
): string {
  const type = ctx.choices.houseType(building);
  return type === undefined
    ? houseText(building)
    : contentName(ctx.words, ctx.choices, 'houseType', type.building);
}

/**
 * Each building set's name by its id: a set of a people by the people's name, a later set of the same
 * people by that name with the set's id, which the pack gives no name of its own; a set every nation
 * shares by the editor's word for it, else by its id.
 */
export function buildingSetNames(
  sets: readonly BuildingSetChoice[],
  tribeName: (tribe: string) => string,
  words: EditorMessages['objects']['buildingSets'],
): ReadonlyMap<string, string> {
  const named = new Set<string>();
  const shared: Readonly<Record<string, string | undefined>> = words.names;
  return new Map(
    sets.map(({ id, nation }) => {
      if (nation === undefined) return [id, (Object.hasOwn(shared, id) ? shared[id] : undefined) ?? id];
      const first = !named.has(nation);
      named.add(nation);
      const people = tribeName(nation);
      return [id, first ? people : formatMessage(words.another, { nation: people, set: id })];
    }),
  );
}

/** Stage `stage` of a look of `stages`, counted from one: a wonder's as its ruin, its building or the
 *  finished wonder, any other look's by its number. */
export function stageLabel(words: EditorMessages, wonder: boolean, stages: number, stage: number): string {
  const { looks, properties } = words.objects;
  if (!wonder) return formatMessage(looks.stageLine, { stage: stage + 1 });
  const named = properties.wonderStages;
  const shown = stage === 0 ? named.first : stage === stages - 1 ? named.finished : named.building;
  return formatMessage(named.line, { level: stage + 1, stage: shown });
}

/** Group `group` as a sentence names it: its name in quotes, or „nr 12” when it has none. */
export function groupTitle(words: EditorMessages, group: Pick<Group, 'id' | 'label'>): string {
  return group.label === undefined
    ? formatMessage(words.players.start.groupNumber, { number: idNumber(group.id) })
    : formatMessage(words.rules.vocabulary.values.quoted, { text: shownMapText(group.label) });
}

/** The words of each control, the lobby's for those the lobby shows. */
export function controlName(ctx: { readonly words: EditorMessages }, control: SeatControl): string {
  const lobby = messages().mainMenu.lobby;
  const own = ctx.words.players.controls;
  switch (control) {
    case 'human':
      return lobby.human;
    case 'computer':
      return lobby.vacantComputer;
    case 'mapAi':
      return lobby.vacantMapAi;
    case 'room':
      return own.room;
    case 'closed':
      return own.closed;
    case 'idle':
      return lobby.vacantIdle;
  }
}
