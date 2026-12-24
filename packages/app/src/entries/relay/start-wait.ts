import type { RelayClientView } from '@open-northland/net-client';
import { MAX_LOADING_PROGRESS, type ServerMessage } from '@open-northland/net-protocol';
import type { LinkState } from '@open-northland/world/session/worker/net-protocol';
import {
  mountStartRoster,
  type StartRoster,
  type StartRosterRow,
  startRosterRows,
} from '../../view/net/start-roster.js';

type StartClient = Pick<RelayClientView, 'nick' | 'room' | 'clockState' | 'waitingFor'>;

export interface StartWait {
  /** True until the room starts or the wait ends. */
  readonly pending: boolean;
  /** Every relay message, after the client applied it. */
  observe(message: ServerMessage): void;
  /** This client's own boot progress in whole percent. */
  progress(percent: number): void;
  /** The relay link as the worker last reported it; this client's row reads as reconnecting while it is down. */
  link(state: LinkState): void;
  /** Settles once the room starts, or at once while `current` says the waiting world was replaced. */
  untilStart(current: () => boolean): Promise<void>;
  /** A newer world or a closed game: every pending wait settles, the roster stays. */
  release(): void;
  /** The wait is over for good: the roster goes and every pending wait settles. */
  end(): void;
}

/** Keep the room roster through this client's boot, then until the seated players can start. `countingDown`
 *  says a room whose clock still stands already counts to its start, over the uncovered world. */
export function createStartWait(
  client: StartClient,
  mounted: StartRoster = mountStartRoster(),
  countingDown: () => boolean = () => false,
): StartWait {
  let roster: StartRoster | null = mounted;
  let waits: (() => void)[] = [];
  let ownProgress: number | null = null;
  let ownReady = false;
  let heardWaiting = client.waitingFor.length > 0;
  let reconnecting = false;

  const started = (): boolean =>
    (client.clockState !== null || countingDown()) &&
    !client.waitingFor.some((member) => member.reason === 'loading');
  const render = (): void => {
    if (roster === null) return;
    const rows = startRosterRows({
      room: client.room,
      waitingFor: client.waitingFor,
      heardWaiting,
      ownNick: client.nick,
      ownProgress,
    });
    roster.update(reconnecting ? rows.map(reconnectingSelf) : rows);
  };
  const release = (): void => {
    const pending = waits;
    waits = [];
    for (const wait of pending) wait();
  };
  const end = (): void => {
    roster?.dispose();
    roster = null;
    release();
  };
  render();

  return {
    get pending() {
      return roster !== null;
    },
    observe(message): void {
      if (message.kind === 'waiting') heardWaiting = true;
      if (ownReady && started()) end();
      else render();
    },
    progress(percent): void {
      ownProgress = percent;
      render();
    },
    link(state): void {
      const down = state === 'reconnecting';
      if (down === reconnecting) return;
      reconnecting = down;
      render();
    },
    untilStart(current): Promise<void> {
      if (!current()) return Promise.resolve();
      ownReady = true;
      ownProgress = MAX_LOADING_PROGRESS;
      if (started()) {
        end();
        return Promise.resolve();
      }
      render();
      return new Promise((resolve) => waits.push(resolve));
    },
    release(): void {
      ownReady = false;
      ownProgress = null;
      release();
    },
    end,
  };
}

const reconnectingSelf = (row: StartRosterRow): StartRosterRow =>
  row.self ? { ...row, state: 'reconnecting' } : row;
