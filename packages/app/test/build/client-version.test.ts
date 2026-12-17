import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CLIENT_PACKAGES, PACKAGES_OUTSIDE_IDENTITY } from '../../build/client-version.js';

const SCOPE = '@open-northland/';

function workspaceDependencies(name: string): string[] {
  const manifest: { readonly dependencies?: Readonly<Record<string, string>> } = JSON.parse(
    readFileSync(new URL(`../../../${name}/package.json`, import.meta.url), 'utf8'),
  );
  return Object.keys(manifest.dependencies ?? {})
    .filter((dependency) => dependency.startsWith(SCOPE))
    .map((dependency) => dependency.slice(SCOPE.length));
}

/** The app and every workspace package it reaches. */
function bundledPackages(): string[] {
  const reached = new Set(['app']);
  for (const name of reached) for (const dependency of workspaceDependencies(name)) reached.add(dependency);
  return [...reached].sort();
}

it('each package the client bundles is in its multiplayer identity or named as outside it', () => {
  expect([...CLIENT_PACKAGES, ...PACKAGES_OUTSIDE_IDENTITY].sort()).toEqual(bundledPackages());
});
