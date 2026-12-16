/** The shape of the Knowledge window's articles, as every language's texts write them. */
export type ArticleDataBlock = 'armour' | 'experience' | 'homes' | 'jobs' | 'matrix';

export interface ArticleTable {
  readonly head: readonly string[];
  readonly rows: readonly (readonly (number | string)[])[];
  /** Column indexes that hold numbers and align right. */
  readonly num?: readonly number[];
  readonly foot?: string;
  /** Puts a search field over the rows; a string is the field's placeholder. */
  readonly filter?: boolean | string;
}

export interface ArticleFigure {
  readonly id: string;
  readonly caption?: string;
}

export type ArticleBlock =
  | { readonly h: string }
  | { readonly p: string }
  | { readonly table: ArticleTable }
  | { readonly list: readonly string[] }
  | { readonly steps: readonly string[] }
  | { readonly data: ArticleDataBlock }
  | { readonly faq: readonly (readonly [question: string, answer: string])[] }
  | { readonly figure: ArticleFigure };

export interface Article {
  readonly id: string;
  readonly name: string;
  readonly lead?: string;
  readonly blocks: readonly ArticleBlock[];
  /** `kind:id` links, as `data-go` takes them. */
  readonly see?: readonly string[];
}

export interface ArticleGroup {
  readonly group: string;
  readonly items: readonly Article[];
}

export interface ArticleModule {
  readonly ARTICLES: readonly ArticleGroup[];
}
