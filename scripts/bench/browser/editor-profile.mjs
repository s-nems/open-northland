/** CPU profiles of a `bench:editor` part for `ON_BENCH_EDITOR_PROFILE`: the page thread's, and each
 *  dedicated worker's the page starts during the part, from the worker's first module on. */
import { onEditorNavigation } from './editor-page.mjs';

/** The CPU profile's sampling interval in microseconds: fine enough for a single input's tasks. */
const PROFILE_INTERVAL_US = 500;

/**
 * Starts the profiles over the page's CDP session. Workers attach paused through auto-attach, start
 * their profiler and run on; a navigation the bench makes collects them before it ends them. A worker
 * that ends otherwise, or one a worker starts, is not recorded.
 */
export async function startProfiles(cdp) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: PROFILE_INTERVAL_US });
  await cdp.send('Profiler.start');
  let nextId = 1;
  const replies = new Map();
  const workers = new Map();
  const collected = [];
  let lost = 0;
  const send = (sessionId, method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      replies.set(id, { resolve, reject });
      const message = JSON.stringify({ id, method, params });
      cdp.send('Target.sendMessageToTarget', { sessionId, message }).catch(reject);
    });
  const received = ({ message }) => {
    const reply = JSON.parse(message);
    const waiting = replies.get(reply.id);
    if (waiting === undefined) return;
    replies.delete(reply.id);
    if (reply.error === undefined) waiting.resolve(reply.result);
    else waiting.reject(new Error(reply.error.message));
  };
  const attached = async ({ sessionId, targetInfo, waitingForDebugger }) => {
    try {
      if (targetInfo.type !== 'worker') return;
      await send(sessionId, 'Profiler.enable');
      await send(sessionId, 'Profiler.setSamplingInterval', { interval: PROFILE_INTERVAL_US });
      await send(sessionId, 'Profiler.start');
      workers.set(sessionId, targetInfo.url);
    } finally {
      if (waitingForDebugger) await send(sessionId, 'Runtime.runIfWaitingForDebugger').catch(() => {});
    }
  };
  const detached = ({ sessionId }) => {
    if (workers.delete(sessionId)) lost++;
  };
  const collect = async () => {
    for (const [sessionId, url] of workers) {
      workers.delete(sessionId);
      try {
        collected.push({ url, profile: (await send(sessionId, 'Profiler.stop')).profile });
      } catch {
        lost++;
      }
    }
  };
  cdp.on('Target.receivedMessageFromTarget', received);
  cdp.on('Target.attachedToTarget', attached);
  cdp.on('Target.detachedFromTarget', detached);
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: false });
  onEditorNavigation(collect);
  return {
    /** The page thread's profile, every collected worker's with its script URL, and how many were lost. */
    async stop() {
      onEditorNavigation(null);
      const { profile } = await cdp.send('Profiler.stop');
      await collect();
      await cdp.send('Target.setAutoAttach', {
        autoAttach: false,
        waitForDebuggerOnStart: false,
        flatten: false,
      });
      cdp.off('Target.attachedToTarget', attached);
      cdp.off('Target.detachedFromTarget', detached);
      cdp.off('Target.receivedMessageFromTarget', received);
      return { page: profile, workers: collected, lost };
    },
  };
}

/** A worker profile's file name: the part, the worker's order and its script's name. */
export function workerProfileName(part, at, url) {
  const script = (url.split('?')[0]?.split('/').pop() ?? '').replace(/[^\w.-]+/g, '-');
  return `${part}.worker-${at + 1}${script === '' ? '' : `-${script}`}.cpuprofile`;
}
