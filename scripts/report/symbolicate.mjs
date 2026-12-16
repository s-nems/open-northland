// Maps the stack frames of a bug report to source positions through the hidden source maps of the
// build that sent it; usage in docs/BUILDING.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join, posix, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = 'usage: node scripts/report/symbolicate.mjs <report dir | report.json> <maps dir> [--json]';
const REPORT_FILE = 'report.json';
/** What packages/app/build/source-maps.ts writes beside the maps. */
const BUILD_FILE = 'build.json';
const MAP_SUFFIX = '.map';
/** Where the maps sat when the build wrote them; a map's `sources` are relative to its own place there. */
const BUILD_OUTPUT_DIR = 'packages/app/dist';
const SHOWN_HASH_CHARS = 12;
/**
 * How far past the last mapped token of its line a frame may sit and still be in it. A frame's
 * position is its call's or throw's, which has a mapping of its own; one further on lies past the end
 * of that line in this build, so the client ran a different or modified file.
 */
const LINE_TAIL_CHARS = 64;
/** What {@link originalPosition} answers for such a frame. */
export const OUTSIDE_BUILD = 'outside-build';
/**
 * A frame's location as V8 and Firefox print it: an optional URL or path, the chunk's file name, then
 * the 1-based line and column (`at f (https://host/assets/a-x1.js:1:52)`, `f@app://game/assets/a-x1.js:1:52`).
 */
const FRAME_LOCATION = /(?:[a-z][a-z0-9+.-]*:\/\/[^\s()@]*\/|\/[^\s()@]*\/)?([\w.-]+\.m?js):(\d+):(\d+)/gi;

/** The maps of one build by the generated file they describe, parsed on first use. */
export function loadMaps(dir) {
  const files = new Map();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(MAP_SUFFIX)) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(entry.name.slice(0, -MAP_SUFFIX.length), {
      path,
      at: relative(dir, entry.parentPath).split(sep).join(posix.sep),
      map: null,
    });
  }
  const buildFile = join(dir, BUILD_FILE);
  return { files, build: existsSync(buildFile) ? JSON.parse(readFileSync(buildFile, 'utf8')) : null };
}

/**
 * The source position of a generated one, as a repository path; null when no map covers it, and
 * {@link OUTSIDE_BUILD} when it lies past the mapped end of its line.
 */
export function originalPosition(maps, file, line, column) {
  const entry = maps.files.get(file);
  if (entry === undefined) return null;
  const map = parsedMap(entry);
  // The segment the location falls in, on its own line; `findOrigin` would add the offset into the
  // segment, which in minified code points past the token.
  const segment = map.findEntry(line - 1, column - 1);
  if (segment.generatedLine !== line - 1) return null;
  const lastOnLine = map.findEntry(line - 1, Number.MAX_SAFE_INTEGER);
  if (
    lastOnLine.generatedColumn === segment.generatedColumn &&
    column - 1 - segment.generatedColumn > LINE_TAIL_CHARS
  ) {
    return OUTSIDE_BUILD;
  }
  if (segment.originalSource === undefined) return null;
  const source = repositoryPath(entry, segment.originalSource);
  return { source, line: segment.originalLine + 1, column: segment.originalColumn + 1 };
}

/** The repository paths of the modules bundled into a generated file, or null when no map covers it. */
export function bundledSources(maps, file) {
  const entry = maps.files.get(file);
  if (entry === undefined) return null;
  return parsedMap(entry).payload.sources.map((source) => repositoryPath(entry, source));
}

function parsedMap(entry) {
  entry.map ??= new SourceMap(JSON.parse(readFileSync(entry.path, 'utf8')));
  return entry.map;
}

function repositoryPath(entry, source) {
  return posix.normalize(posix.join(BUILD_OUTPUT_DIR, entry.at, source));
}

/** `text` with each frame location a map covers replaced by its source position. */
export function symbolicateText(text, maps, counts = newCounts()) {
  return text.replace(FRAME_LOCATION, (location, file, line, column) => {
    counts.frames += 1;
    const origin = originalPosition(maps, file, Number(line), Number(column));
    if (origin === OUTSIDE_BUILD) counts.outside += 1;
    if (origin === null || origin === OUTSIDE_BUILD) return location;
    counts.mapped += 1;
    return `${origin.source}:${origin.line}:${origin.column}`;
  });
}

/** Frame locations seen, mapped, and left as sent because they lie past the build's code. */
export function newCounts() {
  return { frames: 0, mapped: 0, outside: 0 };
}

/** A copy of `value` with every string symbolicated: the error's stack and source, and log data. */
export function symbolicateValue(value, maps, counts = newCounts()) {
  if (typeof value === 'string') return symbolicateText(value, maps, counts);
  if (Array.isArray(value)) return value.map((item) => symbolicateValue(item, maps, counts));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, symbolicateValue(item, maps, counts)]),
  );
}

/** Why the maps may not be the report's build, or null when they are. */
export function buildMismatch(report, maps) {
  const sent = report.build ?? {};
  if (maps.build === null) return `the maps directory has no ${BUILD_FILE}`;
  if (sent.version === maps.build.version && sent.client === maps.build.client) return null;
  const name = (build) => `${build.version} (client ${String(build.client).slice(0, SHOWN_HASH_CHARS)})`;
  return `the report is from ${name(sent)}, the maps from ${name(maps.build)}`;
}

function changedLogLines(label, before, after) {
  const lines = [];
  for (const [index, entry] of (after?.entries ?? []).entries()) {
    if (JSON.stringify(entry) === JSON.stringify(before.entries[index])) continue;
    lines.push(`${label} ${entry.timeMs} ms ${entry.channel} ${entry.level}: ${entry.message}`);
    if (entry.data !== undefined) lines.push(JSON.stringify(entry.data, null, 2));
  }
  return lines;
}

function describe(report, mapped) {
  const lines = [
    `report ${report.id} (${report.trigger ?? report.part}), build ${report.build?.version ?? '?'}`,
  ];
  const error = mapped.error;
  if (error !== undefined) {
    lines.push('', `${error.thread}: ${error.name}: ${error.message}`);
    if (error.source !== undefined) lines.push(`source: ${error.source}`);
    if (error.stack !== undefined) lines.push(error.stack);
  }
  const logs = [
    ...changedLogLines('log', report.log, mapped.log),
    ...changedLogLines('worker log', report.workerLog, mapped.workerLog),
  ];
  if (logs.length > 0) lines.push('', ...logs);
  return lines.join('\n');
}

function main(args) {
  const json = args.includes('--json');
  const [input, mapsDir, ...rest] = args.filter((arg) => arg !== '--json');
  if (input === undefined || mapsDir === undefined || rest.length > 0) throw new Error(USAGE);
  const reportFile = statSync(input).isDirectory() ? join(input, REPORT_FILE) : input;
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  const maps = loadMaps(mapsDir);
  const mismatch = buildMismatch(report, maps);
  if (mismatch !== null) console.warn(`warning: ${mismatch}; only chunks both builds share will map`);
  const counts = newCounts();
  const mapped = symbolicateValue(report, maps, counts);
  console.log(json ? JSON.stringify(mapped, null, 2) : describe(report, mapped));
  console.warn(`${counts.mapped} of ${counts.frames} frame locations mapped`);
  if (counts.outside > 0) {
    console.warn(
      `warning: ${counts.outside} frame locations lie past the end of their line in this build: the client ran a different or modified file`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
