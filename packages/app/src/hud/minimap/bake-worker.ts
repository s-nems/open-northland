import {
  type CachedMinimapBake,
  createCachedMinimapBake,
  type MinimapBakeReply,
  type MinimapBakeRequest,
} from './bake.js';

const scope = globalThis as unknown as Pick<Worker, 'addEventListener' | 'postMessage'>;

let cached: CachedMinimapBake | undefined;

scope.addEventListener('message', (event: MessageEvent<MinimapBakeRequest>) => {
  const request = event.data;
  if (request.kind === 'scene') {
    cached = createCachedMinimapBake(request.scene);
    return;
  }
  // The client posts the scene before its first patch and bake, and a worker reads its messages in order.
  if (cached === undefined) return;
  if (request.kind === 'patch') {
    cached.patch(request.box, request.part);
    return;
  }
  const { objects, changes } = request;
  const picture = cached.bake(request.width, request.height, request.mode, {
    ...(objects !== undefined ? { objects } : {}),
    ...(changes !== undefined ? { changes } : {}),
  });
  const reply: MinimapBakeReply = { id: request.id, ...picture };
  scope.postMessage(reply, [picture.rgba.buffer]);
});
