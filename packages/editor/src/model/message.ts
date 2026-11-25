/** A key of the app's editor catalogue with its parameters; the package holds no interface text. */
export interface CatalogueText {
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
}
