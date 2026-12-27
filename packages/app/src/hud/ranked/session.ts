import type { RankedDecision, RankedResult, RankedSession } from '@open-northland/net-client';
import type { RankedChange, RankedReason } from '@open-northland/net-protocol';

/** The ranked room and match as they stand. The accounts server, which settles a match after a check, knows
 *  no places, so its word on the points has none, and three reasons of its own: `operator`, `differed` for a
 *  loser whose game was not the recorded one, and `voided` for a match the operator took back. */
export interface MatchSession extends Omit<RankedSession, 'result' | 'decided'> {
  readonly decided:
    | (Omit<RankedDecision, 'reason'> & {
        readonly reason: RankedReason | 'operator' | 'differed' | 'voided';
      })
    | null;
  readonly result:
    | (Omit<RankedResult, 'changes'> & {
        readonly changes?: readonly (Omit<RankedChange, 'place'> & { readonly place: number | null })[];
      })
    | null;
}
