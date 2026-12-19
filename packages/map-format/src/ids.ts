import {
  ID_DIGITS,
  ID_NUMBER,
  Int32,
  KEEP_GROUP_NUMBER,
  MAP_AI_CONDITION_SLOTS,
  MISSION_TRIBUTE_SLOTS,
  numberedId,
  Seat,
} from '@open-northland/data';
import { z } from 'zod';

/** The most characters a map's id holds. */
export const MAP_ID_LENGTH = 128;

/** A map's id: the folder slug of a converted original, or the lowercase UUID v4 an editor or
 *  generator map gets, which the slug form also admits. */
export const MapId = z.string().regex(new RegExp(`^[a-z0-9_-]{1,${MAP_ID_LENGTH}}$`));
export type MapId = z.infer<typeof MapId>;

/** The lowercase UUID v4 `crypto.randomUUID` gives an editor or generator map. */
const EDITOR_MAP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Whether `id` has the form of an editor or generator map's id, which no catalogue id, converted
 *  original's slug or shipped map's slug takes: only such an id may come in from a file as it is. */
export function isEditorMapId(id: string): boolean {
  return EDITOR_MAP_ID.test(id);
}

/** The campaign number a lowered `StartSubMission` names a sub-map of its own map by, with the
 *  sub-map's place in the map's list, counted from 1, as its mission number. */
export const SUB_MAP_CAMPAIGN_ID = 2 ** 31 - 1;
/** A separate map by the campaign and mission numbers its listing carries; the sub-map campaign
 *  number is lowering's alone. */
export const CampaignPair = z.strictObject({
  campaign: Int32.refine((campaign) => campaign !== SUB_MAP_CAMPAIGN_ID, 'reserved for sub-maps'),
  mission: Int32,
});
export const RuleId = numberedId('r');
export type RuleId = z.infer<typeof RuleId>;
export const FolderId = numberedId('f');
export type FolderId = z.infer<typeof FolderId>;
export const PointId = numberedId('p');
export type PointId = z.infer<typeof PointId>;
export const AreaId = numberedId('a');
export type AreaId = z.infer<typeof AreaId>;
export const SquareId = numberedId('sq');
export type SquareId = z.infer<typeof SquareId>;
export const RouteId = numberedId('rt');
export type RouteId = z.infer<typeof RouteId>;
/** `n` of a group id, never 0, which stands for no group, nor the number a count goal's `keep` lowers
 *  to. */
const GROUP_NUMBER = `(?!${KEEP_GROUP_NUMBER}$)[1-9][0-9]{0,${ID_DIGITS - 1}}`;
/** A group's `n` is the mission object id the lowered program uses. People, vehicles, buildings and
 *  animals number apart, as the game does, so each kind has a prefix of its own. */
export const PeopleGroupId = numberedId('gp', GROUP_NUMBER);
export type PeopleGroupId = z.infer<typeof PeopleGroupId>;
export const VehicleGroupId = numberedId('gv', GROUP_NUMBER);
export type VehicleGroupId = z.infer<typeof VehicleGroupId>;
export const BuildingGroupId = numberedId('gb', GROUP_NUMBER);
export type BuildingGroupId = z.infer<typeof BuildingGroupId>;
export const AnimalGroupId = numberedId('ga', GROUP_NUMBER);
export type AnimalGroupId = z.infer<typeof AnimalGroupId>;
/** A group of any kind; the references check holds a field to the kind it names. */
export const GroupId = z
  .templateLiteral([z.enum(['gp', 'gv', 'gb', 'ga']), z.number()])
  .check(z.regex(new RegExp(`^g[pvba]${GROUP_NUMBER}$`)));
export type GroupId = z.infer<typeof GroupId>;
export const UnitId = numberedId('u');
export type UnitId = z.infer<typeof UnitId>;

/** The pattern of a decimal number below `limit` without leading zeros: the shorter numbers, then
 *  those of the largest's length up to it. */
function numberBelow(limit: number): string {
  const largest = String(limit - 1);
  const digits = (count: number) => (count === 0 ? '' : `[0-9]{${count}}`);
  /** The numbers of `top`'s length up to `top` whose first digit is at least `low`. */
  const upTo = (top: string, low: number): string[] => {
    const first = Number(top[0]);
    const rest = top.slice(1);
    if (/^9*$/.test(rest)) return [`[${low}-${first}]${digits(rest.length)}`];
    const below = first > low ? [`[${low}-${first - 1}]${digits(rest.length)}`] : [];
    return [...below, ...upTo(rest, 0).map((tail) => `${first}${tail}`)];
  };
  if (largest.length === 1) return `[0-${largest}]`;
  const shorter = ['0', `[1-9][0-9]{0,${largest.length - 2}}`];
  return `(${[...shorter, ...upTo(largest, 1)].join('|')})`;
}

/** A tribute's `n` is its slot of the game's. */
export const TributeId = numberedId('tr', numberBelow(MISSION_TRIBUTE_SLOTS));
export type TributeId = z.infer<typeof TributeId>;
/** `n` of a computer condition slot. */
const SLOT_NUMBER = numberBelow(MAP_AI_CONDITION_SLOTS);
/** A signal's `n` is the computer condition slot it raises. */
export const SignalId = numberedId('sg', SLOT_NUMBER);
export type SignalId = z.infer<typeof SignalId>;
/** A computer condition's `n` is its slot in its seat, which a signal it does not wait for never has. */
export const ConditionId = numberedId('c', SLOT_NUMBER);
export type ConditionId = z.infer<typeof ConditionId>;
/** What names a computer condition in its seat: its id, or the signal a `signalRaised` condition waits
 *  for. */
export const ConditionRef = z
  .templateLiteral([z.enum(['c', 'sg']), z.number()])
  .check(z.regex(new RegExp(`^(c|sg)${SLOT_NUMBER}$`)));
export type ConditionRef = z.infer<typeof ConditionRef>;
/** A counter's `n` means nothing: a line names it by its place among the counters the script runs. */
export const CounterId = numberedId('ct');
export type CounterId = z.infer<typeof CounterId>;
/** A counter the main script shares with every sub-map's. */
export const SharedCounterId = numberedId('sc');
export type SharedCounterId = z.infer<typeof SharedCounterId>;
/** What a rule names a counter by: one of its own script's, or one the map shares. */
export const CounterRef = z
  .templateLiteral([z.enum(['ct', 'sc']), z.number()])
  .check(z.regex(new RegExp(`^(ct|sc)${ID_NUMBER}$`)));
export type CounterRef = z.infer<typeof CounterRef>;
/** A button's `n` means nothing: a line names it by its place among the script's buttons. */
export const ButtonId = numberedId('bt');
export type ButtonId = z.infer<typeof ButtonId>;
/** A question's `n` means nothing: a line names it by its place among the script's questions. */
export const QuestionId = numberedId('q');
export type QuestionId = z.infer<typeof QuestionId>;
/** Its `n` is the string id the lowered program uses. */
export const TextId = numberedId('t');
export type TextId = z.infer<typeof TextId>;
/** Its `n` is the cutscene id the lowered program uses. */
export const PageId = numberedId('pg');
export type PageId = z.infer<typeof PageId>;

export const MAX_LABEL_CHARS = 256;

/** The name an author gives a page, rule, place or other thing of the map, which the player never sees. */
export const Label = z.string().min(1).max(MAX_LABEL_CHARS);

/** The number of a numbered id: `12` of `t12`. */
export function idNumber(id: string): number {
  return Number(id.replace(/^\D+/, ''));
}

/** A seat, or a named form of script player 20 where the game reads 20 that way: `wild` the owner of
 *  wild animals, `every` every existing player, `others` every seat but a computer plan's own. */
export function seatOr<const Form extends 'wild' | 'every' | 'others'>(form: Form) {
  return z.union([Seat, z.literal(form)]);
}
