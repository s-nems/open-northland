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

const dependenciesOf = (packageJson: string): string[] =>
  Object.keys(
    (JSON.parse(readFileSync(`${ROOT}${packageJson}`, 'utf8')) as { dependencies?: object }).dependencies ??
      {},
  );

it('copies every runtime dependency the API reaches into its image', () => {
  const dockerfile = readFileSync(`${ROOT}packages/api/Dockerfile`, 'utf8');
  const copiedPackages = new Set(loopWords(dockerfile, 'pkg'));
  const copiedModules = new Set(loopWords(dockerfile, 'dep'));
  const missing: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string): void => {
    if (seen.has(name)) return;
    seen.add(name);
    if (name.startsWith(WORKSPACE_SCOPE)) {
      const workspace = name.slice(WORKSPACE_SCOPE.length);
      if (!copiedPackages.has(workspace)) missing.push(name);
      for (const dependency of dependenciesOf(`packages/${workspace}/package.json`)) visit(dependency);
    } else {
      if (!copiedModules.has(name)) missing.push(name);
      for (const dependency of dependenciesOf(`node_modules/${name}/package.json`)) visit(dependency);
    }
  };
  visit(`${WORKSPACE_SCOPE}api`);
  expect(missing).toEqual([]);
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
