import { describe, expect, it } from 'vitest';
import { rankedRelayAt, relayAddressKey } from '../../../src/index.js';

describe('the address of an official relay', () => {
  const relays = [
    { id: 'eu', url: 'wss://eu.example.org' },
    { id: 'na', url: 'wss://na.example.org/relay' },
    { id: 'home', url: 'ws://127.0.0.1:8811' },
  ];
  const at = (address: string) => rankedRelayAt(relays, address)?.id ?? null;

  it('is known in every spelling that leads to it', () => {
    for (const address of [
      'wss://eu.example.org',
      'wss://eu.example.org/',
      ' WSS://EU.Example.org:443/ ',
      'wss://eu.example.org//',
    ]) {
      expect(at(address), address).toBe('eu');
    }
    expect(at('wss://na.example.org/relay/')).toBe('na');
    expect(at('ws://127.0.0.1:8811/')).toBe('home');
  });

  it('is no other one, however alike', () => {
    for (const address of [
      // Without TLS anybody on the way can answer in the relay's place.
      'ws://eu.example.org',
      'wss://eu.example.org:8443',
      'wss://eu.example.org.evil.example',
      'wss://eu.example.org@evil.example',
      'wss://me:secret@eu.example.org',
      'wss://evil.example/?wss://eu.example.org',
      'wss://eu.example.org/other',
      'wss://eu.example.org/?to=elsewhere',
      'wss://na.example.org',
      'wss://na.example.org/Relay',
      'ws://localhost:8811',
      'https://eu.example.org',
      'eu',
      '',
    ]) {
      expect(at(address), address).toBeNull();
    }
    expect(relayAddressKey('no address')).toBeNull();
  });
});
