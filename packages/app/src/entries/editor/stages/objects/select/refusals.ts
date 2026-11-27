import {
  MAX_DICTIONARY_NAMES,
  MAX_FISH_SWARMS,
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import type { OwnedRefused, SetRefusal, SetThing, StandWhy } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';

type Unit = ScriptDocument['units'][number];

/** How a refusal names the things it is about. */
export interface RefusalNames {
  /** The label of a landscape kind by its graphic. */
  readonly landscapeLabel: (name: string) => string;
  readonly unitName: (unit: Unit) => string;
  /** Why a unit's own edit was refused, in words, a building's with `building`. */
  readonly ownedRefusal: (refused: OwnedRefused, building: boolean) => string;
  /** The label of the landscape object on node `(hx, hy)`, null for none. */
  readonly thingOn: (hx: number, hy: number) => string | null;
}

/** Why a paste or a move changes nothing, in words, naming the thing that may not stand where it lands
 *  and what is in its way (UI.md "Refusal"). */
export function setRefusalText(words: EditorMessages, refusal: SetRefusal, names: RefusalNames): string {
  const own = words.objects.select.refusals;
  switch (refusal.refused) {
    case 'offMap':
      return own.offMap;
    case 'unitsFull':
      return formatMessage(own.unitsFull, { most: MAX_LONG_LIST_ENTRIES });
    case 'familiesFull':
      return formatMessage(own.familiesFull, { most: MAX_LONG_LIST_ENTRIES });
    case 'shoalsFull':
      return formatMessage(own.shoalsFull, { most: MAX_FISH_SWARMS });
    case 'noFreeId':
      return words.objects.refusals.noFreeId;
    case 'noFreeKind':
      return formatMessage(own.noFreeKind, { most: MAX_DICTIONARY_NAMES });
    case 'stand':
      return formatMessage(words.objects.select.standRefused, {
        thing: thingName(words, refusal.thing, names),
        reason: whyText(words, refusal, names),
      });
  }
}

function thingName(words: EditorMessages, thing: SetThing, names: RefusalNames): string {
  switch (thing.kind) {
    case 'landscape':
      return names.landscapeLabel(thing.name);
    case 'shoal':
      return words.objects.shoal;
    case 'unit':
      return names.unitName(thing.unit);
  }
}

function whyText(
  words: EditorMessages,
  { why, at, thing }: Extract<SetRefusal, { refused: 'stand' }>,
  names: RefusalNames,
): string {
  const refusals = words.objects.refusals;
  const own = words.objects.select.refusals;
  const by: StandWhy = why;
  switch (by.by) {
    case 'landscape': {
      if (by.refused !== 'taken') return refusals[by.refused];
      const there = names.thingOn(at.hx, at.hy);
      return there === null ? refusals.taken : formatMessage(refusals.takenBy, { thing: there });
    }
    case 'taker':
      return by.taker === 'unit'
        ? refusals.unitHere
        : by.taker === 'road'
          ? refusals.roadHere
          : by.taker === 'shoal'
            ? own.shoalHere
            : own.buildingHere;
    case 'shoal':
      return by.refused === 'waterOnly' ? refusals.fishOnWater : refusals.count;
    case 'animal':
      return refusals.noWay;
    case 'owned':
      return names.ownedRefusal(by.refused, thing.kind === 'unit' && thing.unit.kind === 'building');
    case 'said':
      return by.text;
  }
}
