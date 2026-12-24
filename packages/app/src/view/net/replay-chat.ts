import type { NetChatLine } from '../../hud/network/model.js';
import { mountChatPanel, navBeamBox } from './chat-panel.js';

export interface ReplayChatDeps {
  /** The recorded room's lines, in the order they were said. */
  readonly lines: readonly NetChatLine[];
  /** The recording's last tick, on which the lines said after it come up too. */
  readonly untilTick: number;
  /** The HUD's scale: client px per design px. */
  readonly scale: () => number;
  readonly paused: () => boolean;
  /** Wall ms; default `performance.now`. */
  readonly now?: () => number;
}

export interface ReplayChat {
  /** Once a frame, with the tick the playback stands at. */
  frame(tick: number): void;
  dispose(): void;
}

/** A recorded room's chat in the log a live game shows it in, read-only: each line comes up at the tick
 *  it was said on, the ones said before the game's clock ran at once. */
export function mountReplayChat(deps: ReplayChatDeps): ReplayChat {
  const { lines, untilTick } = deps;
  const now = deps.now ?? (() => performance.now());
  // What the lines linger by: it stands with the playback, so a pause leaves them up to be read.
  let watchedMs = 0;
  let lastFrameAt = now();
  const panel = mountChatPanel({
    scale: deps.scale,
    beam: () => navBeamBox(deps.scale()),
    now: () => watchedMs,
  });
  const saidBy = (line: NetChatLine | undefined, tick: number): boolean =>
    line !== undefined && Math.min(line.tick ?? 0, untilTick) <= tick;
  let count = 0;
  let said: readonly NetChatLine[] = [];
  return {
    frame(tick): void {
      const at = now();
      if (!deps.paused()) watchedMs += at - lastFrameAt;
      lastFrameAt = at;
      const before = count;
      while (saidBy(lines[count], tick)) count++;
      // A playback set back takes the lines of its future down again.
      while (count > 0 && !saidBy(lines[count - 1], tick)) count--;
      if (count !== before) said = lines.slice(0, count);
      panel.refresh(said, count);
    },
    dispose: panel.dispose,
  };
}
