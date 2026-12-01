import type { Language } from '@open-northland/data';
import type {
  MetaDocument,
  Person,
  ScriptDocument,
  Seat,
  StringsDocument,
} from '@open-northland/data/map-format';
import type { EditorDocument, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type SeatHoldings,
  type Start,
  seatHoldings,
  startOf,
  teamsOf,
} from '@open-northland/editor/players';
import { hasEmptyField } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { shownMapText } from '../../shell/map-text.js';
import { seatColourName } from '../../shell/seat-ink.js';
import type { NamedKind, PlayerChoices } from './choices.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The shown scope as the Players stage reads it at one moment, with the map's meta document and the
 *  editor's. */
export interface PlayersView {
  readonly meta: MetaDocument;
  readonly editor: EditorDocument;
  readonly script: ScriptDocument;
  readonly strings: StringsDocument;
  readonly kind: EditorDocument['kind'];
  /** The language a player's name is written in. */
  readonly language: Language;
  /** What each seat that owns a unit owns. */
  readonly holdings: ReadonlyMap<Seat, SeatHoldings>;
  /** Each seat's start, of a seat with a headquarters. */
  readonly starts: ReadonlyMap<Seat, Start>;
  readonly teams: readonly (readonly Seat[])[];
  /** How many rules hold a field left empty, which keeps the game from loading the map. */
  readonly unfilled: number;
}

/** Reads the main map; the holdings, starts, teams and rules to fill in are read again only when their
 *  lists are new.
 *  `lattice` is the size in nodes of the world the starts stand in. */
export function createViewReader(
  model: MapModel,
  scope: MapScopeModel,
  choices: Pick<PlayerChoices, 'isHeadquarters'>,
  lattice: () => { readonly width: number; readonly height: number },
): () => PlayersView {
  let units: ScriptDocument['units'] | undefined;
  let holdings: ReadonlyMap<Seat, SeatHoldings> = new Map();
  let starts: ReadonlyMap<Seat, Start> = new Map();
  let relations: ScriptDocument['relations'] | undefined;
  let seats: ScriptDocument['seats'] | undefined;
  let teams: readonly (readonly Seat[])[] = [];
  let folders: ScriptDocument['folders'] | undefined;
  let unfilled = 0;
  return () => {
    const { script, strings } = scope;
    if (script.units !== units) {
      units = script.units;
      holdings = seatHoldings(units);
      const { width, height } = lattice();
      starts = new Map(
        script.seats.flatMap(({ seat }) => {
          const start = startOf(script, seat, choices.isHeadquarters, width, height);
          return start === null ? [] : [[seat, start] as const];
        }),
      );
    }
    if (script.relations !== relations || script.seats !== seats) {
      relations = script.relations;
      seats = script.seats;
      teams = teamsOf(script);
    }
    if (script.folders !== folders) {
      folders = script.folders;
      unfilled = folders.reduce((sum, folder) => sum + folder.rules.filter(hasEmptyField).length, 0);
    }
    const { meta, editor } = model;
    return {
      meta,
      editor,
      script,
      strings,
      kind: editor.kind,
      language: meta.language,
      holdings,
      starts,
      teams,
      unfilled,
    };
  };
}

/** The name the author gave `entry` in the map's language, as typed; empty without one. */
export function typedName(view: Pick<PlayersView, 'strings' | 'language'>, entry: SeatEntry): string {
  return entry.name === undefined ? '' : (view.strings.texts[entry.name]?.[view.language] ?? '');
}

/** How a player is named: the author's name shown safely, else its lobby colour: „czerwony”. */
export function seatName(view: Pick<PlayersView, 'strings' | 'language'>, entry: SeatEntry): string {
  const typed = typedName(view, entry);
  return typed === '' ? seatColourName(entry.color) : shownMapText(typed);
}

/** A player in running text, „gracz 2 (czerwony)”, or at the start of a sentence; a seat the roster
 *  lacks as „gracz 4 (nie ma na mapie)”. */
export function seatText(
  words: EditorMessages['players'],
  view: PlayersView,
  seat: Seat,
  start = false,
): string {
  const entry = view.script.seats.find((row) => row.seat === seat);
  const name = entry === undefined ? words.missingSeat : seatName(view, entry);
  return formatMessage(start ? words.seatStart : words.seat, { seat, name });
}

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

/** A placed building as the game names its type, or by its house record where the content lacks it. */
export function buildingName(
  ctx: { readonly words: EditorMessages; readonly choices: PlayerChoices },
  building: { readonly house: string; readonly level: number },
): string {
  const type = ctx.choices.houseType(building.house, building.level);
  return type === undefined
    ? building.house
    : contentName(ctx.words, ctx.choices, 'houseType', type.building);
}
