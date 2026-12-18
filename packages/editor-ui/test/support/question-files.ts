import type { AssetId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { messages } from '@open-northland/i18n';
import { isPictureAsset } from '@open-northland/map-format';
import type { EditorMessages } from '../../src/i18n/index.js';
import type { QuestionFiles } from '../../src/stages/rules/signals/question-form.js';
import type { SlotListener } from '../../src/stages/texts/files/panel.js';
import type { QuestionSlotPlace, SlotPlace } from '../../src/stages/texts/files/session.js';

/** A stand-in for the Texts stage's files, as a question's picture slot reads them: the model's pictures
 *  by their labels, each upload asked for, and a refusal the test makes land on a slot. */
export interface FakeQuestionFiles {
  readonly files: QuestionFiles;
  /** Each file the slot asked to upload, with its place. */
  readonly uploads: readonly { readonly name: string; readonly place: SlotPlace }[];
  /** Each place whose refusals the slot dismissed. */
  readonly dismissed: readonly SlotPlace[];
  /** An upload into `place` was refused for `text`: the slot shows it and is told. */
  refuse(place: QuestionSlotPlace, text: string): void;
}

export function fakeQuestionFiles(model: MapModel, words: EditorMessages): FakeQuestionFiles {
  const uploads: { name: string; place: SlotPlace }[] = [];
  const dismissed: SlotPlace[] = [];
  const listeners = new Set<SlotListener>();
  let refusals: string[] = [];
  const files: QuestionFiles = {
    context: () => ({
      words: words.texts.files,
      listJoiner: words.shell.listJoiner,
      names: messages().mainMenu.settings.languageNames,
      localeTag: 'pl-PL',
      pageName: (_subMap, page) => page,
      placeName: (use) => use.kind,
      filmName: (film) => film,
    }),
    view: (chosen: AssetId | null) => ({
      choices: model.meta.assets
        .filter(isPictureAsset)
        .map((asset) => ({ id: asset.id, name: asset.label ?? asset.id, size: '1 KiB' })),
      chosen,
      url: null,
      converting: false,
      progress: null,
      poster: null,
      refusals,
      playing: false,
    }),
    upload: (file, place) => uploads.push({ name: file.name, place }),
    dismiss(place) {
      dismissed.push(place);
      refusals = [];
      for (const listener of listeners) listener.changed();
    },
    listen(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    files,
    uploads,
    dismissed,
    refuse(place, text) {
      refusals = [text];
      for (const listener of listeners) listener.changed();
      for (const listener of listeners) listener.refused(place);
    },
  };
}
