import type { CampaignPut, CampaignStore } from '@open-northland/content/campaign/store';
import type { AssetId } from '@open-northland/data';
import type { SaveStamp } from '@open-northland/editor/io';
import type { CampaignDocument, MapAssetFile } from '@open-northland/map-format';
import { saved } from './draft.js';

/** How long the campaign rests after a change before it saves, in ms: an editor design value. */
const SAVE_DELAY_MS = 400;

/** The campaign open in the editor, which saves itself after every change. */
export interface CampaignSaver {
  readonly campaign: CampaignDocument;
  /** Takes the changed campaign, with the file of a picture it brings. */
  change(next: CampaignDocument, picture?: { readonly id: AssetId; readonly file: MapAssetFile }): void;
  /** Whether the campaign holds a change the store does not. */
  readonly unsaved: boolean;
  /** How the last write was refused; null after one that went in. */
  readonly refusal: Exclude<CampaignPut, 'stored'> | null;
  /** Saves what is not saved yet; whether the store holds the campaign as it stands. */
  settled(): Promise<boolean>;
}

export function createCampaignSaver(deps: {
  readonly store: CampaignStore;
  readonly campaign: CampaignDocument;
  /** Whether the store holds the campaign already. */
  readonly held: boolean;
  readonly stamp: () => SaveStamp;
  /** Told how each write ended. */
  readonly wrote: (outcome: CampaignPut) => void;
}): CampaignSaver {
  let { campaign } = deps;
  /** The document as the store last took it, null before its first write. */
  let stored: CampaignDocument | null = deps.held ? campaign : null;
  const pictures = new Map<AssetId, MapAssetFile>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();
  let refusal: Exclude<CampaignPut, 'stored'> | null = null;

  const write = async (): Promise<void> => {
    if (campaign === stored) return;
    const taken = campaign;
    const next = stored === null ? taken : saved(taken, deps.stamp());
    const brought = new Map(pictures);
    const outcome = await deps.store.put(next, brought, stored);
    refusal = outcome === 'stored' ? null : outcome;
    if (outcome === 'stored') {
      stored = next;
      for (const id of brought.keys()) pictures.delete(id);
      // A change made while the store wrote goes on over the revision it wrote.
      campaign = campaign === taken ? next : { ...campaign, identity: next.identity };
    }
    deps.wrote(outcome);
  };
  const flush = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    writing = writing.then(write);
    return writing;
  };
  return {
    get campaign() {
      return campaign;
    },
    get unsaved() {
      return campaign !== stored;
    },
    get refusal() {
      return refusal;
    },
    change(next, picture) {
      if (next === campaign) return;
      campaign = next;
      if (picture !== undefined) pictures.set(picture.id, picture.file);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    async settled() {
      await flush();
      return campaign === stored;
    },
  };
}
