export interface PalettedSheetRequest {
  readonly id: number;
  /** The indexed sheet's absolute URL. */
  readonly url: string;
  /** The stem's base64 palette, as its manifest carries it, for a coloured page; absent asks for the
   *  sheet's index and coverage bytes. */
  readonly palette?: string;
  /** Asks for a picture's red channel instead, as a canvas reads the browser's decode of it. */
  readonly red?: true;
}

/** What a request asks of its sheet beside the URL. */
export type SheetAsk = Omit<PalettedSheetRequest, 'id' | 'url'>;

/** One byte a texel of a picture, row-major. */
export interface PictureChannel {
  readonly values: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** A sheet's pixels as stored: palette index then coverage, two bytes a texel, row-major. */
export interface IndexedSheetPixels {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** What a request answers: a coloured page, the sheet's own bytes, or a picture's red channel. */
export type PalettedSheetPayload =
  | { readonly bitmap: ImageBitmap }
  | { readonly indexed: IndexedSheetPixels }
  | { readonly red: PictureChannel };

export type PalettedSheetReply =
  | ({ readonly id: number } & PalettedSheetPayload)
  | { readonly id: number; readonly error: string };
