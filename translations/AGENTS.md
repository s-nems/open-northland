# Translation overlays contract

`translations/<lang>/` holds text the data pack and the map catalogue do not carry: imported fan translations
and the project's own translations and edits. The pipeline and the catalogue API lay an overlay over a map's
own text, key by key. File names, digests and fields are documented in
`packages/data/src/schema/translations/overlay.ts`, the commands in
[DEVELOPMENT.md](../docs/DEVELOPMENT.md#translation-overlays), and where each set comes from in
[SOURCES.md](SOURCES.md).

- Overlays are JSON. Never commit an `.ini`, `.hlt`, `.txt` or `.cif` copy of a map's text.
- `ita`, `chs` and `cht` may overlay anything. `pol`, `eng`, `ger` and `rus` may overlay only a community map:
  over a campaign map, an original tutorial, an object table or a book they would commit a copy of the
  original's text. Those edits are [pipeline corrections](../tools/asset-pipeline/AGENTS.md#corrections).
- An overlay whose `basis` is its own language is our edit of a community map. It holds only the changed ids
  and labels, each with its whole string or block.
- Keep the markup of the source text: `@` goal prefixes, `%s` placeholders and tags such as `<picture:...>`.
- Text the pack ships wins over an overlay of the same language. The official Italian text is only in the
  pack: `ita` overlays fill what it lacks, and fixes to it belong in the pack builder.
- For a map the pack ships as a [fixed copy](../docs/DATA-PACK.md#fixed-copies-of-shipped-maps), only the title
  still comes from an overlay. Fix its other text in the copy.

## Which files to edit

- Imported overlays and `glossary.csv` are rewritten whole by the next import. Put the project's text for
  their keys in `<name>.edit.json` beside the overlay, and its terms in `glossary-project.csv`.
- A `cht` file marked `derived: "chs"` is generated: edit the `chs` file and run
  `npm run translations:derive-cht`.
- In-game help text changes in `tools/asset-pipeline/corrections/strings/tables.json` and, for Chinese, in
  `chs/objects/goodsHelp.edit.json` or `housesHelp.edit.json` with their derived `cht`.
- The `chs` film subtitles (`campaigns/<campaign>/films/*.srt`) are kept as their author wrote them, and there
  are no `cht` ones: do not derive them. Other subtitle languages are ours to edit. Each spoken language follows
  the timing of its own recording, a translation that of the fallback audio.
