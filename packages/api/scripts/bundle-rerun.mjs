import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { clientBuildIdentity } from '../../app/build/client-version.ts';

/**
 * Makes the program that runs a ranked match again (`src/ranked/rerun/child/`) one file: the game's
 * simulation and all it needs, without the packages that draw. The image takes the file alone, so none of
 * what it holds is a dependency of the server. It carries the identity of the client build its sources are,
 * which a recording has to share.
 *
 * `node scripts/bundle-rerun.mjs [<output file>]`
 */

const apiRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = join(apiRoot, '../..');
/** `RERUN_PROGRAM` of `src/ranked/rerun/program.ts`. */
const OUTPUT = join(apiRoot, 'dist/rerun-program.js');

/** What draws. The run shares modules with the game that use these only to do so. */
const DRAWS = /[\\/](?:packages[\\/]render|node_modules[\\/]pixi\.js)[\\/]/;
/** Modules that do nothing by being loaded, so one that nothing uses is left out: those that draw, and those
 *  that join the game's files for them. */
const INERT = /[\\/](?:packages[\\/](?:render|content)|node_modules[\\/]pixi\.js)[\\/]/;
const RESOLVING = Symbol('resolving');

const outfile = process.argv[2] ?? OUTPUT;
const { metafile } = await build({
  entryPoints: [join(apiRoot, 'src/ranked/rerun/child/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  conditions: ['source'],
  metafile: true,
  absWorkingDir: repoRoot,
  logLevel: 'warning',
  define: {
    __CLIENT_BUILD__: JSON.stringify(clientBuildIdentity(repoRoot)),
    // As in the game's production build.
    __SIM_ASSERTS__: 'false',
  },
  plugins: [
    {
      name: 'leave-out-unused',
      setup({ onResolve, resolve }) {
        onResolve({ filter: /./ }, async ({ path, importer, resolveDir, kind, pluginData }) => {
          if (kind === 'entry-point' || pluginData === RESOLVING) return undefined;
          const found = await resolve(path, { importer, resolveDir, kind, pluginData: RESOLVING });
          return INERT.test(found.path) ? { ...found, sideEffects: false } : found;
        });
      },
    },
  ],
});

const drawing = Object.values(metafile.outputs)
  .flatMap(({ inputs }) => Object.entries(inputs))
  .filter(([file, { bytesInOutput }]) => bytesInOutput > 0 && DRAWS.test(`/${file}`));
if (drawing.length > 0) {
  throw new Error(`the re-run needs modules that draw: ${drawing.map(([file]) => file).join(', ')}`);
}
console.log(`re-run program: ${relative(repoRoot, outfile)}`);
