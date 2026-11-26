import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export interface Args {
  /** Unpacked source data pack, including its manifest. */
  dataRoot: string;
  out: string;
  /** Where to write what the import made of each map's script; absent writes no report. It is a
   *  record of the build for its checks, so it lies outside `out`, which is served whole. */
  scriptReport?: string;
}

export function parseArgs(argv: readonly string[]): Args {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dataRoot = get('--data-root');
  if (dataRoot === undefined) {
    throw new Error(
      'usage: pipeline --data-root <dir> [--out <dir>] [--script-report <file>] - unpacked data.zip with manifest.json',
    );
  }
  const scriptReport = get('--script-report');
  return {
    dataRoot,
    out: get('--out') ?? 'content',
    ...(scriptReport === undefined ? {} : { scriptReport }),
  };
}

/**
 * Resolves the filesystem args against `baseDir`, leaving absolute paths untouched. The entry point
 * passes `process.env.INIT_CWD`: npm runs a workspace script with cwd set to `tools/asset-pipeline/`,
 * so a relative `--data-root ../data-pack` would otherwise resolve there instead of the repo root.
 */
export function resolveArgs(args: Args, baseDir: string): Args {
  return {
    ...args,
    dataRoot: resolve(baseDir, args.dataRoot),
    out: resolve(baseDir, args.out),
    ...(args.scriptReport === undefined ? {} : { scriptReport: resolve(baseDir, args.scriptReport) }),
  };
}

/**
 * Refuses an `out` under `baseDir` that a symlink carries outside it: the pipeline writes files
 * through the path, so a worktree whose gitignored `content/` is a symlink to another checkout would
 * silently overwrite that checkout's content in place. Only symlink escape is refused, and the check
 * is lexical so ancestor symlinks above the checkout (macOS's /var -> /private/var) don't trip it.
 */
export function assertOutStaysInCheckout(out: string, baseDir: string): void {
  const lexBase = resolve(baseDir);
  const lexOut = resolve(out);
  if (lexOut !== lexBase && !lexOut.startsWith(lexBase + sep)) return;
  let realOut: string;
  try {
    realOut = realpathSync(lexOut);
  } catch {
    return;
  }
  const realBase = realpathSync(lexBase);
  if (realOut === realBase || realOut.startsWith(realBase + sep)) return;
  throw new Error(
    `--out ${out} is a symlink resolving to ${realOut}, outside the invoking checkout (${baseDir}). Refusing to write through it - this would clobber another checkout's content. Replace the symlink with a copy-on-write clone (rm content && cp -Rc ../open-northland/content content), or pass the real path explicitly if writing there is intentional.`,
  );
}
