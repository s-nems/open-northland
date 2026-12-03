import { type BuildingHouse, houseText } from '@open-northland/editor/objects';
import type { SeatControl } from '@open-northland/editor/players';
import { type Group, idNumber, type Person } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage, messages } from '../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import type { NamedKind, PlayerChoices } from './choices.js';

/** A content name as the game names it, or one the content lacks as „<slug> (nie ma w grze)”. */
export function contentName(
  words: EditorMessages,
  choices: PlayerChoices,
  kind: NamedKind,
  slug: string,
): string {
  return choices.name(kind, slug) ?? formatMessage(words.rules.addons.form.missingName, { name: slug });
}

/** A person by trade as the game names it, a monster by the monster's name; a man of no people by that
 *  name. */
export function personName(words: EditorMessages, choices: PlayerChoices, person: Person): string {
  if (person.noPeople === true) return words.objects.properties.noPeople;
  const monster = choices.monsters.find(({ tribe, job }) => tribe === person.tribe && job === person.job);
  return monster?.name ?? contentName(words, choices, 'job', person.job);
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
