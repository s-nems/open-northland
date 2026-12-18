import { jsonFingerprint, type Seat } from '@open-northland/data';
import type { EditorDocument } from '@open-northland/editor/model';
import { playsAsMultiplayer, stanceOf } from '@open-northland/editor/players';
import {
  declaresVerdict,
  type EndingReading,
  type EndingSetting,
  endingSeats,
  endsByLastStanding,
  readEnding,
} from '@open-northland/editor/rules';
import type { MetaDocument, ScriptDocument } from '@open-northland/map-format';
import { ETAG_LENGTH } from '../script/index.js';

/** What the ending is read from: the editor's document, which holds the choice, and the main script. */
export interface EndingDocuments {
  readonly editor: EditorDocument;
  readonly script: ScriptDocument;
  readonly meta: Pick<MetaDocument, 'listing'>;
}

const SECONDS_PER_MINUTE = 60;

export const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** `60:00`: seconds as minutes and seconds. */
function clock(seconds: number): string {
  const rest = seconds % SECONDS_PER_MINUTE;
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}:${String(rest).padStart(2, '0')}`;
}

/** The rules of `script` that are played and declare a seat won, and lost. */
export function verdictRules(script: ScriptDocument): { readonly won: number; readonly lost: number } {
  const played = script.folders.flatMap((folder) => folder.rules).filter((rule) => rule.skip !== true);
  return {
    won: played.filter((rule) => declaresVerdict(rule, 'won')).length,
    lost: played.filter((rule) => declaresVerdict(rule, 'lost')).length,
  };
}

/** Who wins by the setting's count on each kind of map: a scenario's lowest human seat, any seat of a
 *  skirmish. */
function winner(documents: EndingDocuments): string {
  if (documents.editor.kind === 'skirmish') return 'A seat';
  const seats = endingSeats(documents.script);
  return seats === null ? 'The human seat' : `Player ${seats.human}`;
}

/** `seats 4, 9`, `seat 4`. */
const seatsText = (seats: readonly Seat[]): string =>
  `${seats.length === 1 ? 'seat' : 'seats'} ${seats.join(', ')}`;

/** Why the eliminate ending leaves out each seat it does not wait for, and why a rival that is no
 *  enemy counts, as the editor's ending picks its rivals: every seat in use that can die and is not
 *  friends with the winner both ways. */
function eliminateReasons(script: ScriptDocument, human: Seat, rivals: readonly Seat[]): string {
  const others = script.seats.filter((entry) => entry.seat !== human);
  const closed = others.filter((entry) => entry.control === 'none').map((entry) => entry.seat);
  const undying = others
    .filter((entry) => entry.control !== 'none' && entry.neverDies === true)
    .map((entry) => entry.seat);
  const named = new Set([...rivals, ...closed, ...undying]);
  const allied = others.map((entry) => entry.seat).filter((seat) => !named.has(seat));
  const reasons = [
    ...(closed.length === 0 ? [] : [`${seatsText(closed)} out of the match (closed)`]),
    ...(undying.length === 0
      ? []
      : [
          undying.length === 1
            ? `${seatsText(undying)} never dies (neverDies), so the game never counts it defeated`
            : `${seatsText(undying)} never die (neverDies), so the game never counts them defeated`,
        ]),
    ...(allied.length === 0
      ? []
      : [`${seatsText(allied)} friends with player ${human} both ways at the start`]),
  ];
  const peaceful = rivals.filter(
    (seat) => stanceOf(script, human, seat) !== 'enemy' || stanceOf(script, seat, human) !== 'enemy',
  );
  const left = reasons.length === 0 ? '' : ` Not waited for: ${reasons.join('; ')}.`;
  const neutral =
    peaceful.length === 0
      ? ''
      : ` ${peaceful.length === 1 ? 'Seat' : 'Seats'} ${peaceful.join(', ')} ${peaceful.length === 1 ? 'counts' : 'count'} though not at enmity both ways with player ${human}: only friendship both ways exempts a seat.`;
  return `${left}${neutral}`;
}

/** What `setting` does, in one English sentence. */
function settingSentence(setting: EndingSetting, documents: EndingDocuments): string {
  const { script, editor } = documents;
  const who = winner(documents);
  switch (setting.choice) {
    case 'eliminate': {
      if (editor.kind === 'skirmish')
        return 'Last one standing: once a rival is out, the seats left win if every pair of them is friends both ways (the game decides it, no rule is written).';
      const seats = endingSeats(script);
      if (seats === null) return 'The human seat wins once every rival is defeated.';
      const one = seats.rivals.length === 1;
      const rivals =
        seats.rivals.length === 0
          ? 'its rivals are'
          : `${one ? 'player' : 'players'} ${seats.rivals.join(', ')} ${one ? 'is' : 'are'}`;
      const why = eliminateReasons(script, seats.human, seats.rivals);
      return `Player ${seats.human} wins once ${rivals} defeated (out of people: search_catalogue concept seats).${why}`;
    }
    case 'goods': {
      const goods = setting.goods.map(({ good, amount }) => `${amount} ${good}`).join(', ');
      return `${who} wins once it holds ${goods}.`;
    }
    case 'inhabitants':
      return `${who} wins once it has ${counted(setting.amount, 'inhabitant')}.`;
    case 'soldiers':
      return `${who} wins once it has ${counted(setting.amount, 'soldier')}.`;
    case 'timeLimit':
      return setting.outcome === 'won'
        ? `${who} wins after ${clock(setting.seconds)} (${setting.seconds} s).`
        : `${who} loses after ${clock(setting.seconds)} (${setting.seconds} s) and every rule stops.`;
    case 'ownRules': {
      const { won, lost } = verdictRules(script);
      return `The map ends by its own rules: a win (winMatch) in ${counted(won, 'played rule')}, a loss (loseMatch) in ${counted(lost, 'played rule')}.`;
    }
    case 'mainBuilding': {
      const each = setting.buildings.map(({ seat, unit }) => `seat ${seat} by ${unit}`).join(', ');
      const loses =
        setting.buildings.length === 0
          ? 'No seat has a main building'
          : `A seat loses once its main building falls: ${each}`;
      if (editor.kind === 'skirmish')
        return `${loses}; seats sharing a building lose together, and the game's last-one-standing rule names the winners.`;
      const seats = endingSeats(script);
      const rivals = setting.buildings.some(({ seat }) => seats?.rivals.includes(seat) === true);
      if (seats === null) return `${loses}.`;
      return rivals
        ? `${loses}; player ${seats.human} wins once every rival with a main building lost.`
        : `${loses}; no rival has one, so the ending gives player ${seats.human} no win.`;
    }
  }
}

/** What stands of the editor's write for the choice, where it is not simply written. */
function stateText(reading: EndingReading): string | null {
  if (reading.waiting)
    return 'It waits for its players: no rule is written until the map has a human seat and another seat in use (for eliminate, a rival).';
  switch (reading.written) {
    case 'current':
      return null;
    case 'none':
      return 'Nothing is written for it yet; a replace writes it.';
    case 'outdated':
      return 'What is written was written for other seats or the other kind of map; a replace writes it anew.';
    case 'edited':
      return 'The author changed the rules or victory rows the editor wrote for it: a replace must say "edited": "keep" (they stay, as an ordinary folder) or "remove".';
  }
}

/** On a skirmish the game plays as multiplayer, where the game's last-one-standing rule differs from the
 *  choice's name. */
function lobbyText(reading: EndingReading, documents: EndingDocuments): string | null {
  const { editor, script, meta } = documents;
  if (editor.kind !== 'skirmish' || !playsAsMultiplayer(meta, null)) return null;
  const lastStanding = endsByLastStanding(script);
  if ((reading.choice === 'eliminate' || reading.choice === 'mainBuilding') && !lastStanding)
    return "A played rule declares a win, so the game's last-one-standing rule is off: the match ends by those rules, the victory table and seats dying out.";
  if (reading.choice === 'ownRules' && lastStanding)
    return "No played rule declares a win, so the game's last-one-standing rule decides the match; a seat a rule declares lost is out.";
  return null;
}

/** The ending as an answer prints it: its sentence, the JSON a replace writes, and its etag. */
export interface EndingView {
  readonly reading: EndingReading;
  readonly sentence: string;
  /** The value a replace writes, `{"choice": ...}` with its numbers; the choice alone where nothing
   *  written holds them. */
  readonly value: EndingSetting | { readonly choice: EndingReading['choice'] };
  readonly etag: string;
}

/** The ending's etag: its choice, the folder the editor wrote, that folder's rules, the members of the
 *  groups they watch and the victory table, so a player's change of any of them makes a replace stale. */
export function endingEtag({ editor, script }: Pick<EndingDocuments, 'editor' | 'script'>): string {
  const folder = script.folders.find((each) => each.id === editor.ending.folder);
  const watched = new Set(
    folder?.rules.flatMap((rule) =>
      rule.conditions.flatMap((line) => (line.kind === 'groupGone' ? [line.group] : [])),
    ),
  );
  const members = script.units.flatMap((unit) =>
    'group' in unit && unit.group !== undefined && watched.has(unit.group) ? [[unit.id, unit.group]] : [],
  );
  return jsonFingerprint({ ending: editor.ending, folder, members, victory: script.victory }).slice(
    0,
    ETAG_LENGTH,
  );
}

export function endingView(documents: EndingDocuments): EndingView {
  const reading = readEnding(documents.editor, documents.script);
  const value = reading.setting ?? { choice: reading.choice };
  const parts = [
    reading.setting === null ? `Choice ${reading.choice}.` : settingSentence(reading.setting, documents),
    stateText(reading),
    lobbyText(reading, documents),
  ];
  const sentence = parts.filter((part): part is string => part !== null).join(' ');
  return { reading, sentence, value, etag: endingEtag(documents) };
}

/** `Ending: <sentence> | etag 1a2b | {"choice": ...}`: the ending in one line. */
export function endingLine(documents: EndingDocuments): string {
  const view = endingView(documents);
  return `Ending (${documents.editor.kind}): ${view.sentence} | etag ${view.etag} | value ${JSON.stringify(view.value)}`;
}
