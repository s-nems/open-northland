/**
 * Map scripting reducer: `playerdata`/`playermisc`/`multiplayer`/`specialItems`/`AIData`/`MissionData`
 * sections into a validated {@link MapScript}. Token resolution accepts both source skins: the plaintext
 * `player.inc`/`mission.inc` macros (`#PLAYER_TYPE_HUMAN`) and the packed `map.cif` carrying those macros
 * already resolved to numbers.
 */
import {
  emptyScriptRows,
  foldScriptSection,
  MapScript,
  type MapScriptLine,
  safeInt,
  WERESNAKE_TRIBE,
  WEREWOLF_TRIBE,
} from '@open-northland/data';
import { GOOD_TYPE_CODES } from './good-type-codes.js';
import { BARE_QUOTE, type RuleProp, type RuleSection } from './grammar.js';
import { HOUSE_TYPE_CODES } from './house-type-codes.js';
import { makeSource, normalizePaletteName, type SourceRef } from './ir-fields.js';
import { codeOf } from './props.js';

/**
 * The `#define` codes the plaintext macros resolve through, from the owned copy's
 * `Data/GameSourceIncludes/logicdefines.inc`. Keys are upper-cased because the corpus spells macros in
 * mixed case (`#PLAYER_TYPE_human`, `#TRIBE_TYPE_HUMAN_viking`).
 */
const MACRO_CODES: Readonly<Record<string, number>> = {
  PLAYER_TYPE_NONE: 0,
  PLAYER_TYPE_HUMAN: 1,
  PLAYER_TYPE_AI: 2,
  TRIBE_TYPE_HUMAN_VIKING: 1,
  TRIBE_TYPE_HUMAN_FRANK: 2,
  TRIBE_TYPE_HUMAN_BYZANTINE: 3,
  TRIBE_TYPE_HUMAN_SARACEN: 4,
  TRIBE_TYPE_HUMAN_WERESNAKE: WERESNAKE_TRIBE,
  TRIBE_TYPE_HUMAN_WEREWOLF: WEREWOLF_TRIBE,
  TRIBE_TYPE_HUMAN_EGYPT: 7,
  PLAYER_COLOR_ID_BLUE: 0,
  PLAYER_COLOR_ID_RED: 1,
  PLAYER_COLOR_ID_YELLOW: 2,
  PLAYER_COLOR_ID_CYAN: 3,
  PLAYER_COLOR_ID_GREEN: 4,
  PLAYER_COLOR_ID_PURPLE: 5,
  PLAYER_COLOR_ID_GREY: 6,
  PLAYER_COLOR_ID_ORANGE: 7,
  PLAYER_COLOR_ID_NEON: 8,
  PLAYER_COLOR_ID_BLACK: 9,
  DIPLOMACY_STATE_FRIEND: 1,
  DIPLOMACY_STATE_NEUTRAL: 2,
  DIPLOMACY_STATE_ENEMY: 3,
  // The shipped file names six kinds where the original knows seven (its 4 is "place the
  // house and fill its store"); the original resolves a plaintext macro through this same file, so the
  // codes stay as written.
  SPECIAL_ITEM_TYPE_NONE: 0,
  SPECIAL_ITEM_TYPE_LETTER_OF_INDULGENCE: 1,
  SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE: 2,
  SPECIAL_ITEM_TYPE_LETTER_TO_SET_GIVEN_HOUSE: 3,
  SPECIAL_ITEM_TYPE_LETTER_TO_ALLOW_A_HOUSE: 4,
  SPECIAL_ITEM_TYPE_LETTER_TO_ALLOW_A_JOB: 5,
  SPECIAL_ITEM_TYPE_LETTER_TO_ALLOW_GOOD: 6,
  ...HOUSE_TYPE_CODES,
  ...GOOD_TYPE_CODES,
};

/** The mark a macro's name follows. */
const MACRO_MARK = '#';

const code = (token: string | undefined): number | undefined => codeOf(token, MACRO_CODES);

function asLine(p: RuleProp): MapScriptLine {
  return { key: p.key, values: [...p.values] };
}

/** A `#NAME` macro's `#define` value as the token a line then reads; any other token as it stands. */
function expanded(value: string): string {
  if (!value.startsWith(MACRO_MARK)) return value;
  const defined = code(value);
  return defined === undefined ? value : String(defined);
}

/**
 * A goal or result line. Original behavior: the reader replaces every unquoted `#NAME` token by its
 * `#define` value before the line is read, and the parameter reader takes a bare `"` for a string,
 * which no number parameter accepts, and does not move past it, so that number parameter and every one
 * after it read 0. Approximation: a parsed line no longer tells a quoted token from a bare one, so a
 * quoted `#NAME` after the opcode is replaced too (none in the corpus), and a name or text parameter
 * after a bare `"` would read the unclosed rest of the line instead; every corpus line has only
 * numbers there.
 */
function missionLine(p: RuleProp): MapScriptLine {
  const key = p.key.toLowerCase();
  const [name, ...args] = p.values;
  const values = name === undefined ? [] : [name, ...args.map(expanded)];
  const cut = values.indexOf(BARE_QUOTE);
  if (cut < 0) return { key, values };
  return { key, values: values.map((value, i) => (i < cut ? value : '0')) };
}

/**
 * The goal text id of a trigger without a `description` line. The corpus writes `-1` for no text and
 * never writes `description 0`; a trigger without the line reads string 0, the map's first goal text.
 */
const DEFAULT_DESCRIPTION_STRING_ID = 0;

/**
 * One repeated `MissionData` section as a trigger: typed header scalars, lossless goal/result lines.
 * Field names match in any case, as community maps write `Goal` or `Active`: a project compatibility
 * choice, not verified original behavior. An unknown field keeps its spelling in `other`.
 */
function mission(sec: RuleSection): MapScript['missions'][number] {
  const out: MapScript['missions'][number] = {
    descriptionStringId: DEFAULT_DESCRIPTION_STRING_ID,
    goals: [],
    results: [],
    other: [],
  };
  for (const p of sec.props) {
    switch (p.key.toLowerCase()) {
      case 'debuginfo':
        if (p.values[0] !== undefined) out.debugName = p.values[0];
        break;
      case 'description': {
        const id = safeInt(p.values[0]);
        if (id !== undefined) out.descriptionStringId = id;
        break;
      }
      case 'active':
        out.active = safeInt(p.values[0]) !== 0;
        break;
      case 'visible':
        out.visible = safeInt(p.values[0]) !== 0;
        break;
      case 'successfullif': {
        const n = safeInt(p.values[0]);
        if (n !== undefined) out.successfullIf = n;
        break;
      }
      case 'goal':
        out.goals.push(missionLine(p));
        break;
      case 'result':
        out.results.push(missionLine(p));
        break;
      default:
        out.other.push(asLine(p));
    }
  }
  return out;
}

/**
 * Reduces a map's decoded sections into its validated {@link MapScript}, the `misc_*` rows typed and
 * one mission per repeated `MissionData` section in authored order. `misc` keeps, with the section it
 * stood in, every `playermisc` line and every line of a script section no row was made of: an
 * unrecognized or malformed one, and the `[misc_startpositions]` lines. Section names match
 * case-insensitively (the corpus carries both `[AIData]` and `[aidata]`), and a duplicate `player`
 * slot keeps its first row. Returns undefined when no section yields anything, and the caller then
 * emits no script sidecar.
 */
export function extractMapScript(sections: readonly RuleSection[], src: SourceRef): MapScript | undefined {
  const rows = emptyScriptRows();
  const missions: NonNullable<MapScript['missions']> = [];
  for (const sec of sections) {
    const name = sec.name.toLowerCase();
    if (name === 'missiondata') missions.push(mission(sec));
    else foldScriptSection(rows, name, sec.props, code);
  }
  const { players, permissions, diplomacy, relationFlags, ai, specialItems, misc, weather } = rows;
  const { humanNames, tradeAgreements, multiplayer, multiplayerGoals } = rows;
  // Recipes are matched lower-cased.
  const humanPalettes = rows.humanPalettes.map((row) => ({
    ...row,
    recipe: normalizePaletteName(row.recipe),
  }));
  const playerLines =
    players.length + diplomacy.length + relationFlags.length + specialItems.length + misc.length;
  const scripted =
    playerLines +
    missions.length +
    humanNames.length +
    humanPalettes.length +
    permissions.length +
    ai.length +
    tradeAgreements.length +
    weather.length;
  if (scripted === 0 && multiplayer === undefined && multiplayerGoals === undefined) return undefined;
  return MapScript.parse({
    players,
    ...(permissions.length > 0 ? { permissions } : {}),
    diplomacy,
    relationFlags,
    ai,
    multiplayer,
    multiplayerGoals,
    specialItems,
    misc,
    humanNames,
    humanPalettes,
    tradeAgreements,
    weather,
    missions,
    // Provenance names the section the payload actually came from, not a fixed `playerdata`.
    source: makeSource(
      src,
      playerLines > 0
        ? 'playerdata'
        : missions.length > 0
          ? 'MissionData'
          : ai.length > 0
            ? 'AIData'
            : 'multiplayer',
    ),
  });
}
