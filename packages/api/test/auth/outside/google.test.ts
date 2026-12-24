import { describe, expect, it } from 'vitest';
import { OutsideServices } from '../../support/outside-services.js';

const SECRETS = { state: 'state', verifier: 'v'.repeat(43), nonce: 'nonce' };
const PERSON = { id: '1001' };

describe('GoogleProvider', () => {
  /** Signs the person in and asks who they are, with what Google states changed. */
  const identify = async (claims: Readonly<Record<string, unknown>>) => {
    const services = new OutsideServices();
    const [google] = services.providers('google');
    const back = services.signIn(google?.signInUrl(SECRETS) ?? '', PERSON);
    services.claims = claims;
    return google?.identify(new URLSearchParams(back.split('?')[1]).get('code') ?? '', SECRETS);
  };

  it('believes only a fresh statement of Google, made for this client and this sign-in', async () => {
    expect((await identify({}))?.subject).toBe(PERSON.id);
    const wrong = [
      { iss: 'https://accounts.example' },
      { aud: 'another-client' },
      { nonce: 'another' },
      { exp: Date.now() / 1000 - 1 },
      { sub: '' },
      { sub: 1001 },
    ];
    for (const claims of wrong) {
      await expect(identify(claims), JSON.stringify(claims)).rejects.toThrow(/id_token|sub/);
    }
  });
});
