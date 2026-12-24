import type { CounterModel } from '@open-northland/ui/parts/counter';
import type { SegmentedOption } from '@open-northland/ui/parts/segmented';

/** Spread over a counter's model: both arrows faded with the reason while the seat's orders are refused. */
export function counterRefusal(reason: string | undefined): Partial<CounterModel> {
  return reason === undefined
    ? {}
    : { lessTooltip: reason, moreTooltip: reason, lessEnabled: false, moreEnabled: false };
}

/** A strip option, faded with the reason while the seat's orders are refused. */
export function orderOption(option: SegmentedOption, reason: string | undefined): SegmentedOption {
  return reason === undefined ? option : { ...option, enabled: false, tooltip: reason };
}
