import type { FormatStep, StepScope } from './steps.js';

const FROM = 1;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Format 2 adds optional fields only (the seat of a `showPage` line, a rule's `objectiveSeat`); a
 *  format 1 document is a format 2 document that names none, so only the headers change. */
function liftScope(scope: StepScope): StepScope {
  return Object.fromEntries(
    Object.entries(scope).map(([name, document]) => [
      name,
      isRecord(document) && isRecord(document.header)
        ? { ...document, header: { ...document.header, format: FROM + 1 } }
        : document,
    ]),
  );
}

export const V2_STEP: FormatStep = {
  from: FROM,
  lift: ({ main, subMaps }) => ({
    main: liftScope(main),
    subMaps: new Map([...subMaps].map(([id, scope]) => [id, liftScope(scope)])),
  }),
};
