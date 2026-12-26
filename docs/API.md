# Map catalogue API

## API server

```bash
npm run api
PORT=9000 API_SYNC_INTERVAL=30m npm run api
```

`npm run api` builds the workspace and starts `packages/api`. The server keeps a local catalogue,
archives and converted maps, stores the bug reports players send and holds the players' accounts and
ranked matches. The simulation runs only in a process of its own, for the [re-runs](#re-runs) of ranked matches.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8790` | HTTP port |
| `HOST` | all interfaces | Bind address |
| `API_BUILD` | unset | Build name in `/healthz` |
| `API_GAME_VERSION` | unset | Game release, like `0.8.0`, whose IR the image converts for; sent with the catalogue so a game of another release names it to the player |
| `ON_API_UPSTREAM` | `https://api.culturesnation.pl` | Upstream catalogue |
| `API_RELAYS` | the official relays | Comma-separated `ws://` or `wss://` addresses of the relays whose players `/v1/online` counts |
| `ON_API_DATA_DIR` | `.api-data` | Storage directory, relative to the working directory |
| `API_SYNC_INTERVAL` | `6h` | Whole seconds or one `s`, `m`, `h`, `d` unit; 1 minute to 7 days |
| `API_CONVERT_CONCURRENCY` | `1` | Concurrent download/conversion jobs; 1 to 8 |
| `API_CONVERT_TIMEOUT_SECONDS` | `120` | Worker lifetime including startup; 1 to 600 seconds |
| `ON_API_REPORTS_DIR` | `.api-reports` | Bug report directory, relative to the working directory |
| `API_TRUST_FORWARDED_FOR` | `0` | `1` keys every limit on the last `X-Forwarded-For` entry and marks session cookies `Secure` whatever the `Host`; set only behind a proxy that overwrites it |
| `API_REPORT_ORIGINS` | `https://game.opennorthland.org,app://game` | Comma-separated browser origins whose pages may post reports, sign in and use an account; loopback `http` origins are always allowed |
| `ON_API_DB_DIR` | `.api-db` | Database directory, relative to the working directory; see [accounts](#accounts) |
| `API_ACCOUNTS` | `off` | `on` lets players make accounts and sign in, which ranked play needs; see [switching accounts on](#switching-accounts-on) |
| `ON_API_RECORDINGS_DIR` | `.api-recordings` | Directory of the ranked matches' recordings, relative to the working directory; see [recordings](#recordings) |
| `API_RANKED_RELAYS` | unset | The relays that may play ranked matches; see [official relays](#official-relays) |
| `API_RANKED_MAX_RECORDINGS_BYTES` | unset | Past this many bytes the oldest recordings go; unset keeps every one |
| `API_RANKED_CONTENT_URL` | unset | Address of the game's web host, like `https://game.example.org`; with it the server runs disputed matches again, see [re-runs](#re-runs) |
| `RANKED_NOTICE_URL` | unset | A chat webhook to tell of ranked play, a secret; see [notices](#notices) |
| `RANKED_NOTICE_LANGUAGE` | `pl` | Language of the notices, `pl` or `en` |
| `API_COOKIE_DOMAIN` | unset | Shares the web game's session cookie with every host below this domain, which has to cover the host of `API_PUBLIC_URL`; unset keeps it to the server's own host |
| `API_PUBLIC_URL` | unset | The server's address as browsers reach it, like `https://api.example.org`; needed by the next two |
| `API_GOOGLE_CLIENT_ID`, `API_GOOGLE_CLIENT_SECRET` | unset | Together offer sign-in with Google; see [setting up](#setting-up-other-ways-in) |
| `API_DISCORD_CLIENT_ID`, `API_DISCORD_CLIENT_SECRET` | unset | Together offer sign-in with Discord |
| `API_MAIL_KEY`, `API_MAIL_FROM` | unset | Together send the codes for a [sign-up, a new address and a forgotten password](#codes-by-e-mail): a Resend key and the sender, an address or `Name <address>` |
| `API_MAIL_TO_LOG` | `0` | `1` sends no mail and writes each one, address and code included, to the log as an event `mail`; for development and a test server, never together with a key |

Report limits ([bug reports](#bug-reports)), each a positive integer:

| Variable | Default |
| --- | --- |
| `API_REPORT_MAX_BYTES` | 524288 (512 KiB compressed report) |
| `API_REPORT_ADDENDUM_MAX_BYTES` | 8388608 (8 MiB compressed addendum) |
| `API_REPORT_MAX_INFLATED_BYTES` | 2097152 (2 MiB inflated report) |
| `API_REPORT_ADDENDUM_MAX_INFLATED_BYTES` | 16777216 (16 MiB inflated addendum) |
| `API_REPORT_IP_HOURLY`, `API_REPORT_IP_DAILY` | 6, 20 reports per client; three times that per IPv6 /56 |
| `API_REPORT_IP_ADDENDA_HOURLY` | 6 addenda per client; three times that per IPv6 /56 |
| `API_REPORT_GLOBAL_HOURLY` | 200 uploads kept from all clients |
| `API_REPORT_GLOBAL_HOURLY_BYTES` | 268435456 (256 MiB from all clients: each upload's compressed body, or the files it decoded to when larger) |
| `API_REPORT_IP_HOURLY_BYTES` | 16777216 (16 MiB of those bytes per client; three times that per IPv6 /56) |
| `API_REPORT_FINGERPRINT_DAILY` | 10 stored reports per error fingerprint, one per client; reports with a comment or contact are not capped |
| `API_REPORT_MAX_STORED_BYTES` | 2147483648 (2 GiB stored) |
| `API_REPORT_MAX_STORED` | 20000 stored reports |

The app defaults to `https://api.opennorthland.org`. Set `ON_API_URL` when starting Vite or building
the app, or use `?api=http://127.0.0.1:8790` for one session. Electron uses the build's API setting, or
`ON_API_URL` when it starts. Each takes several addresses of one server split by commas, its own first and
proxies nearer to distant players after it: the game uses the one whose `/healthz` answers first. A session
cookie then has to be shared between them (`API_COOKIE_DOMAIN`), or the player is signed in to one only.

Anybody can write a link with `?api=`, so on the web it moves only what is open to everybody, such as the catalogue. A
password, a session, a code or a request for a ticket goes to the addresses the build names and to no other; only a game
page opened from `localhost`, `127.0.0.1` or `[::1]` may also use a server on such an address. Elsewhere the sign-in window says
that a link named another server and leads back to the game's own. So a server for a trial goes into the build, or into
`ON_API_URL` when Vite starts, also for a page opened from another device of the network. A token kept for the tab remembers
the server that gave it and is sent to no other.

Such a nearer proxy has to hand on the address of the player it speaks for. The main proxy, the one in front of the
server, must trust the nearer proxy alone for it, known by its own address, and pass the player's address on as the last
entry of `X-Forwarded-For`, which is the one the server reads. Where the last entry is the nearer proxy's own address,
everybody who comes that way is one client: they share its [limits](#limits), so ten mailed codes an hour or one busy
player shut out all the others. Where the main proxy believes anybody, each request can name another address, and no
limit per client holds.

### Sync and conversion

1. At startup and each sync interval, fetch all upstream catalogue pages and normalize map/campaign
   metadata. This refreshes the list, not every archive.
2. Download new or changed archives (`updatedAt`). Keep unchanged archives and conversions.
3. Convert each eligible `archive` or `c2m` in a disposable Node worker, with the repository's
   translation overlays. External hosts stay as manual download links. A timeout or crash stops that
   worker; the queue continues with a fresh one.
4. Publish conversion results after the batch. The catalogue ETag changes with its contents.

Conversions are `pending`, `ok` or `failed`. Failure reasons are `no-map`, `too-large`,
`unsupported-archive`, `decode-failed` and `download-failed`; worker failures use `decode-failed`.
Downloads retry on the next sync. Stored failures retry once per process and when the entry changes.
A failed replacement keeps the previous good conversion and retries on a later sync.

A failed sync keeps the last good catalogue. An empty upstream result cannot replace a non-empty
catalogue. Logs are JSON lines and include reasons for rejected records. Shutdown aborts downloads,
stops workers and waits for storage operations.

### Translation overlays

The server loads the map overlays under `translations/<lang>/maps/` once at start
([contract](../translations/AGENTS.md)) and hands every worker a copy. A catalogue map takes the
overlay of its `map.dat` written against its text, as the pipeline does. A catalogue archive counts
as a community map, so an overlay in a source language applies too. A converted map's `languages`
lists every language its string table carries, overlays included. The loader finds `translations/`
beside `packages/`, in a checkout and in the image alike.

A stored conversion records a fingerprint of the overlays filed under each converted map's `map.dat`
digest, every variant file and an empty set included. When the server starts with other overlays
under a digest (one added, changed or removed), each entry holding that map converts again from its
kept archive on the next catalogue, without an IR change; the other entries keep their conversions.

### Request limits

- Automatic downloads allow HTTPS on `culturesnation.pl`, `www.culturesnation.pl` and
  `api.culturesnation.pl`, plus the exact configured upstream origin (scheme and port included).
- URLs with credentials and all redirects are refused. Other HTTP(S) archives are manual links;
  untrusted screenshot URLs are omitted.
- Catalogue limits: 2 MiB and 100 records per page; 16 MiB, 5000 records and 100 pages per sync.
  Byte limits apply after decompression, before JSON parsing. A rejected page fails the sync.
- A download may be as large as the larger of an original archive's bound and an editor map's zip
  (`MAX_MAP_ZIP_BYTES`), since only its bytes tell which it is; its deadline allows 1 MiB/s, at least
  two minutes. An editor map's zip is read under its own format's bounds. An original archive uses the
  importer's limits with the server's own byte bounds: 64 MiB an archive, 128 MiB unpacked, 16 MiB an
  entry; a larger one is kept and refused as `too-large` before it unpacks.

## Endpoints

All resource routes accept `GET` and `HEAD`; the report routes accept only `POST`, and the account
routes the methods [listed there](#account-routes). A request has 10 seconds to arrive, a relay's recording 10
minutes.

| Path | Response |
| --- | --- |
| `/healthz` | Build, game version, last sync time, staleness, entry count, conversion counts, whether the report store is `full` and whether the report decoder is failing (`decoderFailing`), and [ranked play in numbers](#recordings); 503 until a catalogue is loaded |
| `/v1/catalog` | Compact `CatalogBrowse` list, sorted by id; `X-Game-Version` names `API_GAME_VERSION` when set, and `X-Map-Format` the map format version the conversions are written in |
| `/v1/maps/<id>` | Full `CatalogEntry`, including map indexes and lobby rosters |
| `/v1/maps/<id>/thumbnail` | Screenshot or 404 |
| `/v1/maps/<id>/file` | Original archive as an attachment, or 404 |
| `/v1/content/<irVersion>/<mapFormat>/maps/<mapId><suffix>` | Converted map file; a request for another IR version or map format version answers 404 |
| `/v1/news` | The main menu's news, `NewsDocument`; see [news](#news) |
| `/v1/online` | `{ "players": 8 }`: the connections at the relays of `API_RELAYS`, summed over those whose `/healthz` answers within 3 seconds; `null` when none does. Asked on demand, at most every 30 seconds |
| `POST /v1/reports`, `POST /v1/reports/<id>` | A bug report and its addendum; see [bug reports](#bug-reports) |
| `/v1/auth/*` | Accounts and sessions; see [accounts](#accounts) |
| `/v1/ranked/*` | Seasons, the ladder, players and matches; see [ranked play](#ranked-play) |
| `POST /v1/ranked/tickets`, `POST /v1/ranked/matches/<id>/report` | For players signed in; see [ranked routes](#ranked-routes-of-a-signed-in-player) |
| `/v1/relay/*` | For [official relays](#official-relays) alone |

Map suffixes: `.terrain.json`, `.meta.json`, `.texts.json`, `.script.json`, `.briefing.json`; per
sub-map the meta document lists, `.sub-<subMapId>` before `.terrain.json`, `.script.json`, `.texts.json`
and `.briefing.json`; per listed picture or recording, `.asset-<16hex>.png` or `.ogg`. Schemas live in
`packages/data`.

HTTP behavior:

- `/v1` reads, `/v1/auth/*` apart, allow all CORS origins and expose `ETag`, `X-Game-Version` and `X-Map-Format`. `OPTIONS`
  returns 204 and allows `GET`, `HEAD`, `If-None-Match`.
- Resources have SHA-256 ETags and cache policies. Matching `If-None-Match` returns 304.
  Errors are non-cacheable JSON: `{ "error": "..." }`.
- The list supports precompressed gzip, `Vary: Accept-Encoding` and a separate ETag per representation.
- Map JSON is stored as gzip. Clients accepting gzip receive it directly; others receive an inflated
  stream without `Content-Length`. Its ETag hashes the uncompressed bytes; reuse requires revalidation.
- Archive verification reuses unchanged inode, size and timestamp identities; responses retain their
  verified open inode. At most two hash passes and 32 verification requests run at once; overload
  returns 503 with `Retry-After`. Disconnects cancel verification when no other requester needs it.
- Thumbnail and archive links include `?v=<sha256>`; these routes ignore that query parameter.

## Stored files

All paths are relative to `ON_API_DATA_DIR`. The default `.api-data/` is gitignored.

| Path | Content |
| --- | --- |
| `catalog.json` | Last good normalized catalogue |
| `news.json` | The main menu's news, written by the operator; see [news](#news) |
| `raw/<page>.json` | Upstream pages |
| `thumbnails/<id>` and `<id>.json` | Screenshot and metadata: content type, `updatedAt`, SHA-256 |
| `archives/<id>/<sha256>.<ext>` and `source.json` | Original archive, source URL and `updatedAt` |
| `converted/<irVersion>-<mapFormat>/<id>/conversion.json` | Manifest: generation, verdict, file hashes and overlay fingerprints by `map.dat` digest |
| `converted/<irVersion>-<mapFormat>/<id>/<generation>/<mapId><suffix>` | Converted files; JSON files have an extra `.gz` suffix |
| `map-conversion-view/<irVersion>.json` | Content rows a conversion lifts a map with; the content build writes it under `content/`, the deployment copies it here. Without its IR version's file the API logs `map conversions refused` with the path once at start and converts nothing: an entry needing conversion stays `pending`, nothing is downloaded, stored or published as failed for it, and the rest serves |

On an IR version or map format version change, the API deletes old converted versions and rebuilds
from retained archives.
Removed catalogue entries lose their archive and conversion. A replacement writes a complete
new generation before atomically replacing its manifest; existing readers keep their open files.
Incompatible manifests trigger reconversion.

## News

`/v1/news` serves `<ON_API_DATA_DIR>/news.json` (`/data/news.json` in the image), validated by
`NewsDocument` in `packages/data`:

```json
{
  "schema": 1,
  "entries": [
    {
      "title": { "eng": "Showmatch tonight", "pol": "Showmatch dziś wieczorem" },
      "text": { "eng": "Two clans, one island.", "pol": "Dwa klany, jedna wyspa." },
      "link": { "url": "https://example.org/stream", "label": { "eng": "Watch", "pol": "Oglądaj" } },
      "startsAt": "2026-11-25T19:00:00+01:00",
      "until": "2026-11-25T23:00:00+01:00"
    }
  ]
}
```

Only `title` is required. Texts are keyed by game language code and need `pol` and `eng`; the other
languages fall back to English. Dates carry an offset or `Z`, and `until` follows `startsAt`. Links
are `https:`; a link's `url` is one address or, keyed like a text, one per language
(`{ "pol": "https://…/pl", "eng": "https://…/en" }`). Unknown keys are refused in the file; the
game drops the keys it does not know, so a field or a language added later does not cost an older
build its news. At most 20 entries and 64 KiB; titles 80, texts 280 and link labels 40 characters.
The menu shows an entry as one line, its title, which opens the link when it has one, with `text` as the
pointer's tip. Only games up to 0.9.0 show `label`.

- A missing file serves `{ "schema": 1, "entries": [] }`, and its news does not come back later.
- Each request compares the file's inode, size, modification and change time; a change is read on
  that request, so an edit, an atomic rename or a permission fix needs no restart.
- An invalid or unreadable file keeps the last good news (none since start: the empty document)
  and logs one `news refused` event with the reason per file identity.
- `Cache-Control: public, max-age=60`; ETag, 304 and CORS as for the other `/v1` reads. The server
  does not filter by date; the game decides which entries show.

Check a file before publishing it, with the server's own validator:

```bash
node packages/api/dist/news/check.js news.json   # exit 0: "ok: <n> entries"; exit 1: reason on stderr
```

The main menu reads `/v1/news` and the website's `releases/feed.json` once per menu session. The
feed comes from `?site=`, else `https://opennorthland.org`; the desktop shell forwards `ON_SITE_URL`
as `?site=` as it does `ON_API_URL` as `?api=`. A browser under automation (`navigator.webdriver`)
reads each source only when its parameter names a server.

## Bug reports

The game posts `ReportUpload` (`packages/data`) as gzipped JSON with `Content-Type: text/plain`, a
type browsers send without a preflight. `POST /v1/reports` takes `part: 'report'`. `POST
/v1/reports/<id>` takes `part: 'addendum'` with the same 32-hex `id`: the player's comment, contact
and heavier attachments. It answers 404 before reading the body unless `id` names a stored report.
Each report takes one addendum; a later one is answered 204 as a retry and stores nothing. The
random `id` is the addendum's only key. `packages/data` owns the wire contract both sides build on:
the field bounds (`REPORT_LIMITS`), the default upload caps (`REPORT_UPLOAD_LIMITS`), the JSON shape
the server parses (`REPORT_JSON_SHAPE`) and the statuses below (`REPORT_STATUS`).

| Status | Meaning |
| --- | --- |
| 204 | Stored; also a retried report or addendum already stored |
| 202 | A report only counted, body `{ "outcome": "counted" }`: past its fingerprint's daily cap, or its client's second of that fingerprint that day. It takes no addendum; send the player's additions as a new report. A report with a comment or contact is never only counted |
| 400 | Not JSON, nested deeper than 16 brackets, an object of more than 1024 members, more values (containers and separators) than the inflated limit divided by 12, refused by the schema, the wrong part for the path, an attachment whose bytes are not its type, or too costly to decode |
| 403 | An `Origin` header that is not allowed |
| 404 | The addendum's report is not stored |
| 413 | Compressed body or inflated JSON over its limit, by `Content-Length` or while reading |
| 415 | Not `text/plain`, a `Content-Encoding`, or a body that is not gzip |
| 429, 503 | Rate limited or busy, with `Retry-After` |
| 500 | A fault of the server, such as a decoder process that cannot start; the upload's global slot is given back |
| 507 | Storage full, answered before the body is read; the server never deletes reports to make room |

Error bodies are fixed `{ "error": "..." }` texts that never echo the input. Requests without
`Origin` (tools, Node) are allowed. An allowed origin gets `Access-Control-Allow-Origin: <origin>`
and `Vary: Origin`, and may read `Retry-After` (`Access-Control-Expose-Headers`). A body refused before it was read whole, or past its limit, is read and dropped
for up to 2 seconds so the client gets the answer; then the connection closes.

Limits are in the table above. A wrong type answers 415 before any limit is spent. Per-client limits
use sliding windows and are checked for the path's part, with the client's byte share, before the
body is read; a body the server cannot read or validate also spends the client's slot for the other
part. The global hourly upload count only keeps uploads that stored or counted something: a refused,
aborted or failed one gives its slot back. The report count cap stops new reports only; an addendum
to a stored report is stopped by the byte cap alone. A write that would pass the byte cap, or a disk
out of space, answers 507 as well. Uploads in flight are capped. One upload at a time is inflated,
validated and turned into its files in a child process with a 256 MB heap and a 10-second deadline.
The shape bounds above keep the costliest JSON within the default limits to about 170 MB of that
heap; a body that still exhausts the heap or the deadline ends only the child, is a 400, and the
next upload starts a new one. A child that dies while idle is started again for the next upload; one
that cannot start fails that upload at once with a 500 and sets `decoderFailing` until a decode
succeeds. Clients are keyed by a keyed hash of their address (an IPv6 address by its /64, and its
/56 for the coarser limit) held only in memory. Client addresses are never logged or stored.
Each client counts once toward a fingerprint's daily cap, so one client cannot use it up for everyone.
A report with a comment or contact is always stored and does not count toward the cap.
Fingerprint counts are in memory, so a restart starts the day's counts over.

### Stored reports

Paths are relative to `ON_API_REPORTS_DIR`; the server names every file. The default
`.api-reports/` is gitignored.

| Path | Content |
| --- | --- |
| `<YYYY-MM-DD>/<HHMMSS>Z-<trigger>-<id>/report.json` | The report without attachments; date and time in UTC |
| `.../commands.json` | `{ commandsFromTick, commands }` |
| `.../save.json.gz` | The save file as sent, after a gzip signature check |
| `.../screenshot.webp`, `.jpg` or `.png` | The decoded screenshot, after a signature check |
| `.../settings.json` | The player's settings |
| `.../addendum.json` | The addendum's `comment`, `contact` and `receivedAt` |
| `<YYYY-MM-DD>/suppressed.json` | Reports only counted, by fingerprint |

The JSON files a person reads (`report.json`, `settings.json`, `addendum.json`) have their top three
levels one member per line and deeper values on one line, so a file stays within a small factor of
the JSON sent however deep its free-form fields are.

Attachments sent with the report or its addendum land in the same directory. An addendum never
replaces a file the report already has. Each report is written in `.tmp/`, made again when deleted,
and renamed into place; an addendum's files are linked in with `addendum.json` last. Delete report directories by hand at
any time: every 5 minutes, and at start, the server recounts reports and bytes and rebuilds its id
index from the directory names. The contact field is the only personal data, and it is optional.

## Accounts

Ranked games need an account. `packages/data` (`schema/account/`) owns the requests, the
answers, the error codes and the rules a name must meet, so the game can check a form while it is
filled in.

### Switching accounts on

`API_ACCOUNTS=on` does it, and nothing else in the settings. The default is `off`, because a server with accounts keeps
people's names, passwords and e-mail addresses: an update must not begin that by itself, before there are terms and
a privacy note to read and a backup of the database.

Without accounts:

- `features` answers `accounts: false`, and the game shows no way to sign in. Every other account route, the tickets and
  the reports about players answer `notOffered`, whatever session comes along. It is not `signedOut`, at which the
  desktop app would forget its session.
- The official relays hear of it with their next sync and [let everybody in by a nick](NETWORK.md#official-relays-and-accounts).
- No ranked match can start: `config` says `open: false`, and the relays hear `accepting: false` whatever `ranked.json`
  says, so they answer `rankedClosed`. The ladder and the matches stay, and so do the catalogue, the bug reports and
  the news.
- The settings of Google, Discord and mail are checked at start and not used.

Switching accounts off again deletes nothing. A match under way goes on and its result counts, and whoever was signed
in is so again when the accounts are back. Until then an account is deleted by [the operator](#operator-commands) alone.

### Requests and sessions

- Bodies are JSON (`Content-Type: application/json`) of at most 16 KiB; every answer is JSON or empty and
  never cached.
- Only the origins in `API_REPORT_ORIGINS` and loopback get CORS headers, with credentials; any other `Origin`,
  `null` included, answers 403. A write that carries a cookie but no `Origin` is refused too.
- A sign-in names its `transport`. `cookie`, the default, sets an `HttpOnly`, `SameSite=Lax` cookie that
  scripts cannot read. `token` returns the token once in the answer, for the desktop app and for a page on another
  site, neither of which the cookie reaches; it comes back as `Authorization: Bearer <token>` and counts before a cookie.
- The cookie is `Secure` and called `__Host-on_session`, which only this host can set. `API_COOKIE_DOMAIN`
  is for a second host name of the server: it shares the cookie, as `__Secure-on_session`, with every host
  below the domain, and any of them can then read or plant a session. A server asked by a loopback `Host` without a proxy in front sets a plain
  `on_session`, since it has no TLS. So a game page on `http://localhost:<port>` stays signed in only to a
  server on `http://localhost`, not on `127.0.0.1` or another site; use the `token` transport there.
- A session ends 180 days after its last use, on sign-out, when its owner ends it from the list, and, all
  but the current one, when the password changes. An account keeps its 20 last used sessions.
- A stop takes no new requests and waits up to 4 seconds for the answers under way.

### Account routes

| Route | Body | Answer |
| --- | --- | --- |
| `GET /v1/auth/features` | | `{ accounts, google, discord, email, terms }`: whether there are accounts, the ways in this server offers and the version of the terms in force |
| `POST /v1/auth/register` | `{ name, email, password, terms, language?, transport? }` | `{ registration }`; sends a code to the address and makes no account yet |
| `POST /v1/auth/register/confirm` | `{ registration, code }` | `{ account, token? }`: makes the account and signs it in |
| `POST /v1/auth/login` | `{ login, password, transport? }` | `{ account, token? }`; `login` is the name or the address |
| `POST /v1/auth/logout` | | 204, signed in or not |
| `GET /v1/auth/me` | | `{ account }`; renews the cookie |
| `POST /v1/auth/name` | `{ name }` | `{ account }` |
| `POST /v1/auth/password` | `{ current?, password }` | `{ account }` |
| `POST /v1/auth/delete` | `{ password? }` | 204 |
| `GET /v1/auth/sessions` | | `{ sessions }`, the last used first |
| `DELETE /v1/auth/sessions/<id>` | | 204 |
| `POST /v1/auth/oauth/<service>/begin` | `{ transport?, redirectPort?, challenge?, link?, password? }` | `{ url, attempt }` |
| `GET /v1/auth/oauth/<service>/callback` | | A page for the browser, or a redirect to the desktop app |
| `POST /v1/auth/oauth/attempt` | `{ attempt, verifier?, code? }` | `{ state }`: `pending`, `needsName` with a `suggestedName?`, or `done` with `account` and `token?` |
| `POST /v1/auth/oauth/complete` | `{ attempt, verifier?, name, terms }` | `{ account, token? }` |
| `POST /v1/auth/oauth/<service>/remove` | `{ password? }` | `{ account }`; the other sessions end |
| `POST /v1/auth/email` | `{ email, password?, language? }` | `{ account }`; sends a code to the new address, which until then is `nextEmail` |
| `POST /v1/auth/email/confirm` | `{ code }` | `{ account }`; the address takes the place of the one before |
| `POST /v1/auth/email/reset` | `{ email, language? }` | `{ reset }`, whether or not anybody has the address |
| `POST /v1/auth/email/reset/confirm` | `{ reset, code, password, transport? }` | `{ account, token? }`: sets the new password, ends every session and removes the Google and Discord logins, which a thief may have added |

`<service>` is `google` or `discord`; `language` is a game language code. `packages/data` describes each
field.

A refusal is `{ "error": "<code>" }`, some with more values, and the game words it itself:

| Status | Codes |
| --- | --- |
| 400 | `badRequest`, `nameInvalid` and `passwordInvalid` with a `reason`, `termsRequired`, `emailInvalid` |
| 401 | `signedOut`, `wrongCredentials` |
| 403 | `originNotAllowed`, `wrongPassword`, `signInAgain`, `signInCancelled`, `wrongCode` |
| 404, 405 | `notFound`, `notOffered`, `methodNotAllowed` |
| 409 | `nameTaken`, `nameReserved`, `renameTooSoon` with `availableAt`, `loginTaken`, `loginExists`, `lastLogin`, `emailTaken`, `emailNeeded` |
| 410 | `attemptEnded`, `codeEnded` |
| 413, 415 | `bodyTooLarge`, `bodyNotJson` |
| 429, 503 | `rateLimited`, `busy`, both with `retryAfterSeconds` and `Retry-After` |
| 500 | `internal` |
| 503 | `providerFailed`, `mailNotSent` |

A wrong password, an unknown name or address and an account without a password get the same answer after the
same work.

### Names and passwords

- A name has 3 to 20 characters: letters of the scripts in everyday use, digits, `_`, `-` and single
  spaces. Two are enough when both are Chinese characters, kana or Korean syllables. One word keeps to one
  alphabet, though Latin letters may stand among Chinese, Japanese and Korean ones. Invisible characters,
  symbols, loose accents and single Korean letters are refused.
- Two names count as the same when they look alike: case, accents, separators and similar letters
  (`l`, `I`, `1`; Latin and Cyrillic `a`; `rn` and `m`) do not tell them apart. Signing in finds an
  account by any such spelling. The game's name and words like `admin` are reserved, also as one word of a
  longer name.
- A name can change once in 30 days. The former names stay on record; one is free for others 30 days after
  it was given up, so nobody can take it over at once and pose as its former owner.
- A password has 8 to 256 characters and is neither one of the commonest nor the name. It is stored as
  scrypt with its cost, two hashes run at a time and 16 wait; past that the server answers `busy`.
- Every account with a password has a confirmed address, which can change but not go. One made through Google or
  Discord needs none until it sets a password; before that the server answers `emailNeeded`.
- Changing the password or the address, adding or removing a login and deleting the account take the password
  again. An account without a password needs a sign-in of the last 15 minutes instead.

### Sign-in through Google and Discord

The server asks Google for `openid` and Discord for `identify`, and keeps the service's id of the person and
nothing else. Discord's display name is offered as the account name when it is free, and then forgotten. This
never finds an account by an e-mail address: only somebody signed in to it can add a login.

1. The game calls `begin` and opens `url`, the service's own page. Nobody but the caller gets `attempt`.
2. The service sends the browser to `callback`. The server asks the service who that was.
3. The game asks `attempt` how it went. `needsName` is the first sign-in of that person: ask for a name and
   the terms and send `complete`. The session comes only in these two answers, never in an address.

**Web page.** `begin` sets the `on_sign_in` cookie, by which the browser is known at the callback and at each
question. Open the popup in the click itself, before `begin` answers, or the browser blocks it. Ask every
2 seconds, one question at a time. The callback shows a page of its own in the browser's language and closes
itself where it may.

**Desktop app.** It listens on a free port of `127.0.0.1`, makes a random `verifier` of 43 to 128 letters and
digits and sends `transport: "token"`, `redirectPort` and `challenge`, the base64url of the verifier's
SHA-256. The system browser ends at `http://127.0.0.1:<redirectPort>/?code=<code>&state=<state>`, or
`?error=<code of a refusal>&state=<state>`, the `state` being the one in the `url` that `begin` gave. The app sends `attempt`, `verifier` and `code` to `attempt`, and `verifier` to `complete` too. A code
that is not its own gets `pending`: keep listening.

**Web page on the player's own machine.** A game at `http://127.0.0.1:<port>` or `http://localhost:<port>`, such as one under
`npm run dev`, gets no cookie from a server on another site. It goes the way of the desktop app, `redirectPort` being the
port it stands at. The popup comes back to that address, where the game takes a `code` or `error` with a `state` and nothing
else for the end of a sign-in. It hands it over a `BroadcastChannel` to the page that waits for that `state` and closes; when
none does at `127.0.0.1` it goes on to `localhost`. A waiting page ends with the attempt or when the player cancels. A page at any other address of another site
offers no Google or Discord: it has no safe way back.

An attempt lives 10 minutes, and 10 more once the service has answered; it is in memory, comes back once and
gives one session. It is built against somebody who begins a sign-in and sends its link to a player. The
player's browser has no cookie of that attempt, so the server refuses it before it asks the service. In the
desktop way the code goes to the player's own machine, and whoever began hears `pending` until the end. A
program already running on the player's machine is not something this can stop.

`link: true` in `begin` adds the login to the account signed in, in the same steps. The last way in cannot be
removed; a login of a service the server no longer offers does not count as one.

### Codes by e-mail

A code comes back from the address before anything is done with it: an account is made, an address is stored or a
password replaced. One address belongs to one account and signs in in place of the name. Who asks for a code to an
address another account has gets `emailTaken` at once and no mail; it counts as a mail asked for, so nobody can go
through many addresses.

- A code has 6 digits, lives 15 minutes and takes 5 tries. It is kept in memory alone, so a restart ends it: in the
  database six digits could be guessed back even from a hash. At most 10,000 wait for each purpose, then the oldest go.
- Until `register/confirm` there is no account, and the name is free for everybody. Both the name and the address
  are looked up again there, so it may answer `nameTaken` or `emailTaken`. To send the code again or to another
  address the game calls `register` again; an older `registration` keeps its own code until that ends.
- `email/reset` answers the same for an unknown address and sends its mail after the answer.
- A mail that did not go out (`mailNotSent`) counts toward no limit, and the code sent before it still works.
- `registration` and `reset` bind the code to who asked, so strangers cannot use up the owner's tries.
- An address another took the place of gets a mail that says so, in the language it was confirmed in, whatever the
  change asks for. For 7 days `email/reset` still works by it.
- Only one former address of an account leads back at a time. One replaced during the 7 days of an older one never does,
  since it may be a thief's, and its mail tells of no way back. When the account gets the older one again, by a reset or
  by `email/confirm`, no other leads there. So a thief who knows the password cannot keep the account by changing its
  address, however often. An owner who changed it in the days before a theft gets back by the older address alone.
- Mails are plain text and HTML in the game's languages and look, with what the code is for and no link. They load
  nothing from a server: the logo is sent along. They never carry the name a stranger typed.
- Without `API_MAIL_KEY` or `API_MAIL_TO_LOG`, `features` answers `email: false`: nobody can sign up with a
  password, reset one or change an address. Signing in goes on, and so do sign-ups through Google and Discord.

### Setting up other ways in

Each is off until all of its settings are there and [accounts are on](#switching-accounts-on); `features` tells
the game. A server with only half of a pair, or without `API_PUBLIC_URL`, does not start. The start log names
what is on, never a key; its `mail` is `resend`, `log` or `null`.

| Service | Where | Register |
| --- | --- | --- |
| Google | Google Cloud console, Google Auth Platform: a client of type "Web application" | Redirect address `<API_PUBLIC_URL>/v1/auth/oauth/google/callback`; scope `openid`; publish the app, or only its test users can sign in |
| Discord | Discord developer portal, an application's OAuth2 page | Redirect address `<API_PUBLIC_URL>/v1/auth/oauth/discord/callback`; leave "Public client" off |
| Resend | Resend dashboard | The domain of `API_MAIL_FROM` with its SPF, DKIM and DMARC records; a key that may only send |

- The address must match to the letter. For a server at home register `http://localhost:8790/...` in an
  application of its own and set `API_PUBLIC_URL=http://localhost:8790`. The desktop app needs no address
  registered.
- The callback always comes to `API_PUBLIC_URL`. A game page that talks to the server through a second host
  name can sign in this way only when `API_COOKIE_DOMAIN` covers both.
- Leave the query of `/v1/auth/oauth/*/callback` out of a proxy's access log. It holds a code that works once
  and only with this server's secret, but no log needs it.
- The keys belong in the environment of the server alone. The server reaches `accounts.google.com` only
  through the player's browser; it calls `oauth2.googleapis.com`, `discord.com` and `api.resend.com` over
  HTTPS itself.
- The privacy note has to name the services that are on.

### Limits

In memory, so a restart clears them. A spent limit gives single uses back evenly over its window. Clients
are keyed as for [bug reports](#bug-reports), an IPv6 /56 at three times the amount. Names are public, so
guesses at one name cannot lock its owner out: each client keeps a few tries of its own, the address of the
account counts apart from its name, and a mailed code counts toward neither.

| What | Limit |
| --- | --- |
| Everything one client sends but `GET`, counted before the body is read | 200 in 10 minutes |
| Sign-ins of every kind and mailed codes one client brings back | 30 in 15 minutes |
| Failed sign-ins to one name or address, from everywhere | 200 an hour, then 3 an hour per client |
| Wrong passwords of somebody signed in | 10 in 15 minutes per account |
| Questions of one client how a sign-in goes, apart from the first row | 1200 in 10 minutes |
| Mails one client asks for | 10 an hour and 30 a day |
| Mails to one address, from everywhere | 3 an hour and 8 a day, then 1 a day per client |
| Codes for new accounts and new addresses, of the whole server | 40 a day; past it `mailNotSent`, and the log tells |
| Codes for resets, of the whole server | 10 a day; past it only the log tells |

The last two keep the server within Resend's free plan, 100 mails a day and 3,000 a month: a flood gets at most 98 codes
through on its first day and 50 on each day after. The notices of changed addresses are not counted. With a larger plan
raise them in `packages/api/src/auth/limits.ts`.

### Stored accounts

`<ON_API_DB_DIR>/api.sqlite`, with its `-wal` and `-shm` files beside it, holds what a player's account
needs and nothing about the client: no network address, no user agent. Deleting an account erases its name,
former names, password, e-mail address, logins and sessions, overwrites them in the file
before it answers, and frees the name. The bare id stays for the matches that name it. Its name and what it said in
ranked matches go later, as the game tells before the deletion: from the [stored recordings](#recordings) after 30 days,
though not before the match is decided, and from backups when the operator drops those, of which the server knows
nothing. A relay keeps its own copy of a recording for a day after this
server took it. What the opponent wrote stays, also where it names the player. The relays' shared chat keeps what
was said under the account's name for its two weeks, but [without the name](NETWORK.md#names-in-the-hall).

The server keeps the database and the two files beside it readable by its own user alone, whatever the directory allows.

The e-mail address is stored with the language of its mails. It is readable, because a key to encrypt it would lie on
the same server and protect only copies of the file. Encrypt those copies whole: they hold password hashes too. A former
address is deleted once its 7 days are over, at the next sign-in of anybody or start of the server.

The server migrates the database at start, in one transaction. It refuses to start on a database a newer
build migrated, so going back to an older image needs the database from before the upgrade. Copy a running
database with SQLite's `VACUUM INTO` or its backup command, never file by file. Another process may write
to it at the same time; the whole server waits for a long write, up to 5 seconds.

Node 22 prints one `ExperimentalWarning` about SQLite at start.

### Putting a copy of the database back

A copy has the accounts deleted since it was made, with their names, passwords and addresses. `deleted-accounts.txt` beside
the database is what tells them: the bare id of every account ever deleted, one on each line, written with each
deletion, the operator's included. It is no part of a copy of the database, and the server never takes a line out of it.

1. Stop the server. Put the copy in the place of `api.sqlite` and remove the old `-wal` and `-shm` files. Leave
   `deleted-accounts.txt` as it is.
2. Empty the sessions. Those that ended since the copy would hold again, a thief's too; everybody signs in anew.
   `node -e "new (require('node:sqlite').DatabaseSync)(process.argv[1]).exec('DELETE FROM sessions')" <ON_API_DB_DIR>/api.sqlite`
3. Before the server starts, run `player delete --from <ON_API_DB_DIR>/deleted-accounts.txt`. A copy of an older
   build is refused there: start the server first, which migrates it, and run the command right after.
4. Start the server. While accounts of the list are there again, it logs `deleted accounts are back` with
   their number at every start. It deletes none by itself, in case the copy is back because of wrong deletions.

- The command deletes as the owner did, for good, and may run again: it passes over what is deleted already and
  over accounts made after the copy, says how many of each there were, and notes each deletion in the log.
- The 30 days after which the stored recordings lose the name begin again with it.
- Passwords, Google and Discord logins and addresses are those of the copy. Tell the players: whoever changed one since
  has to do it again, and an old password that somebody else knows works until then.
- A lost disk takes the list along. Copy it to another place too, and more often than the database, since only what
  is newer than the copy matters. It holds nothing but ids. Accounts deleted after its last copy come back unnoticed.

## Ranked play

Seasons of 1v1 matches between accounts and the ladder they add up to. Relays play the matches; this
server keeps and rates them. `packages/data` (`schema/ranked/`) owns the settings, the queries and the
answers.

### Settings

`<ON_API_DB_DIR>/ranked.json` says what a match is played under. It is read again whenever it changes, as
the [news](#news) are: an invalid file keeps the last good settings and logs one `ranked settings refused`
with the reason. So is one with a seat, a nation or a map name no relay takes. Without the file, or without
a season, no match can start. A match under way keeps what it started with.

```json
{
  "accepting": true,
  "closesAt": null,
  "vetoes": 2,
  "peaceMinutes": 60,
  "speeds": [3, 2],
  "nations": [1, 2, 3, 4, 7],
  "pool": [
    { "map": "wyspa_lupiezcow", "pairs": [[0, 1]] },
    { "map": "bogata_kotlina", "pairs": [[0, 2], [1, 3]] },
    { "map": "plytkie_brody_1_1", "pairs": [[0, 1]] },
    { "map": "piramida_skarbow", "pairs": [[0, 5]] },
    { "map": "wyspa_egejska", "pairs": [[0, 1]], "peaceMinutes": 45 }
  ],
  "notices": ["waiting", "started", "ended", "leader", "season"]
}
```

| Key | Meaning |
| --- | --- |
| `accepting` | `false` takes no new match |
| `closesAt` | From this moment no new match starts, like `2030-01-31T18:00+01:00`; `null` plans no end. Set it before an update that stops the relays |
| `vetoes` | How many maps each player may strike. Twice the vetoes must leave a map |
| `peaceMinutes` | The peace at the start in match time: 30, 45, 60, 75, 90, 120 or 180. A map may name its own |
| `speeds` | The game speeds a room's creator may choose from, each at most 8; a new room starts on the first. All of them count in one ladder |
| `nations` | The tribe numbers a player may choose from |
| `pool` | The maps by id; `pairs` are the seats that may meet on one |
| `notices` | What the server tells a chat, see [notices](#notices) |

`npm run api:admin -- settings check <file>` judges a file as the server would and tells whether it takes new matches.

### Seasons and matches

- A season runs until the next one starts; an operator starts them. A match counts for the season it started
  in, however late it ends or its result arrives. A season is `closing` while one of its matches has no
  result, then `final`: only then its first three carry a badge.
- `season start` with `--replace` first takes back the latest season: one that still waits for its start, or one started
  by mistake, as long as it has no match, whatever became of it. The season before it then goes on until the new one starts,
  as if the other had never been. A notice already sent stays sent.
- A match is `running`, then `settled`, `aborted` (it never came about: a game did not load, or the two did not
  start on the same tick), `noResult`, or in `review` until it has been [run again](#re-runs) from its
  recording. An operator can make it `voided` or decide it.
  Only `settled` matches count, and one a later check put back into `review`, until the operator decides.
- The first word on a match counts and repeating it changes nothing, so a relay may send again what got no
  answer. A re-run decides only matches in review, and an operator's decision stands above both.
- A match its relay has not named for 5 minutes ends as `noResult`. It is the one end the relay may still
  replace, when it comes back with the result.
- Times come on the relay's clock together with what that clock shows as it sends, so a wrong clock or a
  message that waited moves no match into another season.

### Rating

Glicko-2 with one update per match and its volatility fixed at 0.06. Everybody starts a season at 1500 with a
deviation of 150, which falls to 60 at least and grows slowly while a player does not play. A first match
between two newcomers moves about 50 points, an even one between regular players about 10, and a win gives
at least 3. The numbers were chosen in a simulation of a small ladder.

Each of a player's first five matches of a season adds a bonus of 50 points, won or lost. The points shown
and the order of the table hold it; the forecast of a match leaves it out, since it says nothing of strength.

Of the matches of the same two players within seven days three count in full and later ones half, the least
win included. There is no rule for large gaps, no trial period and no decay. A player has a place from the first settled match on:
by rating, then matches won, then who got there first.

The table and the ratings of a season are only ever computed from all its settled matches in the order they
ended. A late, changed or voided result therefore needs no correction of its own. A season of 5000 matches
takes 15 to 40 ms, during which the server answers nothing else.

### Ranked reads

Open to every origin like the other `/v1` reads, the same for everybody and cacheable for 10 seconds, with an
`ETag`. They tell a player's name, region, matches and points and nothing else about the account. Refusals
are `badRequest` (400), `notFound` (404) and `rateLimited` (429, with `Retry-After`) as `{ "error": "<code>" }`. One client
gets 1200 reads in 10 minutes. Lists answer 50 rows from `offset`.

| Path under `/v1/ranked/` | Query | Answer |
| --- | --- | --- |
| `config` | | `{ open, season, settings, relays }`: whether a match may start now, and under what; `settings` leaves out `accepting` and `notices`, and `relays` gives the `id` and the address `url` of each official relay |
| `seasons` | | `{ seasons }`, the newest first, a planned one included |
| `ladder` | `season`, `region` (`eu`, `na`, `ap`), `q`, `offset` or `around` | `{ season, total, offset, rows }`. `q` is part of a name as loosely as names are told apart; `around` is an account whose row the page is laid around |
| `players/<account>` | `season`, `viewer` | Standing, rating chart, badges, the place in every season played, the first page of matches and the wins and losses against `viewer` |
| `matches` | `season`, `player`, `offset` | `{ total, offset, matches }`, the latest first |
| `matches/<id>` | | `{ match }` |

Without `season` an answer is about the running one, and `matches` about all. `place` is the place in the
whole ladder, whatever the filter. The region is the one the player last asked to play from in that season. A
deleted account keeps its row and its matches with `name: null`. A banned one keeps them too, marked
`banned`: a ban only stops new matches, and points won unfairly are taken back by voiding the matches.

### Ranked routes of a signed-in player

As the [account routes](#requests-and-sessions): JSON, the game's own origins, a session.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /v1/ranked/tickets` | `{ for: "entry", address }` or `{ for: "ranked", address, region? }` | `{ ticket, expiresAt, account: { id, name } }`: a proof of the account for the official relay at that address, good once and for 2 minutes, and whose it is. `entry` is for [coming to the relay](NETWORK.md#official-relays-and-accounts), `ranked` for a ranked room. Ask for it right before connecting, or creating or joining the room |
| `POST /v1/ranked/matches/<id>/report` | `{ player, reason, note }` | 204; the first report of an account about a match stays |

- `address` is where the game is really connected, never the name a relay gives itself: anybody can run a relay that says it
  is `eu`, and whoever holds a ticket for `eu` can play there as its owner. The game gives the ticket to that connection
  alone. Upper case, a trailing slash and the default port make no difference; `ws` in place of `wss` does.
- A ticket is refused with `relayUnknown` (404) for an address that is not on the list, and a ranked one also with
  `rankedBanned` (403), `rankedClosed` (409), or `matchRunning` (409) with `match` and `relay` while the account plays on
  another relay. An account gets 60 of both in 10 minutes. The region goes to the ladder; without one it stays as it was,
  at first the relay's.
- Anybody signed in may report a player of a match, not only the opponent, since names and results are open to all: 10
  in an hour and 30 in a day. `report list` shows them to the operator, and so do `match show` and `player show`. Deleting
  an account erases what it wrote.

### Official relays

Only relays the operator lists may play ranked matches. [The official link](NETWORK.md#the-official-link) is the
contract; the relay's side is set up in [Ranked games](BUILDING.md#ranked-games).

```bash
API_RANKED_RELAYS="eu=eu,wss://eu.example.org,<key>;na=na,wss://na.example.org,<key>"
```

- An entry is `<id>=<region>,<address>,<public key>`: the relay's `RELAY_RANKED_ID`, one of `eu`, `na` and `ap`, the
  WebSocket address players join it at, and the key it logs at every start. The address is what tells the relay from
  one that only claims its name, so it has to be the one the game connects to (`network/server/regions.ts` in the app), and
  `wss://` but for a relay on this machine.
- A relay makes up to 3000 calls in 10 minutes, five a second, and adds up to 320 hall lines a minute: 120 new ones and the 200 it
  may have kept, which it brings again after a restart of the server. Everybody else hears the same
  `relayRefused`, before a byte of a body is read. `relay refused` in the log names a listed relay with a wrong key
  or a clock off by over a minute.
- A match that begins after the ban or the deletion of one of its accounts is not taken, nor one a relay tells of over
  30 days after its start: the relay ends both unrated. So a relay with a stolen key cannot reach seasons long past.
- The hall's last 200 lines and the relays' rooms and players are in memory only. After a restart the relays bring them
  again within 15 seconds, and nothing leaves the players' lists meanwhile.
- `<ON_API_DB_DIR>/ranked-ticket-key.pem` signs the tickets. The server makes it on its first start, readable by its
  own user alone. Whoever has it can play as any account: delete the file, or put another Ed25519 key (PKCS #8 PEM) in its
  place, and restart. The relays learn the new key within seconds, and only tickets under way are lost.

### Recordings

A relay's recording is the evidence of its match, and the operator's alone: no route gives it out. It lies in
`ON_API_RECORDINGS_DIR` as `<match>.jsonl.gz` just as it came, with every name and chat line, readable by the server's
user alone. The database holds its hash and size.

- To watch one, copy the file, which `match show` and `report list` name, to a computer with the game and take "Import
  from file" under "Replays" in the main menu. It plays on the version of the game the match was played on, where the game
  has the map, with the names and the chat of the match. A match given up while it loaded or counted down has `tick` 0 and
  no game to watch.
- A player's own game records every match as well. That replay stays on the player's computer and is the player's.
- An upload is hashed while it is written to `.tmp/` and moved into place whole. At most 64 MiB, 4 at a time, and
  none while less than 1 GiB of the disk is free: the relay keeps it and tries again.
- `API_RANKED_MAX_RECORDINGS_BYTES` drops the recordings of the matches that ended first while all together are
  larger. One of a running match or one in review is never dropped. A match without a recording keeps its result.
- The stored file changes once: 30 days after an account is deleted, its name, its flag and every line it wrote are
  taken out, and `?1` or `?2` stands for the name, by its place in the header. The bare account id and the orders stay,
  and so does what the opponent wrote. The server does this at night, between 1:00 and 5:00 UTC. A match that runs or is in
  review keeps its evidence whole until the first night after it is decided. Copies you made elsewhere are yours to clean.
  A recording that does not read cannot be changed, so it is deleted instead, and the log says `recording dropped` with the
  reason. After `recording not changed` the disk was to blame, and the server tries again the next night.

`/healthz` tells under `ranked`: the relays and how many seconds ago each spoke last, the matches running and in
review, how many of those only the operator will decide (`forOperator`), and the recordings' number and bytes, the limit
and whether the disk is `full`.

### Re-runs

With `API_RANKED_CONTENT_URL` the server plays a match again from its recording, in the game's own simulation, and
compares the end. It does so at once for a match in review, as soon as its recording is there, and between 1:00 and
5:00 UTC for every other settled match that got to its first tick, each once, as a check on changed games.
Never two run at once.

| The re-run | A match in review | A settled match |
| --- | --- | --- |
| reached an end, on the state the players reported if they agreed on one | ends as in the re-run | stays, or goes into review when the winner is another |
| was still open when a player resigned, left or stayed away | ends as the relay said, unless that player may have been in a false world or kept from coming back | stays, or goes into review in that case |
| was still open when the match broke off, and one player's game had left its world | the other player wins | goes into review |
| broke, or shows neither an end nor one player at fault | waits for the operator, with the reason | goes into review |
| could not be made, or broke off | waits for the operator, with the reason | stays, with the reason noted |

- When the players' games disagree, the relay writes down what each of them told, since it cannot know who was right. The
  re-run compares that with its own world on the same tick. A game that told of another state or of an end that was none,
  and did not come back into the match's world, loses the match if it broke off over that. One that took a copy and went on costs
  its player nothing. The operator decides when both were wrong, when the opponent did not send the copy that was asked for,
  or when one may have gone on in a copy that was itself false. `match show` names the seats and ticks.
- A player who dropped and came back may need a copy of the opponent's world. When that one did not send it in the minute he
  has, or the player never went on from the one he sent, giving up or staying away right then loses by no re-run either: the
  operator decides. `match show` says which it was.
- The relay cannot look into a copy, so a cheat can send a false one, and a cheat can take a true one and pretend. So a
  player who told nothing wrong until a copy of the opponent's world, and did after it, loses by no re-run, not even after
  resigning or leaving: the operator decides. `match show` has the tick of the copy and the first tick that differed. A
  difference on the very next tick is what a false copy mostly looks like, though that player alone says so. One long
  after it proves nothing either: the games compare what a tick changed, and the false part may have lain still until then.
- A settled match that goes into review keeps its points. The server never takes points back by itself: `match settle`
  or `match void` does. The season stays `closing` until then.
- `match show <match>` tells what the last re-run found, `rerun list` the latest ones, and `match rerun <match>` asks
  for one at any hour; the server takes it up within half a minute. The log has a `match re-run` line for each. What an
  operator decided is never changed.
- A match whose relay had to cut the recording is not run by itself: `match show` says `refused`.
- Each run has a process of its own, which starts at the lowest priority, without the server's settings, and ends with
  the run. It is killed after 30 minutes and gives up over 1 GiB of memory. On
  Linux the kernel ends it first when memory runs out. A match whose run broke off is not tried again unasked, also when the
  server went down with it.
- The rules and the map's documents come from the web host, by the content hash in its `version.json`, and are kept in
  `<ON_API_DATA_DIR>/ranked-content`, about 16 MB for a release. A match is played only on files with the fingerprints
  its players' games agreed on. While the host does not answer, the match is tried every 15 minutes, one asked for too. A host without
  a `version.json`, such as `npm run dev`, is read anew each time.

A re-run needs the very game the match was played with: the program carries the identity of the client sources it was
built from, and a recording of another one is refused. So build the API image from the commit the game was released
from. An API fix between two releases starts from that commit too, and leaves the client packages and
`package-lock.json` alone, or no match can be run again until the next release.

Before a release that starts a new season, so that no match is left over:

1. Set `closesAt` in the settings and wait until `/healthz` shows `running` 0 and `review` equal to `forOperator`:
   the server has then decided all it can.
2. Go through `match list --state review`. `match show` has what the relay saw and why the re-run did not decide; the
   recording still plays in the old game. Decide each with `match settle` or `match void`.
3. Release the game and the API together, then start the season.
4. Set `closesAt` back to `null`: until then no match starts in the new season either. `settings check` tells whether the
   settings take new matches.

A match left over all the same stays in review with the note that another version played it. No server and no game of the
new release can play it: decide it by what `match show` tells, or void it. Its season is not final before that.

What a re-run costs, measured with matches of two computer players whose orders were written into a recording as
the players', peace for the first hour, in the bundled program on Node 22:

| Match of 100 minutes (72000 ticks) | Orders | Recording, unpacked | Idle x86 laptop | The same, other work on every core | Memory at most |
| --- | --- | --- | --- | --- | --- |
| `bogata_kotlina`, seats 0 and 2 | 7179 | 0.07 MB, 1.1 MB | 109 s | 297 s | 393 MB |
| `piramida_skarbow`, seats 0 and 5 | 10300 | 0.09 MB, 1.5 MB | 84 s | 136 s | 367 MB |

The laptop is an AMD Ryzen 7 4800HS under WSL2. The image itself took 33 and 70 s for them on a busy Apple laptop, with
a limit of 1200 MB on the container and within 372 MB.

The longest war a relay takes stays below the limit of memory too: 11700 orders to 500 soldiers each, 200 MB as the game
keeps them and 60 MB of recording, took 573 MB at most against 425 MB for the same world without an order, and 683 MB with
a line of Chinese chat, which doubles the text in memory. That is an Apple laptop on Node 26, over 20000 ticks.

### Notices

With `RANKED_NOTICE_URL` the server posts to a chat's webhook that takes `{ "content": "..." }`, such as
Discord's. `notices` in the settings names the events, read again for each:

| Event | Told |
| --- | --- |
| `waiting` | Somebody has waited 20 seconds in a room without a password; once in 15 minutes per player |
| `started`, `ended` | A match began; its winner and both players' points, no result, or that it waits for a check |
| `leader` | Another player leads the running season |
| `season` | A season began, and the first three of the one before; once, also when it began while the server was down |

Names are escaped and mention nobody. Notices go out one by one; one that cannot be sent is logged as `notice not
sent` and dropped, and nothing waits for it. The address stays out of the log. What an operator's command decides
is not told, but for a new season.

### Operator commands

```bash
npm run api:admin -- help
npm run api:admin -- season start "Season 1"
npm run api:admin -- season start "Season 2" --at 2030-01-31T18:00+01:00
npm run api:admin -- match list --player Ogar --state review
npm run api:admin -- match rerun <match>
npm run api:admin -- match settle <match> --winner Ogar --why "the recording shows it"
npm run api:admin -- match void <match> <match> --why "arranged games"
npm run api:admin -- player ban Ogar --why "arranged games"
npm run api:admin -- player delete Ogar --why "asked by mail"
npm run api:admin -- player delete --from /db/deleted-accounts.txt
npm run api:admin -- report list --player Ogar
docker exec <container> node packages/api/dist/admin/main.js accounts count
```

They work on the database `ON_API_DB_DIR` names, beside the running server, which sees a change with the
next request. They make no database and refuse one of another build's layout. A player is a name, in any
spelling that counts as the same, or an account id. A deleted account keeps its id, which `--winner` and the commands that
only read take too.

`player delete` does what the owner's own deletion does, at once and for good. `--from` takes a file with an account id
on each line, for [a database put back from a copy](#putting-a-copy-of-the-database-back). A line that is no id is
printed and passed over: a crash may have cut it short, and a name may be somebody else's by now.

Every change to a match or a player, a list of deletions apart, needs `--why`. It is kept in the database with
its reason and who made it: `--by <name>`, else the user of the system. `log` lists them.
They name accounts by id; leave names out of a reason, because it outlives a deleted account.

## Import and play flow

| Part | Responsibility |
| --- | --- |
| API `catalog/` | Fetch and normalize upstream metadata and thumbnails |
| API `conversion/` | Download, retain and convert archives before players request them |
| `packages/formats` | Decode file formats |
| `packages/map-import` | Open archives, enforce limits and produce map documents; shared by API, pipeline and app |
| Content `local-import/` | Convert selected/dropped files in a Worker; retain the source for manual reloads; no upload |
| Content `map-source/` | Resolve shipped, catalogue and local maps through one loading interface |

The catalogue filters and sorts the compact list locally; search includes both descriptions.
Selecting an entry fetches its full details. Installation downloads and validates all its converted
maps, including campaign submaps, briefing text and images. The catalogue is files on disk; the
database holds only accounts and ranked play.

Web installs use IndexedDB; desktop installs use files on disk. Both publish source and converted
files atomically. After an IR change, old maps stay listed but cannot play: catalogue maps need a
new download; local maps need an explicit reload from their retained input. An installed catalogue
map is current while the catalogue lists its `fingerprint` and `languages`: a language a translation
overlay added or removed offers the entry as an update, a text changed within a listed language does
not. Opening the library does not start conversions. Desktop file selection uses validated IPC and
rejects symlinks. Import limits apply on both hosts; desktop storage has no aggregate budget.

Map ids use `<entry id>-<folder slug>`, with `-2`, `-3` for duplicate slugs. `folder` and the terrain/script
`fingerprint` let the client detect maps already shipped with the game. Exact matches play the shipped
copy; partial or different versions can be downloaded. `kind` and `series` come from upstream category
keywords; unknown categories use `other`, and `categoryLabel` retains the original text.

Playing still requires shared game content: sprites, audio and rules. Multiplayer uses the same map
selection flow; the room protocol handles map transfer, not this HTTP API.

## Fresh checkout and offline replay

Normal `npm run dev` uses the public API. The mock is an offline replay server, not a downloader or
an example catalogue. A fresh checkout has no replay cache.

Prepare the local cache once against the live upstream. Conversion needs the content build's map
conversion view in the data directory:

```bash
mkdir -p .api-upstream-cache/map-conversion-view
cp content/map-conversion-view/*.json .api-upstream-cache/map-conversion-view/
ON_API_DATA_DIR=.api-upstream-cache npm run api
```

Wait for conversion to finish, then stop it. In three separate terminals:

```bash
npm run api:upstream-mock
ON_API_UPSTREAM=http://127.0.0.1:8791 npm run api
ON_API_URL=http://127.0.0.1:8790 npm run dev
```

The mock reads gitignored `.api-upstream-cache/`; the API writes `.api-data/`, which needs the same
`map-conversion-view/` copy. The app connects to 8790, not the mock on 8791. Build [base game content](DEVELOPMENT.md#local-game-content) separately.

Mock details:

- Listens on `127.0.0.1:8791`; `PORT` changes the port.
- `ON_UPSTREAM_CACHE_DIR` optionally selects another cache directory.
- Reads the `raw/`, `archives/` and `thumbnails/` layout above. Rewrites catalogue file/image URLs
  to its own origin and logs requests. Pages after the last cached page return empty `data`.
- Missing required directories prevent startup. Missing archives and unknown routes return 404.

Synthetic API tests need no downloaded maps:

```bash
npx vitest run --project core packages/api
```

## API image

```bash
npm run api:image
docker run --rm -p 127.0.0.1:8790:8790 -v on-api-data:/data -v on-api-reports:/reports \
  -v on-api-db:/db -v on-api-recordings:/recordings open-northland-api
curl -s http://127.0.0.1:8790/healthz
```

`packages/api/Dockerfile` supports `linux/amd64` and `linux/arm64`. It includes compiled API,
map-import, formats, data, net-protocol and translations packages, the repository's `translations/` overlays at
`/app/translations`, and runtime dependencies. The simulation for the [re-runs](#re-runs) is one bundled file of 10 MB,
`dist/rerun-program.js`, so the packages it is made of are not in the image. It contains no Pixi or game content. Archives and
converted maps stay in `/data`, bug reports in their own volume `/reports`, the accounts and ranked play in
theirs, `/db`, and the recordings in a fourth, `/recordings`. A new overlay reaches the catalogue with the next image.

Defaults: `PORT=8790`, `ON_API_DATA_DIR=/data`, `ON_API_REPORTS_DIR=/reports`, `ON_API_DB_DIR=/db`, `ON_API_RECORDINGS_DIR=/recordings`. The `API_BUILD` build argument sets the reported build,
`API_GAME_VERSION` the catalogue's game release.
Health becomes ready after the first catalogue sync; conversion continues in the background.
