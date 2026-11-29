import type { ComputerModuleId } from '@open-northland/data';
import type { ComputerSeat, Place } from '@open-northland/data/map-format';
import {
  DEFAULT_PEOPLE,
  PLAN_BOUNDS,
  type PlanStep,
  type PlanSwitch,
  setModuleRuns,
  setPeopleCap,
  setPeopleGoal,
  setPlanSwitch,
  setSoldiersPost,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { createSwitch, type Switch } from '../../../../../hud/dom/parts/switch.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { createStepper } from '../../../controls/stepper.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createShowOnMap } from '../../../shell/show-on-map.js';
import { countedLabel, noteLine, type PlayersContext, switchRow } from '../context.js';

/** The two switches over the whole computer, each stored as the flag that turns its part off. */
const WHOLE_SWITCHES = [
  { id: 'plays', stored: 'allDisabled', scriptKey: 'AI_Disable' },
  { id: 'develops', stored: 'computerDisabled', scriptKey: 'HAI_Disable' },
] as const satisfies readonly {
  readonly id: string;
  readonly stored: PlanSwitch;
  readonly scriptKey: string;
}[];
/** What the computer does on its own in the settlement and with the army, in the order the form lists
 *  it. A map stores the ones it turns off. */
const SETTLEMENT_MODULES = [
  'houseBuild',
  'roadBuild',
  'guideBuild',
  'collectResources',
  'homeExpansion',
  'houseUpgrade',
] as const satisfies readonly ComputerModuleId[];
const ARMY_MODULES = ['military'] as const satisfies readonly ComputerModuleId[];
const PEOPLE_KEY = 'AI_UnitLimit';
const CAP_KEY = 'AI_MaxUnitLimit';
const POST_KEY = 'AI_SoldiersDefaultPosition';
/** The keys of the form's controls, which an undo of their step comes back to. */
export const SWITCH_CONTROL_KEYS = {
  plays: 'plan.plays',
  develops: 'plan.develops',
  module: (module: ComputerModuleId) => `plan.module.${module}`,
  people: 'plan.people',
  cap: 'plan.cap',
  post: 'plan.post',
  showPost: 'plan.post.show',
} as const;
/** The post's choices besides the map's areas: none, and one the author has not filled. */
const NO_POST = 'none';
/** Whether the computer runs any part of its own: both switches over the whole computer are on. */
const develops = (plan: ComputerSeat): boolean => !plan.allDisabled && !plan.computerDisabled;
/** Without a post the map's plan sends idle soldiers to the seat's centre, unless the computer runs
 *  its army, which then posts them itself. */
const militaryRuns = (plan: ComputerSeat): boolean =>
  develops(plan) && !plan.disabledModules.includes('military');
const EMPTY_POST = 'empty';
/** A step of a count: one person. */
const PERSON = 1;
/** The action that sends a signal to a seat's computer. */
const SEND_SIGNAL = 'SetExternalFlag';

export interface SwitchesDeps {
  readonly ctx: PlayersContext;
  /** The plan shown. */
  readonly plan: () => ComputerSeat;
  readonly commit: (plan: ComputerSeat, step: PlanStep) => void;
  /** Pick a new area on the map, named and made, and set it as the post in the same step. */
  readonly pickPost: (back: () => void) => void;
  /** Where a place lies, as a sentence names one without a name. */
  readonly where: (place: Place) => string;
  /** Move the view to `place`, as „Pokaż na mapie” does. */
  readonly showPlace: (place: Place) => void;
}

/** The plan's form of switches and numbers. */
export interface Switches {
  readonly element: HTMLElement;
  show(plan: ComputerSeat): void;
}

/**
 * „Co robi komputer”: a switch for each thing the seat's computer does, named by what it does and on
 * while it does it, whatever flag the map stores. Two switches stand over the whole computer; under
 * „Osada” and „Wojsko” the parts of what it does on its own, which show off and cannot be switched while
 * a switch over them is off. Beside the part each belongs to stand the numbers the map's plan breeds
 * people by and the post of its idle soldiers; last, how many rules send the seat a signal. Under a
 * switch one line says what the seat does without it. Each change is one undo step.
 */
export function createSwitches(deps: SwitchesDeps): Switches {
  const { ctx } = deps;
  const own = ctx.words.players.plan.switches;
  const root = element('section', 'editor-plan__switches');
  const keyTip = (key: string): string => formatMessage(own.key, { key });

  const whole = WHOLE_SWITCHES.map(({ id, stored, scriptKey }) => {
    const toggle = createSwitch(own[id], keyTip(scriptKey), (on) =>
      deps.commit(setPlanSwitch(deps.plan(), stored, !on), 'planSwitch'),
    );
    toggle.element.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS[id]);
    return { id, stored, scriptKey, toggle, ...switchRow(own[id], own.off[id], toggle.element) };
  });
  const moduleRow = (module: ComputerModuleId) => {
    const toggle = createSwitch(own.modules[module], '', (on) =>
      deps.commit(setModuleRuns(deps.plan(), module, on), 'planSwitch'),
    );
    toggle.element.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS.module(module));
    const said = module in own.off ? own.off[module as keyof typeof own.off] : '';
    const row = switchRow(own.modules[module], said, toggle.element);
    setHidden(row.note, said === '');
    return { module, toggle, row: row.row };
  };
  const settlement = SETTLEMENT_MODULES.map(moduleRow);
  const army = ARMY_MODULES.map(moduleRow);

  const numbers = element('div', 'editor-plan__numbers');
  const post = element('div', 'editor-plan__post');
  const postLabel = element('span', 'editor-players__flagname');
  write(postLabel, own.post);
  const postChoice = dropdownControl<string>({
    label: own.post,
    className: 'on-res-select',
    entries: [],
    active: NO_POST,
    onPick: (id) => {
      const area = id === NO_POST ? undefined : id === EMPTY_POST ? null : id;
      deps.commit(setSoldiersPost(deps.plan(), area as ComputerSeat['defaultPosition']), 'planPost');
    },
  });
  postChoice.button.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS.post);
  setTip(postLabel, keyTip(POST_KEY));
  const postField = element('span', 'on-res-field editor-players__select');
  postField.append(postChoice.root);
  const pick = button('editor-players__tool', GLYPH.crosshair);
  pick.setAttribute('aria-label', own.postPick);
  setTip(pick, own.postPick);
  pick.addEventListener('click', () => deps.pickPost(() => postChoice.button.focus()));
  const showPost = createShowOnMap(ctx.words.shell);
  showPost.element.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS.showPost);
  const postTools = element('span', 'editor-players__tools');
  postTools.append(postField, showPost.element, pick);
  post.append(postLabel, postTools);

  const signalsNote = noteLine('');
  const group = (title: string, ...nodes: HTMLElement[]): HTMLElement => {
    const box = element('div', 'editor-plan__group');
    box.append(countedLabel(title), ...nodes);
    return box;
  };
  const heading = element('h4', 'on-section');
  write(heading, own.title);
  root.append(
    heading,
    group(own.groups.whole, ...whole.map((each) => each.row)),
    group(
      own.groups.settlement,
      ...settlement.map((each) => each.row),
      numbers,
      noteLine(formatMessage(own.peopleNote, { families: own.modules.homeExpansion })),
    ),
    group(
      own.groups.army,
      ...army.map((each) => each.row),
      post,
      noteLine(formatMessage(own.postNote, { army: own.modules.military })),
    ),
    group(own.signals, signalsNote),
  );

  return {
    element: root,
    show(plan) {
      // A switch cannot be on while one over it is off: it shows off, and its tip names that one.
      let off: string | null = null;
      const under = (toggle: Switch, on: boolean, tip: string): void => {
        toggle.update(off === null && on, off === null);
        setTip(toggle.element, off === null ? tip : formatMessage(own.above, { name: off }));
      };
      for (const { id, stored, scriptKey, toggle } of whole) {
        under(toggle, !plan[stored], keyTip(scriptKey));
        if (off === null && plan[stored]) off = own[id];
      }
      for (const { module, toggle } of [...settlement, ...army])
        under(toggle, !plan.disabledModules.includes(module), '');

      const people = plan.unitLimit ?? DEFAULT_PEOPLE;
      const cap = plan.maxUnitLimit ?? 0;
      const range = { ...PLAN_BOUNDS.people, step: PERSON };
      const said = (at: string) => ctx.told(at);
      const count = (text: string, key: string, stepper: HTMLElement): HTMLElement => {
        const line = element('div', 'editor-players__flag');
        const label = element('span', 'editor-players__flagname');
        write(label, text);
        setTip(label, keyTip(key));
        line.append(label, stepper);
        return line;
      };
      numbers.replaceChildren(
        count(
          own.people,
          PEOPLE_KEY,
          createStepper(ctx.words.players.start, {
            key: SWITCH_CONTROL_KEYS.people,
            name: own.people,
            range,
            value: people,
            enabled: true,
            said: said(SWITCH_CONTROL_KEYS.people),
            set: (next, note) => {
              deps.commit(setPeopleGoal(deps.plan(), next), 'planPeople');
              ctx.tell(SWITCH_CONTROL_KEYS.people, note);
              return null;
            },
          }),
        ),
        count(
          own.cap,
          CAP_KEY,
          createStepper(ctx.words.players.start, {
            key: SWITCH_CONTROL_KEYS.cap,
            name: own.cap,
            range,
            value: cap,
            enabled: true,
            said: said(SWITCH_CONTROL_KEYS.cap),
            set: (next, note) => {
              deps.commit(setPeopleCap(deps.plan(), next), 'planPeople');
              ctx.tell(SWITCH_CONTROL_KEYS.cap, note);
              return null;
            },
          }),
        ),
      );

      const { script } = ctx.read();
      const areas = script.places.filter((place) => place.kind === 'area');
      const held = plan.defaultPosition;
      postChoice.setEntries([
        { id: NO_POST, label: militaryRuns(plan) ? own.postComputer : own.postCentre },
        ...(held === null ? [{ id: EMPTY_POST, label: own.postEmpty }] : []),
        ...areas.map((area) =>
          area.label === undefined
            ? { id: area.id, label: deps.where(area) }
            : { id: area.id, label: area.label, detail: deps.where(area) },
        ),
      ]);
      postChoice.setActive(held === undefined ? NO_POST : held === null ? EMPTY_POST : held);
      const posted = areas.find((area) => area.id === held);
      showPost.set(
        posted === undefined ? null : () => deps.showPlace(posted),
        posted === undefined ? undefined : (posted.label ?? deps.where(posted)),
      );
      postChoice.root.dataset.empty = String(held === null);

      const rules = script.folders
        .flatMap((folder) => folder.rules)
        .filter((rule) =>
          rule.actions.some((line) => line.op === SEND_SIGNAL && line.player === plan.seat),
        ).length;
      write(signalsNote, formatMessage(pluralForm(rules, own.signalsNote, bcp47Tag()), { count: rules }));
    },
  };
}
