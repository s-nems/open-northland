# Campaign format

A campaign is a row of whole maps played one after another. It is a document of its own beside the maps:
it names each mission by map id and holds no map, so a mission keeps its own sub-maps, script, texts and
briefings ([MAP-FORMAT.md](MAP-FORMAT.md)). The map editor's "Campaigns" window writes it, and the data
pack ships campaigns in it ([DATA-PACK.md](../DATA-PACK.md#campaigns-in-the-campaign-format)). The
original games' campaigns have a manifest of their own
([Campaigns](../DATA-PACK.md#campaigns)).

`packages/map-format/src/campaign.ts` owns the schema; unknown fields are errors.

## The document

| Field | Meaning |
| --- | --- |
| `header` | `document: "campaign"`, `format: 1` and the campaign's id: a lowercase UUID v4 from the editor, or the slug of a campaign the data pack ships |
| `identity` | `revision`, 1 on creation and one more on every save, and `saved`: the release and the UTC time of that save |
| `title` | text per language; the campaign's own `language` must be among them |
| `author` | optional `name` |
| `language` | the language the campaign is written in |
| `picture` | the campaign map: `{ kind: "game", campaign }` for the picture of a campaign the game ships, `{ kind: "own", asset }` for one of its own |
| `logo` | optional picture per language, shown in place of the written title |
| `missions[]` | up to 64, in play order: `map`, an optional `title` per language in place of the map's own, the place `x`, `y`, and an optional `way`: up to 12 places the route from the mission before leads through, for any but the first. A map is a mission once |
| `assets` | the pictures it brings, listed as a map lists its assets ([Assets](MAP-FORMAT.md#assets)); no other file kind, and every picture shown is listed |

A place is counted in 1/10,000 of the sides of the framed picture, from its top left corner. The game lays
its frame over an own picture, so the picture is a bare square; the frame's opening takes the middle 76% of the width and
72% of the height. The game draws the dashed route between two missions itself: smoothly through the `way`, or
without one in a bow that keeps clear of the other missions.

## Playing

The first mission is open from the start. Winning a mission opens the next, and winning the last completes
the campaign; no script needs to unlock anything. A won mission ends when its script ends the map (`endMap`),
which leaves room for closing pages; a mission whose script never does shows its result at once.

A map may be a mission of several campaigns and is also played alone: the launch names the campaign it is
played for. A mission whose map is not on the device is listed and cannot be started.

## The file

A campaign travels as one zip:

```text
campaign.json
campaign.asset-<16 hex digits>.webp     every listed picture
maps/<map-id>.zip                       the maps its author made, each the editor's own map export
```

A zip with `campaign.json` at its top, or in its one folder, is a campaign wherever the editor or the map catalogue loads a map file.
Only the author's own maps travel. A map every copy of the game holds, one from the catalogue and one the menu converted
from the original format are named and left out.

A reader takes the maps under their own ids, as the campaign names them by id, and stores the campaign last.
It refuses a file without a readable `campaign.json`, one whose pictures are not the files their listing
names, one past the size limits in `packages/map-import/src/campaign-zip.ts`, and one under a slug, which
would share the progress of a campaign the game ships. It leaves out files the document does not name.

## Changing the format

Campaigns are the players' own work, as maps are. Once a release wrote version 1, a change raises
`CAMPAIGN_FORMAT_VERSION` and adds a step that lifts the version before it. A build keeps a stored campaign
of a newer version whole, lists it as unreadable and still writes it to a file.
