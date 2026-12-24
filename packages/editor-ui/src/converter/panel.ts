import { loadBobAtlasSet } from '@open-northland/content/bob-atlases';
import { decodeAtlasPalette } from '@open-northland/formats/atlas/paletted-sheet';
import {
  type BmdPackedProject,
  type BmdProject,
  BmdProjectError,
  bmdToProject,
  greyPalette,
  projectFilesToBmd,
} from '@open-northland/formats/bmd/index';
import { decodePcx } from '@open-northland/formats/pcx';
import { formatMessage, formatNumber } from '@open-northland/i18n';
import { safeFileStem } from '@open-northland/map-import/file-name';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { button, element, write } from '@open-northland/ui/parts/dom';
import { unzipSync, zipSync } from 'fflate';
import type { EditorMessages } from '../i18n/index.js';
import { ContentExampleError, contentExamples, contentExampleToProject } from './atlas.js';
import './converter.css';

/** What the converter side panel works with. */
export interface ConverterPanelDeps {
  readonly words: EditorMessages['converter'];
}

export interface ConverterPanel {
  readonly element: HTMLElement;
  dispose(): void;
}

const KIB = 1024;
const MIB = KIB * KIB;
const MAX_BMD_BYTES = 64 * MIB;
const MAX_PACKAGE_FILES = 8192;
const MAX_PACKAGE_BYTES = 128 * MIB;
const PREVIEW_LIMIT = 24;
const DOWNLOAD_KEPT_MS = 60_000;
const PCX_OPTION = '__pcx__';
const CONTENT_OPTION_PREFIX = 'content:';

function sizeText(bytes: number): string {
  if (bytes < KIB) return `${bytes} B`;
  if (bytes < MIB) return `${formatNumber(Math.max(1, Math.ceil(bytes / KIB)), 0, 0)} KiB`;
  return `${formatNumber(bytes / MIB, 1, 1)} MiB`;
}

function zipFiles(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, bytes] of files) entries[path] = bytes;
  return zipSync(entries);
}

function unzipFiles(bytes: Uint8Array): Map<string, Uint8Array> {
  const entries = unzipSync(bytes);
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(entries)) {
    if (path.endsWith('/')) continue;
    files.set(path, data);
  }
  return files;
}

async function saveBytes(bytes: Uint8Array, name: string, type: string): Promise<boolean> {
  const maps = desktopMaps();
  if (maps !== null) {
    try {
      const saved = await maps.saveFile(name, bytes);
      return saved.kind !== 'failed';
    } catch {
      return false;
    }
  }
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const address = URL.createObjectURL(new Blob([copy], { type }));
    const link = document.createElement('a');
    link.href = address;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), DOWNLOAD_KEPT_MS);
    return true;
  } catch {
    return false;
  }
}

/** Builds the editor's `.bmd` ↔ PNG converter side panel. */
export function createConverterPanel(deps: ConverterPanelDeps): ConverterPanel {
  const { words } = deps;
  let disposed = false;
  let busy = false;

  // BMD -> PNG state.
  let bmdBytes: Uint8Array | null = null;
  let bmdName = '';
  let exampleStem: string | null = null;
  let palette = greyPalette();
  let paletteChoice = 'gray';
  let zipBytes: Uint8Array | null = null;
  let previewUrls: string[] = [];

  // PNG -> BMD state.
  let packageFiles: Map<string, Uint8Array> | null = null;
  let packed: BmdPackedProject | null = null;

  const root = element('div', 'editor-converter-panel');

  // 1 · BMD -> PNG.
  const toPngBox = element('section', 'editor-converter__section');
  const toPngTitle = element('h3', 'editor-converter__heading');
  write(toPngTitle, words.toPng);
  const toPngHint = element('p', 'editor-note');
  write(toPngHint, words.toPngHint);
  const bmdRow = element('div', 'editor-converter__row');
  const chooseBmd = button('on-button editor-converter__button');
  write(chooseBmd, words.chooseBmd);
  const bmdInput = element('input', '');
  bmdInput.type = 'file';
  bmdInput.accept = '.bmd,application/x-bmd';
  bmdInput.hidden = true;
  const bmdFileName = element('span', 'editor-converter__file');
  bmdRow.append(chooseBmd, bmdInput, bmdFileName);

  const addOption = (value: string, label: string, parent: HTMLElement): void => {
    const option = element('option', '');
    option.value = value;
    write(option, label);
    parent.append(option);
  };

  const exampleField = element('label', 'editor-converter__field');
  const exampleCaption = element('span', 'editor-converter__caption');
  write(exampleCaption, words.contentExample);
  const exampleSelect = element('select', 'editor-textfield editor-converter__select');
  addOption('', words.contentExampleNone, exampleSelect);
  exampleField.append(exampleCaption, exampleSelect);

  const paletteField = element('label', 'editor-converter__field');
  const paletteCaption = element('span', 'editor-converter__caption');
  write(paletteCaption, words.palette);
  const paletteSelect = element('select', 'editor-textfield editor-converter__select');
  addOption('gray', words.paletteGray, paletteSelect);
  addOption(PCX_OPTION, words.palettePcx, paletteSelect);
  paletteField.append(paletteCaption, paletteSelect);
  const paletteNote = element('small', 'editor-converter__note');
  const pcxRefusal = element('small', 'editor-converter__refusal');
  pcxRefusal.setAttribute('role', 'status');
  const paletteContents = new Map<string, string>();
  let paletteContentLoaded = false;
  const loadPaletteOptions = async (): Promise<void> => {
    if (paletteContentLoaded) return;
    paletteContentLoaded = true;
    let set: Awaited<ReturnType<typeof loadBobAtlasSet>>;
    try {
      set = await loadBobAtlasSet();
    } catch {
      return;
    }
    if (disposed || set === null) return;
    const group = element('optgroup', '');
    group.label = words.paletteContent;
    for (const { stem, palette: encodedPalette } of contentExamples(set)) {
      const value = `${CONTENT_OPTION_PREFIX}${stem}`;
      paletteContents.set(value, encodedPalette);
      addOption(value, stem, group);
      addOption(stem, stem, exampleSelect);
    }
    if (group.childElementCount > 0) paletteSelect.append(group);
    paletteSelect.value = paletteChoice;
    if (exampleStem !== null) exampleSelect.value = exampleStem;
  };
  exampleSelect.addEventListener('change', () => {
    write(convertRefusal, '');
    zipBytes = null;
    pngResult.hidden = true;
    const stem = exampleSelect.value;
    if (stem === '') {
      exampleStem = null;
      setConvertEnabled();
      return;
    }
    const encoded = paletteContents.get(`${CONTENT_OPTION_PREFIX}${stem}`);
    if (encoded === undefined) {
      exampleSelect.value = exampleStem ?? '';
      return;
    }
    // Choosing an example replaces an uploaded file as the source.
    bmdBytes = null;
    bmdName = '';
    bmdInput.value = '';
    write(bmdFileName, '');
    exampleStem = stem;
    try {
      palette = decodeAtlasPalette(encoded);
      paletteChoice = `${CONTENT_OPTION_PREFIX}${stem}`;
      paletteSelect.value = paletteChoice;
      write(paletteNote, '');
    } catch {
      exampleStem = null;
      exampleSelect.value = '';
    }
    setConvertEnabled();
  });
  paletteSelect.addEventListener('change', () => {
    write(pcxRefusal, '');
    const value = paletteSelect.value;
    if (value === PCX_OPTION) {
      paletteSelect.value = paletteChoice;
      pcxInput.value = '';
      pcxInput.click();
      return;
    }
    if (value === 'gray') {
      palette = greyPalette();
      paletteChoice = value;
      write(paletteNote, '');
      return;
    }
    const encoded = paletteContents.get(value);
    if (encoded === undefined) return;
    try {
      palette = decodeAtlasPalette(encoded);
    } catch {
      paletteSelect.value = paletteChoice;
      return;
    }
    paletteChoice = value;
    write(paletteNote, '');
  });
  paletteSelect.addEventListener('focus', () => {
    void loadPaletteOptions();
  });
  paletteSelect.addEventListener('pointerdown', () => {
    void loadPaletteOptions();
  });

  const pcxInput = element('input', '');
  pcxInput.type = 'file';
  pcxInput.accept = '.pcx';
  pcxInput.hidden = true;
  pcxInput.addEventListener('change', () => {
    const file = pcxInput.files?.[0];
    if (file === undefined) return;
    write(pcxRefusal, '');
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        const decoded = decodePcx(new Uint8Array(buffer), 4 * MIB);
        if (decoded.palette === undefined || decoded.palette.length !== 768) {
          write(pcxRefusal, words.palettePcxRefused);
          paletteSelect.value = paletteChoice;
          return;
        }
        palette = decoded.palette.slice();
        paletteChoice = PCX_OPTION;
        paletteSelect.value = PCX_OPTION;
        write(paletteNote, formatMessage(words.palettePcxNote, { name: file.name }));
      })
      .catch(() => {
        if (disposed) return;
        write(pcxRefusal, words.palettePcxRefused);
        paletteSelect.value = paletteChoice;
      });
  });
  pcxInput.addEventListener('cancel', () => {
    paletteSelect.value = paletteChoice;
  });

  const convertRow = element('div', 'editor-converter__row');
  const convertPng = button('on-button editor-converter__button');
  write(convertPng, words.convertPng);
  convertPng.disabled = true;
  function setConvertEnabled(): void {
    convertPng.disabled = busy || (bmdBytes === null && exampleStem === null);
  }
  const convertStatus = element('small', 'editor-converter__note');
  convertStatus.setAttribute('role', 'status');
  const convertRefusal = element('small', 'editor-converter__refusal');
  convertRefusal.setAttribute('role', 'status');
  convertRow.append(convertPng, convertStatus);

  const pngResult = element('div', 'editor-converter__result');
  pngResult.hidden = true;
  const pngSummary = element('p', 'editor-converter__summary');
  const previewTitle = element('h4', 'editor-converter__subheading');
  write(previewTitle, words.preview);
  const previewGrid = element('div', 'editor-converter__preview');
  const downloadZip = button('on-button editor-converter__button');
  write(downloadZip, words.downloadZip);
  pngResult.append(pngSummary, previewTitle, previewGrid, downloadZip);

  const clearPreviews = (): void => {
    for (const url of previewUrls) URL.revokeObjectURL(url);
    previewUrls = [];
  };
  const paintPreviews = (exported: BmdProject): void => {
    clearPreviews();
    previewGrid.replaceChildren();
    for (const path of exported.previews.slice(0, PREVIEW_LIMIT)) {
      const bytes = exported.files.get(path);
      if (bytes === undefined) continue;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      previewUrls.push(url);
      const figure = element('figure', 'editor-converter__frame');
      const image = document.createElement('img');
      image.src = url;
      image.alt = path;
      image.loading = 'lazy';
      const caption = element('figcaption', '');
      write(caption, path.slice(path.lastIndexOf('/') + 1));
      figure.append(image, caption);
      previewGrid.append(figure);
    }
  };

  bmdInput.addEventListener('change', () => {
    const file = bmdInput.files?.[0];
    write(convertRefusal, '');
    zipBytes = null;
    pngResult.hidden = true;
    bmdBytes = null;
    bmdName = '';
    exampleStem = null;
    exampleSelect.value = '';
    write(bmdFileName, '');
    setConvertEnabled();
    if (file === undefined) return;
    if (file.size === 0 || file.size > MAX_BMD_BYTES) {
      write(convertRefusal, words.refusedLimit);
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        bmdBytes = new Uint8Array(buffer);
        bmdName = file.name;
        write(bmdFileName, file.name);
        setConvertEnabled();
      })
      .catch(() => {
        if (disposed) return;
        bmdBytes = null;
        bmdName = '';
        write(convertRefusal, words.refusedRead);
        setConvertEnabled();
      });
  });
  chooseBmd.addEventListener('click', () => {
    bmdInput.value = '';
    bmdInput.click();
    void loadPaletteOptions();
  });
  convertPng.addEventListener('click', () => {
    const sourceStem = exampleStem;
    if (busy || (bmdBytes === null && sourceStem === null)) return;
    busy = true;
    write(convertRefusal, '');
    write(convertStatus, words.working);
    convertPng.disabled = true;
    const sourceBytes = bmdBytes;
    const sourceName = sourceBytes !== null ? bmdName : `${sourceStem ?? ''}.bmd`;
    const chosenPalette = palette.slice();
    const work: Promise<BmdProject> =
      sourceBytes !== null
        ? bmdToProject(sourceBytes, chosenPalette, sourceName)
        : (async () => {
            const set = await loadBobAtlasSet();
            if (set === null) throw new ContentExampleError('content is not served');
            return contentExampleToProject(set, sourceStem ?? '', chosenPalette);
          })();
    void work
      .then(async (exported) => {
        if (disposed) return;
        const zip = zipFiles(exported.files);
        zipBytes = zip;
        paintPreviews(exported);
        write(
          pngSummary,
          formatMessage(words.pngReady, {
            frames: String(exported.frameCount),
            bytes: sizeText(zip.byteLength),
          }),
        );
        pngResult.hidden = false;
        write(convertStatus, '');
      })
      .catch((err: unknown) => {
        if (disposed) return;
        pngResult.hidden = true;
        zipBytes = null;
        write(convertStatus, '');
        write(convertRefusal, refusalText(words, err));
      })
      .finally(() => {
        busy = false;
        if (!disposed) setConvertEnabled();
      });
  });
  downloadZip.addEventListener('click', () => {
    if (zipBytes === null) return;
    const source = bmdBytes !== null ? bmdName : exampleStem !== null ? `${exampleStem}.bmd` : '';
    const stem = safeFileStem(source.replace(/\.bmd$/iu, '')) || 'frames';
    void saveBytes(zipBytes, `${stem}-png.zip`, 'application/zip');
  });
  toPngBox.append(
    toPngTitle,
    toPngHint,
    bmdRow,
    exampleField,
    paletteField,
    pcxInput,
    paletteNote,
    pcxRefusal,
    convertRow,
    convertRefusal,
    pngResult,
  );

  // 2 · PNG -> BMD.
  const toBmdBox = element('section', 'editor-converter__section');
  const toBmdTitle = element('h3', 'editor-converter__heading');
  write(toBmdTitle, words.toBmd);
  const toBmdHint = element('p', 'editor-note');
  write(toBmdHint, words.toBmdHint);
  const packageRow = element('div', 'editor-converter__row');
  const chooseZip = button('on-button editor-converter__button');
  write(chooseZip, words.chooseZip);
  const chooseFolder = button('on-button editor-converter__button');
  write(chooseFolder, words.chooseFolder);
  const zipInput = element('input', '');
  zipInput.type = 'file';
  zipInput.accept = '.zip,application/zip';
  zipInput.hidden = true;
  const folderInput = element('input', '');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.hidden = true;
  folderInput.setAttribute('webkitdirectory', '');
  const packageName = element('span', 'editor-converter__file');
  packageRow.append(chooseZip, chooseFolder, zipInput, folderInput, packageName);

  const packRow = element('div', 'editor-converter__row');
  const packBmd = button('on-button editor-converter__button');
  write(packBmd, words.packBmd);
  packBmd.disabled = true;
  const packStatus = element('small', 'editor-converter__note');
  packStatus.setAttribute('role', 'status');
  const packRefusal = element('small', 'editor-converter__refusal');
  packRefusal.setAttribute('role', 'status');
  packRow.append(packBmd, packStatus);
  const bmdResult = element('div', 'editor-converter__result');
  bmdResult.hidden = true;
  const packSummary = element('p', 'editor-converter__summary');
  const downloadBmd = button('on-button editor-converter__button');
  write(downloadBmd, words.downloadBmd);
  bmdResult.append(packSummary, downloadBmd);

  const choosePackage = (files: Map<string, Uint8Array>, source: string): void => {
    packageFiles = files;
    packed = null;
    bmdResult.hidden = true;
    write(packRefusal, '');
    write(packageName, source);
    packBmd.disabled = files.size === 0;
  };
  const readFolder = async (files: readonly File[]): Promise<void> => {
    if (files.length > MAX_PACKAGE_FILES) {
      write(packRefusal, words.refusedLimit);
      return;
    }
    let total = 0;
    const map = new Map<string, Uint8Array>();
    for (const file of files) {
      total += file.size;
      if (total > MAX_PACKAGE_BYTES) {
        if (!disposed) write(packRefusal, words.refusedLimit);
        return;
      }
      const path = file.webkitRelativePath === '' ? file.name : file.webkitRelativePath;
      try {
        const buffer = await file.arrayBuffer();
        if (disposed) return;
        map.set(path, new Uint8Array(buffer));
      } catch {
        if (!disposed) write(packRefusal, words.refusedRead);
        return;
      }
    }
    if (disposed) return;
    const firstPath = files[0]?.webkitRelativePath ?? '';
    const rootName = firstPath.includes('/') ? firstPath.slice(0, firstPath.indexOf('/')) : '';
    choosePackage(map, rootName === '' ? words.title : rootName);
  };
  zipInput.addEventListener('change', () => {
    const file = zipInput.files?.[0];
    write(packRefusal, '');
    if (file === undefined) return;
    if (file.size === 0 || file.size > MAX_PACKAGE_BYTES) {
      write(packRefusal, words.refusedLimit);
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        let files: Map<string, Uint8Array>;
        try {
          files = unzipFiles(new Uint8Array(buffer));
        } catch {
          write(packRefusal, words.refusedRead);
          return;
        }
        choosePackage(files, file.name);
      })
      .catch(() => {
        if (disposed) return;
        write(packRefusal, words.refusedRead);
      });
  });
  folderInput.addEventListener('change', () => {
    const files = [...(folderInput.files ?? [])];
    write(packRefusal, '');
    if (files.length === 0) return;
    void readFolder(files);
  });
  chooseZip.addEventListener('click', () => {
    zipInput.value = '';
    zipInput.click();
  });
  chooseFolder.addEventListener('click', () => {
    folderInput.value = '';
    folderInput.click();
  });
  packBmd.addEventListener('click', () => {
    if (busy || packageFiles === null) return;
    busy = true;
    write(packRefusal, '');
    write(packStatus, words.working);
    packBmd.disabled = true;
    const files = packageFiles;
    void projectFilesToBmd(files)
      .then((result) => {
        if (disposed) return;
        packed = result;
        write(
          packSummary,
          formatMessage(words.packReady, {
            name: `${result.header.name}.bmd`,
            frames: String(result.frameCount),
            bytes: sizeText(result.bytes.byteLength),
          }),
        );
        bmdResult.hidden = false;
        write(packStatus, '');
      })
      .catch((err: unknown) => {
        if (disposed) return;
        packed = null;
        bmdResult.hidden = true;
        write(packStatus, '');
        write(packRefusal, refusalText(words, err));
      })
      .finally(() => {
        busy = false;
        if (!disposed) packBmd.disabled = packageFiles === null;
      });
  });
  downloadBmd.addEventListener('click', () => {
    if (packed === null) return;
    const stem = safeFileStem(packed.header.name) || 'graphic';
    void saveBytes(packed.bytes, `${stem}.bmd`, 'application/x-bmd');
  });
  toBmdBox.append(toBmdTitle, toBmdHint, packageRow, packRow, packRefusal, bmdResult);

  void loadPaletteOptions();
  root.append(toPngBox, toBmdBox);
  return {
    element: root,
    dispose() {
      disposed = true;
      clearPreviews();
      previewGrid.replaceChildren();
    },
  };
}

function refusalText(words: EditorMessages['converter'], err: unknown): string {
  if (err instanceof ContentExampleError) return words.refusedContent;
  if (!(err instanceof BmdProjectError)) return words.refusedRead;
  switch (err.code) {
    case 'bmd':
      return words.refusedBmd;
    case 'noMetadata':
      return words.refusedNoMetadata;
    case 'metadata':
      return formatMessage(words.refusedMetadata, { detail: err.detail });
    case 'noPalette':
      return words.refusedNoPalette;
    case 'limit':
      return words.refusedLimit;
    case 'pack':
      return formatMessage(words.refusedPack, { detail: err.detail });
    case 'noImage':
    case 'image':
    case 'size':
      return formatMessage(words.refusedFrame, {
        frame: String(err.frame ?? '?'),
        detail: err.detail,
      });
  }
}
