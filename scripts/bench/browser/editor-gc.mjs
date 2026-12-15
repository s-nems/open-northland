/** The page thread's JS allocation and garbage collection over a span of `npm run bench:editor`, from
 *  V8's GC trace events. */
import { gcSpan } from './editor-plan.mjs';

/** The trace category V8's `MinorGC` and `MajorGC` events come in, with the heap's used size before and
 *  after each; it records little else. */
const GC_TRACE_CATEGORIES = ['v8'];

/**
 * Starts tracing the page's collections over `cdp`, the heap's used size read at the start. `stop` reads
 * it again at the end and answers {@link gcSpan}'s numbers of the page thread.
 */
export async function startGcTrace(cdp) {
  const events = [];
  const collect = ({ value }) => {
    for (const event of value) events.push(event);
  };
  cdp.on('Tracing.dataCollected', collect);
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: GC_TRACE_CATEGORIES },
  });
  const { usedSize: startBytes } = await cdp.send('Runtime.getHeapUsage');
  return {
    async stop() {
      const { usedSize: endBytes } = await cdp.send('Runtime.getHeapUsage');
      const complete = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
      await cdp.send('Tracing.end');
      await complete;
      cdp.off('Tracing.dataCollected', collect);
      return gcSpan(events, startBytes, endBytes);
    },
  };
}
