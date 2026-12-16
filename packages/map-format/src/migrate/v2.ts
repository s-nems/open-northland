import type { FormatStep, StepScope } from './steps.js';

const FROM = 1;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Format 2 only adds to format 1 (MAP-FORMAT.md "Version" lists what), so a format 1 document is a
 *  format 2 document that names none of it, and only the headers change. A header that names another
 *  format is left for the parse stage to refuse. */
function liftScope(scope: StepScope): StepScope {
  return Object.fromEntries(
    Object.entries(scope).map(([name, document]) => [
      name,
      isRecord(document) && isRecord(document.header) && document.header.format === FROM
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
