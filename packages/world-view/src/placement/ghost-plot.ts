import { type BuildingFootprint, type FootprintCell, footprintCellDx } from '@open-northland/data';
import type { GhostPlot } from '@open-northland/render';

/** The ground a held building standing on `footprint` takes at an anchor node, for the plot under its
 *  ghost, with the ground its later levels grow onto; undefined for a footprint that blocks nothing. */
export type GhostPlotAt = (
  footprint: BuildingFootprint | undefined,
  col: number,
  row: number,
) => GhostPlot | undefined;

/**
 * {@link GhostPlotAt}: the body cells, the level chain's largest body where it outgrows them, and the door
 * point, translated onto the hovered anchor. The last answer is kept, so a cursor resting on a node hands
 * the renderer the same plot each frame.
 */
export function makeGhostPlotAt(): GhostPlotAt {
  let last: {
    footprint: BuildingFootprint | undefined;
    col: number;
    row: number;
    plot: GhostPlot | undefined;
  } | null = null;
  return (footprint, col, row) => {
    if (last !== null && last.footprint === footprint && last.col === col && last.row === row)
      return last.plot;
    const placed = (cells: readonly FootprintCell[]) =>
      cells.map((c) => ({ col: col + footprintCellDx(row, c), row: row + c.dy }));
    const plot =
      footprint === undefined || footprint.blocked.length === 0
        ? undefined
        : {
            cells: placed(footprint.blocked),
            ...(footprint.familyBody.length > footprint.blocked.length
              ? { grown: placed(footprint.familyBody) }
              : {}),
            ...(footprint.door === undefined
              ? {}
              : { door: { col: col + footprintCellDx(row, footprint.door), row: row + footprint.door.dy } }),
          };
    last = { footprint, col, row, plot };
    return plot;
  };
}
