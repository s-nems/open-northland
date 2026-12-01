import { MISSION_BEHAVIOUR } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { type SharedField, setBehaviourBit, sharedBit } from '@open-northland/editor/objects';
import { systems } from '@open-northland/sim';
import { element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { inspectorNote, switchGroups } from '../inspector/parts.js';
import type { Person } from './equipment.js';

type BehaviourWords = EditorMessages['objects']['properties']['behaviours'];
type BehaviourId = keyof BehaviourWords['items'];

type GroupId = keyof BehaviourWords['groups'];

/**
 * The behaviours an author may give a placed person, in the groups and the order the section lists them,
 * each with the bit of the person's mask that the game reads for it. A bit of the mask that is not listed
 * stays as the map wrote it: the marker a script's import sets, the stance a monster spawns in, and the
 * bits the game reads nowhere.
 */
const BEHAVIOUR_GROUPS: readonly {
  readonly id: GroupId;
  readonly items: readonly { readonly id: BehaviourId; readonly bit: number }[];
}[] = [
  {
    id: 'work',
    items: [
      { id: 'ignoresOrders', bit: MISSION_BEHAVIOUR.NOT_CONTROLLABLE },
      { id: 'doesNotWork', bit: MISSION_BEHAVIOUR.DOES_NOT_WORK },
      { id: 'jobLocked', bit: MISSION_BEHAVIOUR.JOB_LOCKED },
      { id: 'noJobExperience', bit: MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE },
    ],
  },
  {
    id: 'needs',
    items: [
      { id: 'needsFrozen', bit: MISSION_BEHAVIOUR.NEEDS_FROZEN },
      { id: 'ageless', bit: MISSION_BEHAVIOUR.AGELESS },
      { id: 'shoesLast', bit: MISSION_BEHAVIOUR.SHOES_DO_NOT_WEAR },
    ],
  },
  {
    id: 'fight',
    items: [
      { id: 'invulnerable', bit: MISSION_BEHAVIOUR.INVULNERABLE },
      { id: 'passive', bit: MISSION_BEHAVIOUR.PASSIVE },
      { id: 'quietBlow', bit: MISSION_BEHAVIOUR.BLOW_RAISES_NO_ALARM },
      { id: 'hiddenFromAnimals', bit: MISSION_BEHAVIOUR.HIDDEN_FROM_ANIMALS },
    ],
  },
  {
    id: 'movement',
    items: [
      { id: 'walksAnywhere', bit: MISSION_BEHAVIOUR.UNLIMITED_WALK_RANGE },
      { id: 'walksSlowly', bit: MISSION_BEHAVIOUR.WALKS_SLOWLY },
      { id: 'walksFast', bit: MISSION_BEHAVIOUR.WALKS_FAST },
    ],
  },
  {
    id: 'look',
    items: [
      { id: 'ghost', bit: MISSION_BEHAVIOUR.GHOST },
      { id: 'glows', bit: MISSION_BEHAVIOUR.GLOWS },
      { id: 'noMessages', bit: MISSION_BEHAVIOUR.NO_MESSAGES },
    ],
  },
];

/** The behaviour bit „Nie słucha rozkazów” sets: beyond the player's orders and every scripted task. */
export const IGNORES_ORDERS = MISSION_BEHAVIOUR.NOT_CONTROLLABLE;
/** Every bit the groups offer, as one mask. */
export const OFFERED_BEHAVIOUR = BEHAVIOUR_GROUPS.flatMap((group) => group.items).reduce(
  (mask, { bit }) => mask | bit,
  0,
);

/** The key of the switches, which the keyboard finds again once they are drawn anew. */
const KEY = 'unit.behaviour';

/** Whose behaviours the switches set: one placed person, the kind „Postaw” places, or the people of a
 *  selection. */
export interface BehaviourHolder {
  /** The bits the game gives every one of them whatever the map says, shown on and not to be changed;
   *  none where left out. */
  readonly given?: number;
  /** Whether they carry `bit`, or that they differ. */
  held(bit: number): SharedField<boolean>;
  /** Set or clear `bit` on each of them. */
  set(bit: number, on: boolean): void;
}

/** A switch a line with its name beside it; „(różne)” after the name where the holders differ. */
export function behaviourSwitch(
  words: { readonly label: string; readonly tip: string },
  mixed: string,
  key: string,
  held: SharedField<boolean>,
  set: (on: boolean) => void,
  given = false,
): HTMLElement {
  const row = element('label', 'editor-objects__all');
  setTip(row, words.tip);
  // What the map has on stands out among its neighbours.
  row.toggleAttribute('data-on', given || held.kind === 'mixed' || held.value);
  const caption = element('span', 'editor-objects__switch-name');
  write(caption, held.kind === 'mixed' ? formatMessage(mixed, { name: words.label }) : words.label);
  const control = createSwitch(words.label, words.tip, set);
  control.update(given || (held.kind === 'same' && held.value), !given);
  control.element.setAttribute(KEY_ATTRIBUTE, key);
  row.append(control.element, caption);
  return row;
}

/** The rows of „Zachowanie”: the behaviours of `offered` the game honours in their groups, a switch
 *  each, which says in its tooltip what it does in the game. */
export function behaviourRows(
  words: EditorMessages,
  holder: BehaviourHolder,
  offered: number = OFFERED_BEHAVIOUR,
): HTMLElement[] {
  const own = words.objects.properties.behaviours;
  const given = holder.given ?? 0;
  const groups = switchGroups(
    BEHAVIOUR_GROUPS.map((group) => ({
      title: own.groups[group.id],
      switches: group.items
        .filter(({ bit }) => (offered & bit) !== 0)
        .map(({ id, bit }) =>
          behaviourSwitch(
            own.items[id],
            own.mixed,
            `${KEY}.${id}`,
            holder.held(bit),
            (on) => holder.set(bit, on),
            (given & bit) !== 0,
          ),
        ),
    })),
  );
  return (given & offered) === 0 ? groups : [inspectorNote(own.heroGiven), ...groups];
}

/** How many of the offered behaviours at least one of the holders has. */
export function behavioursOn(holder: BehaviourHolder): number {
  return BEHAVIOUR_GROUPS.flatMap((group) => group.items).filter(({ bit }) => {
    const held = holder.held(bit);
    return ((holder.given ?? 0) & bit) !== 0 || held.kind === 'mixed' || held.value;
  }).length;
}

/** Whose behaviours the switches set: `people` of `script`, each edit put in place by `commit`. */
export function peopleBehaviour(
  people: readonly Person[],
  script: () => ScriptDocument,
  commit: (next: ScriptDocument) => void,
  isHero: (job: string) => boolean,
): BehaviourHolder {
  const ids = new Set(people.map((person) => person.id));
  return {
    // Original behavior: every hero is created with these bits beside its map's own.
    given:
      people.length > 0 && people.every((person) => person.job !== undefined && isHero(person.job))
        ? systems.HERO_BEHAVIOUR
        : 0,
    held: (bit) => sharedBit(people, bit),
    set: (bit, on) => commit(setBehaviourBit(script(), ids, bit, on)),
  };
}
