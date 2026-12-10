import { type PersonSwitch, type SharedField, setSwitch, sharedSwitch } from '@open-northland/editor/objects';
import { maskNames, PERSON_TRAITS, type ScriptDocument } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import { element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { switchGroups } from '../inspector/parts.js';
import type { Figure } from './body.js';

type BehaviourWords = EditorMessages['objects']['properties']['behaviours'];
type BehaviourId = keyof BehaviourWords['items'];

type GroupId = keyof BehaviourWords['groups'];

/**
 * The behaviours an author may give a placed person, in the groups and the order the section lists them,
 * each with the trait or the flag of the person the game reads for it. A trait that is not listed stays
 * as the map wrote it: the marker a script's import sets, the stance a monster spawns in, and the bits
 * the game reads nowhere.
 */
const BEHAVIOUR_GROUPS: readonly {
  readonly id: GroupId;
  readonly items: readonly { readonly id: BehaviourId; readonly trait: PersonSwitch }[];
}[] = [
  {
    id: 'work',
    items: [
      { id: 'ignoresOrders', trait: 'uncontrollable' },
      { id: 'doesNotWork', trait: 'idle' },
      { id: 'jobLocked', trait: 'jobLocked' },
      { id: 'noJobExperience', trait: 'noJobExperience' },
    ],
  },
  {
    id: 'needs',
    items: [
      { id: 'needsFrozen', trait: 'needsFrozen' },
      { id: 'ageless', trait: 'ageless' },
      { id: 'shoesLast', trait: 'shoesLast' },
    ],
  },
  {
    id: 'fight',
    items: [
      { id: 'invulnerable', trait: 'invulnerable' },
      { id: 'passive', trait: 'passive' },
      { id: 'quietBlow', trait: 'quietBlow' },
      { id: 'frostBlows', trait: 'frostBlows' },
      { id: 'hiddenFromAnimals', trait: 'hiddenFromAnimals' },
    ],
  },
  {
    id: 'movement',
    items: [
      { id: 'walksAnywhere', trait: 'walksAnywhere' },
      { id: 'walksSlowly', trait: 'walksSlowly' },
      { id: 'walksFast', trait: 'walksFast' },
    ],
  },
  {
    id: 'look',
    items: [
      { id: 'ghost', trait: 'ghost' },
      { id: 'glows', trait: 'glows' },
      { id: 'noMessages', trait: 'noMessages' },
    ],
  },
];

/** The trait „Nie słucha rozkazów” gives: beyond the player's orders and every scripted task. */
export const IGNORES_ORDERS = 'uncontrollable' satisfies PersonSwitch;
/** Every trait the groups offer. */
export const OFFERED_BEHAVIOUR: ReadonlySet<PersonSwitch> = new Set(
  BEHAVIOUR_GROUPS.flatMap((group) => group.items.map(({ trait }) => trait)),
);

/** The key of the switches, which the keyboard finds again once they are drawn anew. */
const KEY = 'unit.behaviour';

/** Whose behaviours the switches set: one placed person, the kind „Postaw” places, or the people of a
 *  selection. */
export interface BehaviourHolder {
  /** The traits the game gives every one of them whatever the map says, shown on and not to be
   *  changed; none where left out. */
  readonly given?: readonly PersonSwitch[];
  /** Whether they have `trait`, or that they differ. */
  held(trait: PersonSwitch): SharedField<boolean>;
  /** Give `trait` to each of them, or take it away. */
  set(trait: PersonSwitch, on: boolean): void;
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
  const row = element('label', 'editor-switch-row');
  setTip(row, words.tip);
  // What the map has on stands out among its neighbours.
  row.toggleAttribute('data-on', given || held.kind === 'mixed' || held.value);
  const caption = element('span', 'editor-switch-row__caption');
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
  offered: ReadonlySet<PersonSwitch> = OFFERED_BEHAVIOUR,
): HTMLElement[] {
  const own = words.objects.properties.behaviours;
  const given = new Set(holder.given ?? []);
  const groups = switchGroups(
    BEHAVIOUR_GROUPS.map((group) => ({
      title: own.groups[group.id],
      switches: group.items
        .filter(({ trait }) => offered.has(trait))
        .map(({ id, trait }) =>
          behaviourSwitch(
            own.items[id],
            own.mixed,
            `${KEY}.${id}`,
            holder.held(trait),
            (on) => holder.set(trait, on),
            given.has(trait),
          ),
        ),
    })),
  );
  return [...offered].some((trait) => given.has(trait)) ? [noteLine(own.heroGiven), ...groups] : groups;
}

/** How many of the offered behaviours at least one of the holders has. */
export function behavioursOn(holder: BehaviourHolder): number {
  const given = new Set(holder.given ?? []);
  return BEHAVIOUR_GROUPS.flatMap((group) => group.items).filter(({ trait }) => {
    const held = holder.held(trait);
    return given.has(trait) || held.kind === 'mixed' || held.value;
  }).length;
}

/** Whose behaviours the switches set: `people` of `script`, each edit put in place by `commit`. */
export function peopleBehaviour(
  people: readonly Figure[],
  choices: Pick<PlayerChoices, 'isHero' | 'jobOf'>,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument) => void,
): BehaviourHolder {
  const ids = new Set(people.map((person) => person.id));
  const hero = (figure: Figure): boolean => {
    const job = figure.kind === 'person' ? choices.jobOf(figure) : undefined;
    return job !== undefined && choices.isHero(job);
  };
  return {
    // Original behavior: every hero is created with these bits beside its map's own.
    given: people.length > 0 && people.every(hero) ? maskNames(PERSON_TRAITS, systems.HERO_BEHAVIOUR) : [],
    held: (trait) => sharedSwitch(people, trait),
    set: (trait, on) => commit(setSwitch(script(), ids, trait, on)),
  };
}
