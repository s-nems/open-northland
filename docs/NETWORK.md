# Network protocol

The wire contract between a game client and the relay server, version `PROTOCOL_VERSION = 99` in
`packages/net-protocol`. A change one side of the current version could not honour (a message shape, or
the value set of a validated field such as the fog mode ids) bumps the version; the relay refuses a
`hello` that names another.

The model is server-paced deterministic lockstep. Every client runs the full simulation. The relay is the
authority for time, order, membership and session settings, and for nothing else: it holds no game
content, runs no simulation and never interprets a command payload or a blob, which keeps the server image
free of decoded game data.

Map-script integration and multiplayer eligibility are in
[`MISSIONS.md`](formats/MISSIONS.md#multiplayer-integration). Seat commands include tribute payments,
trader route orders and civilian lessons; all peers must understand their payloads. Constant values are
in [Limits](#limits), refusal codes per message in [Refusal codes](#refusal-codes).

## Transport

WebSocket, one JSON text frame per message, each an object with a string `kind`; a binary frame or
unparsable text closes the connection. A client message is at most `MAX_CLIENT_MESSAGE_BYTES`, a `blob` at
most `MAX_BLOB_MESSAGE_BYTES`. A relay message is bounded by what it carries: a tick frame holds up to
`MAX_SEATS * MAX_COMMANDS_PER_TICK` envelopes, at most `MAX_COMMAND_BYTES_PER_TICK` per member plus
sequence wrappers (a little over 16 MiB in all), and a blob is as large as the one a client sent.

A close with `CLOSE_REPLACED` (4000), `CLOSE_PROTOCOL_ERROR` (1002) or `CLOSE_SERVICE_RESTART` (1012, the
relay shutting down with its rooms) is final; after any other close a client may reconnect on its token.
A traffic-budget excess closes with 1013 and `trafficLimit`, also for a stalled TCP upload that releases a
burst of valid catch-up acknowledgements; the returning client reports its world and tick through
`loaded`. A fault while the relay handles a message closes that connection with 1011 and `relayFault`.
A client closes an open socket with 1000 and a reason saying why: `closed` when its player ends the
session, `linkQuiet` when it replaces a link it heard nothing on (`LINK_REPLACE_MS`, or
`TRANSFER_REPLACE_MS` while it awaits a large message). The relay only logs the reason, so a page that
closed (1001) or a link that dropped (1006) reads apart from it.

A message the relay cannot honour gets `rejected { of, reason }` naming its kind, and the connection
stays. A protocol violation gets `error { reason }` and a close whose reason text is the bare code. A
message that fails to parse is refused with `malformed` when its sender has said `hello` and its kind is
known, and is a violation otherwise. A `reason` is `{ code, ...values }`, a `RelayReason` code with the
values it names (a seat index, a nick, a count), never prose: each client words it in its player's
language. Only `malformed` carries text, the parser's `detail`, a developer diagnostic that is not shown.

## Identity

The first message on a connection is `hello { protocol, token, nick, flag?, ticket? }`. The `token` is a secret the client
generated and stored: the identity, never shown to other clients. Browser clients keep one token per
normalized relay origin and path, so another relay cannot impersonate them. On an [official relay](#official-relays-and-accounts)
the token belongs to one page and to the account it comes as, so two pages of a browser are two connections and a relay which
remembers a token never takes the player for somebody who was signed in before. It stays with the page through a reload, and
the page holds it by a Web Lock, so a copied tab takes another. Only the token of a seat in a started game passes on: the browser
keeps it with the relay's address, and a page goes there by it once the page that played is gone. The `ticket` proves an account where the
relay asks for one. The `nick` is display only,
and so is `flag`: two capital letters naming the flag the player shows beside the nick, left out for none.
The relay checks only that shape and leaves out a `hello` flag of another, so `hello` still parses for any
version; a client draws the codes its flag set has and nothing for others. A member keeps the flag it joined its room with, as it keeps its nick. The online players of `presence`,
`hallChat` and `chat` lines and room members carry that `flag` beside the nick, left out likewise; a
client that knows no flags ignores the field.
The relay answers `welcome { protocol, nick, build?, relay?, ranked? }`, `build` being its `RELAY_BUILD` when
set, `relay` the short name of an official relay, and `ranked` true
while it takes [ranked rooms](#ranked-rooms), or, speaking another version,
`error { reason: { code: "protocolUnsupported", client, relay, build? } }` and a close. `hello`, `welcome` and `error` keep their shapes across versions, so a mismatch reads the
same on any pair; a client that predates `build` ignores it. The protocol only goes up, so the lower
number is the older release, and the client names its own version beside the relay's `build`. A connection without `hello` within `HELLO_TIMEOUT_MS` is closed, and the host closes a socket with
no incoming transport data, a pong included, for `SILENT_SOCKET_MS`; the token may return on a new socket.

A `hello` with a token already connected replaces that connection: the older one gets
`error { reason: { code: "replaced" } }` and is closed, and its room membership carries over. A token that
belongs to a started room, connected or not, is put back into that room by `hello` alone, and its
`welcome` uses the room's retained canonical nick; in the lobby a dropped connection is a leave. Any
other `hello` whose nick another connection or a room member holds, ignoring case, compatibility forms and invisible characters,
gets the lowest free number behind a `#` in its `welcome` (`Ania`, `Ania#2`), as a room join does. When a
join assigns a number, a further `welcome` announces that canonical nick before the first room
view, as a name update, not a new connection. The relay attaches membership before publishing the view,
so a client can answer it immediately. Once nobody else holds the nick, the number goes the same way when its
player says a line in the hall, opens a room or joins one. On a new connection a client asks for the nick its
last `welcome` gave it.

### Official relays and accounts

A relay with an accounts server lets nobody in without an account of that server. The player goes by the account's
name, whatever `nick` its `hello` asks for. Every other relay takes the nick alone, and so does this one as long as the
accounts server [has its accounts switched off](API.md#switching-accounts-on).

- `hello.ticket` is an [entry ticket](#the-official-link), which the client asks the accounts server for by the address it is
  connecting to, right before it connects. The relay checks its signature, that it was made for this relay and for entering,
  that it has not ended and that nobody used it.
- The relay remembers which account a token came with for as long as it is connected or in a room, a match just decided
  included, and for `ADMISSION_KEPT_MS` after. In that time the token needs no ticket, so a lost link and a reload of the page
  come back without the accounts server. A member of a started room always gets its place back.
- A ticket that proves nothing does not turn away a token the relay remembers: a client sends the one it has at every
  `hello` of a connection, used or not.
- Everybody else hears `error` and is closed: `ticketRequired` without a ticket, `ticketInvalid`, `ticketExpired` or
  `ticketUsed` for the one they brought, and `accountsUnreachable` from a relay that has not reached its accounts server
  since it started, and so cannot check any. One that reached it once lets players in while the server is away.
- Nobody stays without an account either: once the accounts server has its accounts switched on, whoever came by a nick
  hears `ticketRequired` and is closed. So is the player of an account deleted since. A player in a room is left alone until
  they leave it.
- An account may be there on several connections at once. The second gets its name with a number, as for any nick
  somebody holds. No account name may hold a `#`, so it is never the name of another account.

## Rooms and seats

`listRooms` returns `rooms { rooms: [{ id, name, state, members, seats, world, locked, playedMs, ranked? }],
remote?, ranked? }`: `members` holds the nicks of the members connected now, `world` is the room's
`settings.world`, `locked` whether joining asks a password, and `playedMs` the wall milliseconds since the
room's clock first ran, null before it runs. `remote` lists the rooms of the other official relays as
`{ relay, url, room }`, each at the address to join it at, and is left out while there are none. A room's `ranked` is about
[ranked rooms](#ranked-rooms), and the list's own `ranked` is `welcome`'s as it stands now. A client outside a room
also gets the list unasked, see [The hall](#the-hall).
`createRoom { settings, seats, password? }` makes a room with the sender in it as creator; a `password`
(one printable line of at most `MAX_ROOM_PASSWORD_LENGTH`, trimmed) locks it. `joinRoom { roomId, password? }`
joins a room in the lobby; a started room refuses, as does a room that banned the sender's token or peer
address (`banned`). A locked room refuses a missing or wrong password with `wrongPassword`, and once the
sender's peer address has spent `JOIN_PASSWORD_BURST` such attempts, one more each
`JOIN_PASSWORD_REFILL_MS`, refuses any `joinRoom` to a locked room with `retryTooSoon`. An open room
ignores a password. The relay keeps only a SHA-256 digest of the password, and no view, summary or log
line carries it. A duplicate nick within a room gets a number
(`Ania`, `Ania#2`). Observers occupy no map seat and have no slot limit; the lobby shows each observer and
one more free observer row.

`settings` is `{ name, world, seed, rules, options?, speed, kickedSeatMode?, initialSave?, mapOrigin?, catalogMap?, mapVersion? }`;
`world` and `rules` are the session descriptor's; the world changes only with [`changeMap`](#changing-the-map).
`options` is what the creator picked of the map's own options, by counter id (`{ "ct1": 2 }`, at most 16,
32-bit values); the relay checks the shape, and every client starts a counter by it only where the map offers
that value. A map's mode is a map of its own, so a room playing one names the mode's map id. Alliances
come from the map's diplomacy and in-game diplomacy; while the rules' `alliedVision` is on, the sim joins
mutual friends into one fog mask and follows later stance changes, so allies explore, see and meet as one
in every fog mode. The rules' `peace` (30, 45, 60, 75, 90, 120 or 180 minutes, or null) opens a peace from the
match start among every human, idle and lobby computer seat. The rules' `storageCapacity` (2, 3, 5 or 10, or null for
the content's sizes) multiplies the slots of every storage building, the headquarters and the storehouses. The
rules' `basicYield` and `oreYield` (2, 3, 5 or 10, or null for the authored stock) multiply what the map's wood,
mushroom, clay and stone nodes, and its iron and gold deposits, start with when each client builds the world.
The rules' `papers` false bans papers for every player: a seat keeps only a headquarters paper the map starts
it with, and no chest, map or command hands one out; true and null keep them.
The custom rules play the standard game at null: `aiDamage` and `playerDamage` (10 to 300 percent in steps of
10), `buildingHitpoints`, `aiHitpoints` and `playerHitpoints` (10 to 500 percent in steps of 10), `needsRate`
(10 to 300 percent in steps of 10), `buildingCost` (2, 3, 5 or 10), `workSlowdown` (2, 3 or 5),
`learningSlowdown` (2, 3, 5 or 10), `productionCost` (2 or 3), `childFood` (1, 3, 4 or 5 food units),
`childGrowth` (50, 75, 200 or 300 percent), `populationLimit` (a whole number from 1 to 9999), and
`aiLoot` and `playerLoot` (false stops fallen people of the machine seats, or of every other seat, from
dropping carried goods and gear). A percent of 100, a factor of 1, a child's standard 2 food units and
enabled loot are the standard game and travel as null. Each
client sets them in the sim's `CustomRules` before the map places its units. The AI rules cover the seats a
computer or map AI controls now: a seat that changes hands, at a resumed save or a departed player's
handover to the computer, takes the new side's damage and loot rule, and its units' pools are resized to the
new side's hitpoints, each keeping its health fraction.
`seats` lists the world's seats in ascending order:

| Field | Meaning |
| --- | --- |
| `player` | Seat index. |
| `mode` | `map-ai`, `computer`, `idle` or `absent` (below). `human` is never chosen; it is what a claimed seat becomes. |
| `claimable` | Required. False for scenario-only or hidden seats, whose claims get `seatNotClaimable`. |
| `offers` | The vacant modes the map's `playeroption` row allows the seat, `mode` among them. |
| `color` | Seat color. |
| `authoredTribe?` | The tribe the map's roster names; a seat without it offers no tribe choice. |
| `tribe?` | The tribe it starts as when that differs (a saved world's choice); needs `authoredTribe`. Ids run from 1 through `MAX_TRIBE_ID`; which name a civilization is the clients' content to say. |
| `difficulty?` | `easy`, `medium` or `hard`: the computer may play the seat at a level, and this is the one it starts at. Clients give it to a civilization seat the computer player controls, never to a monster seat or a reserved map AI camp with autonomous control disabled. |

| Mode | Lobby | Offered | Effect |
| --- | --- | --- | --- |
| `computer` | Computer | Where a computer is allowed; the default of selectable authored AI seats. | Autonomous control. An explicit selection enables both controllers and overrides `AI_Disable`, `HAI_Disable` and module switches, within the tribe's capabilities. |
| `idle` | Idle | Where a computer is allowed. | Entities remain without AI control. |
| `absent` | None | Where `playeroption` allows None; refused in a room resumed from a save, whose world already stands. | The seat idles, and a fresh world places none of its authored settlers, buildings, walls, animals or signposts. Authored `PLAYER_TYPE_NONE` seats are absent and unclaimable. |
| `map-ai` | Map AI | Only on reserved scenario seats, as their sole mode; they cannot be claimed. | The map's `[AIData]` configuration, respecting `AI_Disable`, `HAI_Disable` and module switches. |

An explicit `playeroption` row decides whether a person may take a seat, even when its roster default is
`human`; without that row the authored player type decides. The computer and map AI controllers have
separate enabled gates: disabling every known computer module is not a substitute for the blanket
computer gate. The receiving app validates the room and session roster against the verified map before
starting the world, and reads hidden seats from that map, including maps transferred by the host; the
relay validates wire consistency without loading map content.

### The room view

Every change to a room is broadcast to its members as `room { room }`, the whole view:
`{ id, state, creator, settings, mapRevision, locked, seats, members }`, `mapRevision` being the number of
[map changes](#changing-the-map) so far and `locked` as in the room list. A seat carries the fields above plus
`nick` and `ready`, with `authoredTribe` and its current `tribe` together or neither. A member is:

| Field | Meaning |
| --- | --- |
| `nick`, `flag`, `seat`, `connected`, `compatibility` | Identity, seat and report. |
| `load` | What its last acknowledgement reported ([below](#acknowledgements-and-the-sync-check)); null before its first. |
| `loading` | Boot progress in whole percent last reported before its world loaded; 100 once loaded; null before its first report. |
| `roundTripMs` | The relay's smoothed round trip to it in ms, 0 until its first pong; null while disconnected. |
| `delayTicks` | Its assigned [input delay](#input-delay); null while disconnected. |
| `behindTicks` | Ticks its acknowledgements trail the clock; 0 before the clock runs and while the relay does not follow its world (disconnected, loading or out of sync). |

Once the room has started, loading included, a moved load, progress, round trip, delay or `behindTicks`
alone sends a view at most once per `LOAD_VIEW_INTERVAL_MS` per room. Before `start` no figure alone sends
a view: a link measurement is stored and shown with the next view, and progress is refused with
`gameNotStarted`. Any other change carries the current figures with it.

### Lobby messages

- `claimSeat { player }` sits down in a seat nobody holds, which makes it `human`.
  `claimSeat { player: null }` becomes a read-only observer: in the lobby the seat returns to its vacant
  setting; in a running game it releases control, marks the seat idle in the view and leaves the world
  unchanged. A running observer cannot reclaim a seat, and a reconnect keeps the observer role.
- `setSeat { player, mode?, color?, tribe?, difficulty? }` is the creator's; a seated member may send
  `color` and `tribe` for its own seat. A `color` another seat wears is refused `colorTaken` (the
  wearer's seat in `wearer`); a map's duplicate colours stand until changed. `mode` applies only to a vacant seat that offers it. `tribe` needs an
  `authoredTribe` (else `seatTribeUnavailable`) and reaches the start descriptor only when it differs from
  the authored one; a seat without it plays the roster tribe. `difficulty` needs a seat that has one (else
  `seatDifficultyUnavailable`) and reaches the start descriptor only while the computer plays it; a
  computer seat without one plays `hard`.
- `moveMember { nick, player }` is the creator's: it seats that member at a claimable seat, swapping it
  with the seat's occupant, who takes the mover's seat or joins the observers; `player: null` makes the
  member an observer. Unknown nicks are refused `notMember`.
- `banMember { nick }` is the creator's: it removes that member as `leaveRoom` would and bars its token
  and its connection's peer address from the room for the room's life, a later creator's included; the
  members still inside, who may share that address, keep their way back. The banned member gets
  `error { banned }` and `left`, and is in the hall again. The creator's own nick is refused `banSelf`,
  an unknown one `notMember`.
- `setSettings { settings }` is the creator's and replaces `{ name, seed, rules, options?, speed, kickedSeatMode? }`
  in full; `world`, `initialSave`, `mapOrigin`, `catalogMap` and `mapVersion` are refused, since only
  `changeMap` replaces them. A replacement that changes nothing produces no room update. A saved room also
  fixes its seed, rules, options, seat colors, tribes and levels; claims and creator-selected vacant AI and
  idle modes stay editable.
- `changeMap { settings, seats }` is the creator's and puts another map or save into the room
  ([below](#changing-the-map)).
- `setCompatibility { compatibility, mapRevision }` supplies the sender's report, or null to invalidate it.
  `mapRevision` is that of the room view the report was made for; a report that names another than the
  room's is ignored.
  `setReady { ready }` needs a seat; becoming ready also requires every compatibility check to pass.
- `leaveRoom` frees the seat and identity. The last member out drops the room; a leaving creator passes
  the role to the next member. Once the clock runs, leaving applies at once the seat handover of a passed
  [kick vote](#kick-votes), without countdown or vote; a seated member leaving before the clock runs ends
  the room ([Waiting](#waiting)). Socket loss alone keeps the seat for reconnection. The departing
  connection can create or join another room once it receives `left`.

Readiness is each member's own. It clears only when that member changes its own report, takes another
seat itself or stands up, and everybody's at a `changeMap`; the creator's settings and seat changes, a
`moveMember` and other members joining or leaving keep it, and Start checks compatibility again. A reconnect
in the lobby clears that member's report and readiness, so the new client must check its files; a reconnect
into a started game is checked by its snapshot tick and digests instead.

A compatibility report is `{ content, map, client, version, protocol, save? }`: lowercase SHA-256 hex
digests of content and map (`map: null` when the client lacks the map), a non-empty printable client
build identity, the game release it was built as (`dev` for none), the protocol version it speaks, and
the initial-save fingerprint (absent or null in a fresh room). The relay requires version, content, map
and client to match the creator's report, its own protocol version from every member, and in a saved room
every `save` to equal the fingerprint in the room's `initialSave`. Another release is the member's one
issue, `kind: "version"` naming its `version` and the creator's as `expected`, since its files differ too. Missing
reports or maps and mismatches block ready and are checked again at Start, refused naming the member and
category; `compatibilityIssues` exposes them as pure data (`nick`, `kind`, `reason`, and a version
mismatch's `version` and `expected`) for a lobby display. The hashes
are client reports, not server-side validation: the relay reads no content or map files.

### Changing the map

`changeMap { settings, seats }` carries exactly what `createRoom` does but the password, and the room goes
on as if it had been created with them: from a map to another, to a save and back. In the lobby alone, and
the creator's alone.

- The room's id, password, chat, bans, creator and members stay. Its name is the new settings'.
- A seated member keeps the seat of the same number when the new roster has it claimable. The other seated
  members then take the lowest free claimable seats, in the order of their old ones; whoever finds none
  observes. Observers go on observing.
- Every member's report and readiness clear.
- The relay drops the kept map text, the members waiting for one and the uploaded initial save. A member may
  ask for the new map or save at once, whatever it asked for before.
- `mapRevision` in the room view goes up by one. A report and a `map` upload name the revision they were
  made for, and the relay ignores one of another revision without a refusal: it was on its way when the map
  changed, and its sender reports or uploads again once the new view reaches it.

A change to the same map and seats is a change like any other, since the settings do not say whether the
map's files are the same: nobody moves, and the reports are made again. What the relay sends arrives in
order, so a map or save that reaches a client before the view of the new revision belongs to the old one.

### Starting

1. The creator sends `start`, which goes through only when every member passes compatibility, every seated
   player is ready and a saved room's initial save is uploaded ([Saves](#saves)). There is no host role
   after the start.
2. Each member gets `start { session, snapshotTick }` and its `delay { ticks }`: the `GameSession`
   descriptor with its own `localSeat` and every claimed seat as `human`, and null for a fresh world or the
   initial save's tick for a saved one.
3. Until its world has loaded a member may send `loading { progress }` in whole percent, which the room
   view shows; progress from a member whose world has loaded is ignored.
4. Each member reports `loaded { tick, world }`: the tick its built world stands at (0 with no setup tick,
   1 for a decoded map whose placements drain on one) and its generation (0 when built from the
   descriptor, the initial save's tick in a room started from one). The first report fixes the room's built
   tick; the relay refuses any other tick or generation, a second `loaded` on the same connection, and a
   command before any world has loaded. A client holding no world
   asks with `loaded { tick: null }` and counts as loaded once served the room's snapshot, before its
   display shows the restored world.
5. The clock starts once every seated player has loaded, one whose connection dropped included, so a game
   never starts without one of its players.
   `clock { tick, speed, paused: false, by: null, governed: null }` names the first tick to run.

The app reports `loaded` only once its display has shown the world's first frame and begun the next, so
first-use graphics work still holds the room and every player's game starts together. A hidden page runs
no animation frames, so there it reports `loaded` once it has drawn one frame, and a tab hidden through
its load neither holds the room nor runs out its loading time.

## Ranked rooms

A ranked room is a room for exactly two accounts of the game's accounts server. Its creator decides the speed and
whether the map is drawn or picked, each player the nations to be drawn from and the maps struck from the draw,
and the relay the seats, colours and rules; nobody else enters it. Only a relay whose host plays ranked games takes one: the host reads the settings of the ranked
games and the tickets, gives the relay its randomness and carries the results away, and the relay itself never
speaks to another server. What this section does not name works as in any room, the password, the chat and
`leaveRoom` included.

### Entering

`createRankedRoom { name, ticket, password? }` opens one, and `joinRoom` takes `ticket` too, which only a ranked
room reads. What is played is chosen inside: a new room draws its map and runs at the first of the `speeds`, and a
player starts with every nation of the pool and no map struck, so a client that knows better sends `setNations`
and `veto`.

- `ticket` is a ranked ticket, which proves the sender's account and carries its standing; the one of `hello` is not
  enough. The accounts server signs it, the relay's host checks it, and it works once. It is read last, so a refusal for another reason leaves it good. Any relay can
  claim a name in `welcome` and list any address in `rooms.remote`, so a client asks the accounts server for a ticket
  by the address it is connected to or about to join, and gives it to that relay alone.
- An account sits in one ranked room of a relay at a time (`accountInRoom`), on whatever connection. The room
  of a decided match does not count: entering another takes the account's member out of it, connected or not.
- The member's nick in the room is the account's name, with a number when somebody else on the relay
  holds it; a further `welcome` announces it, as after any join that changes a nick. The player keeps the name
  outside the room.

`rooms` lists a ranked room with `ranked: { choice, speed, rating, account }`, the rating and account being
its creator's, and `seats` 2; so it does one of another relay in `remote`. Until the match starts a drawn map is
listed as `UNDRAWN_MAP_ID`.

While the accounts server does not answer, `welcome` and `rooms` stop offering ranked games and nobody opens
a ranked room, joins one or readies up in it (`rankedUnreachable`). Rooms stay open, a match under way plays
on, and the games open again by themselves once the server is back.

### The ranked view

The room view carries `ranked`, made for the member it goes to:

| Field | Meaning |
| --- | --- |
| `phase` | `open`, `setup`, `playing` or `decided` ([below](#phases)). |
| `choice`, `mapId` | How the map is chosen, `{ kind: "veto" }` or `{ kind: "map", mapId }`, and the map once picked or drawn. Until then `mapId` is null and `settings.world` names the map `UNDRAWN_MAP_ID` (`?`), which no map can be called. |
| `rulesRevision` | Goes up with everything that withdraws the readiness of both players at once: another map, speed or opponent, other settings of the ranked games, a start that failed. |
| `mapPool`, `speeds`, `nationPool`, `vetoes` | The maps, speeds and nations to choose from, and the most maps one player may strike. The room's speed is `settings.speed`. |
| `players` | Each player's `nick`, `inside`, `gaveUp`, `account`, `name`, `rating`, `games`, `won`, `lost`, `ready`, `pausesLeft` and `awayLeftMs` (what was left of `RANKED_AWAY_ALLOWANCE_MS`), the creator first. `inside` is false for one who left after the start; `gaveUp` is true for one who resigned or left since. |
| `stakes` | By account, the points a win gains and a loss costs, whole numbers of which 0 stands for less than one; null until known. |
| `setback` | Why the room last fell back to `open`, a refusal code with its values; null once somebody readies up, changes the choice, joins or leaves. |

What one player keeps from the other never leaves the relay. `nations` and `struck`, the maps the player strikes,
stand on the receiver's own entry alone, and no refusal, log line or later message names either. A change of them
goes to its player alone too, and the other one gets a view only when a readiness went with it. Seats stay empty
and no member holds one before the start.

### Phases

1. `open`: a player may `setNations { nations }`, at least one of the pool, and `veto { maps }`, at most `vetoes`
   maps of the pool, an empty list for none. Each replaces the choice before and withdraws the player's own
   readiness. The creator may `setRankedRules { choice?, speed? }`, which leaves what it does not name as it is,
   and withdraws both unless it changes nothing. Another speed alone leaves the `mapRevision` and the reports as
   they are.
   `setReady { ready: true, rulesRevision }` needs an opponent and compatible reports of both, and names the view
   the player saw: one with an earlier `rulesRevision`, or none, crossed a change on its way and is ignored.
   While the map is undrawn a report's `map` is null and not compared; a picked map is in `settings.world` from
   the moment it is picked, and the reports cover it. The strikes are kept under it without effect.
   Once both are ready the relay draws the map of a room without a picked one from those nobody struck. It keeps
   `2 * vetoes` below the size of the pool, so one is always left.
2. `setup`: the view names the drawn map in `settings.world` under a new `mapRevision`, so both clients report
   their compatibility again, now for this map. Each also sends `rankedSetup { mapRevision, settings, seats }`,
   what it would create a room on this map with: `settings` are the view's own, to which it may add what
   only the map says (`options`, `mapOrigin`, `catalogMap`, `mapVersion`), and `seats` the seats as the map
   authors them. The relay cannot read a map: it takes the setup when both sent the same, the settings are
   the ones it wrote, every pair of seats it may draw is claimable with a choice of nation, and every other
   claimable seat can be `absent`. A picked map keeps its `mapRevision` and its reports.
   The client shows of a drawn map only that it is being drawn, and names it with the start: whoever leaves
   before that loses nothing by it.
3. `playing`: the relay starts the game itself ([below](#the-ranked-start)).

The setup phase lasts `RANKED_SETUP_MS` at most. When it runs out, the reports do not match, the setups differ
or one is refused, the room falls back to `open` with a `setback` both see, nobody ready, a drawn map undrawn
again and the choices of both as they were. A player who leaves before the start leaves the room `open` for the other, who becomes its
creator.

The settings of the ranked games may change while a room waits. An open room follows them: the change
withdraws readiness and the reports under a new `mapRevision`, a picked map that left the pool turns the
choice to `veto` with the setback `mapLeftPool`, a speed no longer offered becomes the first, nations no longer
played drop out of the players' choices, one with none left starting again with the whole pool, and so do struck
maps that left the pool or are past a lower `vetoes`, the last sent first. While
ranked games are closed nobody can ready up (`rankedClosed`). A room past `open` ends its start under the
settings it began it with.

### What a ranked room refuses

`claimSeat`, `setSeat`, `moveMember`, `banMember`, `setSettings`, `changeMap`, `start`, `kick`,
`responsiveness`, `saveOrders`, every blob but a snapshot and a `clock` that names a speed are refused with
`rankedFixed`, whoever sends them and whenever: a save opened alone would show the whole map. A message of a
ranked room sent to another room is refused with `notRanked`.

Orders and chat have budgets of each player's own there, since a match's recording keeps them and is limited.
An order the game takes is charged its JSON against `ORDERS_AT_ONCE_BYTES`, what it takes in the recording but at
least `LEAST_RECORDED_PART` of its JSON against the match's `MATCH_ORDER_BYTES`, and a fixed overhead against
both; past either it is refused with `commandBudget`. The recording keeps a long list of alike rows of whole
numbers, such as the soldiers of an army order with their places, as the differences from row to row: about 10
bytes a soldier instead of 34, so an army of 500 under a new order every two seconds is within the budget for
three hours. The relay goes by the shape of such a list alone. Chat past its lines or bytes is refused with
`retryTooSoon`. The budgets belong to the token for as long as the room lasts, so a new connection or coming in
again brings no fresh ones.

### The ranked start

The relay takes the agreed seats and sets them up itself: the drawn seats are the players', the first of the
drawn pair in the first ranked colour and the second in the second, whoever sits where being drawn too; each
plays one nation drawn from its player's choice. Every other claimable seat is `absent`, and reserved seats stay
as authored. The seed is drawn as well.

Each player gets `rankedStart { matchId, mapId, players: [{ nick, seat, nation }] }`, the reveal, right before
the `start` it belongs to, and again before the `start` of a return. The relay's host has heard of the match by
then, and from the reveal on [giving up](#the-ranked-match) loses the match. The descriptor carries
`duel: true`: the match counts the two players' seats alone, and the first verdict of either decides both. A
boot that stalls ends the match, not the room, and hands no seat over.

### The ranked match

| Message | Meaning |
| --- | --- |
| `countdown { ms, cause }` | The clock starts (`start`) or runs on after a pause or a player's return (`resume`) in `ms`. |
| `absence { nick, allowanceMs, claimable, autoClaimMs }` | The match waits for `nick`, whose allowance has this much left. Once `claimable`, the opponent sends `claimWin` or `keepWaiting`, and gets the win unasked after `autoClaimMs`. |
| `resign` | The sender loses. |
| `finish { ..., duel: { winner, by } }` | A duel's `finish` names the seat that won, or null for nobody, and what decided it in the world: `map`, its script or goals, or `defeat`, the end of a player. |
| `rankedDecided { winner, reason, matchId }` | The match is over; `winner` is a nick, or null without a result. `reason` is `map`, `defeat`, `resigned`, `left`, `absent`, `aborted`, `server` or `review`. |
| `rankedResult { matchId, state, changes? }` | What became of the points: `rated` with each player's `changes`, `pending` (the result is kept and the points follow in another one), `review` (right after a `rankedDecided` whose winner is still to be checked) or `unrated`. |

A referee takes the place of the free clock, the kick votes and the shared result of an ordinary room. It
judges by what the relay sees: who is connected, answers, has loaded and keeps up, and what each world
reports. The host hears `started` before the reveal, every line of the recording as it is written, and
`ended` once for every match it heard start, whatever ended it. A match is decided at once in the
message or poll that decides it: every member gets `rankedDecided` (and `ended` before it when the worlds
reached the end), no frame follows, and orders, pauses and answers are refused with `matchDecided`. A
player who returns to a decided match gets its reveal and no `start`, since nobody rebuilds its world.

**The clock.** It starts `RANKED_COUNTDOWN_MS` after both worlds have loaded and runs on `RANKED_COUNTDOWN_MS`
after a pause, each announced by `countdown`. A player the clock waits for stops the countdown; it goes on with
what was left of it, told in another `countdown`, once that player is back, so one short silence after another
cannot put the clock off. One that has run out is over, also for a player who drops in the same moment. A pause
ends it, and the whole of another one follows the pause. While the clock stands, every `command` is refused
with `gamePaused`: before the first tick, in a pause, in a countdown and while it waits for a player, so nobody
can prepare an attack that lands whole on the next tick. A player may pause `RANKED_PAUSES` times (then
`pausesSpent`), for as long as the players like, but neither before the clock runs nor while the clock waits for
that player; either player ends a pause. One also ends when a player gives up or reports that its world is over,
and from then on none is granted (`matchDecided`), or a loser could stop the match for good and keep the points.
The relay says so with a `clock` whose `by` is null.

**Absence.** Each player has two allowances for the whole match: `RANKED_AWAY_ALLOWANCE_MS` for being `gone`,
`silent` or `slow`, and `RANKED_LOADING_ALLOWANCE_MS` for `loading` and `resync`. The clock [waiting](#waiting)
for the player spends them, and the running clock gives back `RANKED_ALLOWANCE_REFILL` milliseconds for each it runs,
so no return brings a fresh one. A pause stops both. `absence` goes out when a wait begins, turns to the other
allowance or becomes `claimable`, and again after a pause; `waiting` still names who and why, and its
`voteAfterMs` is what is left of the allowance. Once one is spent the opponent may `claimWin` until the player
is back (before that `winNotOffered`), and wins without asking after `RANKED_AUTO_CLAIM_MS` without an answer,
counted over all absences; `keepWaiting` takes that limit away for the absence that lasts and leaves the claim
open. A gap of over a second between two polls of the relay counts as one second.

**The first load.** While a client is connected and its first world has not stood yet, answering or not, that
player is there: no `absence` goes out and nobody can claim a win over it. The load has
`RANKED_LOADING_ALLOWANCE_MS`, which it leaves whole for later. When that runs out, or the load stands still for
`LOADING_STALL_MS`, the match ends `aborted`, since no player chose it; but an opponent who is out of time by then
loses. A link that breaks off the load (`gone`), or that another connection of the same token replaces, ends this
protection: that wait and every one after it are absences like any other, before the first tick as after it, and
what they spend stays spent. So a tab closed at the sight of the map, or left for a second one, loses like one
closed in the game.

The clock runs on past a player who reported the end of its own world and stays there. `waiting` does not name
one then: it names whom the clock stands for.

**The way back.** The clock waits for a player who was `gone`, `silent`, `loading` or in `resync` until that
player's world is back in the present, as `loading`: until the client says that the world from a snapshot
stands, and until its acknowledgements trail the clock by no more than `GOVERN_RELEASE_MS` of frames. After a
wait of more than `BLINK_MS` in all the clock runs on with a `countdown`. Its time comes out of the returning
player's `RANKED_LOADING_ALLOWANCE_MS` and it is no longer than what is left there, so no number of returns
holds the match up for more than the allowances. With the opponent gone for good nobody waits: the returning
player is back as soon as its world is loaded.

A player who comes back without a world, and for whom the relay wants a fresh snapshot of the opponent's, pays
`COPY_PATIENCE_MS` for it. As long as none has come after that, also while it plays the match again from an
older one, its time is spent from `REPLAY_ALLOWANCE_MS` first, a third allowance that is there for this alone:
an opponent who keeps his copy back must not win by the longer way he makes of it. The relay goes on asking, and
a late copy still takes the player to the present. `absence` counts both allowances together. An opponent who was
there for `WORLD_OWED_MS` meanwhile and sent none goes into the recording for it (`worldWithheld`), and the
match is a `review` if it ends there with the waiting player as the loser. A donor that falls silent for
`SNAPSHOT_RETRY_MS` after the request is taken to be writing the copy, not to be away.

A clock [governed](#pacing) below `RANKED_CRAWL_BELOW_SPEED` for a player's computer is an absence of that player as
well, `slow` in `waiting` and `absence`: the load behind it is only the client's word. The clock goes on at that
speed meanwhile, since the next acknowledgement may bring a better load: `waiting` then says `crawls: true`,
orders are taken, and the allowance is spent while the clock runs. At `RANKED_CRAWL_BELOW_SPEED` or above a slow
computer costs its player nothing.

**What became of it.** The relay keeps a decided match for `RESULT_KEPT_MS`. Both its players get each
`rankedResult`, wherever on the relay they are, and one who had left before the end gets `rankedDecided` too.
Every `hello` of theirs in that time is followed by both messages of their last match, unless it returns to
a room where another one began.

**Giving up.** `resign` and leaving the room lose from `rankedStart` on, also while a world loads and in the
countdown, where the match is over at tick 0. While the opponent is away it is open who left whom: the
match waits for that allowance alone, the leaver wins when it runs out, and loses when the opponent is back
before. The leaver is out of the room and may open or join another ranked one at once; the returning player sees
`gaveUp` true, for an opponent who resigned and stays in the room as well.

**Without a result** end only what no player chose and what only the operator can judge: `aborted` for a match
that never came about, by the first load or by two fresh worlds on different ticks (`worldTickMismatch`),
`server`, a `review` without a winner, and `absent` as follows.

**Both away.** Whose allowance runs out first loses. When both links were lost within `RANKED_LOST_TOGETHER_MS` of
each other and neither has answered since, nobody wins (`absent`). Both hold before the first tick as well.

**The end in the world.** A duel's client reports `finish` with the winner's seat and what decided it, which
becomes the match's `reason`, and its world stays there. Two equal reports decide the match. Two that differ but
name the same winner decide it for that one, any others make it a `review` without a winner. A lone report:

- stands after `LONE_REPORT_MS`, counted only while the clock runs and the other world has reached that tick,
  and at once when the other player gives up;
- ends a pause, and leaves the countdown and the other player's absence as they are: an absent opponent has its
  whole allowance, and loses when it is spent, at once if the reporter named itself and is there, else by the
  report;
- is refuted when either world acknowledges a later tick. A reporter whose own world goes on has taken it back:
  the report is dropped and the match goes on. One that stays at its tick makes the match a `review` without a
  winner after another `LONE_REPORT_MS`. An honest world stops at the end, so the relay cannot tell a false
  report from false acknowledgements after a true one. A refuted reporter who gives up loses.

**Copies of a world.** While a diverged player waits for the other one's snapshot (`resync`), its time runs only
while the other one is there to send it. Past its allowance the match is a `review`: with the waiting player as
the winner when the other one had `WORLD_OWED_MS` to send this copy, else without one, as every earlier copy
came and the worlds kept differing. When the copy does come, what it took beyond `COPY_PATIENCE_MS` moves to
`REPLAY_ALLOWANCE_MS`, so false digests cannot use up the time a player needs for a return of its own. A player
who got a copy the other one sent, after a divergence or for a return, and never acknowledges a tick past it
spends `RANKED_LOADING_ALLOWANCE_MS` too and ends the match as a `review` without a winner, since a copy may not
fit; its silence at an end the other one reports counts for nothing.

**Review.** An outcome is marked for a re-run from the recording when the worlds ever differed, when the relay
handed a player a snapshot, when a report was refuted or the two differed, and when nobody confirmed a lone
report that names its own sender the winner or nobody. For the re-run the recording holds, by seat and with the
tick each is about: both digests of every divergence and which one the relay measured by (`divergence`), each
copy handed over and whether its receiver went on from it (`copy`), every report (`report`), and what the relay
holds against a player (`fault`): a refuted or a withheld report, a world not sent, a copy not used. A world is
never held to be missing that the relay took.

A dropped room or a stopping relay ends an undecided match without a result: `server`, or `absent` when both had
dropped out.

### The room of a decided match

It stays for the two players' chat until both have left, `DECIDED_ROOM_MS` at most, and then ends with
`error { reason: { code: "matchRoomClosed" } }` and `left`. It never goes back to `open`, the hall does not list it
and nobody joins it. A player who left it stays in its view with `inside` false. No message says when it closes.

## The clock and tick frames

Once started, the relay emits one `frame { tick, commands }` per simulation tick on its own clock, at
`TICKS_PER_SECOND` times the running speed, empty frames included. Ticks count on from the built tick and
are never skipped. A client runs tick `t` only once it holds frame `t`; that is the whole synchronisation
rule. After a relay stall one advance emits at most 12 frames and the game runs late; no tick is dropped.
`commands` is the list of `{ envelope, sequence }` that apply on that tick, `sequence` counting from 0 in
the order the relay received them; every client applies them in that order, after the tick's own
untargeted commands, through `Simulation.enqueueAt`.

Any seated player may send `clock { speed?, paused? }`. The relay applies it and broadcasts
`clock { tick, speed, paused, by, governed }` with the sender's nick and the first tick the setting holds
from; a speed request carries `governed` recomputed for the new requested speed. Pauses are unlimited.
`speed` is always the requested speed. While any seated player is slow ([Pacing](#pacing)) the relay
governs the clock at the slowest one's pace: `governed` is `{ nick, speed, cause }` and the running speed
is `governed.speed`; otherwise `governed` is null. `cause` is `load` when that member's reported tick cost
bounds the speed, and `lag` when the catch-up share does: it says it could keep up, yet trails, as over a
poor link. Clients run their driver at `governed?.speed ?? speed`. The relay broadcasts `clock` with
`by: null` whenever the governing member, its speed or its cause changes.

## Commands

A client sends `command { envelope, fromTick }`: a seat envelope from the sim's command contract, and the
tick its own sim had reached when the person issued it. The relay:

- accepts `origin: "player"` only; `setup`, `admin` and `ai` envelopes are refused, since the AI seats run
  inside every client and trusted commands have no wire;
- stamps `player` with the seat the connection holds, whatever the envelope claimed;
- lands the envelope on tick `max(nextTick, fromTick + delay)` with the member's input delay, so a command
  applies a fixed number of ticks after it was issued while the connection stays within its budget; a
  later command from the same member never lands before its last accepted one, even when its delay falls
  or its world is restored to an earlier tick;
- admits per member and tick at most `MAX_COMMANDS_PER_TICK` complete player gestures, each at most
  `MAX_ENVELOPE_BYTES` as JSON, and `MAX_COMMAND_BYTES_PER_TICK` in all, and per member at most
  `MAX_PENDING_COMMANDS_PER_MEMBER` pending gestures and `MAX_PENDING_COMMAND_BYTES`, paused rooms
  included;
- reserves recovery space: retained frames plus pending gestures, with a conservative frame-overhead
  charge, may use `MAX_COMMAND_HISTORY_BYTES` of the `MAX_HISTORY_BYTES` history store, so empty ticks and
  seat handovers keep flowing while a snapshot refresh frees capacity. In a ranked room the two players have
  equal shares of it, so one who fills its own takes no room for orders from the other.

Input over a budget is refused whole with `commandBudget`, never postponed to a later tick; admitted
gestures keep their application tick. The relay reads nothing else. Every client validates the payload
with `parseCommandEnvelope` before enqueueing, and an envelope the sim's parser refuses is dropped on
every client alike, so a bad payload cannot split the session. The only trusted command the wire carries
is the relay's own, for a seat a kick vote handed to the AI, and a client refuses a frame with any other:
`{ v, origin: "admin", command: { kind: "setAiControl", player, enabled: true, computerEnabled: true, mapAiEnabled: true } }`.

Group orders:

- An army's movement, attack-move, direct attack, stance or regeneration selection is one opaque command,
  bounded by the sim to `MAX_UNIT_ORDER_MEMBERS` unique members; formation movement carries each member's
  target. Settler selections also carry needs, equipment, jobs, training, lessons, chests and work
  assignments. Shared actions use one payload, differing ones a closed per-member list of at most two
  actions in order; nested actions pass the same ownership checks as single orders. Vehicle movement and
  attack selections are grouped too, boarding groups keeping both the unit's and the vehicle's ownership
  checks; a mixed army emits a settler group and a vehicle group.
- Ground clicks first ask the simulation host for current formation slots, excluding blocked terrain,
  structure bodies and occupied destinations, with members paired within their land component; vehicle
  commanders keep the clicked target so their vehicle can judge its own surface and clearance. While that
  query is pending, a newer order supersedes only its affected actors, Shift keeps the order of
  overlapping gestures, and a commander's pending walk also observes orders to its vehicle. Only the
  completed member destinations enter the relay command.
- Every admitted member receives the order on the same tick; a larger selection is refused locally as one
  gesture with a visible notice. The relay neither splits a selection nor interprets unit ids. Ordinary
  redirects replace the previous standing order when they apply; Shift keeps the sim's waypoint queue.
  Pending commands, saves and replays keep the complete group. Player routes drain on that tick, sharing
  successful corridors and proofs of unreachable regions under the same obstacle view instead of
  deferring soldiers by count.
- The client checks the serialized envelope's UTF-8 size before sending and reports `envelopeTooLarge`
  locally, so an oversized gesture cannot disconnect its sender or partly enter the command stream.

## Input delay

The relay pings each client once a second with `ping { t, roundTripMs }`, answered by `pong { t }`; a ping
unanswered for 5 s is superseded by the next. It keeps a smoothed round trip and jitter (the mean
deviation from the trip) per client; `roundTripMs` is that trip, for display. A sample counts as at most
twice the smoothed trip, or the trip plus one tick when that is more, and the first as at most one second;
trip and jitter then move a quarter of the way toward it, so one late pong moves both a little and a
lasting change carries over within about ten samples. A pong measures a transfer, not the link, and is no
sample, when its ping was outstanding while a message from the client was still arriving (such as its
snapshot upload), or was sent while a fragmented message to the client was unread (a snapshot or map it
downloads) until the client answers the control ping after that message's last fragment.

The assigned delay is `ceil((rtt + jitter) * effectiveSpeed / TICK_MS) + 1` ticks of the smoothed
values, where `effectiveSpeed` is the requested speed or the governed speed while the relay limits the
clock. It starts at `INITIAL_INPUT_DELAY_TICKS` and stays between 1 and `MAX_INPUT_DELAY_TICKS` at any
speed. The first sample sets it directly; after that it rises at most one tick per sample, and drops to
the budget once the budget has stayed below it for three samples in a row. A clock speed change
recalculates it immediately from the existing smoothed link measurements. A change is sent as
`delay { ticks }`. A delay lower than the link needs never splits state: a command whose
stamped tick plus delay has passed lands on the next unemitted tick, applying as soon as it arrives, with
a click-to-apply time that follows the link's jitter. A higher delay only adds latency, which is why the
cap holds even on a slower link.

## Order responsiveness

Any seated player may select `responsiveness { mode }` for the whole room, paused or not: `auto` (the
default), `responsive`, `balanced` or `smooth`; selecting the current mode changes nothing. The relay
broadcasts `responsiveness { mode, bufferTicks, by }`, and sends the current state after `chatHistory`
whenever a member joins or reconnects. `by` is the last explicit selector's nick, or null before anyone
chooses; automatic reserve changes keep it. The in-game Network window shows the mode and its reserve in
milliseconds at the running speed, announces mode changes, and disables changes while disconnected.

Manual modes target one, two and three received tick frames. The client adjusts its playout pace toward
the target, and after a decrease also drains the last extra frame, which the ordinary pacing deadband
would keep. It never drops frames or changes command application ticks to switch modes. This reserve is
distinct from the per-member input delay.

Auto starts at `AUTO_INITIAL_BUFFER_TICKS`. It takes the worst connected, loaded, in-sync seated member's
`min(25 ms, RTT * 0.1) + 2 * jitter` as a reserve in milliseconds, converts it to ticks at the effective
governed speed and clamps it to 1..`MAX_RESPONSIVENESS_BUFFER_TICKS`: stable latency is already covered by
the input delay, and the capped RTT margin only supplements measured variation. An unmeasured active link
keeps at least two ticks; spectators do not count. A higher target must persist for one running second
per tick the reserve rises, a lower one for ten running seconds per tick it falls. Pauses and held rooms
reset both timers, and reconnects invalidate stale link measurements. Since the jitter comes from clamped
samples, one late pong lifts the target little and only for a few seconds.

## Acknowledgements and the sync check

After every tick a client sends `ack { tick, digest, world, load }`. `digest` is the sim's
`SyncDigest.domains` for that tick, one unsigned 32-bit word per domain (`rng`, `entities`, `players`,
`movement`, `settlers`, `economy`, `combat`, `fog`). `world` is the generation the client reports from: 0
for a world built from the descriptor, otherwise the tick of the snapshot it was restored from; an
acknowledgement from another generation is in flight from a world the client has thrown away and is
ignored. Within a generation acknowledgements are consecutive; one out of order or ahead of the clock is
refused. The acknowledged tick is how far the relay believes the client has applied.

`load { tickMs, buffered }` is the client's own pace. `tickMs` is the wall time one tick costs it, the
larger of two exponential moving averages whose newest tick weighs `1 / TICKS_PER_SECOND`: the sim's, on
the thread that runs it (frame admission, the step, and the host's work to hand the tick to its display),
and the display's, sampled once per drawn frame as the frame interval over the most ticks a frame takes in
on average, weighing as the ticks that frame took in. `buffered` is the frames received and not yet
applied. The relay keeps the latest load of an accepted acknowledgement as sent, unsmoothed. The app's
sim worker steps only a couple of frames past the tick its display drew, so a display that cannot keep up
also holds back the acknowledgements, and the relay governs the room for it as for a slow sim.

Once every client in sync has passed a tick, by acknowledging it or by a snapshot moving it past, the
relay compares their digests for it. The majority digest is the reference; on a tie, the client connected
the longest (the earliest current connection, then the earliest to join). A client in the minority gets
`desync { tick, domains, reference }` naming the differing domains and the reference's nick, and is out of
sync from then on: its acknowledgements are ignored and its snapshots refused until it has rebuilt from a
snapshot, and the notice is sent again if it reconnects meanwhile. The reference, if connected, gets one
`disputed { tick, domains, diverged }` naming the nicks newly out of sync at that tick and the union of
their differing domains, so both sides can keep that tick's digest inputs for a diagnostics bundle.

A client keeps the inputs of its last `DISPUTE_WINDOW_TICKS` acknowledged ticks, at most
`DISPUTE_RING_BYTES`, dropping the oldest first; a verdict for a tick it no longer holds records no
inputs. A client acknowledging a tick the room has already settled is judged against that tick's
reference, so a returning client is checked from its first tick back. A disconnected client's reports do
not count; it says where it stands again on its return.

## Waiting

The clock holds, emitting no frames, while any seated player is:

- `gone`: its connection dropped;
- `silent`: the relay has heard nothing from it for `SILENT_AFTER_MS`, whatever its socket says. Any
  message counts, and so does progress on one still arriving, so a pong queued behind a large upload does
  not make its sender silent; on a large message to the client, its answer to the control ping after each
  fragment ([security boundary](#public-relay-security-boundary)) keeps it heard;
- `loading`: it has not said where its world stands, before the start or after a return, and is still
  heard; a loader that went silent is waited for as `silent`. In a ranked match also until that world is
  [back in the present](#the-ranked-match);
- `resync`: it is out of sync and the relay owes it a snapshot; after a return only once it has asked;
- `slow`: it has been slow for `SLOW_WAIT_AFTER_MS` on end and has not caught up since ([Pacing](#pacing)).

A held clock runs for nobody: `clock { paused: false }` changes the pause flag and nothing else, and the
frames resume once nobody is waited for. Every change to the waited set is broadcast as
`waiting { for: [{ nick, reason, voteAfterMs }] }`; an empty `for` ends the wait. `voteAfterMs` is what is
left of `KICK_COUNTDOWN_MS` after the time the room has waited for that member, counting down while it is
waited for. Waited time is kept when the wait ends, up to `KICK_COUNTDOWN_MS` however long the member was
waited for, and forgiven at `WAIT_FORGIVENESS` waited millisecond per millisecond not waited for, so even a
member that was gone for an hour has its whole countdown back after `KICK_COUNTDOWN_MS / WAIT_FORGIVENESS`
(600 s) of play: a member that answered after 30 s of a wait and drops again 100 s later
starts at 40 s, and 300 s later gets the whole countdown again. One that keeps ending its waits just in
time still reaches a vote: silent 2 s of every 6, so held a third of the time, it is votable in its waits
after about 4 minutes. The clock's start clears every member's waited time, so the load everyone was
waited through counts against nobody, and the `waiting` after its `clock` names whom the running room
waits for.

A client that never loads or stops answering pings is waited for and can be voted out, before the start
as after it; a member kicked before the start is not waited for to start the clock. A client whose own
link is lost reckons a countdown for itself from the drop of its socket or, on a socket that stays open,
after `LINK_QUIET_MS` (equal to `SILENT_AFTER_MS`) without a relay message, and in a game on screen the
app shows it on a screen that takes no order until the relay is heard again. It counts the whole
`KICK_COUNTDOWN_MS` from the loss while the relay carries over the waited time the member still owes, so
it is an upper bound: the others may be offered the vote sooner.

Before the clock runs, a player that has not loaded and whose boot has not moved for `LOADING_STALL_MS`
(counted from the start, its last `loading`, its `loaded`, or its drop or return) loses its seat as a
passed kick takes it: `kicked { cause: "loadingTimedOut" }`, the seat follows `settings.kickedSeatMode`,
and the clock starts once the others have loaded. A hidden or frozen tab is an absent player: it never
holds the others past the stall, nor ends their room. The handover waits for the first `loaded`, which
fixes the tick it lands on; until then every other player is still booting too. Only when no player is
left whose boot moves does the room end: every connected member gets `error { loadingTimedOut, nick }` and
`left`, and the players host again. Observers count neither way. The app shows no countdown for the stall
and offers no vote on its loading screen. A seated member that leaves before the clock runs ends the room
at once, with `error { leftBeforeStart, nick }` and `left` to the others.

Observers cannot issue commands, change the shared clock or responsiveness, or vote to kick. Their
loading, disconnection and rendering speed never hold or pace the game. Their digests are compared against
the players' without counting toward the majority; when only observers remain, their reports decide the
reference and the final result.

## Pacing

A member is judged by its backlog: how far its acknowledged tick trails the clock beyond the frames a
healthy client on its link still holds, which are one smoothed round trip of frames at the speed the clock
emits them, rounded up, plus the room's [response reserve](#order-responsiveness). A member on a 450 ms
link with a reserve of 2 trails by 7 or 8 ticks at speed 1 with a backlog of none. Its own `load.buffered`
is not taken off: a client that cannot keep up holds its backlog there. A member the relay follows
(connected, heard, loaded and in sync) is:

| Verdict | When |
| --- | --- |
| lagging | Backlog over `LAG_BEHIND_MS` of frames at the requested speed (12 ticks at speed 1). It catches up alone; the room notices nothing. |
| slow | Lagging for `SLOW_GRACE_MS` of wall time on end, or a backlog over `SLOW_AT_ONCE_MS` of frames at once; until its backlog is no more than `GOVERN_RELEASE_MS` of frames. |
| waited for as `slow` | Slow for `SLOW_WAIT_AFTER_MS` of wall time on end; released, no longer votable, once its backlog is no more than `GOVERN_RELEASE_MS` of frames. |

A member the clock holds for is not judged for lag while held, since the held clock adds none, and neither
is a snapshot donor while its upload arrives ([Resync and catching up](#resync-and-catching-up)). Either keeps its
verdict, and wall time under a hold for it counts toward neither `SLOW_GRACE_MS` nor `SLOW_WAIT_AFTER_MS`.
The pause is per member: a hold for another member stops the clock, so a lagging member closes its gap,
but its own grace keeps running. A slow member that goes silent is slow again on its return; one that had
lagged 1 s has 3 s of grace left on its return, however long it was away. Only leaving the room, or a
world rebuilt from a snapshot after a resync or a return without one, clears the verdict and the lag.

While any seated player is slow the relay governs the clock, whatever the requested speed. Each slow
member's bound is the lower of its sustainable speed with headroom,
`TICK_MS / load.tickMs * GOVERNOR_HEADROOM` (`GOVERNOR_HEADROOM` times the requested speed before its
first load report), and the catch-up share, `CATCH_UP_SHARE` times the requested speed; `cause` names the
lower one, `lag` on a tie.
The bound is rounded to `GOVERNED_SPEED_STEP`, never above the requested speed and never below
`MIN_GOVERNED_SPEED` unless the requested speed is; a member slower than that falls further behind at it.
The lowest bound wins, a tie going to the member furthest behind. The governed speed drops at once but
rises only by `GOVERNED_RISE_STEPS` steps or more at a time, and while the same member stays governed at
the same speed its `cause` stays as announced, so a load report jittering across a rounding boundary or
the bounds' crossing does not broadcast a `clock` per advance. Once nobody is slow the clock runs at the
requested speed again, unless a previously slow member's reported load still cannot sustain that speed
with headroom. Such a member keeps only the capacity limit after catching up, without the catch-up share;
it no longer counts toward a slow wait while its backlog is small. A sufficient load improvement releases
the limit. This prevents the room repeatedly returning to full speed and falling behind on the same
unchanged slow machine.

The `slow` wait exists because a seat that cannot keep up even at the floor would otherwise hold the room
there indefinitely. The clock holds for it as for any waited member, so it catches up while the others
wait, and its countdown and vote run as for every other reason. A chronically slow seat alternates between
governed play and holds, and the waited time it keeps between them makes each later hold votable sooner:
the others decide whether to wait for it or vote it out.

## Kick votes

Once a member's countdown has passed, any other member sends `kick { player, yes: true }` for its seat; a
repeat counts once. `kick { player, yes: false }` withdraws the sender's yes, refused with
`noVoteToWithdraw` when it has none. Each yes and withdrawal is broadcast as
`kickVote { player, nick, yes: [nicks], needed }`. A yes is cast only while its target is waited for; one
against a member that is slow but not yet waited for as `slow` is refused with `notWaitedFor`. The yeses
outlive their wait while the target still owes waited time ([Waiting](#waiting)) and are dropped once it
owes none, so yeses against a member that drops in short waits add up: two voters of three may each say
yes in a different wait. Between its target's waits a vote is hidden, as clients drop its tally with the
wait; the relay broadcasts the tally again when the target is waited for again, and its countdown must
run out again before it takes a yes or passes.

The electorate is the connected members other than the target, and `needed` is a strict majority of it,
`floor(others / 2) + 1` (`kickVotesNeeded`): both of two, 2 of 3, 3 of 4. A yes counts only while its
voter is connected, again if the voter returns while the vote is open, and never once it left the room.
Each drop, return or departure recounts every open vote and broadcasts each tally that moved, so a vote
can pass on a vote, a voter's return, or another member dropping or leaving. A vote passes only while the
relay would still wait for its target with its countdown run out: a yes against a target that answered or
loaded since the last poll is refused with `notWaitedFor`, a recount passes no vote against it, and its
vote is hidden from the next poll. A member whose `loaded` is accepted, on its return or after a reload,
gets one `kickVote` per open vote right after its `waiting`, since it missed the broadcasts that built it.

Several members may be waited for at once, each with its own countdown and vote, and each electorate
excludes every dropped member: with four players and two dropped, each vote needs both of the two still
connected, and the last connected member kicks each of the others alone. The clock stays held until every
waited member is back or kicked. Kicking one leaves the others' countdowns and votes as they were; a
member no longer waited for after its return hides only the vote against itself. With every member
dropped nobody can vote: the room ends at the history age limit ([Resync](#resync-and-catching-up)), or
after the `EMPTY_ROOM_TTL_MS` a room with nobody connected is kept when no frame is retained, whichever
comes first.

When the yeses reach `needed`:

1. The relay broadcasts `kicked { player, nick, mode, cause, tick }` and removes the member. A member whose
   link was down when its seat was taken, by a vote or a loading stall, gets that `kicked` and `left` once,
   after `welcome`, when its token next says `hello` while the room lasts; afterwards, and once the room
   ended, its token is a stranger.
2. The seat goes to `settings.kickedSeatMode` (`computer` or `idle`), which the room view reflects. `idle`
   always applies; `computer` applies when the seat offers it, otherwise a lobby AI seat stays AI and every
   other vacant mode falls back to `idle`, whose settlers already stand.
3. For `computer` the relay lands its `setAiControl` envelope on `tick`, the next unemitted one, outside
   every budget, so the AI takes the seat on the same tick on every client. An `idle` seat simply issues
   nothing more.
4. A vote passed before any world has loaded holds its handover notice and AI command until the first
   `loaded` fixes the built tick, and then names the first resumed tick.

`cause` is `vote`, `loadingTimedOut` for a boot that stalled before the clock ran, or `left` for a member
that left the started game itself.

## Manual save order capture

`saveOrders { id, tick, world }` completes a locally captured tick-boundary save with every room command
the relay has accepted but that saved world has not applied. The requester must be connected, loaded and
in sync on its current world generation, and `tick` must lie between the initial world and both its
acknowledged tick and the relay clock. Missing retained history is a refusal, never an incomplete success.
No pause, clock advance or queue drain occurs. The reply is `saveOrders { id, tick, frames }`: the
nonempty frames strictly after `tick`, in ascending tick order, from the retained emitted frames and the
accepted pending ones, with sequence numbers contiguous within a frame; empty `frames` is a complete
capture. A command accepted after the request belongs to a later capture. The client stores the frames as
the save's continuation, with their apply ticks and within-tick order, against the world it captured
before asking. A reply over `MAX_SAVE_ORDERS_BYTES` of serialized UTF-8 JSON is refused whole. A refusal
is `rejected { of: "saveOrders", requestId, reason }` whenever the request named a valid id, parser
refusals included.

## Blobs

`blob { type, to, tick, bytes, world?, mapRevision? }` carries opaque bytes, at most `MAX_BLOB_BYTES`
decoded, as base64; `to` names one member's nick, or null for everyone else in the room. The relay delivers it as
`blob { type, from, tick, bytes }` with the sender's nick.

| `type` | Sender | `tick` | Delivery |
| --- | --- | --- | --- |
| `map` | The current creator, in the lobby, with `mapRevision` | null | As addressed; the relay keeps the latest until the map changes. |
| `initialSave` | The creator, in the lobby, `to: null` | The declared tick | Cached and broadcast to every member, the uploader included. |
| `snapshot` | A client in sync, with `world` | 1 up to the clock's | Not relayed: refreshes the cache and reaches whoever waits to be brought back; `to` is ignored. |
| `save` | A client in sync | 1 up to the clock's | As addressed; never refreshes the cache, since its continuation already includes accepted future orders that replay frames would apply twice. |

A `snapshot`'s `world` is the donor's world generation at capture, as on an acknowledgement. An upload from
another generation is stale and ignored, even if its tick is newer than the corrected cache; compression
and delivery may have started before the donor's resync.

### Maps

A `map` needs an explicit `mapOrigin: "mod" | "user" | "catalog"`. A `catalog` origin comes with
`catalogMap: { entryId, mapId, fingerprint, irVersion }`: the room's map, its catalogue entry, its
terrain-and-script fingerprint and the content version it was converted for; neither field is allowed
without the other. A member without the map fetches that conversion from the catalogue's server when its
own content version matches, verifies the fingerprint, and asks the creator through the relay only when
the server cannot deliver it. The origin is advisory: clients must validate source provenance, sender
identity, payload schema and the expected map fingerprint.

`mapVersion: { label, changed }` is the version the creator's copy names, absent when it names none:
the label is one printable line of at most `MAX_MAP_VERSION_LABEL_LENGTH` (the map format's cap), and
`changed` says the copy was saved since the label was given. Every member's room shows it beside the
map's title in place of its own copy's version. It decides nothing: the fingerprint and the
compatibility report are what a copy is checked by.

A `map` the creator addresses to itself is a deposit: the relay keeps it and forwards it to nobody.

The creator uploads the room's map once per copy it loads:

| Map | Upload |
| --- | --- |
| `user` or `mod` origin | A deposit once the lobby settles on it, for members returning after Start. |
| Catalogue map, or one the page's maps index lists | At the first `mapRequest`, to the member who asked. |
| Copy refused with `noRecipient` | Again at once, as a deposit. The relay cannot refuse a deposit. |
| Failed write | Again at the next `mapRequest`. |

Later requests, file rechecks and a copy the relay already keeps upload nothing. A creator uploads a map
at most twice per map change, never two at once. Its other lobby messages, Start included, queue behind a
deposit.

The relay keeps the latest map text the creator delivered or deposited, until the map changes:

- The next delivery or deposit replaces it.
- In the lobby it counts only as the creator's current copy: the current creator sent it and still
  reports the fingerprint it reported when sending.
- Start keeps a current copy and drops any other text.
- Map replacement after Start is refused.

A `requestMap` runs:

1. A kept text that counts is answered as the creator's `blob { type: "map", from }`. After Start any
   member gets it.
2. In the lobby without one, the relay sends the connected creator one `mapRequest { from }` and parks
   each member who asks.
3. The creator's next delivery or deposit goes to every parked member still in the room.
4. Parked members are dropped when the creator, its reported fingerprint or the room's map changes, and
   at Start.
5. The next request asks the creator again once the member it was asked for has left, or after
   `MAP_ASK_LAPSE_MS` with no part of a copy arriving.
6. After Start without a kept copy, the request is refused with `mapNotKept`.

Two limits apply:

- A request that finds a kept copy gets `retryTooSoon` while the member's current connection has a
  message in parts with control pings unanswered. A connection taking the member over starts clear.
- The relay answers one member's map request, and separately its initial-save request, at most once per
  `TRANSFER_REQUEST_COOLDOWN_MS`. This bounds small-request/large-response amplification.

A lobby member without the map asks:

- when it finds the map missing;
- again after `TRANSFER_REQUEST_COOLDOWN_MS`, if that ask was refused as too soon;
- once more at half of `MAP_DELIVERY_PATIENCE_MINUTES` after its first ask.

It never has more than two copy-bearing asks out, the two `BYTE_BURST` holds. A new creator or
creator-reported map restarts the schedule. At the end of the patience it says the creator did not send
the map. A refused request shows nothing in the lobby. A client returning to a started game retries a `retryTooSoon` refusal once after the cooldown.

A map's bytes are the clients' contract: gzip of envelope version 9. `MAX_BLOB_BYTES` bounds the
compressed map. Integers are 32-bit little-endian.

| Part | Layout |
| --- | --- |
| Header, 12 bytes | ASCII magic `ONRM`, version, byte length of the documents. |
| Documents | UTF-8 JSON `{ mapId, map, script, texts, briefing, meta }`. No file passes through it. |
| Files | Every file `meta.assets` lists but its films, in its order, then any of its films, in theirs: each as id in 16 ASCII hex digits, byte length, bytes. |

The fingerprint (`roomRulesFingerprint`) covers `map`, `script` and the ordered ids of `meta`'s sub-maps.
The rest of `meta`, `texts` and `briefing` are the map's words. Words are schema-checked and `null` when
absent. A member holding the map under the same fingerprint keeps its own copy's words and files.

The sender writes the envelope in a worker. It sends the documents alone, without any file, when:

- the map lists no file;
- documents and files but the films together pass `MAX_BLOB_BYTES`;
- a listed file but a film of its copy is missing or fails the receiver's checks. Its player sees this in
  the lobby.

Otherwise the films its copy holds and that pass those checks go after the other files, each while the
whole stays within `MAX_BLOB_BYTES`. The sender gzips documents and files once to measure them, counts
each film at its size plus zlib's bound on what gzip adds to bytes it cannot shrink, skips a film that
does not fit and tries the next, and gzips the whole once. A whole that still passes the limit loses its
last film and is gzipped again; a picture or recording never stays behind for a film. A film missing or
damaged in the sender's copy stays behind alone. The lobby tells the sender's player that films stay
behind, damaged or too large, apart from the message about the other files, and tells a member whose
copy, delivered or cached, lacks a listed film that it came without films. Nobody is kept from starting.

The sender logs what stayed behind in its diagnostics, and the joiner plays without it. Rooms refuse
maps that start a sub-mission, and the envelope carries no sub-map documents. Assets are map-wide:
every listed file travels, a sub-map page's included.

A receiver reads only the room creator's `map` blob. It:

- refuses anything but a gzip stream;
- stops inflating past the header, `MAX_MAP_DOCUMENT_BYTES` plus 1 KiB of JSON, `MAX_MAP_ASSET_BYTES`,
  `MAX_BLOB_BYTES` of films and a file header for each of `MAX_MAP_ASSETS`;
- parses at most the documents' bound as JSON;
- checks the room's fingerprint before it reads a file;
- reads at most `MAX_MAP_ASSETS` files;
- reads a file's bytes only when its id is well-formed and unique, listed at its header's length, in the
  envelope's order with no file but a film passed over, and within its share's bound with the files
  before it: `MAX_MAP_ASSET_BYTES` for the files but films, `MAX_BLOB_BYTES` for the films;
- accepts a file when its SHA-256 starts with the listed id and it passes an installed map's file checks:
  listed length and type, picture header within caps, PNG whole, recording within its profile's length,
  film a WebM the map format stores, subtitles UTF-8 WebVTT;
- refuses the whole envelope on an unlisted file, a missing listed one but a film, a file out of order
  or twice, or a failed check, as on a fingerprint mismatch: nothing is stored or shown, and the member
  sees the delivery fail.

A copy without some films keeps its fingerprint, which covers no file. It is cached, played, and played
again after a return as it came, and a member who hosts it sends what it holds, its films reported as
missing. Rooms keep such copies in their cache alone: none becomes one of the player's own maps.

A client keeps its verified custom maps in browser storage:

- It keeps the newest `MAX_CACHED_MAPS`, each as the transfer text it arrived in, files included.
- It validates a copy again against its fingerprint and permitted origin before play.
- It deletes an entry of another envelope version, or not matching its record, when first met.
- It skips an entry that fails to decode.
- It never serves base or unknown origins from that store.

A catalogue map fetched from the catalogue's server joins the player's installed catalogue maps.

### Saves

The `initialSave` declaration is `initialSave: { fingerprint, tick }` with `tick` at least 1, copied into
every session descriptor; its fingerprint is SHA-256 of the exact base64 snapshot text. The relay hashes
the opaque text, refuses a mismatch and caches one bounded blob, which `requestInitialSave` returns, also
after the creator leaves. Ready and Start require the upload as well as matching reports; a client
verifies the hash, the decoded save, its tick and its map, and restores it against its own content before
it reports `save` in its compatibility report. A saved start names `snapshotTick: initialSave.tick`; the
relay seeds its clock and snapshot cache there, and every world reported for it must carry that
generation. The lobby releases its cache at Start, and the room's snapshot retention takes over.

Saved rules and diplomacy stay as saved; each client queues the roster's seat control once on the first
resumed tick. Local post-result command grants and pending `continueMatch` commands are removed before
inherited orders run, so importing a single-player save never restores a defeated multiplayer seat's
authority. A room created from a save offers the saved human seats as vacant and each player claims one
explicitly, with the saved seats' colors, tribes and levels; its seats supersede a seat handover the
previous room had scheduled but not applied, and player orders keep their saved ticks and order.

The encoding of a snapshot or a save is the clients' contract: gzip of the sim's canonical save JSON
(`serializeSaveGame(exportSaveGame(sim))`), taken at a tick boundary and restored with `restoreSimulation`
onto the world the descriptor names. A manual save contains locally queued commands and the accepted relay
continuation obtained by `saveOrders`; an automatic snapshot contains only the simulation queue, and
retained relay frames reconstruct accepted orders after its tick. A multiplayer save, manual or
automatic, is written only on the saving player's machine; nothing is sent to the room. The protocol keeps
the `save` blob type and the relay still forwards one, but no client sends or reads it. What a save records of its session (the descriptor
and the public roster, never a token) is the save format's contract in [`DATA-FORMAT.md`](DATA-FORMAT.md).

## Resync and catching up

The relay keeps the room's newest snapshot and every frame since it, or before the first snapshot every
frame from the first one, within `MAX_HISTORY_BYTES` of UTF-8 frame JSON and `MAX_HISTORY_AGE_MS` of wall
time since the oldest retained frame. In a ranked room that time stands with the clock, or a player who sends no
snapshot could end the match by it. When the age limit is reached or the next frame would exceed the
byte limit, the relay ends the room: connected members get `error` with `historyBytes` or `historyAge`,
then `left`; every member, disconnected ones included, loses its room association; the snapshot and
history are released. Connections stay usable and other rooms go on. The relay never silently discards a
frame needed to replay from its advertised snapshot.

Snapshot refresh:

- The relay asks for one every `SNAPSHOT_REFRESH_MS`, or once history reaches half its byte or age budget or
  one player's orders half of that player's share:
  `snapshotRequest` goes to the eligible client in sync, not silent and not itself restoring one with the
  lowest round trip, which answers with a `snapshot` blob at its current tick. While any seated player remains only seated players
  donate, observer uploads are refused and observers are not retried; with none, observers keep the cache.
- An unanswered request is repeated every `SNAPSHOT_RETRY_MS` to the next eligible donor, at once when the
  asked donor drops or diverges; one request is outstanding however many members wait. A donor that goes
  silent keeps the request until the retry: its export runs on the thread that answers pings. One whose
  upload is still arriving keeps it past the retry, up to `SNAPSHOT_UPLOAD_MAX_MS` from the request, and
  meanwhile is not judged for lag ([Pacing](#pacing)): its acknowledgements wait behind the upload.
- A snapshot takes the frames it covers off both budgets. The relay still keeps those that the furthest
  behind of the players' own worlds has not acknowledged, up to `MAX_RETURN_BYTES`, so a player whose link
  dropped goes on with its world and is not given another client's. With no frame since the snapshot, a
  same-tick upload also satisfies a paused refresh. An older upload leaves the cache unchanged.
- In a ranked room a snapshot counts only from a player asked for one since the last was taken, and at no
  earlier tick than that player had acknowledged when first asked; the relay drops any other without an answer.
- When the cached snapshot's donor is found out of sync, the cache is held back, since a drop forgets held
  digests and that tick may never have been judged. Reconnects then wait for a replacement while a client
  in sync can send one; with none left, returning clients take the held copy and diverged ones keep
  waiting for the next donor. The held copy's tick still marks the start of retained history. A same-tick
  upload can replace it; otherwise the first copy of a tick stays cached, so a delayed same-tick duplicate
  cannot undo a correction.

A client told `desync` drops its world and waits. When the fresh snapshot arrives the relay sends it
`blob { type: "snapshot" }` and every frame after its tick; the client restores, replays them and
acknowledges from the snapshot's tick on, catching up as any lagging member does. A diverged member is
served only a snapshot later than its discarded world generation, so a repeated resync cannot make that
world's in-flight acknowledgements or uploads current again. A snapshot newer than the cache is later than
every generation there is, and goes to all who wait. A diverged client that drops leaves the
queue; on its return it asks with `loaded { tick: null }` and takes the cache, or the next snapshot when
none is cached or the cache is held back. Nothing is sent to it before it asks.

A returning token gets `room`, `chatHistory`, its pending `desync` notice if any,
`start { session, snapshotTick }`, `clock` while the game runs, and `ended` once the match has a result.
`snapshotTick` is the cached snapshot's tick. With nothing cached the relay still holds every frame from the
first; then it is the game's first tick when replaying them would take more than `RETURN_SNAPSHOT_MAX_TICKS` and a
donor can send a fresh snapshot, else null. The client answers `loaded`, and must answer `{ tick: null }` when its
world is out of sync:

- `{ tick, world }`, the tick its world still stands at and that world's generation: the relay sends the
  frames after it, or the cached snapshot and the frames after that when the frames before the cache are
  gone. The generation must be the room's first one or the tick of a snapshot the relay sent this member, no
  later than `tick`; any other is refused `worldOutOfSync`;
- `{ tick: null }`, holding no world while `snapshotTick` names one: the relay sends the cached snapshot and
  the frames after it. A replay of more than `RETURN_SNAPSHOT_MAX_TICKS`, from the cache or from the first
  frame, would take the client long and the room a governed clock meanwhile, so the relay asks a donor for a
  fresh snapshot through the one outstanding request, and the clock holds for the client as `loading` until
  it arrives. With no eligible donor, or none whose upload even began to arrive within `SNAPSHOT_RETRY_MS`,
  the client takes the cache; with nothing cached it is refused `noSnapshot`, builds its world from the
  descriptor and answers `loaded` again;
- `{ tick, world: 0 }`, a world freshly built from the descriptor, when `snapshotTick` was null.

A snapshot blob always replaces the client's world, and the frames that follow are applied through the
same transport. Once the restored world stands, and is on screen where there is one, the client says so with
`loaded { tick, world }`. Only a [ranked](#the-ranked-match) clock waits for that; any other room runs on as soon as
the snapshot is sent. An accepted `loaded` is answered with `ended` once the match has a result, then with
`waiting` for the current waited set and one `kickVote` per open vote. A token whose seat was taken while
its link was down gets its `kicked` and `left` after `welcome` ([Kick votes](#kick-votes)); one whose room
ended meanwhile gets `welcome` alone. So the client answers every `welcome` while it holds a started room
with `joinRoom` for that room and reads the refusal: a member put back is refused `alreadyInRoom` and
stays; `gameStarted` means the room goes on without it and `noRoom` that it ended, and on either the
client ends its game with a notice and leaves the room as the relay's `left` would have.

## Chat

`chat { text }` is broadcast to the room as `chat { from, flag?, text, at, tick }`: `at` is the relay's wall clock
when it received the line, in Unix epoch milliseconds, and `tick` the clock's next tick then, null before
the clock has started. The text is one printable line of at most `MAX_CHAT_LENGTH` characters; Unicode
line and paragraph separators are refused along with control characters. The relay keeps each room's
newest `MAX_CHAT_HISTORY_LINES` lines, the lobby's included, and the log ends with the room. A member gets
`chatHistory { lines: [{ from, flag?, text, at, tick }] }`, oldest first, right after the room view each time it
enters the room: on creating it, on joining it, and on every return of its token, before `start` and
`clock`.

## Map signals

`signal { at: { hx, hy }, to: [seat] }` points at a half-cell node of the running world for the members
in the seats `to` names: the sender's allies as its own world judges them, since the relay holds no
diplomacy. The relay delivers `signal { from, seat, at }` to each connected member seated there, never
back to the sender and never to an observer, and logs nothing: a member away when it was sent misses
it. It refuses a signal before the start (`gameNotStarted`) and from a member without a seat
(`seatRequired`), and drops a member's signals past `SIGNAL_BURST` unanswered, one more each
`SIGNAL_REFILL_MS`; the client counts the same allowance and sends none past it.

## The hall

A client outside a room is in the hall: the room list, who is there, and the chat. The official relays share one: each
shows the rooms, the players and the chat of all of them, as the accounts server [passes them on](#the-official-link).
While that server is away each shows its own. The list
leaves out the room of a decided ranked match, where nobody plays and nobody can come in.
Each time a client arrives there (after `welcome` unless its token was put back into a room, and after
leaving a room) it gets, within `HALL_ARRIVAL_MS`, what changed since it last heard the hall on this
connection: `rooms` and `presence` when they differ (`rooms` also whenever a game is running, for its clock), and `hallChatHistory`, whole the first time
(`replaces: true`) and later with only the lines said since (`replaces: false`, sent when there are any),
whole again when some it missed are no longer kept.
Then, at most once per `HALL_REFRESH_MS`, it gets `rooms` and `presence` again when either changed. A running clock's advance alone is no
change; the client counts `playedMs` on from when the list arrived. A member of a room gets none of these.

`presence { online: [{ nick, relay?, flag?, room, roomName? }], recent?: [{ nick, at }] }` names everybody who is there, with
the short name of the other official `relay` they are on, the id of the room they are in or null, and that room's
`roomName` when the list leaves it out.

- An account is one entry under its name, however many connections and relays it is on: as this relay itself knows it,
  else as the others say, and with each in a room if it is in one. Anybody else is an entry under the last `welcome` nick; the same nick on
  two relays may be two people.
- Whoever leaves an official relay stays in the list, in no room, for `COMING_BACK_MS`: a move to another relay or a lost
  link takes about that long to be heard of.
- `recent` lists those seen within `SEEN_KEPT_MS` who are nowhere now, once each, newest first, `at` being when a relay last
  saw them, in Unix epoch milliseconds. Only an identity online for `SEEN_AFTER_MS`, across connections that replaced
  one another, is remembered. The list is left out while it is, to the minute, the one this connection heard last.
- `online` carries at most `MAX_ONLINE_PLAYERS`, those of this relay first, and `recent` the last `MAX_RECENT_PLAYERS`.

`hallChat { text }` from a client in the hall is broadcast to the hall as `hallChat { from, flag?, text, at, relay? }`,
`from` being the sender's last `welcome` nick, or null ([below](#names-in-the-hall)); the text follows the room chat's rules. The official relays
share one chat: a line said on another of them carries that relay's short name, such as `eu`, in `relay`, and
a line said here has none. A connection may say
`HALL_CHAT_BURST` lines at once and one more every `HALL_CHAT_REFILL_MS`, an allowance its peer address
shares with its other connections (the proxy's `X-Forwarded-For`, else the socket's peer); past that it is
refused with `retryTooSoon`. The relay keeps the newest `MAX_HALL_CHAT_LINES` lines of the last `HALL_CHAT_KEPT_MS`, and
`hallChatHistory { lines: [{ from, flag?, text, at, relay? }], replaces }` replays them oldest first. Lines of
another relay that arrive late, after a restart or an outage, go to where their times belong, and everybody in
the hall gets the whole chat again. With `RELAY_HALL_FILE` set the
chat, the other relays' lines included, and the seen times survive a restart ([Relay image](BUILDING.md#relay-image)).

### Names in the hall

In the hall of an official relay everybody goes by the name of the account they came with, or by that name with a
number while it is taken. The lines said and the visits made under either belong to the account:

- After a renaming they show the new name, and a player connected under the old one gets a `welcome` with the new.
- After a deletion the lines stay with `from: null`, without a flag, and a client words that as a deleted player. The
  account leaves `recent`, and neither its name nor its id stays in the hall's file. A player who is still there goes on
  under the nick alone and needs another account to come again.

A line of a player without an account stays as it was said: one from a time when the accounts were switched off.
The relay asks for the names of its hall's accounts every 15 seconds or so and with its first
[sync](#the-official-link), so one that was away learns of a change at once. For this the hall's file holds the ids of those accounts and a SHA-256 digest of each speaker's token.

## The official link

A relay that plays ranked games speaks to the accounts server over HTTP: it says what it plays and hears the
settings of the day, the other official relays' rooms, players and hall lines, and what each match did to the points.
`packages/net-protocol/src/official/` holds the bodies, their parsers and the limits; both sides parse
strictly and leave out fields they do not know, so the side that sends a new field may be deployed first. Where each
needs a new one of the other, ranked games are closed and the lobbies apart until both are.
[Ranked games](BUILDING.md#ranked-games) sets up the relay, [the API server](API.md#official-relays) the other end.

**Who speaks.** Every request carries `x-relay` (the relay's id), `x-time` (Unix epoch ms), `x-sha256` (of the
body, in lower-case hex) and `x-signature`: the relay's Ed25519 signature, in base64url, over the lines method,
path, `x-time`, `x-sha256` and `x-relay` joined by line feeds (`officialSignedText`). The path is the route
as listed here, without what a proxy puts before it. The server checks the signature before it reads the body, then
the body against its hash. It lists each relay's public key, the raw 32 bytes in base64url. A request older or
newer than `OFFICIAL_CLOCK_TOLERANCE_MS` is refused. One that comes twice within that time, or long after its relay
gave it up, does no lasting harm: a route of a match answers a repeated request as the first, and what an old sync
says of rooms and players stands only until the relay's next one.

**Times.** Every answer carries the server's own `x-time`, a refusal too, so the relay learns how far its clock
is off and stamps `x-time` by the server's. The times in bodies stay on the relay's clock and come with `sentAt`,
what that clock shows at this very sending: a wrong clock or an hour in the queue moves no match.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /v1/relay/sync` | `{ rooms, players, playersHeard, chat, accounts, cursor, live }` | `{ settings, season, ticketKey, unheard, rooms, players, playersHeard, chat, names, run, cursor }` |
| `POST /v1/relay/stakes` | `{ accounts }`, one or two | `{ stakes: { [account]: { win, loss } }, standings: { [account]: { rating, games, won, lost } } }`, `stakes` null for one account |
| `PUT /v1/relay/matches/<id>` | `{ map, speed, players: [{ account, seat, nation }], at, sentAt }` | 204 |
| `PUT /v1/relay/matches/<id>/recording` | the gzipped recording, `application/gzip` | 204 |
| `POST /v1/relay/matches/<id>/result` | `{ outcome, endedAt, sentAt }` | `{ state, changes: [{ account, before, after, bonus, place, placeBefore }] }`, `bonus` being what of the change is for one of the season's first games |

**Sync**, every second (`SYNC_BUSY_MS`) while somebody is in the relay's hall, else every 15 (`SYNC_IDLE_MS`). What happens on
the relay, a line, a player or a room that changed, goes out at once, though no sooner than `SYNC_GAP_MS` after the last
exchange. So it is in the other halls after about a second.

- `rooms` are the rooms the relay's hall lists. Of more than `MAX_OFFICIAL_ROOMS` those go first that nobody can come into:
  running games and full ranked rooms. The answer brings the rooms of the relays heard of in the last 45 seconds, each with
  its `relay` and the `url` to join it at, their clocks moved on to now.
- `players` are `{ revision, online: [{ nick, account?, flag?, room, roomName? }], recent: [{ nick, account?, at }] }`, in a
  request the relay's own and in an answer those of the other relays, each online one with its `relay`. The `revision`
  names what they are. `playersHeard` is, in both directions, the revision of the other end's players that the sender has,
  null for none; while that is what they are, `players` is null. So a relay brings its players again to a server that
  has started anew, or took an older sync after a newer one. The relays tell a person by the `account`, which no client
  hears of. The server gives each account the name it has today and leaves out those it does not know or that are deleted.
- `chat` are the lines said in the relay's own hall that no answered sync brought yet. A line has an `id` of its relay's
  choice, which it keeps for good, and the `account` whose name it was said under, if the speaker proved one. The
  server skips lines it has, so an unanswered sync is simply sent again. A line whose speaker proves the account
  only later comes again with it, and goes to the other relays once more.
- The times of `chat` and `recent` are moved to the server's clock on the way out, and to the relay's own on the way in.
  The server takes none for later than now.
- Of more rooms or online players than an answer takes, each relay has its share.
- `accounts` are the accounts [named in the relay's hall](#names-in-the-hall), every 15 seconds and with the first sync to a
  new `run`, else none. `names` answers `{ account, name }` for each the
  server knows, `name` null for a deleted one. The lines in an answer have the names of today already.
- `cursor` is the last answer's, or null for every line the server keeps. The answer brings the other relays'
  lines that came after it, each with its `relay`. A relay skips the lines it has, but for a new name.
- The server keeps all this in memory alone. `run` names this run of it, and to one it has not met a relay
  brings all lines of its own that it still has, so no restart takes a line from the other relays.
  `unheard` names the relays that this run has yet to hear, in its first 45 seconds: what a relay knew of their rooms and
  players stands until then.
- A relay that gets no answer for 45 seconds shows its own rooms and players alone, until the next answer.
- `settings` and `season` are null while there is no season or no settings file. `ticketKey` checks the
  tickets; null says that the server has no accounts, and a nick is enough.
- `live` names every started match the relay still plays or has the result of to deliver.

**Stakes.** A player's points in a room come from its ticket first and are the server's word afterwards. The relay asks when
the second player comes in, and again for every room before its start when a sync names another
season, when the server answers after a silence and when it has told what a match of either player came to. A ticket holds across a season's start.

**Matches.** The start goes out once the players have their seats, the recording and the result once the match is over, in
any order: a result does not wait for a recording that several tries did not get through. A match belongs to the relay
that started it. `outcome` is the judge's `{ winner, reason, tick, review, recorded }`, `tick` being 0 when the
clock never ran; the answer's `state` is `rated` with both changes, `review` while the points wait for a re-run, or
`unrated`. A match missing from its relay's `live` for 5 minutes
ends without a result (`server`), so a dead relay blocks neither its players nor the end of a season. A relay that
was only cut off still delivers the result afterwards, and it counts. Two starts are refused for good and leave the
match unrated: `playerBarred`, of an account banned or deleted before the match began, and `matchTooOld`, more than
30 days (`OFFICIAL_MATCH_KEPT_MS`) after it.

**Tickets** are `<payload>.<signature>`, both base64url, the signature being the server's over the payload's text. The
payload is JSON: `{ v, for: "entry", account, name, relay, exp, nonce }` for coming to a relay, and
`{ v, for: "ranked", ..., rating, games, won, lost }` for a ranked room. A relay takes one made for it and for that use,
not past `exp` on the server's clock, whose `nonce` it has not seen.

**Refusals** are `{ error: <code> }`. `OFFICIAL_REFUSALS` lists every code with what the relay does: send the same
again `later`, send the match's `start` first (`matchUnknown`), or `never` send it again. An answer without a
known code is a proxy's and worth trying later. What cannot be delivered waits on the relay's disk.

## Refusal codes

By message, what the relay answers with `rejected` (the connection stays) or `error` (the connection
closes or the room ends). `RelayReason` holds each code's values.

| Message | Codes |
| --- | --- |
| first message | `helloFirst` (not a `hello`), `helloOverdue`, `protocolUnsupported`; on an [official relay](#official-relays-and-accounts) `accountsUnreachable`, `ticketRequired`, `ticketInvalid`, `ticketExpired`, `ticketUsed`; `replaced` to the older connection |
| any | Closing: `messageTooLarge`, `malformed` (unknown kind or before `hello`), `trafficLimit`, `relayFault`, `serverRestart`. Refused: `malformed`, `alreadyIntroduced` (a second `hello`), `notInRoom` (a room message outside a room) |
| `createRoom`, `joinRoom` | `alreadyInRoom`; `relayFull` to create; `noRoom`, `gameStarted`, `banned`, `retryTooSoon`, `wrongPassword` to join, in that order |
| `createRankedRoom`, and `joinRoom` to a ranked room after the codes above | `alreadyInRoom`, `relayFull`, `rankedUnavailable` to create; `rankedFull`, `ticketRequired` to join; then `rankedUnreachable`, `rankedClosed`, `ticketInvalid`, `ticketExpired`, `ticketUsed`, `accountInRoom` |
| `setNations`, `setRankedRules`, `veto`, `rankedSetup` | `notRanked`, `gameStarted`, `rankedPhase`; `nationUnavailable`; `creatorOnly`, `mapNotInPool`, `speedUnavailable`; `tooManyVetoes` |
| `setReady` in a ranked room | `gameStarted`, `rankedPhase`, `opponentRequired`, `rankedUnreachable`, `rankedClosed`, `incompatible` |
| `resign`, `claimWin`, `keepWaiting` | `notRanked`, `gameNotStarted`, `matchDecided`, `winNotOffered` |
| what a ranked room [refuses](#what-a-ranked-room-refuses) | `rankedFixed` |
| `clock`, `command`, `finish` in a ranked match | `gameNotStarted`, `gamePaused`, `pausesSpent`, `matchDecided`; `gamePaused`, `matchDecided`; `winnerMissing`, `noSeat` |
| a ranked room's `setback` | `mapLeftPool`, `setupTimedOut`, `setupRefused`, `setupDiffers`, `incompatible`, `leftBeforeStart` |
| `hallChat` | `alreadyInRoom`, `retryTooSoon` |
| `leaveRoom` | `notInRoom` |
| `claimSeat` | `noSeat`, `seatNotClaimable`, `seatTaken`; `gameStarted` for a seat after the start |
| `setSeat` | `gameStarted`, `creatorOnly`, `savedSeatsFixed`, `noSeat`, `seatTribeUnavailable`, `seatDifficultyUnavailable`, `seatTaken` (a mode for a taken seat), `seatModeUnavailable` |
| `moveMember` | `gameStarted`, `creatorOnly`, `notMember`, `noSeat`, `seatNotClaimable` |
| `banMember` | `gameStarted`, `creatorOnly`, `notMember`, `banSelf` |
| `setSettings` | `gameStarted`, `creatorOnly`, `savedRulesFixed`; a field only `changeMap` replaces is `malformed` |
| `changeMap` | `gameStarted`, `creatorOnly` |
| `setCompatibility`, `loading`, `responsiveness` | `gameStarted`; `gameNotStarted`; `seatRequired` |
| `setReady` | `gameStarted`, `initialSaveMissing`, `seatRequired`, `noCreator`, `incompatible` |
| `start` | `gameStarted`, `creatorOnly`, `initialSaveMissing`, `noCreator`, `incompatible`, `memberNotReady` |
| `requestMap` | `mapDeliveryOff`, `mapNotKept`, `mapProviderAway`, `creatorHasMap`, `retryTooSoon` |
| `requestInitialSave` | `gameStarted`, `notFromSave`, `initialSaveMissing`, `retryTooSoon` |
| `blob` in the lobby | `gameNotStarted` (a snapshot or save), `creatorOnly`, `mapDeliveryOff`, `mapUploadHasTick`, `notFromSave`, `initialSaveForEveryone`, `initialSaveTickMismatch`, `initialSaveFingerprintMismatch`, `noRecipient` |
| `blob` after the start | `lobbyFilesFixed` (a map or initial save), `snapshotUnsynced`, `tickNotEmitted`, `seatRequired` (an observer's snapshot while players remain), `noRecipient` |
| `loaded` | `gameNotStarted`, `alreadyLoaded`, `worldOutOfSync`, `noSnapshot`, `initialSaveGeneration`, `worldTickMismatch`, `worldBeforeStart`, `tickNotEmitted`; past the recovery burst it closes with `trafficLimit` |
| `ack` | `gameNotStarted`, `notLoaded`, `ackOutOfOrder`, `tickNotEmitted` |
| `command` | `envelopeTooLarge`, `gameNotStarted`, `noWorldYet`, `seatRequired`, `commandBudget`; a non-player origin is `malformed` |
| `clock` | `gameNotStarted`, `seatRequired` |
| `kick` | `gameNotStarted`, `seatRequired`, `seatEmpty`, `voteSelf`, `notWaitedFor`, `voteNotOpen`, `noVoteToWithdraw` |
| `saveOrders` | `gameNotStarted`, `saveUnsynced`, `saveOtherWorld`, `saveBeforeStart`, `saveUnacknowledged`, `saveExpired`, `saveTooLarge`, `retryTooSoon` |
| `finish` | `gameNotStarted`, `notLoaded`, `resultTickUnacknowledged`, `resultAlreadyReported` |
| room ended (`error`, `left`) | `historyBytes`, `historyAge`, `loadingTimedOut`, `leftBeforeStart`, `resultDisagreement`, `matchRoomClosed`, `relayFault` |
| banned from the lobby (`error`, `left`) | `banned` |
| local `rejected { of: "command" }` | `commandBudget`, `envelopeTooLarge`, `notLoaded` ([The client](#the-client)) |

## Limits

Each value verified against its constant; the owning package is in brackets.

| Constant | Value | Bounds |
| --- | --- | --- |
| `TICKS_PER_SECOND`, `TICK_MS` [protocol] | 12, 1000/12 ms | Frames per second at speed 1, the sim's rate. |
| `MAX_SPEED` [protocol] | 8 | Requested speed. |
| `MAX_SEATS` [protocol] | 20 | Seat indices, the sim's `MAX_PLAYERS`; observers have no slot limit. |
| `DEFAULT_MAX_ROOMS` [server] | 64 | Rooms per relay when `RELAY_MAX_ROOMS` is unset. |
| `MAX_COMMANDS_PER_TICK` [protocol] | 20 | Gestures one member lands on one tick; a client's gestures in flight. |
| `MAX_ENVELOPE_BYTES`, `MAX_COMMAND_BYTES_PER_TICK` [protocol] | 512 KiB, 1 MiB | One envelope as JSON; envelopes one member lands on one tick. |
| `MAX_CLIENT_MESSAGE_BYTES` [protocol] | 513 KiB | A client message other than a blob: one envelope plus 1 KiB. |
| `MAX_BLOB_BYTES`, `MAX_BLOB_MESSAGE_BYTES` [protocol] | 32 MiB, about 42.7 MiB | A decoded blob, also the kept map text (one per room); its message, base64 plus 1 KiB. |
| `MAX_SAVE_ORDERS_BYTES` [protocol] | 16 MiB | A `saveOrders` reply as UTF-8 JSON. |
| `TRANSFER_REQUEST_COOLDOWN_MS` [protocol] | 2 s | Time between one member's answered `requestMap`, and between its answered `requestInitialSave`. |
| `MAX_PENDING_COMMANDS_PER_MEMBER`, `MAX_PENDING_COMMAND_BYTES` [server] | 128, 2 MiB | Accepted future gestures per member, paused rooms included. |
| `MAX_COMMAND_HISTORY_BYTES` [server] | 12 MiB | Retained frames plus pending input at admission, with overhead; in a ranked room each player's orders an equal share. |
| `MAX_RETURN_BYTES` [server] | 6 MiB | Frames from before the snapshot, kept for players' own worlds. |
| `ORDERS_AT_ONCE_BYTES`, `ORDER_BYTES_PER_SECOND` [server] | 2 MiB, 64 KiB | Orders of one ranked player at once, and what comes back. |
| `MATCH_ORDER_BYTES`, `MATCH_ORDER_BYTES_PER_SECOND`, `LEAST_RECORDED_PART` [server] | 24 MiB, 512 B, 1/4 | The same over the whole match, by what the recording takes; the part of its JSON an order counts for at least. |
| `CHAT_LINES_AT_ONCE`, `CHAT_LINE_REFILL_MS`, `CHAT_BYTES_AT_ONCE`, `CHAT_BYTES_PER_SECOND` [server] | 10, 2 s, 8 KiB, 128 B | Chat of one ranked player. |
| `MAX_HISTORY_BYTES`, `MAX_HISTORY_AGE_MS` [server] | 16 MiB, 10 min | Retained replay history; a refresh is asked at half of either. |
| `EMPTY_ROOM_TTL_MS` [server] | 10 min | A started room with nobody connected and no retained frame. |
| `MAX_UNIT_ORDER_MEMBERS` [sim] | 4096 | Unique members in one army gesture. |
| `HELLO_TIMEOUT_MS`, `SILENT_SOCKET_MS` [server] | 10 s, 30 s | Connection without `hello`; socket with no incoming transport data. |
| `SILENT_AFTER_MS` [server] | 4 s | Nothing heard before a member is `silent`. |
| `LOAD_VIEW_INTERVAL_MS`, `LOADING_STALL_MS` [server] | 1 s, 2 min | Views for moved figures alone; unmoved boot before the clock runs. |
| `KICK_COUNTDOWN_MS`, `WAIT_FORGIVENESS` [server] | 60 s, 0.1 | Waited time before a vote opens, and the most a member owes; waited ms forgiven per ms not waited for. |
| `INITIAL_INPUT_DELAY_TICKS`, `MAX_INPUT_DELAY_TICKS` [server] | 2, 12 | Input delay at the start, and its cap in ticks at any speed. |
| `AUTO_INITIAL_BUFFER_TICKS`, `MAX_RESPONSIVENESS_BUFFER_TICKS` [protocol] | 2, 6 | Auto reserve before measurement, and its cap; manual reserves are 1, 2, 3. |
| `LAG_BEHIND_MS`, `SLOW_GRACE_MS`, `SLOW_AT_ONCE_MS` [server] | 1 s, 4 s, 5 s | Backlog that lags; lag before slow; backlog slow at once (the sum of the two). |
| `SLOW_WAIT_AFTER_MS`, `GOVERN_RELEASE_MS` [server] | 30 s, 0.5 s | Slow time before it is waited for; backlog that releases. |
| `GOVERNOR_HEADROOM`, `CATCH_UP_SHARE`, `MIN_GOVERNED_SPEED` [server] | 0.8, 0.8, 0.25 | Governed speed bounds. |
| `GOVERNED_SPEED_STEP`, `GOVERNED_RISE_STEPS` [server] | 0.05, 2 | Governed speed rounding and rise. |
| `MAX_REPORTED_TICK_MS`, `MAX_REPORTED_BUFFERED`, `MAX_LOADING_PROGRESS` [protocol] | 60 s, 345600, 100 | `load` values (an hour of ticks at `MAX_SPEED`) and `loading` percent. |
| `SNAPSHOT_REFRESH_MS`, `SNAPSHOT_RETRY_MS`, `SNAPSHOT_UPLOAD_MAX_MS` [server] | 5 min, 10 s, 60 s | Snapshot refresh cadence, retry, and the longest an arriving upload keeps the request. |
| `RETURN_SNAPSHOT_MAX_TICKS` [server] | 120 | Most a client returning without a world replays when a fresh snapshot can be had (10 s at speed 1). |
| `DISPUTE_WINDOW_TICKS`, `DISPUTE_RING_BYTES` [client] | 960, 24 MiB | Digest inputs a client keeps for a dispute. |
| `MAX_QUEUED_COMMANDS` [client] | 100 | Local command outbox. |
| `LINK_QUIET_MS`, `LINK_REPLACE_MS`, `TRANSFER_REPLACE_MS` [client] | 4 s, 8 s, 5 min | Quiet link; socket replacement; replacement while awaiting a transfer. |
| `MAP_DELIVERY_PATIENCE_MINUTES` [app] | 5 | A lobby member's wait for the room's map after its first ask. The re-ask at half of it lets a map at `MAX_BLOB_BYTES` arrive at about 2.4 Mbit/s. |
| `MAP_ASK_LAPSE_MS` [server] | 30 s | The creator's time to start sending an asked-for copy before the next request asks again. |
| `MAX_CACHED_MAPS` [app] | 4 | Verified custom maps in browser storage, each a transfer text of at most `MAX_BLOB_BYTES` (about 170.7 MiB together). |
| `MAX_MAP_DOCUMENT_BYTES`, `MAX_MAP_ASSET_BYTES`, `MAX_MAP_ASSETS` [data] | 128 MiB, 24 MiB, 512 | A map's documents, its files but films and their count; with `MAX_BLOB_BYTES` of films, the headers and the JSON's keys, 192,949,260 bytes of inflated map envelope. A deposit with 24 MiB of files holds Start back about 28 s at 10 Mbit/s (measured wire size). |
| `MAX_HELD_TICKS` [app] | 10 min at `MAX_SPEED` | Ticks the worker holds for a stopped display. |
| `MESSAGES_PER_SECOND`, `MESSAGE_BURST`, `BYTES_PER_SECOND`, `BYTE_BURST` [server] | 256, 512, 1 MiB, two blob messages | Traffic per connection. |
| `RECOVERY_BURST` [server] | 4, one more every 2 s | `loaded`, `saveOrders`, `requestInitialSave`, `requestMap` per connection. |
| `TEXT_FRAGMENT_BYTES`, `MAX_OUTSTANDING_CONTROL_PINGS` [server] | 32 KiB, 5462 | Outgoing fragments; ping credits. |
| `MAX_TRIBE_ID`, `MAX_SEED` [protocol] | 255, 2^32 - 1 | Seat tribe id; room seed. |
| `MIN_TOKEN_LENGTH`, `MAX_TOKEN_LENGTH` [protocol] | 16, 128 | Token, URL-safe characters. |
| `MAX_NICK_LENGTH`, `MAX_ROOM_NAME_LENGTH`, `MAX_CHAT_LENGTH`, `MAX_CHAT_HISTORY_LINES` [protocol] | 24, 48, 500, 500 | Characters; chat lines kept per room. |
| `MAX_MAP_VERSION_LABEL_LENGTH` [protocol] | 64 | Characters of `mapVersion.label`, the map format's `MAX_VERSION_LABEL_CHARS`. |
| `MAX_HALL_CHAT_LINES`, `HALL_CHAT_KEPT_MS` [protocol, server] | 200, 14 days | Server chat lines kept and replayed. |
| `HALL_CHAT_BURST`, `HALL_CHAT_REFILL_MS` [server] | 5, 2 s | Server chat lines per peer address. |
| `MAX_SIGNAL_NODE`, `SIGNAL_BURST`, `SIGNAL_REFILL_MS` [protocol] | 65535, 3, 1.5 s | A signal's node coordinates; signals per member. |
| `MAX_ROOM_PASSWORD_LENGTH` [protocol] | 32 | Characters of a room password. |
| `JOIN_PASSWORD_BURST`, `JOIN_PASSWORD_REFILL_MS` [server] | 5, 5 s | Wrong or missing room passwords per peer address. |
| `MAX_ONLINE_PLAYERS`, `MAX_RECENT_PLAYERS`, `SEEN_KEPT_MS`, `SEEN_AFTER_MS` [protocol, protocol, server, server] | 500, 100, 7 days, 15 s | Players of each `presence` list; how long a nick stays recent; how long a connection stays to be remembered. |
| `COMING_BACK_MS` [server] | 5 s | How long a player gone from an official relay stays among those online. |
| `RANKED_PLAYERS`, `RANKED_PAUSES` [protocol] | 2, 3 | Accounts of a ranked room; pauses each may call in a match. |
| `RANKED_SETUP_MS` [server] | 60 s | Both clients' time to load the drawn map and send its setup. |
| `RANKED_COUNTDOWN_MS`, `BLINK_MS` [protocol, server] | 5 s, 1 s | Before a ranked match's first tick, after each pause and after each wait for a player longer than `BLINK_MS`. |
| `RANKED_CRAWL_BELOW_SPEED` [protocol] | 1 | A clock governed below this speed costs the ranked player it is governed for its time away. |
| `RANKED_AWAY_ALLOWANCE_MS`, `RANKED_LOADING_ALLOWANCE_MS`, `RANKED_ALLOWANCE_REFILL` [protocol] | 60 s, 3 min, 0.1 | A ranked player's time away and loading in the whole match, and what a running clock gives back. |
| `RANKED_AUTO_CLAIM_MS` [protocol] | 5 min | An offered win unanswered this long is taken. |
| `RANKED_LOST_TOGETHER_MS` [protocol] | 10 s | Two links lost to one cause. |
| `LONE_REPORT_MS` [server] | 15 s | One report of the end waiting for the other, and a refuted one for its sender. |
| `WORLD_OWED_MS` [server] | 60 s | A present opponent's time to send a copy of its world. |
| `COPY_PATIENCE_MS`, `REPLAY_ALLOWANCE_MS` [server] | 10 s, 5 min | What a copy of the opponent's world may take at the waiting player's cost; that player's time for a longer way back in the whole match, given back like the other two. |
| `DECIDED_ROOM_MS`, `RESULT_KEPT_MS` [server] | 5 min, 10 min | The room of a decided match; a decided match kept for its players. |
| `MAX_TICKET_LENGTH`, `MAX_RANKED_ID_LENGTH` [protocol] | 2048, 64 | Characters of a ticket; of an account or match id. |
| `MAX_RANKED_MAPS`, `MAX_RANKED_NATIONS`, `MAX_RANKED_SPEEDS` [protocol] | 64, 32, 8 | Maps of a ranked pool, nations of a ranked choice, speeds to choose from. |
| `MAX_REMOTE_ROOMS`, `MAX_RELAY_ID_LENGTH`, `MAX_RELAY_URL_LENGTH` [protocol] | 200, 16, 200 | `rooms.remote`: entries, characters of a relay's name and of its address. |
| `MAX_OFFICIAL_ROOMS`, `MAX_OFFICIAL_MEMBERS`, `MAX_SYNC_CHAT_LINES`, `MAX_HALL_ACCOUNTS`, `MAX_LIVE_MATCHES` [protocol] | 100, 64, 50, 1000, 1000 | Rooms, members of each, hall lines, accounts of the hall and matches one sync names. |
| `MAX_OFFICIAL_RELAYS` [protocol] | 16 | Relays of one accounts server. |
| `SYNC_BUSY_MS`, `SYNC_IDLE_MS`, `SYNC_GAP_MS` [server] | 1 s, 15 s, 250 ms | Pace of the sync with somebody in the hall and without; the least time from one to the next that brings news. |
| `MAX_OFFICIAL_REQUEST_BYTES`, `MAX_OFFICIAL_ANSWER_BYTES`, `MAX_OFFICIAL_RECORDING_BYTES` [protocol] | 2 MiB, 4 MiB, 64 MiB | Bodies of the official link, above the largest sync; a recording as sent, compressed. |
| `OFFICIAL_CLOCK_TOLERANCE_MS`, `TICKET_LIFETIME_MS` [protocol] | 60 s, 2 min | How far a relay's request may be off the server's clock; how long a ticket lasts. |
| `ADMISSION_KEPT_MS` [server] | 10 min | How long a token gone from an official relay comes back without a ticket. |
| `HALL_REFRESH_MS`, `HALL_ARRIVAL_MS` [server] | 1 s, 100 ms | The hall's update cadence; how often arrivals in the hall are served. |
| `MAX_ROOM_ID_LENGTH`, `MAX_WORLD_ID_LENGTH`, `MAX_COMMAND_KIND_LENGTH`, `MAX_REASON_LENGTH` [protocol] | 32, 128, 64, 200 | Characters; the last bounds `malformed`'s `detail`. |
| `MAX_CLIENT_VERSION_LENGTH`, `MAX_RELAY_BUILD_LENGTH` [protocol] | 128, 128 | Printable characters of a report's `client` and of `welcome`'s `build`. |

## The client

`packages/net-client` is the client half every host shares. `RelayClient` walks the lobby, opens the world
`start` names through a port the host supplies, runs it over `RelayTransport`, acknowledges every tick,
answers pings and snapshot requests, and asks a diverged world's host to restore. It runs the sim behind
the relay's clock by the room's [response reserve](#order-responsiveness), scaling the time it feeds the
driver without skipping ticks, so a late frame lands inside the buffer. Small buffer errors adjust
the pace by ten percent per tick, with a one-frame deadband above the target; refilling bottoms out at
75% of the running speed. Beyond three excess frames the catch-up acceleration grows faster, so a
snapshot replay can still drain promptly. These are client pacing choices, not simulation rules.
Catch-up is capped at 192 ticks/s
at the effective governed speed, leaving room for commands and pongs within `MESSAGES_PER_SECOND`; every
applied tick still sends its digest. A wait for a frame keeps at most one tick of owed time, so after a
hold the pacer refills the buffer and a burst of late frames runs one tick per display frame rather than
five. A `snapshotRequest` is skipped while the world stands behind the newest snapshot tick the client has
seen the relay cache. The client keeps the room's chat as the relay logs it: `chatHistory` replaces it on
every entry and return, and each `chat` appends to it, up to `MAX_CHAT_HISTORY_LINES`; the hall's chat
likewise, from `hallChatHistory` (replacing or appending, as it says) and `hallChat`, up to
`MAX_HALL_CHAT_LINES`.

The command outbox sends a gesture only while fewer than `MAX_COMMANDS_PER_TICK` of the client's own are
in flight (sent and not yet applied or refused) and their JSON bytes with its own stay within
`MAX_COMMAND_BYTES_PER_TICK`. The rest wait in order, up to `MAX_QUEUED_COMMANDS`, and leave as earlier
ones apply, so a long wall line, orders given while paused or a few large army orders land over
successive ticks instead of being refused with `commandBudget`. A gesture past a full outbox, an oversized
one and one issued with no world are refused locally with `rejected { of: "command" }` (`commandBudget`,
`envelopeTooLarge`, `notLoaded`). One issued while disconnected waits until the room admits the world
again, also when the return is served a snapshot or a desync rebuilds the world, since the restored world
is the same game further on. Leaving the room drops the outbox.

What a [ranked room](#ranked-rooms) said is folded into one `ranked` state: the room's view split into the
player and the opponent, the running countdown and absences as moments on the reading thread's own clock,
a countdown the clock still owes after an absence stopped it, the reveal, the verdict and the result. The last three outlive the room and the link, until the next reveal.
A `frame` with a tick no earlier than the last `clock` named, while `waiting` holds nobody the clock stands for, is
proof that the clock runs: it ends the countdown and the absences, whatever message is missing. A world in a
worker passes the first frame after any other message on to the runtime for that, without its commands.
A ranked client sends a surrender as `resign` and never as a command, and its world stays at the tick that
decided the duel.

When a socket is replaced or another world adopted, the commands in flight stay counted but unmeasured for
click-to-apply: the relay keeps what the old socket delivered and lands it first, while some may be lost
or inside a restored world. The outbox sends nothing new until they are settled: each of this seat's
commands applied, dropped or refused meanwhile is one of them, and the rest are forgotten once the world
has run past the last tick the relay could land them on, which is the tick the next `clock` (on a new
socket) or the newest frame (on a restored world) names, plus the input delay. An old command that lands
later still, under a delay raised on the lost socket, takes a newer command's stamp.

`RelaySocket` keeps the connection:

- It reopens on the same token after a drop; a connection the relay replaced or refused stays closed. An
  attempt that has not opened within 10 s is closed and retried even if no close event comes.
- An open socket that carried nothing from the relay for `LINK_QUIET_MS` is reported quiet, and the player
  sees the lost-link screen. A quiet poll that runs more than two poll intervals after the one before
  found its thread blocked (by a world build or restore, for instance) with messages possibly queued, so
  it counts the silence from that moment instead of judging the link. Only the first delayed poll since
  the last relay message gets this grace; repeated delayed polls without a message still replace a dead
  link.
- A browser socket reports a large message only once it is complete, so silence cannot tell a stalled
  route from a transfer still arriving; what the client awaits decides. A socket quiet for
  `LINK_REPLACE_MS` is replaced by a new one on the same token, which rejoins within a second, since a
  link dropped without a close would otherwise hold the room until the kick vote.
- While the client awaits a large message the bound is `TRANSFER_REPLACE_MS`, within which a full
  `MAX_BLOB_BYTES` blob (about 45 MB as base64) arrives at 1.2 Mbit/s. It awaits a map or initial save it
  requested, each until that blob or a refusal of every request for it arrives (a `retryTooSoon` answers
  only the repeat; after `initialSaveMissing` the creator's upload still comes), and a snapshot after
  `desync`, after `loaded { tick: null }`, or after a `loaded` whose tick stands behind `start`'s
  `snapshotTick`, there until a frame shows that the relay replays from that tick. The host hands the socket the client's `awaitsTransfer`; a socket without it keeps a
  quiet link open. Each new socket forgets what the old one awaited and is served again from its own
  `start`.
- A large message nobody asked for counts as silence, so a link slower than its size over
  `LINK_REPLACE_MS` loses it to a replacement; the room's state is served again either way.

The desktop and browser app plays through the `?relay=` entry, whose client, link and world run in a
network worker; the headless test client uses an in-memory network. The app keeps the loading screen up
until the room's clock runs and nobody is still loading. The worker wakes and feeds its client at the
pace the client plays: the governed speed while the room is governed, up to the catch-up cap while it
drains a backlog. It steps at most a couple of display frames past the tick the display drew, a lead that
grows with a catch-up pace while the display draws at least four frames a second, so a slower display
paces the room. A display that has taken in nothing for four of its frames, and for at least 500 ms, has
stopped, as a hidden page's frame loop does: the worker keeps stepping and acknowledging, and hands the
display every tick since in one batch when it draws again, without their momentary sound and effect
events. Past `MAX_HELD_TICKS` held ticks it drops the records held so far and steps on, and the
display's world rebuilds whole when it draws again.

## Operations

Beside the WebSocket upgrade the relay serves one plain HTTP path, `GET /healthz`, answering
`{ ok, protocol, build, url, rooms, clients, uptimeSeconds }`: the version it speaks, the build it came
from, the `RELAY_PUBLIC_URL` it was given, and how busy it is. Any web page may read it: the game measures
its ping there, and the error of a proxy in front of a relay that is down counts as no answer. `GET` or
`HEAD` of any other path is a 404, any other method a 405. The image, its environment and its sizing are in
[Development: Relay image](DEVELOPMENT.md#relay-image).

## Match termination

Room states are `lobby` and `running`, with no reverse transition. Start closes the lobby for good, so
new participants need a new room, optionally created from a save; reconnecting an existing participant is
distinct from joining a running match. A local defeat does not pause the shared clock while other
participants remain undecided, and the match's result does not end the game: the room plays on past it.

1. Once the simulation decides every declared participant, each client stops exactly at that tick and
   sends `finish { tick, hash, world }` after its tick acknowledgement. `hash` is the full simulation state
   hash (eight lowercase hexadecimal digits), not the per-tick digest; a world adopted already decided
   reports its loaded tick.
2. The relay compares result tick and hash from every connected participant with a loaded, synchronized
   world, and holds the result while a connected member is still loading or out of sync. Stale world
   generations do not count, and disconnected identities do not block agreement. Its clock does not stop
   meanwhile: the frames it paces wait in the clients' buffers.
3. Once the reports agree, it broadcasts `ended { tick, hash }`. Each client verifies that hash when its
   world stands at the result tick, shows the result, and runs on through the frames it holds. The world
   stays decided and reports no `finish` again, and the relay ignores any `finish` after the result. If
   every connected participant reports but the tick or hash differs, the relay ends the room with
   `resultDisagreement` rather than claim a result.

In a [ranked match](#the-ranked-match) the referee takes the reports instead, and the worlds stay at the
result tick.

A client that comes back gets `ended` with the room and checks the hash when its world passes the result
tick; a world restored past that tick shows no result. Past the result, a leave or a passed kick vote is
announced as `kicked` and leaves the seat idle, whatever the room offers.

## Background windows

Window focus and tab visibility do not change room membership: a client that stops ticking but answers
pings is paced for, and is waited for as `slow` once it has stayed slow for `SLOW_WAIT_AFTER_MS`
([Pacing](#pacing)); one that stops answering is waited for as `silent`. Either can then be voted out.
Both drain their buffered frames when they resume. The desktop window disables Electron's background throttling so a
minimized client keeps ticking.

In a browser the network worker steps and acknowledges on its own `setTimeout` chain, so a hidden tab
whose frame loop stopped does not stop it ([The client](#the-client)), but the browser slows it. Measured
with a dedicated worker running a 20 ms timer chain and a 20 ms interval, on a tab hidden behind another
tab of the same window for seven minutes (macOS):

| Browser | Visible | Hidden |
| --- | --- | --- |
| Chrome 153 | 22 ms per firing | about 95 ms per firing from the moment the tab is hidden, steady for the whole seven minutes, no drop to once per second |
| Safari 27 | not measured, hidden from the start | about 100 ms per firing for four and a half minutes, then the tab stopped reporting at all and stayed silent |
| Firefox 155 | 24 ms per firing | not reached: behind another window and minimized the page never reported itself hidden and kept 24 ms |

The worker's clock owes at most five ticks of wall time per firing, so a clamped 100 ms firing still
delivers up to 50 ticks a second: derived from the clock, not measured in a browser, a hidden Chrome tab
keeps pace up to about speed 4 and trails beyond it. The room is then paced for it, and waits for it as
`slow` if it stays slow for `SLOW_WAIT_AFTER_MS`; on return it drains its buffered frames at the client's
catch-up rate. A Safari tab suspended this way acknowledges
nothing and is `silent` after `SILENT_AFTER_MS`; nothing distinguishes it from a crashed client. Neither
case is designed around: the desktop build is the primary target.

## Public relay security boundary

The relay accepts anonymous players. A client-generated token is a bearer secret for reconnecting, not an
account or a ban-resistant identity. The official client generates 24 random bytes; the relay never
publishes tokens in room views or logs. Protect tokens in transit with WSS. Room ids and nicknames are
public. Anyone can enter an open lobby; a locked one asks its password, and wrong guesses are bounded
per peer address. A ban bars the token and the peer address, so a player who changes both still gets
back in, and a newcomer behind the same address is barred with it; the members already inside are not.
Each IPv6 address counts on its own, so a client holding a block of them escapes the per-address
allowances and the address ban by switching addresses. A modified client can lie about its simulation
or sabotage its own match; digest agreement is not an anti-cheat guarantee.

The host bounds application and unsolicited WebSocket control traffic together by `MESSAGES_PER_SECOND`
with a `MESSAGE_BURST` and `BYTES_PER_SECOND` with a `BYTE_BURST`. Recovery requests (`loaded`,
`saveOrders`, `requestInitialSave`, `requestMap`) share a separate `RECOVERY_BURST` before relay dispatch.
A `saveOrders`, `requestInitialSave` or `requestMap` past it is answered `rejected` with `retryTooSoon` and
the connection stays; a `loaded` past it closes the connection as a traffic excess does, since a refused `loaded` would
leave the room waiting for that world, and the reconnect reports it again. WebSocket compression is
disabled, payloads are capped, an unacknowledged close is terminated after one second, and a socket
silent for `SILENT_SOCKET_MS` is closed. Incoming bytes keep a progressing upload alive before its complete
message can be parsed, and keep its sender heard by the relay; application traffic is still validated and
budgeted.

Large outgoing text messages use `TEXT_FRAGMENT_BYTES` WebSocket fragments with a control ping after each,
so a passive receiver answers while downloading: at 16 KiB/s an answer comes every two seconds for the
whole message, and the answer to the last one says it has read the message. Matching requested pongs
spend only the byte budget; unsolicited or excess pongs spend both. Outstanding ping credits are capped at
`MAX_OUTSTANDING_CONTROL_PINGS`, twice the fragments a full send buffer holds, so every fragment of a
message the buffer accepts gets its ping. Fragmentation preserves one application message and does not
change the game protocol.

The HTTP host caps all TCP connections at the configured WebSocket limit plus 16, including sockets that
have not sent upgrade headers. Headers have a five-second deadline, a request ten seconds, an idle
keep-alive socket Node's default of five seconds, and a keep-alive connection serves at most 100
requests. These bounds do not reserve capacity for legitimate users when an attacker fills every slot.
Limits apply per connection or room, not to process memory or network throughput; sizing a deployment is
covered with the image in [Development: Relay image](DEVELOPMENT.md#relay-image).

A public deployment needs an updated Node/container base, TLS, edge connection/upgrade rate limits, and
explicit process memory/CPU and log limits. Bind the relay only to the proxy's private network or
loopback, block direct public access to its port, run it without root, and give it no host mounts,
secrets or Docker socket. The image already runs as `node` and needs no writable game data; use a
read-only filesystem and drop capabilities. An official relay writes one volume, with the key it signs its
[ranked results](BUILDING.md#ranked-games) with. The host takes the last `X-Forwarded-For` entry as the peer
address, so the proxy must overwrite the header: a client that reaches the relay directly can forge it and
escape the hall chat and password allowances and a room's address ban, leaving only the token ban.
Connection and upgrade limits per address belong at the proxy with a correctly configured trusted-proxy
chain. Reconnecting creates a new socket budget, so the relay also admits new WebSockets from one
process-wide budget before it allocates any client state: `RELAY_MAX_CONNECTIONS` at once, so every
client can reconnect together after an outage, then `RELAY_ADMISSIONS_PER_SECOND` (default 16). An
upgrade past it is answered `503` like one past the connection cap, and admitted clients play on. The
budget is shared by everyone, so it bounds the churn the process accepts but lets one address crowd out
the others: per-address limits at the proxy stay required. Bandwidth DDoS protection belongs upstream.
