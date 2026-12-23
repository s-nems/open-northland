import { describe, expect, it } from 'vitest';
import { type DiagEntry, DiagLog } from '../src/log.js';

describe('DiagLog', () => {
  it('retains entries in order and drops the oldest beyond ringCapacity', () => {
    const log = new DiagLog({ ringCapacity: 3, consoleLevel: 'silent' });
    for (let i = 0; i < 5; i++) log.info('test', `message ${i}`);
    expect(log.entries().map((e) => e.message)).toEqual(['message 2', 'message 3', 'message 4']);
  });

  it('produces JSON-serializable entries, normalizing Error data to a plain object', () => {
    const log = new DiagLog({ consoleLevel: 'silent', now: () => 42 });
    log.warn('content', 'atlas failed', new Error('boom'));
    log.info('boot', 'environment', { href: 'http://x/', dpr: 2 });
    const revived = JSON.parse(JSON.stringify(log.entries())) as DiagEntry[];
    expect(revived).toHaveLength(2);
    expect(revived[0]).toMatchObject({
      timeMs: 42,
      channel: 'content',
      level: 'warn',
      message: 'atlas failed',
      data: { name: 'Error', message: 'boom' },
    });
    expect((revived[0]?.data as { stack?: string } | undefined)?.stack).toBeTypeOf('string');
    expect(revived[1]?.data).toEqual({ href: 'http://x/', dpr: 2 });
  });
});
