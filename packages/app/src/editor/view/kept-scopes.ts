import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';

/** A drawing of the main map or one sub-map that can wait, still following its documents, while another
 *  scope shows. */
export interface KeptScope {
  readonly subMap: SubMapId | null;
  /** Whether its drawing lost its GPU context and has not got it back. */
  contextLost(): boolean;
  dispose(): void;
}

/**
 * The scope a view left for another, kept so the way back shows it without building it again. One
 * waits at a time beside the one being shown, and one whose terrain is replaced or whose sub-map leaves
 * the map goes, since nothing it drew of its size holds. One whose context is lost goes on the way
 * back, which builds it anew: no view waits for a restore while it is kept.
 */
export interface KeptScopes<Scope extends KeptScope> {
  /** Keeps `scope` as the view leaves it for `next`; the one kept before goes unless it draws `next`. */
  park(scope: Scope, next: SubMapId | null): void;
  /** The scope kept for `subMap`, which the caller now owns; null for none or one that lost its
   *  context. */
  take(subMap: SubMapId | null): Scope | null;
  /** Lets every kept scope go. */
  drop(): void;
  /** Lets every kept scope go and stops following the map. */
  dispose(): void;
}

export function keptScopes<Scope extends KeptScope>(model: Pick<MapModel, 'listen'>): KeptScopes<Scope> {
  const kept = new Map<SubMapId | null, Scope>();
  const release = (subMap: SubMapId | null): void => {
    const scope = kept.get(subMap);
    if (scope === undefined) return;
    kept.delete(subMap);
    scope.dispose();
  };
  const drop = (): void => {
    for (const subMap of [...kept.keys()]) release(subMap);
  };
  const stop = model.listen((change) => {
    if (change.kind === 'terrain' || change.kind === 'subMap') release(change.subMap);
  });
  return {
    park(scope, next) {
      for (const subMap of [...kept.keys()]) if (subMap !== next) release(subMap);
      kept.set(scope.subMap, scope);
    },
    take(subMap) {
      const scope = kept.get(subMap) ?? null;
      if (scope?.contextLost()) {
        release(subMap);
        return null;
      }
      kept.delete(subMap);
      return scope;
    },
    drop,
    dispose() {
      drop();
      stop();
    },
  };
}
