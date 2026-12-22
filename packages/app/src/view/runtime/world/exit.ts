/** The ways out of the running world, one at a time: each waits on the recording while the menus that
 *  offer the others stay live. */
export interface WorldExit {
  /**
   * Leaves the world: `ready` prepares what the way out leads to, the clock holds still, the session is
   * recorded, then `go` hands the document over. Null, having done nothing, while another way out is
   * under way. When `ready` or `go` fails the world stays, its clock as it stood and its ways out free
   * again; the caller answers the rejection.
   */
  leave<S, T>(ready: () => S | Promise<S>, go: (readied: S) => Promise<T>): Promise<T> | null;
}

export function createWorldExit(deps: {
  readonly hold: () => void;
  readonly release: () => void;
  /** Records the session; it must settle, whatever the session answers. */
  readonly record: () => Promise<void>;
}): WorldExit {
  let underWay = false;
  const run = async <S, T>(ready: () => S | Promise<S>, go: (readied: S) => Promise<T>): Promise<T> => {
    try {
      const readied = await ready();
      deps.hold();
      await deps.record();
      return await go(readied);
    } catch (error) {
      deps.release();
      underWay = false;
      throw error;
    }
  };
  return {
    leave(ready, go) {
      if (underWay) return null;
      underWay = true;
      return run(ready, go);
    },
  };
}
