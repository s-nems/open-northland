import { createServer as createNetServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ViteDevServer } from 'vite';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A port the OS just handed out, so the server never takes the primary checkout's default one. */
function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === 'object' && address !== null
          ? resolvePort(address.port)
          : reject(new Error('the port probe reported no TCP port')),
      );
    });
  });
}

/** The app's dev server and the origin it serves. */
export async function startAppDevServer(): Promise<{
  readonly server: ViteDevServer;
  readonly origin: string;
}> {
  const { createServer } = await import('vite');
  // localhost can resolve to another checkout's listener on the same port.
  const server = await createServer({
    root: APP_ROOT,
    server: { host: '127.0.0.1', port: await freePort(), strictPort: true, open: false },
    logLevel: 'warn',
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('the app dev server reported no TCP port');
  }
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

/** The URL the dev server serves a source file of another workspace package at, `path` relative to
 *  `packages/`: files outside the app's root are served under `/@fs/`. */
export function servedPackageFile(path: string): string {
  return `/@fs/${resolve(APP_ROOT, '..', path).replaceAll('\\', '/').replace(/^\//, '')}`;
}
