# Desktop package contract

`packages/desktop` is the Electron shell: it serves the built web app and the converted content over `app://`.

- The web app also runs in a browser, so it never imports this package. It feature-detects `window.desktop`,
  which `src/preload.ts` exposes and `packages/platform/src/desktop-bridge.ts` declares; change them together.
- The page is untrusted: check the sender and every argument of an IPC call. Map calls name a map by its id and
  never give the page a file path.
- The shell writes only inside its profile, at the locations `src/paths.ts` names, and to a file the player
  picks in a save dialog.
- Import `electron` only in the entry and wiring files, so that routing, paths and stores are tested without it.
- `koffi` is the only runtime dependency. npm installs its binary for the build host alone, so
  `scripts/stage-native.mjs` stages the others; another native module needs the same.
- Development and test runs start windowed and leave the cursor free, so they do not take over the screen;
  `ON_DESKTOP_RESTORE_WINDOW=1` and `ON_DESKTOP_CURSOR_CONFINE=1` turn that on.

## The player's map files

`Maps/` in the profile holds the author's maps, one folder of loose files per map, and people edit it by hand.
`installed-maps/` holds downloaded and converted maps. What the stores in `src/maps/` guarantee:

- The disk is the truth and `maps-folder.json` only a cache. A write over a folder that changed outside the
  game answers `changed` instead of overwriting it.
- What the shell cannot read is listed with its reason and never written to, renamed or deleted. A folder the
  player renamed keeps its name. Symbolic links are not followed.
- A map or version is removed through the system trash. Where the trash refuses a map, the map stays in the
  library's bin (`editor.binnedAt` in the record). A map emptied from that bin and a removed version go to the
  system trash, or to the profile's `trash/` folder where the system refuses it (`src/maps/trash.ts`); entries
  in `trash/` older than 30 days are deleted when the shell starts.
- A crash at any step of a save leaves the old files or the new ones. `Maps/` does it with staged files and a
  journal the next read finishes, `installed-maps/` with one rename of its manifest.
- Reads and writes of one store share a queue. An I/O error is a failure, not a missing file: taking it for
  one would drop a map.
- From an older manifest, carry over the player's own files and leave the rest untouched until this build's
  first commit. A manifest of a newer build is not touched.

## The player's account

`src/account/` talks to the game's server for the page, because it alone holds the session's token.

- The token never reaches the page: `readSessionToken` takes it out of every answer. It goes only to the server the
  shell was set up with (`ON_API_URL`).
- `account.json` holds it, encrypted where the system can. Read it at the first request, not before: a keychain may
  ask the player.
- A sign-in through another service comes back from the system browser to a loopback port. Any web page can knock
  there, so only the server's answer to the code counts. `packages/platform/src/port-sign-in.ts` holds the steps, and
  the web page under `npm run dev` takes the same ones: a change there is a change of both.
- Do not log requests, answers or addresses with a query.

## Editor agent server

`src/editor-agent/` lets AI clients on this machine call the map editor's tools over HTTP.

- Any web page could otherwise drive the player's editor. So the server binds `127.0.0.1` only, refuses a
  request with an `Origin`, a browser's `Sec-Fetch-Site` or a foreign `Host`, and sends no CORS header.
- It runs only while the player's switch is on and a map is open in the editor. Do not log arguments, answers
  or headers.
- Claude Desktop extensions the player installed outlive a game update and read `editor-agent.json`, so a
  layout change bumps its version. The proxy's `stdout` carries JSON-RPC only.
- The main process reads the tool list from `editor-agent-listing.json`, made at build time, so it never
  bundles the editor or the sim.
