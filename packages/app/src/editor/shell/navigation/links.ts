import type { SubMapId } from '@open-northland/data';
import type { StageId } from '@open-northland/editor/model';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { Thing } from '../../stages/objects/select/hit.js';
import type { ObjectsStage, ObjectsStageDeps } from '../../stages/objects/stage.js';
import type { PlayersStage, PlayersStageDeps } from '../../stages/players/stage.js';
import type { RulesStage, RulesStageDeps } from '../../stages/rules/stage.js';
import type { TextsStage, TextsStageDeps } from '../../stages/texts/stage.js';
import type { Trail, TrailEntry } from '../status/trail.js';

/** The stages the links lead between and back to. */
export interface LinkedStages {
  readonly rules: Pick<
    RulesStage,
    'select' | 'openGroup' | 'openAddon' | 'openRecipe' | 'showEnding' | 'showUnfilled'
  >;
  readonly players: Pick<PlayersStage, 'openSeat' | 'placeStart' | 'openPlan' | 'returned'>;
  readonly texts: Pick<TextsStage, 'openPage' | 'openText' | 'returned'>;
  readonly objects: Pick<ObjectsStage, 'showThing' | 'nameOf' | 'returned'>;
}

export interface StageLinksDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose pages and texts a link opens. */
  readonly shown: SubMapId | null;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly openStage: (stage: StageId) => void;
  readonly trail: Pick<Trail, 'show'>;
  readonly toast: (text: string) => void;
  /** The stages, read as a link is followed: each is made with the links out of it. */
  readonly stages: () => LinkedStages;
}

/** The ways from one stage to what another shows: each opens the stage it leads to, shows its target
 *  there and leaves the way back in the trail. */
export interface StageLinks {
  /** The trail `label` that leads back to stage `to`, where `back` gives the keyboard back as the author
   *  left it. */
  trailBack(to: StageId, label: string, back: () => void): TrailEntry;
  /** The rules with an empty field under „Do uzupełnienia”, with the way back to stage `from`. */
  showUnfilled(from: StageId, back: () => void): void;
  /** A click on `thing` on the map of a stage without a tool of its own: Obiekty with it selected. */
  jumpTo(thing: Thing): void;
  readonly rules: Pick<RulesStageDeps, 'openPage' | 'openPlan' | 'openText'>;
  readonly objects: Pick<
    ObjectsStageDeps,
    'openSeat' | 'placeStart' | 'openPlayers' | 'openGroup' | 'openRule' | 'openText'
  >;
  readonly texts: Pick<TextsStageDeps, 'openRule' | 'openInRules' | 'openPlayer'>;
  readonly players: Pick<PlayersStageDeps, 'openEnding' | 'openRule' | 'openUnfilled' | 'openUnit'>;
}

/** The way back's hand of the keyboard to `left`, the control that held it, unless it went or hides. */
export function keyboardBackTo(left: Element | null): () => void {
  return () => {
    if (left instanceof HTMLElement && left.isConnected && left.closest('[hidden]') === null)
      left.focus({ preventScroll: true });
  };
}

export function createStageLinks(deps: StageLinksDeps): StageLinks {
  const { words, shown, openStage } = deps;
  const stages = deps.stages;
  const nothing = (): void => undefined;
  function trailBack(to: StageId, label: string, back: () => void): TrailEntry {
    const run = (): void => {
      openStage(to);
      back();
    };
    const way = formatMessage(words.shell.trailBack, { stage: words[to].name });
    return deps.trail.show(label, to, { steps: [], back: { label: way, run } });
  }
  function showUnfilled(from: StageId, back: () => void): void {
    openStage('rules');
    stages().rules.showUnfilled();
    if (from !== 'rules') trailBack(from, words.players.unfilled.trail, back);
  }
  const fromObjects = (): void => stages().objects.returned();
  const fromTexts = (): void => stages().texts.returned();
  const fromPlayers = (): void => stages().players.returned();
  return {
    trailBack,
    showUnfilled,
    jumpTo(thing) {
      const from = deps.stage();
      // The way back gives the keyboard back to the control that held it.
      const left = document.activeElement;
      openStage('objects');
      const { objects } = stages();
      objects.showThing(thing);
      deps.toast(formatMessage(words.objects.select.jumped, { thing: objects.nameOf(thing) }));
      trailBack(from, words.objects.select.jumpTrail, keyboardBackTo(left));
    },
    rules: {
      openPage(page, trail, back) {
        openStage('texts');
        stages().texts.openPage(shown, page);
        trailBack('rules', trail, back);
      },
      openPlan(use, back) {
        openStage('players');
        // An empty path opens the plan at its start.
        stages().players.openPlan(use.seat, use.path.length === 0 ? undefined : use.path);
        trailBack('rules', words.players.plan.trail, back);
      },
      openText(text, trail, back) {
        openStage('texts');
        stages().texts.openText(shown, text);
        trailBack('rules', trail, back);
      },
    },
    objects: {
      openSeat(seat) {
        openStage('players');
        stages().players.openSeat(seat);
        trailBack('objects', words.objects.hidden.open, nothing);
      },
      placeStart(seat) {
        openStage('players');
        stages().players.placeStart(seat);
        trailBack('objects', words.objects.options.placeStart, nothing);
      },
      openPlayers() {
        openStage('players');
        trailBack('objects', words.objects.options.openPlayers, nothing);
      },
      openGroup(id) {
        openStage('rules');
        stages().rules.openGroup(id);
        trailBack('objects', words.objects.select.linkTrail, fromObjects);
      },
      openRule(id) {
        openStage('rules');
        stages().rules.select(id);
        trailBack('objects', words.objects.select.linkTrail, fromObjects);
      },
      openText(text) {
        openStage('texts');
        stages().texts.openText(shown, text);
        trailBack('objects', words.objects.select.linkTrail, fromObjects);
      },
    },
    texts: {
      openRule(rule, from) {
        openStage('rules');
        stages().rules.select(rule, from.line);
        trailBack('texts', from.trail, fromTexts);
      },
      openInRules(thing, label) {
        openStage('rules');
        const { rules } = stages();
        if (thing.kind === 'group') rules.openGroup(thing.group);
        else if (thing.kind === 'addon') rules.openAddon(thing.addon);
        else rules.openRecipe(thing.recipe);
        trailBack('texts', label, fromTexts);
      },
      openPlayer(seat, label) {
        openStage('players');
        stages().players.openSeat(seat);
        trailBack('texts', label, fromTexts);
      },
    },
    players: {
      openEnding() {
        openStage('rules');
        stages().rules.showEnding();
        trailBack('players', words.players.ending.trail, fromPlayers);
      },
      openRule(rule) {
        openStage('rules');
        stages().rules.select(rule);
        trailBack('players', words.players.bans.title, fromPlayers);
      },
      openUnfilled() {
        showUnfilled('players', fromPlayers);
      },
      openUnit(id) {
        openStage('objects');
        stages().objects.showThing({ kind: 'unit', id });
        trailBack('players', words.objects.select.jumpTrail, fromPlayers);
      },
    },
  };
}
