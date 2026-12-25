/** Marks not confirmed yet go out this long before the relay stops waiting: time for a slow link. */
const LAST_CALL_MS = 1500;
const CLOCK_STEP_MS = 250;

interface VetoesDeps {
  readonly send: (struck: readonly string[]) => void;
  /** Other maps are marked, or the marks went out. */
  readonly onChanged: () => void;
  /** How long there is still to choose. */
  readonly onTick: (leftMs: number) => void;
  readonly now?: () => number;
}

/** The maps this player strikes out, in secret: what is marked here is told to the relay alone. */
export function vetoes({ send, onChanged, onTick, now = () => performance.now() }: VetoesDeps) {
  let struck: ReadonlySet<string> = new Set();
  let most = 0;
  let endsAt: number | null = null;
  /** Sent, from here or, as the relay says, before this page had the room. */
  let sent = true;

  function finish(choice: ReadonlySet<string>): void {
    if (sent) return;
    sent = true;
    struck = choice;
    send([...choice]);
    onChanged();
  }
  function tick(): void {
    if (endsAt === null) return;
    const left = Math.max(0, endsAt - now());
    onTick(left);
    if (left <= LAST_CALL_MS && struck.size > 0) finish(struck);
  }
  const timer = setInterval(tick, CLOCK_STEP_MS);
  return {
    get struck(): ReadonlySet<string> {
      return struck;
    },
    get sent(): boolean {
      return sent;
    },
    /** Whether no further map can be marked. */
    get full(): boolean {
      return struck.size >= most;
    },
    /** The phase begins, with nothing marked. */
    open(limit: number): void {
      struck = new Set();
      sent = false;
      most = limit;
    },
    update(phaseEndsAt: number | null, decided: boolean): void {
      endsAt = phaseEndsAt;
      if (decided) sent = true;
      tick();
    },
    toggle(mapId: string): void {
      if (sent) return;
      const next = new Set(struck);
      if (!next.delete(mapId) && next.size < most) next.add(mapId);
      struck = next;
      onChanged();
    },
    confirm: () => finish(struck),
    strikeNone: () => finish(new Set()),
    dispose: () => clearInterval(timer),
  };
}
export type Vetoes = ReturnType<typeof vetoes>;
