import {
  AssetId,
  KEEP_GROUP_NUMBER,
  MAP_AI_CONDITION_SLOTS,
  MISSION_TRIBUTE_SLOTS,
  SubMapId,
} from '@open-northland/data';
import type { z } from 'zod';
import { LanguageCode } from '../../src/canonical.js';
import * as ids from '../../src/ids.js';
import { TintColour } from '../../src/tint.js';

/** Texts of one id family the reader accepts and refuses, which its published pattern must agree on. */
export interface IdSamples {
  readonly schema: z.ZodType;
  readonly accepted: readonly string[];
  readonly refused: readonly string[];
}

/** The most digits a numbered id's number holds. */
const MAX_DIGITS = 9;

/** A numbered id `<prefix><n>`: `n` without leading zeros and at most nine digits. */
const numbered = (schema: z.ZodType, prefix: string): IdSamples => ({
  schema,
  accepted: [`${prefix}0`, `${prefix}7`, `${prefix}${'9'.repeat(MAX_DIGITS)}`],
  refused: [
    prefix,
    `${prefix}-1`,
    `${prefix}1.5`,
    `${prefix}01`,
    `${prefix}1e3`,
    `${prefix}${'1'.repeat(MAX_DIGITS + 1)}`,
    `${prefix.toUpperCase()}1`,
    `x${prefix}1`,
    `${prefix}1 `,
  ],
});

/** A group id: a numbered id whose `n` is never 0, nor any of `reserved`. */
const group = (schema: z.ZodType, prefix: string, reserved: readonly string[]): IdSamples => {
  const { accepted, refused } = numbered(schema, prefix);
  return {
    schema,
    accepted: [...accepted.filter((id) => id !== `${prefix}0`), `${prefix}1`],
    refused: [...refused, `${prefix}0`, ...reserved],
  };
};

/** A numbered id whose `n` is a slot below `slots`. */
const slot = (schema: z.ZodType, prefix: string, slots: number): IdSamples => {
  const { refused } = numbered(schema, prefix);
  return {
    schema,
    accepted: [`${prefix}0`, `${prefix}7`, `${prefix}${slots - 1}`],
    refused: [...refused, `${prefix}${slots}`, `${prefix}${'9'.repeat(MAX_DIGITS)}`],
  };
};

/** The samples of every id family whose published schema holds a pattern, by its name in `$defs`. */
export const ID_SAMPLES: Readonly<Record<string, IdSamples>> = {
  MapId: {
    schema: ids.MapId,
    accepted: ['a', 'cold_fjord', '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40', 'x'.repeat(ids.MAP_ID_LENGTH)],
    refused: ['', 'Cold', 'a.b', 'a b', 'x'.repeat(ids.MAP_ID_LENGTH + 1)],
  },
  SubMapId: numbered(SubMapId, 's'),
  RuleId: numbered(ids.RuleId, 'r'),
  FolderId: numbered(ids.FolderId, 'f'),
  CounterId: numbered(ids.CounterId, 'ct'),
  ButtonId: numbered(ids.ButtonId, 'bt'),
  QuestionId: numbered(ids.QuestionId, 'q'),
  SharedCounterId: numbered(ids.SharedCounterId, 'sc'),
  CounterRef: {
    schema: ids.CounterRef,
    accepted: ['ct0', 'sc7', `sc${'9'.repeat(MAX_DIGITS)}`],
    refused: ['sc', 'c7', 's7', 'sc01', 'SC1', 'ct1 ', `ct${'1'.repeat(MAX_DIGITS + 1)}`],
  },
  PointId: numbered(ids.PointId, 'p'),
  AreaId: numbered(ids.AreaId, 'a'),
  SquareId: numbered(ids.SquareId, 'sq'),
  RouteId: numbered(ids.RouteId, 'rt'),
  GroupId: {
    schema: ids.GroupId,
    accepted: ['gp1', 'gv7', 'ga3', `gb${'9'.repeat(MAX_DIGITS)}`],
    refused: [
      'g1',
      'gx1',
      'gp0',
      'gv0',
      'ga0',
      'gb01',
      `gp${KEEP_GROUP_NUMBER}`,
      `gv${KEEP_GROUP_NUMBER}`,
      `gb${KEEP_GROUP_NUMBER}`,
      `ga${KEEP_GROUP_NUMBER}`,
      `gb${'1'.repeat(MAX_DIGITS + 1)}`,
    ],
  },
  PeopleGroupId: group(ids.PeopleGroupId, 'gp', [`gp${KEEP_GROUP_NUMBER}`]),
  VehicleGroupId: group(ids.VehicleGroupId, 'gv', [`gv${KEEP_GROUP_NUMBER}`]),
  BuildingGroupId: group(ids.BuildingGroupId, 'gb', [`gb${KEEP_GROUP_NUMBER}`]),
  AnimalGroupId: group(ids.AnimalGroupId, 'ga', [`ga${KEEP_GROUP_NUMBER}`]),
  UnitId: numbered(ids.UnitId, 'u'),
  TributeId: slot(ids.TributeId, 'tr', MISSION_TRIBUTE_SLOTS),
  SignalId: slot(ids.SignalId, 'sg', MAP_AI_CONDITION_SLOTS),
  ConditionId: slot(ids.ConditionId, 'c', MAP_AI_CONDITION_SLOTS),
  ConditionRef: {
    schema: ids.ConditionRef,
    accepted: ['c0', 'sg7', `c${MAP_AI_CONDITION_SLOTS - 1}`],
    refused: ['c', 'g7', 'c01', 'tr7', `sg${MAP_AI_CONDITION_SLOTS}`, 'c7 '],
  },
  TextId: numbered(ids.TextId, 't'),
  PageId: numbered(ids.PageId, 'pg'),
  AssetId: {
    schema: AssetId,
    accepted: ['0123456789abcdef', 'ffffffffffffffff'],
    refused: ['0123456789abcde', '0123456789abcdef0', '0123456789ABCDEF', '0123456789abcdeg'],
  },
  LanguageCode: {
    schema: LanguageCode,
    accepted: ['pol', 'fra', 'xyz'],
    refused: ['', 'po', 'pols', 'Pol', 'p1l'],
  },
  'line.tint': {
    schema: TintColour,
    accepted: ['#000000', '#675e57', '#ffffff'],
    refused: ['', '675e57', '#675E57', '#675e5', '#675e570', '#675e5g', 'rgb(1,2,3)', '#675e57 '],
  },
};
