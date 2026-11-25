import { MetaDocument, ScriptDocument, writeMapDocument } from '@open-northland/data/map-format';

/** `script` written in canonical form and read back: equal to `script` exactly when an edit left it
 *  valid and canonical, with no field the writer drops or a set it reorders. */
export function canonicalScript(script: ScriptDocument): ScriptDocument {
  return ScriptDocument.parse(JSON.parse(writeMapDocument(ScriptDocument, script)));
}

/** `meta` written in canonical form and read back, as {@link canonicalScript} reads a script. */
export function canonicalMeta(meta: MetaDocument): MetaDocument {
  return MetaDocument.parse(JSON.parse(writeMapDocument(MetaDocument, meta)));
}
