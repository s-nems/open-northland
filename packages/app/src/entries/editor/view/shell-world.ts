import type { MapScopeModel } from '@open-northland/editor/model';
import { type HeadquartersTest, headquartersOf } from '@open-northland/editor/players';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ShellWorld } from '../shell/index.js';
import type { ShownWorld } from './drawn-world.js';
import { createHexNames } from './hex-names.js';
import type { MapScene } from './scene.js';

export interface ShellWorldDeps {
  /** The main map or the sub-map the view shows. */
  readonly scope: MapScopeModel;
  readonly words: EditorMessages;
  readonly hexNaming: MapScene['hexNaming'];
  /** The label of the landscape graphic of content index `index`, null for one the catalogue lacks. */
  readonly graphicLabel: (index: number) => string | null;
  readonly isHeadquarters: HeadquartersTest;
  readonly ownerColour: (player: number) => number;
}

/** The world the view shows as the shell reads it: its facts of every node, their names, and the starts
 *  of the players in the match. */
export function shellWorldOf(shown: ShownWorld, deps: ShellWorldDeps): ShellWorld {
  const { script } = deps.scope;
  return {
    snapshot: shown.snapshot,
    hexes: shown.world.hexes,
    groundEdges: shown.world.groundEdges,
    hexNames: createHexNames({
      ...deps.hexNaming(shown),
      words: deps.words,
      graphicLabel: deps.graphicLabel,
    }),
    // A closed player is not in the match, so its start is not either.
    starts: script.seats.flatMap((entry) => {
      const headquarters = headquartersOf(script.units, entry.seat, deps.isHeadquarters);
      return entry.control === 'none' || headquarters === undefined
        ? []
        : [
            {
              seat: entry.seat,
              hx: headquarters.hx,
              hy: headquarters.hy,
              colour: deps.ownerColour(entry.seat),
            },
          ];
    }),
  };
}
