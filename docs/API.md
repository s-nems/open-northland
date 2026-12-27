# API server

## Running it

```bash
npm run api
PORT=9000 API_SYNC_INTERVAL=30m npm run api
```

`npm run api` builds the workspace and starts `packages/api`. The server keeps a local catalogue, archives and
converted maps, stores the bug reports players send, and holds the accounts and ranked matches. It runs the
simulation only for the [re-runs](#re-runs) of ranked matches, in a process of its own.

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
| `API_TRUST_FORWARDED_FOR` | `0` | `1` takes a client's address from the last `X-Forwarded-For` entry and marks session cookies `Secure`; set only behind a proxy that overwrites the header |
| `API_REPORT_ORIGINS` | `https://game.opennorthland.org,app://game` | Comma-separated browser origins that may post reports and use accounts; loopback `http` origins always may |
| `ON_API_DB_DIR` | `.api-db` | Directory of the [database](#stored-accounts), relative to the working directory |
| `API_ACCOUNTS` | `off` | `on` offers accounts, which ranked play needs; see [switching accounts on](#switching-accounts-on) |
| `API_PUBLIC_URL` | unset | The server's address as browsers reach it, like `https://api.example.org`; needed for Google and Discord |
| `API_GOOGLE_CLIENT_ID`, `API_GOOGLE_CLIENT_SECRET` | unset | Together offer sign-in with Google; see [setting up](#setting-up-google-discord-and-mail) |
| `API_DISCORD_CLIENT_ID`, `API_DISCORD_CLIENT_SECRET` | unset | Together offer sign-in with Discord |
| `API_MAIL_KEY`, `API_MAIL_FROM` | unset | Together send mailed codes: a Resend key and the sender, an address or `Name <address>` |
| `API_MAIL_TO_LOG` | `0` | `1` writes every mail, code included, to the log instead of sending it; for development and test servers |
| `API_COOKIE_DOMAIN` | unset | Shares the session cookie with every host below this domain, which has to cover `API_PUBLIC_URL`; for a server with [several addresses](#the-address-the-game-uses) |
| `API_RANKED_RELAYS` | unset | The relays that may play ranked matches; see [official relays](#official-relays) |
| `ON_API_RECORDINGS_DIR` | `.api-recordings` | Directory of the [recordings](#recordings) of ranked matches, relative to the working directory |
| `API_RANKED_MAX_RECORDINGS_BYTES` | unset | Past this many bytes the oldest recordings go; unset keeps every one |
| `API_RANKED_CONTENT_URL` | unset | The game's web host, like `https://game.example.org`; switches on [re-runs](#re-runs) |
| `RANKED_NOTICE_URL` | unset | A chat webhook for [notices](#notices), a secret |
| `RANKED_NOTICE_LANGUAGE` | `pl` | Language of the notices, `pl` or `en` |

Report limits ([bug reports](#bug-reports)), each a positive integer:

| Variable | Default |
| --- | --- |
| `API_REPORT_MAX_BYTES` | 524288 (512 KiB compressed report) |
| `API_REPORT_ADDENDUM_MAX_BYTES` | 8388608 (8 MiB compressed addendum) |
| `API_REPORT_MAX_INFLATED_BYTES` | 2097152 (2 MiB inflated report) |
| `API_REPORT_ADDENDUM_MAX_INFLATED_BYTES` | 16777216 (16 MiB inflated addendum) |
| `API_REPORT_IP_HOURLY`, `API_REPORT_IP_DAILY` | 6, 20 reports per client |
| `API_REPORT_IP_ADDENDA_HOURLY` | 6 addenda per client |
| `API_REPORT_GLOBAL_HOURLY` | 200 uploads kept from all clients |
| `API_REPORT_GLOBAL_HOURLY_BYTES` | 268435456 (256 MiB from all clients: each upload's compressed body, or the files it decoded to when larger) |
| `API_REPORT_IP_HOURLY_BYTES` | 16777216 (16 MiB of those bytes per client) |
| `API_REPORT_FINGERPRINT_DAILY` | 10 stored reports per error fingerprint, one per client; reports with a comment or contact are not capped |
| `API_REPORT_MAX_STORED_BYTES` | 2147483648 (2 GiB stored) |
| `API_REPORT_MAX_STORED` | 20000 stored reports |

### The address the game uses

The game uses `https://api.opennorthland.org`. `ON_API_URL` names another server when Vite starts, when the app is built
and when the desktop app starts. `?api=http://127.0.0.1:8790` does so for one session.

Anybody can write a link with `?api=`, so on the web passwords, sessions and ticket requests still go to the addresses of
the build alone, unless page and server both run on loopback. A server for a trial therefore goes into `ON_API_URL`.

`ON_API_URL` takes several addresses of one server split by commas, its own first and proxies nearer to distant players
after it. The game uses the one whose `/healthz` answers first. This needs two things:

- `API_COOKIE_DOMAIN` has to cover them all, or the player is signed in to one only.
- The main proxy, in front of the server, passes on the player's address as the last `X-Forwarded-For` entry, or
  everybody behind the nearer proxy shares the [limits](#limits) of one client. It believes the nearer proxy alone about
  that address, or anybody can forge one.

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

Resource routes accept `GET` and `HEAD`, report routes only `POST`, and account routes the methods
[listed there](#account-routes). A request has 10 seconds to arrive, a relay's recording 10 minutes.

| Path | Response |
| --- | --- |
| `/healthz` | Build, game version, last sync time, staleness, entry count, conversion counts, whether the report store is `full` and whether the report decoder is failing (`decoderFailing`); under `mail` whether the last three mails or more did not go out (`failing`), `null` on a server without mail; under `ranked` each relay's `silentSeconds`, counted from the server's start with `heard` false until it speaks, the matches `running`, in `review` and left `forOperator`, and the recordings with whether their disk is `full`; 503 until a catalogue is loaded |
| `/v1/catalog` | Compact `CatalogBrowse` list, sorted by id; `X-Game-Version` names `API_GAME_VERSION` when set, and `X-Map-Format` the map format version the conversions are written in |
| `/v1/maps/<id>` | Full `CatalogEntry`, including map indexes and lobby rosters |
| `/v1/maps/<id>/thumbnail` | Screenshot or 404 |
| `/v1/maps/<id>/file` | Original archive as an attachment, or 404 |
| `/v1/content/<irVersion>/<mapFormat>/maps/<mapId><suffix>` | Converted map file; a request for another IR version or map format version answers 404 |
| `/v1/news` | The main menu's news, `NewsDocument`; see [news](#news) |
| `/v1/online` | `{ "players": 8 }`: the connections at the relays of `API_RELAYS`, summed over those whose `/healthz` answers within 3 seconds; `null` when none does. Asked on demand, at most every 30 seconds |
| `POST /v1/reports`, `POST /v1/reports/<id>` | A bug report and its addendum; see [bug reports](#bug-reports) |
| `/v1/auth/*` | Accounts and sessions; see [account routes](#account-routes) |
| `/v1/ranked/*` | [Ranked reads](#ranked-reads), and [two routes](#ranked-routes-of-a-signed-in-player) for signed-in players |
| `/v1/relay/*` | For [official relays](#official-relays) alone |

Map suffixes: `.terrain.json`, `.meta.json`, `.texts.json`, `.script.json`, `.briefing.json`; per
sub-map the meta document lists, `.sub-<subMapId>` before `.terrain.json`, `.script.json`, `.texts.json`
and `.briefing.json`; per listed picture or recording, `.asset-<16hex>.png` or `.ogg`. Schemas live in
`packages/data`.

HTTP behavior:

- `/v1` reads, `/v1/auth/*` apart, allow all CORS origins and expose `ETag`, `X-Game-Version` and `X-Map-Format`.
  `OPTIONS` returns 204 and allows `GET`, `HEAD`, `If-None-Match`.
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
succeeds. Clients are keyed by a keyed hash of their address held only in memory, an IPv6 address by
its /64. All clients of one IPv6 /56 together get three times what one client gets, those of a /48 ten
times: one holder may have as many, and so may many phones of a mobile network. Client addresses are
never logged or stored.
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

Multiplayer on the official relays needs an account. `packages/data` (`schema/account/`) owns the requests, the answers, the error
codes and the rules for a name, so the game checks a form while it is filled in.

### Switching accounts on

Set `API_ACCOUNTS=on`. It is off by default because a server with accounts keeps names, passwords and e-mail
addresses: first there have to be terms, a privacy note and a backup of the database.

Without accounts:

- The game shows no way to sign in. Whatever needs an account answers `notOffered`, never `signedOut`, at which the
  desktop app would drop its session.
- The official relays [let everybody in by a nick](NETWORK.md#official-relays-and-accounts).
- No ranked match starts, whatever `ranked.json` says. The ladder and the matches stay readable.

Switching accounts off again deletes nothing: a running match still counts, and sessions hold when the accounts are
back. Until then only [the operator](#operator-commands) can delete an account, with `player delete <account id>`.

### Requests and sessions

- Bodies are JSON of at most 16 KiB. Answers are never cached.
- Only the origins in `API_REPORT_ORIGINS` and loopback may call. Any other `Origin` gets 403, and so does a write
  that carries a cookie and no `Origin`.
- A sign-in names its `transport`. `cookie`, the default, is for a page on the server's own site. `token` is for the
  desktop app and pages on another site, which send it back as `Authorization: Bearer <token>`.
- The cookie belongs to this host alone. With `API_COOKIE_DOMAIN` every host below the domain can read it or plant
  another, so keep that domain narrow.
- A session ends 180 days after its last use, on sign-out or when its owner ends it. A new password ends all but the
  current one. An account keeps its 20 last used sessions.

### Account routes

`schema/account/` has the bodies, the answers and what each error code means, `auth/refusals.ts` the status of each code.

| Route under `/v1/auth/` | What it does |
| --- | --- |
| `GET features` | Tells what this server offers and the version of the terms in force |
| `POST register`, `POST register/confirm` | Mails a code, and makes the account when it comes back |
| `POST login`, `POST logout` | Signs in by the name or the address, and out |
| `GET me` | Gives the account and renews the cookie |
| `POST name`, `POST password`, `POST delete` | Changes or deletes the account |
| `GET sessions`, `DELETE sessions/<id>` | Lists the sessions, ends one |
| `POST email`, `POST email/confirm` | Mails a code to a new address, and stores the address when it comes back |
| `POST email/reset`, `POST email/reset/confirm` | Mails a code, and sets a new password when it comes back. Ends every session and removes the Google and Discord logins, which a thief may have added |
| `POST oauth/<service>/begin`, `GET oauth/<service>/callback`, `POST oauth/attempt`, `POST oauth/complete` | [Sign-in through Google and Discord](#sign-in-through-google-and-discord) |
| `POST oauth/<service>/remove` | Removes such a login and ends the other sessions |

### Names, passwords and mailed codes

- Names that look alike count as one, also when signing in: case, accents, separators and similar letters (`l`, `I`,
  `1`) do not tell two apart (`auth/name-key.ts`).
- A name changes once in 30 days. Nobody else gets the old one for as long, so nobody poses as its former owner.
- An account with a password always has a confirmed address, or the password could not be reset. One made through
  Google or Discord needs none until it sets a password.
- Changing the password or the address, adding or removing a login and deleting the account ask for the password
  again. An account without one needs a sign-in of the last 15 minutes.
- A mailed code has 6 digits, lives 15 minutes and takes 5 tries. It is never stored, because six digits could be
  guessed back even from a hash. A restart ends it.
- `emailTaken` and `emailUnknown` say at once whether an account has an address. Each counts as a mail asked for, so
  nobody can go through many addresses.
- A replaced address can still reset the password for 7 days, and a mail says so: the owner's way back from a thief who
  knows the password. Only the first one replaced in those days leads back, however often the thief changes it.

### Sign-in through Google and Discord

The server keeps the service's id of the person and nothing else. It never finds an account by an e-mail address: only
somebody signed in can add a login to it, with `link: true` in `begin`. The last way in cannot be removed.

1. The game calls `begin` and opens `url`, the service's own page. Only the caller gets `attempt`.
2. The service sends the browser to `callback`, and the server asks the service who that was.
3. The game asks `attempt` how it went. After `needsName` it asks for a name and the terms and sends `complete`.
   The session comes in these two answers alone, never in an address.

A sign-in counts only where it began, or somebody could begin one, send its link to a player and get the player's
session (`auth/outside/attempts.ts`). A page of the server's site is known by the cookie `on_sign_in`. The desktop app
listens on a port of `127.0.0.1`, to which the browser brings a `code`, and proves itself by PKCE. A page on `localhost`,
as under `npm run dev`, does the same with its own port. Any other page offers no Google or Discord.

### Setting up Google, Discord and mail

Each is off until all of its settings are there and accounts are on. Half of a pair, or Google or Discord without
`API_PUBLIC_URL`, stops the start. The start log names what is on.

| Service | Where | What to register |
| --- | --- | --- |
| Google | Google Cloud console, Google Auth Platform: a client of type "Web application" | Redirect address `<API_PUBLIC_URL>/v1/auth/oauth/google/callback`, scope `openid`. Publish the app, or only its test users can sign in |
| Discord | Discord developer portal, an application's OAuth2 page | Redirect address `<API_PUBLIC_URL>/v1/auth/oauth/discord/callback`. Leave "Public client" off |
| Resend | Resend dashboard | The domain of `API_MAIL_FROM` with its SPF, DKIM and DMARC records, and a key that may only send |

- The redirect address must match to the letter. For a server at home set `API_PUBLIC_URL=http://localhost:8790` and
  register that address in an application of its own.
- Without mail nobody can sign up with a password, reset one or change an address.
- Leave the query of `/v1/auth/oauth/*/callback` out of a proxy's access log: it holds the code of a sign-in.
- The privacy note has to name the services that are on.

### Limits

In memory, so a restart clears them. A spent limit gives single uses back evenly over its window. Clients are keyed
as for [bug reports](#bug-reports), with the same multiples for an IPv6 /56 and /48. One client may be a crowd behind
one address, so its limits leave room for many players.

| What | Limit |
| --- | --- |
| Requests of one client but `GET` and `oauth/attempt` | 600 in 10 minutes |
| `oauth/attempt` of one client | 3000 in 10 minutes |
| Sign-ins, mailed codes and passwords given again of one client | 60 in 15 minutes |
| Failed sign-ins to one name or address | 200 an hour, then 3 an hour per client, so nobody can lock an owner out |
| Wrong passwords of somebody signed in | 10 in 15 minutes |
| Wrong mailed codes of one client; one that ended does not count | 20 a day |
| Mails one client asks for, sent or not | 30 an hour, 60 a day |
| Mails to one address | 3 an hour, 8 a day, then 1 a day per client for a new password alone |
| Ranked reads of one client | 1200 in 10 minutes |
| Tickets of one account | 60 in 10 minutes |
| Reports of one account about players | 10 an hour, 30 a day |

There is no limit of mails for the whole server, but the plan at Resend has one: the free one sends 100 a day, resets
included, and no paid one counts by the day. Past it players read that the mail did not go out, and the log says
`mail not sent` with `daily_quota_exceeded` or `monthly_quota_exceeded`; `/healthz` shows `mail.failing`.

### Stored accounts

`<ON_API_DB_DIR>/api.sqlite`, with its `-wal` and `-shm` files beside it, holds the accounts and ranked play, and nobody's
network address or user agent. Only the server's own user can read the files.

- Copy a running database with SQLite's `VACUUM INTO` or its backup command, never file by file. Encrypt the copies:
  they hold readable e-mail addresses and password hashes.
- The server migrates the database at start. It refuses one that a newer build migrated, so going back to an older image
  needs the copy from before the upgrade, and one that ran a step in another form than this build has it.
- The whole server waits while another process writes to it, up to 2 seconds.

Deleting an account erases its name, former names, password, address, logins, sessions and the notes of its reports at
once, in the file too, and frees the name. The rest goes later or stays:

- The [stored recordings](#recordings) lose its name, flag and chat lines after 30 days. A relay keeps its own copy of a
  recording for a day after this server took it.
- Backups keep the account until the operator drops them.
- The relays' chat keeps its lines [without the name](NETWORK.md#names-in-the-hall).
- The bare id stays for the matches that name it, and so does what an opponent wrote.

### Putting a copy of the database back

A copy brings back the accounts deleted since it was made. `deleted-accounts.txt` beside the database lists the ids of
all accounts ever deleted. It is no part of a copy of the database, so copy it to another place too, and more often.

1. Stop the server. Put the copy in the place of `api.sqlite` and remove the old `-wal` and `-shm` files. Leave
   `deleted-accounts.txt` as it is.
2. End all sessions, or those that ended after the copy hold again, a thief's too:
   `node -e "new (require('node:sqlite').DatabaseSync)(process.argv[1]).exec('DELETE FROM sessions')" <ON_API_DB_DIR>/api.sqlite`
3. Take the id of an account deleted by mistake out of `deleted-accounts.txt` and its copies, or this step deletes it
   again. Run `player delete --from <ON_API_DB_DIR>/deleted-accounts.txt`. It refuses a copy of an older build: then start the
   server first, which migrates it, and run the command right after.
4. Start the server. `deleted accounts are back` in the log means that step 3 is missing. The server deletes none by
   itself, in case the copy is back because of wrong deletions.
5. Tell the players that passwords, logins and addresses are those of the copy. An old password that somebody else
   knows works again.

## Ranked play

Seasons of 1v1 matches between accounts and the ladder they add up to. Relays play the matches, this server keeps and
rates them. `packages/data` (`schema/ranked/`) owns the settings, the queries and the answers.

### Settings

`<ON_API_DB_DIR>/ranked.json` says what a match is played under. Without the file, or without a season, no match can
start. A running match keeps what it started with.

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
| `closesAt` | From this moment no new match starts, like `2030-01-31T18:00+01:00`; `null` plans no end |
| `vetoes` | How many maps each player may strike. Twice the vetoes must leave a map |
| `peaceMinutes` | The peace at the start in match time: 30, 45, 60, 75, 90, 120 or 180. A map may name its own |
| `speeds` | The game speeds to choose from, each at most 8. A new room starts on the first |
| `nations` | The tribe numbers to choose from |
| `pool` | The maps by id; `pairs` are the seats that may meet on one |
| `notices` | The [events](#notices) told to a chat |

A change counts at once, as for the [news](#news). A refused file logs `ranked settings refused` with the reason. The last
good settings then stay, though only until the next start, so check a file before you put it in place:
`npm run api:admin -- settings check <file>`.

### Seasons and matches

A season runs until the next one starts. A match counts for the season it started in, however late its result comes. A
season that is over is `closing` while one of its matches runs or is in review, then `final`.

| State of a match | Meaning |
| --- | --- |
| `running` | Its relay plays it. When the relay has not named it for 5 minutes it ends as `noResult`, until that relay comes back with the result |
| `settled` | It has a winner and counts |
| `aborted` | It never came about: a game did not load, or the two did not start alike |
| `noResult` | It ended without a winner |
| `review` | It waits for a [re-run](#re-runs) or the operator, and counts only if it was settled before |
| `voided` | The operator took it back |

A relay may send a result again: the first one counts. A re-run decides only matches in review. What an operator decided
stands above both.

### Rating

Glicko-2 with one update per match and a fixed volatility. The numbers in `schema/ranked/rating.ts` and `points.ts` were
chosen in a simulation of a small ladder. Everybody starts a season at 1500 points, and the first five matches of a player
add 50 each, won or lost. The fourth and later matches of the same two players within seven days count half. Places go by
points, then matches won, then who got there first.

A season's table is always computed anew from all its settled matches in the order they ended, so a late, changed or
voided result needs no correction of its own.

### Ranked reads

Open to every origin like the other `/v1` reads, the same for everybody and cacheable for 10 seconds. They tell a
player's name, region, matches and points and nothing else about the account.

| Path under `/v1/ranked/` | Answer |
| --- | --- |
| `config` | Whether a match may start now, the season, the settings and the official relays |
| `seasons` | The newest first, a planned one included |
| `ladder` | 50 rows of a season's table: of a region, by part of a name (`q`), from `offset` or `around` an account |
| `players/<account>` | Standing, rating chart, place in every season, first page of matches, record against `viewer` |
| `matches`, `matches/<id>` | 50 matches from `offset`, the latest first, of a season or a player; one match |

Without `season` an answer is about the running one, and `matches` about all. A deleted account keeps its row and its
matches with `name: null`. A banned one keeps them marked `banned`: a ban only stops new matches, so void the matches to
take points back.

### Ranked routes of a signed-in player

As the [account routes](#requests-and-sessions): JSON, the game's own origins, a session.

`POST /v1/ranked/tickets` gives a ticket, which proves the account to the official relay at `address`, once and for 2
minutes: `for: "entry"` to [come to the relay](NETWORK.md#official-relays-and-accounts), `for: "ranked"` to enter a ranked
room there.

- `address` is where the game is really connected, never the name a relay gives itself. Anybody can run a relay that
  says it is `eu`, and whoever holds a ticket for `eu` can play there as its owner.
- `relayUnknown` refuses an address that is not on the list. A ranked ticket is also refused with `rankedBanned`,
  `rankedClosed`, or `matchRunning` while the account plays on another relay.

`POST /v1/ranked/matches/<id>/report` tells the operator about a player of the match. Anybody signed in may send one for
each match, since names and results are open to all.

### Official relays

Only relays the operator lists may play ranked matches. [The official link](NETWORK.md#the-official-link) is the
contract, and [Ranked games](BUILDING.md#ranked-games) sets up the relay's side.

```bash
API_RANKED_RELAYS="eu=eu,wss://eu.example.org,<key>;na=na,wss://na.example.org,<key>"
```

- An entry is `<id>=<region>,<address>,<public key>`: the relay's `RELAY_RANKED_ID`, one of `eu`, `na` and `ap`, the
  address the game connects to (`network/server/regions.ts` in the app), and the key the relay logs at every start.
- The address must be `wss://`, unless the relay is on this machine. It tells the relay from one that only claims its
  name.
- `relay refused` in the log names a listed relay with a wrong key, or with a clock off by over a minute.
- `<ON_API_DB_DIR>/ranked-ticket-key.pem`, made on the first start, signs the tickets. Whoever has it can play as any
  account. If it leaks, delete it and restart: the relays learn the new key by themselves, and only tickets under way
  are lost.

### Recordings

A relay's recording is the evidence of its match. It lies in `ON_API_RECORDINGS_DIR` as `<match>.jsonl.gz`, with every
name and chat line, readable by the server's user alone. No route gives it out.

- A recording has at most 64 MiB. While less than 1 GiB of the disk is free the server takes none, and the relay tries
  again later.
- `API_RANKED_MAX_RECORDINGS_BYTES` drops the recordings of the matches that ended first, never one of a running match or
  one in review. The match keeps its result.
- 30 days after an account is deleted its name, flag and chat lines are taken out, at night and only once the match is
  decided. Nothing else changes a stored recording. One that does not read is deleted (`recording dropped`). After
  `recording not changed` the disk was to blame, and the server tries again the next night.
- A recording that no match names, such as one that came after the copy a database was put back from, is deleted in the
  night after it is 30 days old. While the database knows no recording at all, none is.
- Copies you made elsewhere are yours to clean.

### Re-runs

With `API_RANKED_CONTENT_URL` the server plays matches again from their recordings, in the game's own simulation, one at a
time. A match in review runs as soon as its recording is there, which the relay sends after the result. While none has
come an hour after the match, `/healthz` counts it as `forOperator`. A settled match runs once, between 1:00 and 5:00
UTC, to find changed games.

| The re-run of a match in review | The match |
| --- | --- |
| reached an end | ends that way |
| was still open when a player resigned, left or stayed away | ends as the relay said |
| was still open when the match broke off, and one player's game had left its world | goes to the other player |
| shows anything else, or could not be made | waits for the operator |

A settled match stays when the re-run names the same winner or could not be made. Otherwise it goes into review and
keeps its points: once given, only the operator moves them.

A player whose game left the match's world, or who lost the connection, goes on in a copy of the opponent's world, which
the relay cannot look into. That player's game tells the fingerprint of the copy, and the re-run compares it with its own
world on that tick (`ranked/rerun/conclusion.ts`):

- The same: the copy was sound, and the match is settled like any other. An ordinary reload needs no operator.
- Another: the opponent forged the copy, or the player lies. That player does not lose by the re-run, whatever came
  later: the operator decides, and the note names the seat and the tick.

Nor does a player whose game was right so far and who was sent no copy, or never went on from it.

- A re-run refuses a recording of any other build of the game. So build the API image from the commit the game was
  released from. An API fix between two releases starts from that commit too, and leaves the client packages and
  `package-lock.json` alone, or no match can be run again until the next release.
- While the web host does not answer, a match is tried again every 15 minutes. A run that broke off is not tried again
  unasked.
- A run has the lowest priority and at most 30 minutes and 1 GiB of memory. A match of 100 minutes takes up to 5 minutes
  and 400 MB. Of the disk its process may read only its recording and the content it keeps.

### Notices

With `RANKED_NOTICE_URL` the server posts to a chat's webhook that takes `{ "content": "..." }`, such as Discord's.
`notices` in the settings names the events:

| Event | Told |
| --- | --- |
| `waiting` | Somebody has waited 20 seconds in a room without a password; once in 15 minutes per player |
| `started`, `ended` | A match began; its winner and both players' points, no result, or that it waits for a check |
| `leader` | Another player leads the running season |
| `season` | A season began, and the first three of the one before |

A notice that cannot be sent is logged as `notice not sent` and dropped. An operator's decisions are not told.

### Operator commands

```bash
npm run api:admin -- help
npm run api:admin -- season start "Season 2" --at 2030-01-31T18:00+01:00
npm run api:admin -- match list --player Ogar --state review
npm run api:admin -- match settle <match> --winner Ogar --why "the recording shows it"
docker exec <container> node packages/api/dist/admin/main.js accounts count
```

`help` explains every command. The commands work on the database in `ON_API_DB_DIR` beside the running server, which sees
a change with the next request. A player is a name or an account id. `player delete` takes the id alone, as a name may be
somebody else's by now: `player show <name>` tells whose it is and was, with their ids, and
`player show <address>` whose account the writer of a mail has.

A change to a match or a player needs `--why`. `log` lists the changes with their reason and who made them: `--by <name>`,
else the user of the system. Leave names out of a reason, because it outlives a deleted account.

To decide a match in review, or look into a report about a player:

1. `match show <match>` has what the relay saw, what the re-run found, the reports and the file of the recording. When a
   game first differed on the tick right after a copy of the opponent's world, that copy was most likely false. A later
   difference proves nothing.
2. Copy the recording to a computer with the game and open it with "Import from file" under "Replays" in the main menu.
   It plays only on the version the match was played on.
3. `match rerun <match>` asks for another re-run, which starts within half a minute.
4. Decide with `match settle`, `match void` or `player ban`. `--winner none` ends a match without a result.

Before a release, since the new version can neither run nor play the matches of the old one:

1. Set `closesAt` in the settings. Wait until `/healthz` shows `running` 0 and `review` equal to `forOperator`: the server
   has then decided all it can.
2. Decide what `match list --state review` still lists. A match left over keeps its season from being final.
3. Release the game and the API together, then start the new season if there is one.
4. Set `closesAt` back to `null`, or no match starts.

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

`packages/api/Dockerfile` supports `linux/amd64` and `linux/arm64`. It includes the compiled API, map-import, map-format,
formats, data, net-protocol and translations packages, the repository's `translations/` overlays at `/app/translations`, and runtime
dependencies. The simulation for the [re-runs](#re-runs) is one bundled file, `dist/rerun-program.js`. The image contains
no Pixi or game content. A new overlay reaches the catalogue with the next image.

Each kind of data has a volume of its own: `/data` for archives and converted maps, `/reports` for bug reports, `/db` for
accounts and ranked play, `/recordings` for the recordings.

The image sets `PORT=8790` and the four directories above. The `API_BUILD` build argument sets the reported build,
`API_GAME_VERSION` the catalogue's game release.
Health becomes ready after the first catalogue sync; conversion continues in the background.
