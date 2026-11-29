import {
  MISSION_BEHAVIOUR,
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import type { PersonBodyField, ScriptDocument } from '@open-northland/data/map-format';
import {
  type SharedField,
  setBehaviourBit,
  setBody,
  sharedBit,
  sharedBody,
} from '@open-northland/editor/objects';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createOptionalNumberField } from '../../../controls/number-field.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { PlayerChoices } from '../../players/choices.js';
import type { Person } from './equipment.js';

/** The behaviour bit „Nie słucha rozkazów” sets: beyond the player's orders and every scripted task. */
export const IGNORES_ORDERS = MISSION_BEHAVIOUR.NOT_CONTROLLABLE;

/** The keys of the block's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = { hitpoints: 'unit.hitpoints', scalePct: 'unit.scale', orders: 'unit.orders' } as const;
const RESET_KEY = 'reset';

export interface BodyBlockDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'body'>;
}

/** Whom a block of hit points, size and orders is for: one placed person, the kind „Postaw” places, or
 *  the people of a selection. */
export interface BodyHolder {
  /** Their trades, and the peoples of those who may take a body of their own, each once. */
  readonly jobs: readonly string[];
  readonly tribes: readonly string[];
  /** Whether the block sets what „Postaw” places, a tool's setting, rather than people of the map. */
  readonly placing: boolean;
  held(field: PersonBodyField): SharedField<number | undefined>;
  readonly ignoresOrders: SharedField<boolean>;
  /** Give each of them who may take one `value` in `field`, or his people's with undefined. */
  set(field: PersonBodyField, value: number | undefined): void;
  setIgnoresOrders(on: boolean): void;
}

/**
 * „Punkty życia” and „Rozmiar”, each empty for the people's own and showing it as a placeholder, „różne”
 * where the people differ, and „Domyślne” beside one that holds a value, which gives them all their
 * people's again; a line where some of them are children, who keep their stage's; and the switch „Nie
 * słucha rozkazów”.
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
  if (taking.length < holder.jobs.length) nodes.push(note(own.stage));
  nodes.push(ordersRow(own, holder));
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
  const { least, most } = bounds;
  const number = createOptionalNumberField(
    caption,
    tip,
    { least, most },
    formatMessage(bounds.refusal, { least, most }),
    (value) => holder.set(field, value ?? undefined),
  );
  number.input.setAttribute(KEY_ATTRIBUTE, KEYS[field]);
  // A value typed for people of the map is an edit, which waits for the field's commit.
  if (!holder.placing) delete number.input.dataset.toolSetting;
  const held = holder.held(field);
  if (held.kind === 'mixed') number.show(null, own.mixed);
  else number.show(held.value ?? null, placeholder);
  const row = element('div', 'editor-objects__field');
  const label = element('span', 'editor-objects__caption');
  write(label, caption);
  row.append(label, number.input);
  // Emptying a field that shows „różne” changes nothing, so the people's own comes back by this button.
  if (held.kind === 'mixed' || held.value !== undefined) {
    const reset = button('on-button editor-objects__reset');
    write(reset, own.reset);
    setTip(reset, own.resetTip);
    reset.setAttribute(KEY_ATTRIBUTE, `${KEYS[field]}.${RESET_KEY}`);
    reset.addEventListener('click', () => holder.set(field, undefined));
    row.append(reset);
  }
  row.append(number.note);
  return row;
}

type BodyWords = EditorMessages['objects']['properties']['body'];

function ordersRow(own: BodyWords, holder: BodyHolder): HTMLElement {
  const row = element('label', 'editor-objects__all');
  const caption = element('span', 'editor-objects__caption');
  const shared = holder.ignoresOrders;
  write(caption, shared.kind === 'mixed' ? `${own.orders} (${own.mixed})` : own.orders);
  const control = createSwitch(own.orders, own.ordersTip, (on) => holder.setIgnoresOrders(on));
  control.update(shared.kind === 'same' && shared.value, true);
  control.element.setAttribute(KEY_ATTRIBUTE, KEYS.orders);
  row.append(control.element, caption);
  return row;
}

/** Whom a block is for: `people` of `script`, each edit put in place by `commit` as one step. */
export function peopleBody(
  people: readonly Person[],
  choices: Pick<PlayerChoices, 'body'>,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument, step: 'hitpoints' | 'scale' | 'orders') => void,
): BodyHolder {
  const ids = new Set(people.map((person) => person.id));
  // A child never holds a body of his own, so he says nothing of what the others hold.
  const bodied = people.filter((person) => choices.body.takes(person.job));
  return {
    jobs: [...new Set(people.map((person) => person.job))],
    tribes: [...new Set(bodied.map((person) => person.tribe))],
    placing: false,
    held: (field) => sharedBody(bodied, field),
    ignoresOrders: sharedBit(people, IGNORES_ORDERS),
    set: (field, value) =>
      commit(
        setBody(script(), ids, field, value, choices.body.takes),
        field === 'hitpoints' ? 'hitpoints' : 'scale',
      ),
    setIgnoresOrders: (on) => commit(setBehaviourBit(script(), ids, IGNORES_ORDERS, on), 'orders'),
  };
}

function note(text: string): HTMLElement {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
}
