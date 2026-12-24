import {
  DEFAULT_GAME_SPEED_CONTROL,
  effectiveGameSpeedSpec,
  type GameSpeedChangeCause,
  type GameSpeedControl,
  type GameSpeedStateSpec,
  nextRunningSpeed,
  type RunningGameSpeed,
  toggleGameSpeedPause,
} from './game-speed.js';

/** What a press asks of the clock. */
export type SpeedChange = 'pause' | 'resume' | 'speed';

export interface SpeedControlDeps {
  /** A change made here, pushed to the session clock. */
  readonly onSpeedChange: (spec: GameSpeedStateSpec, cause: GameSpeedChangeCause) => void;
  /** Every state the bar shows: the player's choice, paused whenever the clock stands. */
  readonly onShow: (control: GameSpeedControl) => void;
  /** True while a window holds the game paused under it (the mission book, the system menu, the
   *  verdict): a press then waits, since resuming the clock would run the game behind it. */
  readonly held?: () => boolean;
  /** Whether the session's rules turn a change down, having told the player why. */
  readonly refuses?: ((change: SpeedChange) => boolean) | undefined;
  /** Whether the session clock stands, whoever stopped it: a hold, a sub-mission, the player. */
  readonly clockPaused?: () => boolean;
}

/** The game-speed control behind the system bar's segments and the pause hotkey. */
export interface SpeedControl {
  /** False when a hold or the session's rules refused the press. */
  togglePause(): boolean;
  /** Pick a running speed; a pick while paused resumes at it. False when a hold refused the press. */
  setRunning(running: RunningGameSpeed): boolean;
  /** The speed key: the next running speed after the shown one, ×1 from a pause. */
  cycleRunning(): boolean;
  /** Per frame: show a pause the clock took or dropped by itself, such as a hold's. */
  refresh(): void;
  /** Show a control set elsewhere, such as a relayed room's clock, without pushing it to the clock. */
  restore(control: GameSpeedControl): void;
}

export function createSpeedControl(deps: SpeedControlDeps): SpeedControl {
  let control: GameSpeedControl = DEFAULT_GAME_SPEED_CONTROL;
  let shown: GameSpeedControl | null = null;
  /** The control as the bar shows it: a standing clock lights the pause, whatever stopped it. */
  const current = (): GameSpeedControl =>
    !control.paused && deps.clockPaused?.() === true ? { ...control, paused: true } : control;
  const show = (): void => {
    const next = current();
    if (shown !== null && shown.running === next.running && shown.paused === next.paused) return;
    shown = next;
    deps.onShow(next);
  };
  // A null `cause` shows the state without pushing to the loop: the entry seeds its own initial speed,
  // so a mount must not clobber it with ×1 before frame 0.
  const apply = (next: GameSpeedControl, cause: GameSpeedChangeCause | null): void => {
    control = next;
    show();
    if (cause !== null) deps.onSpeedChange(effectiveGameSpeedSpec(control), cause);
  };
  const held = (): boolean => deps.held?.() === true;
  const setRunning = (running: RunningGameSpeed): boolean => {
    if (held()) return false;
    // Resuming at the remembered speed only flips the pause flag, like the pause key; any other pick
    // hands the clock its multiplier.
    const cause: GameSpeedChangeCause =
      current().paused && control.running === running ? 'pause-toggle' : 'cycle';
    if (deps.refuses?.(cause === 'cycle' ? 'speed' : 'resume') === true) return false;
    apply({ running, paused: false }, cause);
    return true;
  };
  return {
    // Toggled from what the bar shows, so a pause the clock took by itself ends with one press.
    togglePause: () => {
      if (held() || deps.refuses?.(current().paused ? 'resume' : 'pause') === true) return false;
      apply(toggleGameSpeedPause(current()), 'pause-toggle');
      return true;
    },
    setRunning,
    cycleRunning: () => setRunning(nextRunningSpeed(current())),
    refresh: show,
    restore: (next) => apply(next, null),
  };
}
