import { describe, expect, it } from 'vitest';
import { IR_VERSION, parseContentSet, parseGeneratedContentSet, StaleContentError } from '../../src/index.js';

function manifest(version: unknown) {
  return { version, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' };
}

function contentSet(version: unknown): Record<string, unknown> {
  return {
    manifest: manifest(version),
    goods: [],
    jobs: [],
    buildings: [],
  };
}

/** The gate every loader inherits: `parseContentSet` is the one seam they all go through. */
describe('the IR version gate', () => {
  it('rejects an older stamp with an expected/actual message', () => {
    expect(() => parseContentSet(contentSet(IR_VERSION - 1))).toThrow(
      `content reports ${IR_VERSION - 1}, this build reads ${IR_VERSION}`,
    );
  });

  it('rejects a missing or non-numeric stamp', () => {
    expect(() => parseContentSet(contentSet(undefined))).toThrow('IR version mismatch');
    expect(() => parseContentSet(contentSet(String(IR_VERSION)))).toThrow('IR version mismatch');
  });
});

describe('the generated-content lane gate', () => {
  // The parsed set materializes every lane, the shape the pipeline writes.
  const generated: Record<string, unknown> = parseContentSet(contentSet(IR_VERSION));

  it('rejects a document missing a lane instead of defaulting it', () => {
    const { tribes: _tribes, sounds: _sounds, ...older } = generated;
    expect(() => parseGeneratedContentSet(older)).toThrow(
      new StaleContentError('generated content lacks tribes, sounds: regenerate it with this build'),
    );
  });

  it('rejects a document from an earlier pipeline as stale content, before its lanes', () => {
    const { tribes: _tribes, ...older } = generated;
    const stamped = { ...older, manifest: manifest(IR_VERSION - 1) };
    expect(() => parseGeneratedContentSet(stamped)).toThrow(StaleContentError);
    expect(() => parseGeneratedContentSet(stamped)).toThrow(
      `reports IR ${IR_VERSION - 1}, this build reads ${IR_VERSION}`,
    );
  });

  it('leaves a malformed stamp to the schema error', () => {
    const unstamped = { ...generated, manifest: manifest(String(IR_VERSION)) };
    expect(() => parseGeneratedContentSet(unstamped)).not.toThrow(StaleContentError);
    expect(() => parseGeneratedContentSet(unstamped)).toThrow('IR version mismatch');
  });
});
