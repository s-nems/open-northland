import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const WORKSPACE_SCOPE = '@open-northland/';

/** The words of the Dockerfile's `for <name> in <words>; do` loop. */
function loopWords(dockerfile: string, name: string): string[] {
  const loop = new RegExp(`for ${name} in ([^;]+); do`).exec(dockerfile);
  if (loop?.[1] === undefined) throw new Error(`the Dockerfile has no ${name} loop`);
  return loop[1].trim().split(/\s+/);
}

/** What the lockfile installs, by path, such as `node_modules/zod`. */
const INSTALLED = (
  JSON.parse(readFileSync(`${ROOT}package-lock.json`, 'utf8')) as {
    packages: Record<string, { dependencies?: object }>;
  }
).packages;

const dependenciesOf = (path: string): string[] => Object.keys(INSTALLED[path]?.dependencies ?? {});

it('copies every runtime dependency the API reaches into its image', () => {
  const dockerfile = readFileSync(`${ROOT}packages/api/Dockerfile`, 'utf8');
  const copiedPackages = new Set(loopWords(dockerfile, 'pkg'));
  const reachedModules = new Set<string>();
  const missing: string[] = [];
  const seen = new Set<string>();
  const visit = (path: string): void => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const name of dependenciesOf(path)) {
      if (name.startsWith(WORKSPACE_SCOPE)) {
        const workspace = name.slice(WORKSPACE_SCOPE.length);
        if (!copiedPackages.has(workspace)) missing.push(name);
        visit(`packages/${workspace}`);
        continue;
      }
      // npm nests a second version of a module in the package that asks for it; that copies with it.
      const nested = `${path}/node_modules/${name}`;
      if (nested in INSTALLED) visit(nested);
      else {
        reachedModules.add(name);
        visit(`node_modules/${name}`);
      }
    }
  };
  visit('packages/api');
  expect(missing).toEqual([]);
  // One too many fails the build: an install for the API alone leaves it out.
  expect(new Set(loopWords(dockerfile, 'dep'))).toEqual(reachedModules);
  expect(dockerfile).toContain('cp -R packages/$pkg/node_modules');
});

it('bundles the program that runs matches again, whose packages it does not copy', () => {
  const dockerfile = readFileSync(`${ROOT}packages/api/Dockerfile`, 'utf8');
  const bundled = dockerfile.indexOf('npm run bundle:rerun');
  expect(bundled).toBeGreaterThan(dockerfile.indexOf('npx tsc --build'));
  expect(bundled).toBeLessThan(dockerfile.indexOf('cp -R packages/$pkg/dist'));
  expect(loopWords(dockerfile, 'pkg')).not.toContain('sim');
});

it('keeps every directory the API writes in a volume', () => {
  const dockerfile = readFileSync(`${ROOT}packages/api/Dockerfile`, 'utf8');
  const volumes = /^VOLUME (.+)$/m.exec(dockerfile)?.[1]?.split(/\s+/) ?? [];
  const settings = new Set(
    readFileSync(`${ROOT}packages/api/src/config.ts`, 'utf8').match(/\bON_API_[A-Z]+_DIR\b/g),
  );
  expect(settings.size).toBeGreaterThan(0);
  for (const setting of settings) {
    const dir = new RegExp(`${setting}=(\\S+)`).exec(dockerfile)?.[1];
    expect(volumes, setting).toContain(dir);
  }
});
