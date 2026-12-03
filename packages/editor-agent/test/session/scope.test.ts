import { describe, expect, it } from 'vitest';
import { bareId, qualifiedId, resolveScope } from '../../src/session/scope.js';
import { agentModel } from '../support/agent-map.js';

describe('resolveScope', () => {
  const withSubMap = agentModel();
  const alone = agentModel(undefined, { subMaps: false });

  it('needs the scope named on a map with sub-maps and lists the scopes', () => {
    expect(resolveScope(withSubMap, undefined)).toEqual({
      ok: false,
      refusal: { code: 'scopeRequired', message: 'This map has sub-maps: pass scope, one of "main", "s1".' },
    });
    expect(resolveScope(alone, undefined)).toEqual({ ok: true, scope: null });
  });

  it('reads main and a sub-map the map holds, and refuses one it lacks', () => {
    expect(resolveScope(withSubMap, 'main')).toEqual({ ok: true, scope: null });
    expect(resolveScope(withSubMap, 's1')).toEqual({ ok: true, scope: 's1' });
    expect(resolveScope(withSubMap, 's9')).toMatchObject({ ok: false, refusal: { code: 'unknownScope' } });
    expect(resolveScope(alone, 's1')).toMatchObject({ ok: false, refusal: { code: 'unknownScope' } });
  });
});

describe('ids', () => {
  it('qualifies ids only on a map with sub-maps', () => {
    expect(qualifiedId(agentModel(), null, 'r12')).toBe('main:r12');
    expect(qualifiedId(agentModel(), 's1', 'r12')).toBe('s1:r12');
    expect(qualifiedId(agentModel(undefined, { subMaps: false }), null, 'r12')).toBe('r12');
  });

  it('accepts an id bare or qualified by its own scope, and refuses another scope', () => {
    expect(bareId('s1', 'r12')).toEqual({ ok: true, id: 'r12' });
    expect(bareId('s1', 's1:r12')).toEqual({ ok: true, id: 'r12' });
    expect(bareId(null, 'main:p3')).toEqual({ ok: true, id: 'p3' });
    expect(bareId(null, 's1:p3')).toMatchObject({ ok: false, refusal: { code: 'otherScope' } });
  });
});
