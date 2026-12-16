import type { MapsFolderProblem } from '@open-northland/content/map-source/maps-folder';
import { formatMessage } from '@open-northland/i18n';
import { type EditorMessages, joinSentences } from '../../i18n/editor/index.js';

/** Why the maps folder's entry is no map the game uses, in the player's words. */
export function folderProblemText(problem: MapsFolderProblem, editorWords: EditorMessages): string {
  const words = editorWords.library.folder;
  switch (problem.reason) {
    case 'notMap':
    case 'severalMaps':
    case 'damaged':
    case 'newer':
    case 'foreignId':
    case 'journal':
    case 'unreadable':
      return words[problem.reason];
    case 'link':
    case 'tooLarge':
      return problem.file === null
        ? words[problem.reason]
        : formatMessage(problem.reason === 'link' ? words.linkFile : words.tooLargeFile, {
            file: problem.file,
          });
    case 'json':
      return problem.line === null
        ? formatMessage(words.json, { file: problem.file })
        : formatMessage(problem.column === null ? words.jsonLine : words.jsonAt, {
            file: problem.file,
            line: problem.line,
            column: problem.column ?? 0,
          });
    case 'document':
      return problem.path === ''
        ? formatMessage(words.json, { file: problem.file })
        : formatMessage(words.documentAt, { file: problem.file, path: problem.path });
    case 'missingFile':
      return formatMessage(words.missingFile, { file: problem.file });
    case 'sameMap': {
      const same = formatMessage(words.sameMap, { name: problem.sameAs });
      return problem.comparison === null
        ? same
        : joinSentences(editorWords.shell, [same, words.copy[problem.comparison]]);
    }
  }
}
