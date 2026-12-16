import type { Language, Seat } from '@open-northland/data';
import type { EditorDocument, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type SeatHoldings,
  type Start,
  scopeKind,
  seatHoldings,
  startOf,
  teamsOf,
} from '@open-northland/editor/players';
import { hasEmptyField } from '@open-northland/editor/rules';
import {
  type MetaDocument,
  type ScriptDocument,
  type TextsDocument,
  unitlessPersonSeats,
} from '@open-northland/map-format';
import { shownMapText } from '../../shell/map-text.js';
import { seatColourName } from '../../shell/seat-ink.js';
import type { PlayerChoices } from '../../units/choices.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The shown scope as the Players stage reads it at one moment, with the map's meta document and the
 *  editor's. */
export interface PlayersView {
  readonly meta: MetaDocument;
  readonly editor: EditorDocument;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly kind: EditorDocument['kind'];
  /** The language a player's name is written in. */
  readonly language: Language;
  /** What each seat that owns a unit owns. */
  readonly holdings: ReadonlyMap<Seat, SeatHoldings>;
  /** The seats a person may take that start with nothing to play, which the game refuses a main map for;
   *  none on a sub-map, which the game does not check for it. */
  readonly unitless: ReadonlySet<Seat>;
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
  let unitlessOf: Pick<ScriptDocument, 'units' | 'seats' | 'folders' | 'lobby'> | undefined;
  let unitless: ReadonlySet<Seat> = new Set();
  return () => {
    const { script, texts } = scope;
    if (
      script.units !== unitlessOf?.units ||
      script.seats !== unitlessOf.seats ||
      script.folders !== unitlessOf.folders ||
      script.lobby !== unitlessOf.lobby
    ) {
      unitlessOf = script;
      unitless = new Set(scope.subMap === null ? unitlessPersonSeats(script) : []);
    }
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
      texts,
      kind: scopeKind(editor.kind, scope.subMap),
      language: meta.language,
      holdings,
      unitless,
      starts,
      teams,
      unfilled,
    };
  };
}

/** The name the author gave `entry` in the map's language, as typed; empty without one. */
export function typedName(view: Pick<PlayersView, 'texts' | 'language'>, entry: SeatEntry): string {
  return entry.name === undefined ? '' : (view.texts.texts[entry.name]?.[view.language] ?? '');
}

/** How a player is named: the author's name shown safely, else its lobby colour: „czerwony”. */
export function seatName(view: Pick<PlayersView, 'texts' | 'language'>, entry: SeatEntry): string {
  const typed = typedName(view, entry);
  return typed === '' ? seatColourName(entry.color) : shownMapText(typed);
}
