import { ComputerModuleId } from '@open-northland/data';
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
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { createStepper } from '../../../controls/stepper.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { countedLabel, noteLine, type PlayersContext, switchRow } from '../context.js';

/** The script keys of the two switches and the seven modules, which their tips name. */
const SWITCH_KEYS: Readonly<Record<PlanSwitch, string>> = {
  allDisabled: 'AI_Disable',
  computerDisabled: 'HAI_Disable',
};
const PEOPLE_KEY = 'AI_UnitLimit';
const CAP_KEY = 'AI_MaxUnitLimit';
const POST_KEY = 'AI_SoldiersDefaultPosition';
/** The keys of the form's controls, which an undo of their step comes back to. */
export const SWITCH_CONTROL_KEYS = {
  allDisabled: 'plan.allDisabled',
  computerDisabled: 'plan.computerDisabled',
  module: (module: ComputerModuleId) => `plan.module.${module}`,
  people: 'plan.people',
  cap: 'plan.cap',
  post: 'plan.post',
} as const;
/** The post's choices besides the map's areas: none, and one the author has not filled. */
const NO_POST = 'none';
/** Without a post the map's plan sends idle soldiers to the seat's centre, unless the computer runs
 *  its army, which then posts them itself. */
const militaryRuns = (plan: ComputerSeat): boolean =>
  !plan.allDisabled && !plan.computerDisabled && !plan.disabledModules.includes('military');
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
}

export interface Switches {
  readonly element: HTMLElement;
  show(plan: ComputerSeat): void;
}

/**
 * „Przełączniki gracza” (UI.md "Plan komputera"): the two switches over the seat's computer, the seven
 * parts of what it does on its own, how many people it breeds towards and at most, where its idle
 * soldiers stand, and how many rules send it a signal. Each change is one undo step.
 */
export function createSwitches(deps: SwitchesDeps): Switches {
  const { ctx } = deps;
  const own = ctx.words.players.plan.switches;
  const root = element('section', 'editor-plan__switches');
  const heading = element('h4', 'on-section');
  write(heading, own.title);
  const switchOf = (which: PlanSwitch, label: string, note: string) => {
    const toggle = createSwitch(label, formatMessage(own.key, { key: SWITCH_KEYS[which] }), (on) =>
      deps.commit(setPlanSwitch(deps.plan(), which, on), 'planSwitch'),
    );
    toggle.element.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS[which]);
    return { ...switchRow(label, note, toggle.element), toggle };
  };
  const all = switchOf('allDisabled', own.allDisabled, own.allDisabledNote);
  const computer = switchOf('computerDisabled', own.computerDisabled, own.computerDisabledNote);

  const modules = element('div', 'editor-plan__modules');
  modules.setAttribute('role', 'group');
  modules.setAttribute('aria-label', own.modules);
  const chips = ComputerModuleId.options.map((module) => {
    const chip = button('on-button');
    write(chip, own.moduleNames[module]);
    chip.setAttribute(KEY_ATTRIBUTE, SWITCH_CONTROL_KEYS.module(module));
    chip.addEventListener('click', () => {
      const plan = deps.plan();
      const runs = plan.disabledModules.includes(module);
      deps.commit(setModuleRuns(plan, module, runs), 'planSwitch');
    });
    modules.append(chip);
    return { module, chip };
  });
  const modulesNote = noteLine('');

  const numbers = element('div', 'editor-plan__numbers');
  const post = element('div', 'editor-plan__post');
  const postLabel = countedLabel(own.post);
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
  setTip(postLabel, formatMessage(own.key, { key: POST_KEY }));
  const pick = button('on-button');
  write(pick, own.postPick);
  pick.addEventListener('click', () => deps.pickPost(() => postChoice.button.focus()));
  post.append(postLabel, postChoice.root, pick);

  const signalsTitle = countedLabel(own.signals);
  const signalsNote = noteLine('');
  root.append(
    heading,
    all.row,
    computer.row,
    countedLabel(own.modules),
    modules,
    modulesNote,
    numbers,
    post,
    signalsTitle,
    signalsNote,
  );

  return {
    element: root,
    show(plan) {
      all.toggle.update(plan.allDisabled, true);
      computer.toggle.update(plan.computerDisabled, true);
      const off = plan.allDisabled || plan.computerDisabled;
      for (const { module, chip } of chips) {
        setAttribute(chip, 'aria-pressed', String(!plan.disabledModules.includes(module)));
        setDisabled(chip, off);
      }
      write(modulesNote, off ? own.modulesOff : own.modulesNote);

      const people = plan.unitLimit ?? DEFAULT_PEOPLE;
      const cap = plan.maxUnitLimit ?? 0;
      const range = { ...PLAN_BOUNDS.people, step: PERSON };
      const said = (at: string) => ctx.told(at);
      const keyed = (text: string, key: string): HTMLElement => {
        const label = countedLabel(text);
        setTip(label, formatMessage(own.key, { key }));
        return label;
      };
      numbers.replaceChildren(
        keyed(own.people, PEOPLE_KEY),
        createStepper(ctx.words.players.start, {
          key: SWITCH_CONTROL_KEYS.people,
          name: own.people,
          range,
          value: people,
          enabled: true,
          said: said(SWITCH_CONTROL_KEYS.people),
          set: (count, note) => {
            deps.commit(setPeopleGoal(deps.plan(), count), 'planPeople');
            ctx.tell(SWITCH_CONTROL_KEYS.people, note);
            return null;
          },
        }),
        noteLine(formatMessage(own.peopleNote, { count: DEFAULT_PEOPLE, ...PLAN_BOUNDS.people })),
        keyed(own.cap, CAP_KEY),
        createStepper(ctx.words.players.start, {
          key: SWITCH_CONTROL_KEYS.cap,
          name: own.cap,
          range,
          value: cap,
          enabled: true,
          said: said(SWITCH_CONTROL_KEYS.cap),
          set: (count, note) => {
            deps.commit(setPeopleCap(deps.plan(), count), 'planPeople');
            ctx.tell(SWITCH_CONTROL_KEYS.cap, note);
            return null;
          },
        }),
        noteLine(formatMessage(own.capNote, PLAN_BOUNDS.people)),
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
