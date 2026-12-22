import { Building, Position, Stockpile } from '../../../components/index.js';
import { heldCells } from './held-cells.js';

/**
 * Every `Stockpile + Position` entity's cell index. A door moves only with a `Building` write, and a
 * stockpile changes node only by re-adding its `Position` (a vehicle's hold is `VehicleStock`, not a
 * stockpile), so the membership journals and the `Building` value journal name every candidate whose key
 * changed. The cache verifier is the tripwire should a stockpile ever move in place.
 */
export const stockpileCells = heldCells({
  name: 'stockpileCells',
  components: [Stockpile, Position],
  inputs: { membership: [Stockpile, Position, Building], values: [Building] },
  holds: (world, _content, e) => world.has(e, Stockpile) && world.has(e, Position),
});
