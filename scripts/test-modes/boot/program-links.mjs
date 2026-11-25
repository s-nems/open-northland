// Which GL programs the game canvas links in which boot step. An entry links its catalogue programs in
// the renderer during the `shaders` step; one linked again once the world draws stalls a frame for the
// whole compile on a browser without a program cache, seconds per program on Direct3D.

/** Records each link on a canvas in the document (the warm-up's canvases never join it) with the boot
 *  step then running, read from the app's `[boot] phase` console line, and whether the app had already
 *  logged `[boot] renderer programs linked`. */
export function watchProgramLinks(context) {
  return context.addInitScript(() => {
    const links = [];
    let phase = null;
    let rendererLinked = false;
    Object.defineProperty(window, '__programLinks', { value: links });
    const info = console.info.bind(console);
    console.info = (...args) => {
      if (args[0] === '[boot] phase' && typeof args[1]?.phase === 'string') phase = args[1].phase;
      if (args[0] === '[boot] renderer programs linked') rendererLinked = true;
      info(...args);
    };
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      if (this.canvas instanceof HTMLCanvasElement && this.canvas.isConnected) {
        const fragment = this.getAttachedShaders(program)
          ?.map((shader) => this.getShaderSource(shader) ?? '')
          .find((source) => source.includes('-fragment'));
        const name = /#define SHADER_NAME (\S+?)-fragment/.exec(fragment ?? '')?.[1] ?? null;
        links.push({ name, phase, rendererLinked });
      }
      return link.call(this, program);
    };
  });
}

/** The program families the renderer linked in the `shaders` step before it said so, and the links of
 *  those families once the world drew: in the match's last step, `hud`, or later in `shaders`, the
 *  editor's last step. A family is a name's first path part, so a batch variant other than the one
 *  linked ahead counts too. */
export async function readProgramLinks(page) {
  const links = await page.evaluate(() => window.__programLinks ?? []);
  const familyOf = (name) => name.split('/')[0];
  const named = links.filter((entry) => entry.name !== null);
  const ahead = named.filter((entry) => entry.phase === 'shaders' && !entry.rendererLinked);
  const families = new Set(ahead.map((entry) => familyOf(entry.name)));
  const late = named
    .filter((entry) => entry.phase === 'hud' || (entry.phase === 'shaders' && entry.rendererLinked))
    .filter((entry) => families.has(familyOf(entry.name)))
    .map((entry) => entry.name);
  return { ahead: ahead.length, late };
}
