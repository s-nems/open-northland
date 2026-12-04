import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { builtFromCurrent } from '../view/world/documents.js';
import type { EditorWorldContent } from '../view/world/rebuild.js';
import { type StartedWorld, startWorld } from '../view/world/start.js';
import type { PlacedWorld } from './view.js';

/** The worlds of scopes no view shows, which the agent places on; `C` is what they are built on. */
export interface ScopeWorlds<C = EditorWorldContent> {
  /** The world of `scope`'s documents as they stand, built on `content`; null when they build none. */
  current(scope: SubMapId | null, content: C): Promise<PlacedWorld | null>;
  /** Lets the world of `scope` go, as once a view shows it. */
  release(scope: SubMapId | null): void;
  /** Lets the world held go, whatever its scope; a later `current` builds anew. */
  dispose(): void;
}

/** A worker building one scope's worlds, and what resolves once it is let go. */
interface HeldScope {
  readonly scope: SubMapId | null;
  readonly content: EditorWorldContent;
  readonly started: StartedWorld;
  readonly gone: Promise<null>;
  readonly end: () => void;
}

/**
 * Each scope's world built in a worker of its own, as a view builds the world it shows, one scope at a
 * time: asking for another scope ends the worker of the one before, and a world that lags its
 * documents is built again from what they changed. A worker let go answers null to what waits on it.
 */
export function workerScopeWorlds(model: MapModel, start: typeof startWorld = startWorld): ScopeWorlds {
  let held: HeldScope | null = null;
  const release = (): void => {
    held?.started.host.dispose();
    held?.end();
    held = null;
  };
  const hold = (scope: SubMapId | null, content: EditorWorldContent): HeldScope => {
    let end = (): void => undefined;
    const gone = new Promise<null>((resolve) => {
      end = () => resolve(null);
    });
    const started = start(model, scope, content.ir, content.content, () => undefined);
    return { scope, content, started, gone, end };
  };
  return {
    async current(scope, content) {
      if (held !== null && (held.scope !== scope || held.content !== content)) release();
      held ??= hold(scope, content);
      const { started, gone } = held;
      const first = await Promise.race([
        started.first.then(
          () => true,
          () => false,
        ),
        gone,
      ]);
      if (first !== true) {
        if (held?.started === started) release();
        return null;
      }
      const newest = started.newest();
      if (newest !== null && builtFromCurrent(model, scope, newest.documents)) return newest;
      started.host.request();
      return Promise.race([started.host.idle().then(() => started.newest()), gone]);
    },
    release(scope) {
      if (held?.scope === scope) release();
    },
    dispose: release,
  };
}
