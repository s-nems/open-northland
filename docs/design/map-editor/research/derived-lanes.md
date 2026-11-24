# Derived terrain lanes: what a byte-level check shows

The editor has to recompute the lanes a map stores as final values. Candidate rules for each were
tested against the 130 `map.dat` files of an owned installation: recompute the lane from the lanes it
depends on, compare byte for byte. The rates below are those experiments. They prove a rule
reproduces the stored data, not that it is how the original computes it.

The check scripts were throwaway. Each rule must be written again here as project code with a
synthetic test and a real-content comparison before the editor relies on it; nothing may be copied
from another implementation (`docs/LEGAL.md`, "Independent implementation").

| Lane | Rule that reproduces it | Result on 130 maps |
| --- | --- | --- |
| `embr` brightness | A weighted difference of three neighbouring heights on the staggered grid around neutral 127, compressed at both ends of the range; a cell next to a triangle of logic type 0 is black, which is the whole border fade | exact on 129, 99.85% on the last |
| `lmpr` roughness | Floor of the mean of a per-logic-type cost over the land triangles touching the node; water and road nodes take 1, void 0 | exact on 105, at least 99.66% on the rest |
| `lmms` band | Distance, capped at 7, from the nearest node that is void, blocked, at a continent edge or beside one | exact on 109, at least 97.94% on the rest |
| `lmro` | Set where the `emmi` infrastructure lane is not zero | exact on 130 |
| `lmco` continents | Flood fill over nodes typed land, void or water by their triangles; a region under 20 nodes is void | same partition up to renumbering on 100, at least 98.97% of nodes on the rest; the ids themselves match on only 49 |
| `emt1..emt4` transitions | Each triangle corner takes the highest-priority ground kind around it, from a fixed priority list, in up to two layers; the record is one of the first two of that kind | median 98.62% over the 126 maps with overlays, 10th percentile 70.8%, worst 2.7% |

What this settles:

- Brightness, roughness, the `lmms` band and the continent partition can be recomputed by the editor
  around an edit and will agree with what original maps already hold.
- The `emt` lane value's `v % 6` is a mask of which of the triangle's three corners the overlay
  covers, and maps use the first two records of a kind about equally with no pattern by position.
  `docs/formats/MAPDAT.md` describes it only as a pair index.
- Continent ids and their anchor points in the original depend on the order the map was edited in,
  so only the partition is reproducible. Whether anything needs the original ids is unknown.

What stays open:

- The transition rule is a usable editor rule, not the original's: one map in ten matches under
  71%. The cause on the low maps (another priority order, or hand-placed overlays) is not known.
  It needs the ground-kind table of `transitions.cif`, which the generated content does not carry.
- The walk-sector tables, the `emm1` lane and the `lmlt` lane were not tested.
- Roads: the `emmi` lane is dropped at import today, and roughness depends on it.
- `docs/formats/MAPDAT.md` says the fish table's tail value is 500 throughout. Measured tails run
  0 to 260 and 34 maps carry populated slots past the tail. The decoder reads the right swarms on
  all 130 maps; only the sentence is wrong.
