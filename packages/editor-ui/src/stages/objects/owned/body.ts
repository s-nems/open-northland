import {
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import { type OwnedUnit, type SharedField, setBody, sharedBody } from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import type { PersonBodyField, ScriptDocument } from '@open-northland/map-format';
import { noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { playedPairs } from '../../../units/played.js';
import { ownNumberRow } from '../inspector/own-number.js';

/** A unit with a body and a behaviour of its own: a person or a monster. */
export type Figure = Extract<OwnedUnit, { kind: 'person' | 'monster' }>;

/** The keys of the block's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = { hitpoints: 'unit.hitpoints', scalePct: 'unit.scale' } as const;

export interface BodyBlockDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'body'>;
}

/** Whom a block of hit points and size is for: one placed person, the kind „Postaw” places, or
 *  the people of a selection. */
export interface BodyHolder {
  /** Their trades, and the peoples of those who may take a body of their own, each once. */
  readonly jobs: readonly string[];
  readonly tribes: readonly string[];
  /** Whether the block sets what „Postaw” places, a tool's setting, rather than people of the map. */
  readonly placing: boolean;
  held(field: PersonBodyField): SharedField<number | undefined>;
  /** Give each of them who may take one `value` in `field`, or his people's with undefined. */
  set(field: PersonBodyField, value: number | undefined): void;
}

/**
 * The rows „Punkty życia” and „Rozmiar”, each empty for the people's own and showing it as a placeholder,
 * „różne” where the people differ, and „Domyślne” beside one that holds a value, which gives them all
 * their people's again; and a line where some of them are children, who keep their stage's.
 */
export function bodyBlock(deps: BodyBlockDeps, holder: BodyHolder): HTMLElement[] {
  const own = deps.words.objects.properties.body;
  const { takes, pool } = deps.choices.body;
  const taking = holder.jobs.filter(takes);
  const nodes: HTMLElement[] = [];
  if (taking.length > 0) {
    const pools = new Set(holder.tribes.map(pool));
    const [onePool] = pools.size === 1 ? pools : [];
    const peoples = onePool === undefined ? own.ofPeople : String(onePool);
    nodes.push(
      bodyField(own, holder, 'hitpoints', own.hitpoints, own.hitpointsTip, peoples, {
        least: PLACED_HITPOINTS_MIN,
        most: PLACED_HITPOINTS_MAX,
        refusal: own.hitpointsRange,
      }),
      bodyField(
        own,
        holder,
        'scalePct',
        own.scale,
        formatMessage(own.scaleTip, { full: PLACED_SCALE_FULL_PCT }),
        String(PLACED_SCALE_FULL_PCT),
        { least: PLACED_SCALE_MIN_PCT, most: PLACED_SCALE_MAX_PCT, refusal: own.scaleRange },
      ),
    );
  }
  if (taking.length < holder.jobs.length) nodes.push(noteLine(own.stage));
  return nodes;
}

function bodyField(
  own: BodyWords,
  holder: BodyHolder,
  field: PersonBodyField,
  caption: string,
  tip: string,
  placeholder: string,
  bounds: { readonly least: number; readonly most: number; readonly refusal: string },
): HTMLElement {
  const { least, most, refusal } = bounds;
  return ownNumberRow({
    caption,
    tip,
    bounds: { least, most },
    refusal,
    key: KEYS[field],
    held: holder.held(field),
    fallback: placeholder,
    words: own,
    editsMap: !holder.placing,
    set: (value) => holder.set(field, value),
  });
}

type BodyWords = EditorMessages['objects']['properties']['body'];

/** Whom a block is for: `people` of `script`, each edit put in place by `commit` as one step. */
export function peopleBody(
  people: readonly Figure[],
  choices: Pick<PlayerChoices, 'body' | 'played' | 'jobOf'>,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument, step: 'hitpoints' | 'scale') => void,
): BodyHolder {
  const ids = new Set(people.map((person) => person.id));
  const pairOf = playedPairs(script(), choices.played);
  const pairs = people.map((person) => ({ person, pair: pairOf(person) }));
  // A child never holds a body of his own, so he says nothing of what the others hold; a man of no
  // people is a grown man of no trade.
  const bodied = pairs.filter(({ pair }) => pair === undefined || choices.body.takes(pair.job));
  return {
    jobs: [...new Set(pairs.flatMap(({ pair }) => (pair === undefined ? [] : [pair.job])))],
    tribes: [...new Set(bodied.flatMap(({ pair }) => (pair === undefined ? [] : [pair.tribe])))],
    placing: false,
    held: (field) =>
      sharedBody(
        bodied.map(({ person }) => person),
        field,
      ),
    set: (field, value) =>
      commit(
        setBody(script(), ids, field, value, choices.body.takes, choices.jobOf),
        field === 'hitpoints' ? 'hitpoints' : 'scale',
      ),
  };
}
