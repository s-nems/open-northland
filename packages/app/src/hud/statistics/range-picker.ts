import { formatDuration, formatMessage, messages } from '@open-northland/i18n';
import { createSegmented, type SegmentedOption } from '@open-northland/ui/parts/segmented';
import { formatSimMinutes } from '../summary/model.js';
import { rangeOffered, STATISTICS_RANGES_MINUTES, type StatisticsRange } from './reads.js';

/** A range's key in the strip: its minutes, or `all` for the whole game. */
type RangeKey = string;

const WHOLE_GAME_GLYPH = '\u221E';

const keyOf = (range: StatisticsRange): RangeKey => (range === null ? 'all' : String(range));
const KEYS: readonly RangeKey[] = STATISTICS_RANGES_MINUTES.map(keyOf);
const rangeOf = (key: RangeKey): StatisticsRange =>
  STATISTICS_RANGES_MINUTES.find((range) => keyOf(range) === key) ?? null;

/** The range options as the strip shows them at `nowTick`: a range longer than the game so far is
 *  faded with the reason in its tooltip, the whole game is the infinity glyph. */
export function rangeOptions(nowTick: number): Record<RangeKey, SegmentedOption> {
  const copy = messages().hud.statisticsWindow;
  const options: Record<RangeKey, SegmentedOption> = {};
  for (const range of STATISTICS_RANGES_MINUTES) {
    if (range === null) {
      options[keyOf(null)] = { label: WHOLE_GAME_GLYPH, tooltip: copy.rangeWhole };
      continue;
    }
    const offered = rangeOffered(range, nowTick);
    options[keyOf(range)] = {
      label: formatDuration(range, 'short'),
      enabled: offered,
      ...(offered ? {} : { tooltip: formatMessage(copy.rangeTooLong, { time: formatSimMinutes(nowTick) }) }),
    };
  }
  return options;
}

/** The range strip a tab places in its chart's header; every tab's strip shows the window's one range. */
export interface RangePicker {
  readonly element: HTMLElement;
  update(shown: StatisticsRange, nowTick: number): void;
}

export function createRangePicker(onPick: (range: StatisticsRange) => void): RangePicker {
  const copy = messages().hud.statisticsWindow;
  const strip = createSegmented(KEYS, copy.range, (key) => onPick(rangeOf(key)));
  strip.element.classList.add('on-segmented--auto', 'on-stats-range');
  let shownKey = '';
  return {
    element: strip.element,
    update(shown, nowTick) {
      // The options change only when a range starts being offered, so the minute is the key.
      const key = `${keyOf(shown)}|${formatSimMinutes(nowTick)}`;
      if (key === shownKey) return;
      shownKey = key;
      strip.update(rangeOptions(nowTick), keyOf(shown));
    },
  };
}
