# Ownership package contract

`packages/ownership` decides whether a folder is an installed original game.

- Every read goes through `FolderReader`, with no `fs`, `electron` or DOM import: the desktop shell runs the
  same rule over Node, the web app over browser file handles. Read listings and file heads, not whole files.
- Recognize an install by its data file headers and bundle identifier, not by an executable: the games ship
  different ones and patched installs replace them. Match names case-insensitively, as releases differ.
- A library size missing from `releases.ts` is still an install; the table only labels it.
