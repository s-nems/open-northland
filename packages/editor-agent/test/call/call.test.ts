import { describe, expect, it } from 'vitest';
import { openCall, refusedOnMap } from '../../src/call/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentPorts } from '../support/agent-map.js';

describe('openCall', () => {
  it('heads a scope refusal with the map and its rev while a map is open', () => {
    const opened = openCall(agentPorts(), createAgentSession(), undefined);
    expect(opened).toMatchObject({
      ok: false,
      reply: {
        isError: true,
        text: 'map "Dolina" | rev 0\nscopeRequired  This map has sub-maps: pass scope, one of "main", "s1".',
      },
    });
    expect(refusedOnMap(agentPorts(null), createAgentSession(), 'badArgument  x').text).toBe(
      'badArgument  x',
    );
  });
});
