# Client shell package contract

What a page of the game needs with or without a world: fault capture and bug reports, settings, the
update check, routes and boot screens. The world view, the editor's interface and the app sit above it,
so code here takes what it needs of them as an argument.

- The app's `main.ts` installs the route namer before fault capture; until then every route reads as the
  menu, so a fault captured earlier is filed under the wrong page.
- Report a failure through `reportProblem` (`diag/report/problem.ts`), so it reaches the player's
  bug-report dialog.
- A graphics option a player can notice goes into the shared Graphics settings with a stored default and
  localized labels, and says when it takes effect only in the next game.
