# UX research: map editors and creative tools

Input for the map editor wireframes. It builds on [SPEC.md](../SPEC.md) and does not reopen its
decisions. Sources are linked per finding. Community forum posts are opinions and are marked as such.

## Findings

### 1. RTS and strategy map editors

**Simplicity beats power for map counts.** Players and Blizzard itself describe the StarCraft II
editor as more capable than the Warcraft III World Editor and much harder to learn. Blizzard's 4.13
notes say it borrowed Warcraft III elements "for ease of use" and name duplicating units or
abilities as a top complaint. Community posts link the harder data editor to fewer maps being made.
Lesson: the first map must need only the simple layer; depth stays reachable but out of the way.
- https://news.blizzard.com/en-us/article/23471116/starcraft-ii-4-13-0-ptr-patch-notes
- https://sc2mapster.com/forums/development/miscellaneous-development/173525-difficulty-of-learning-editor?comment=2 (forum)
- https://us.forums.blizzard.com/en/warcraft3/t/starcraft-2-editor-vs-warcraft-3-editor/2567 (forum)

**Height tools as a small fixed set.** The Warcraft III terrain palette offers Raise, Lower,
Plateau, Noise and Smooth with round brushes of a few sizes. Users steer each other away from
Noise because it damages terrain that is hard to repair, and build cliffs with Plateau plus Smooth.
Lesson: a few predictable height modes; a random mode needs a gentle default and a clean undo.
- https://www.hiveworkshop.com/threads/height-maps.39852 (forum)

**Hidden limits frustrate.** Warcraft III allowed a fixed number of ground types per map (16,
raised to 64 in a 2025 patch), set in a separate "Modify Tileset" dialog. Authors hit the limit
mid-work and used third-party editors to get around it. Lesson: if our format has a limit, show
the count against it in the panel before the author hits it.
- https://us.forums.blizzard.com/en/warcraft3/t/warcraft-iii-reforged-patch-notes-version-204/36567/4
- https://www.hiveworkshop.com/threads/tileset-limitation.312819 (forum)

**What campaign authors miss in Warcraft III.** A long wish list from an active author: sub-folders
for triggers, multi-select copy and paste of triggers, hiding regions, non-rectangular regions,
copying terrain, units and doodads together, and a reference image overlay for planning.
- https://us.forums.blizzard.com/en/warcraft3/t/world-editor-suggestions-by-avid-campaign-maker/1396 (forum)

**Age of Empires II DE triggers: where beginners trip.** A trigger has an Enabled flag, a Looping
flag, conditions (all must pass unless an OR is inserted) and effects. Triggers are checked once per
second. Documented pitfalls: a trigger with no conditions fires at once; a disabled trigger never
runs; a looping one repeats; execution order follows creation order unless an option makes it follow
display order; objectives disappear when their trigger is off; deleting a trigger or effect cannot
be undone. Forum requests: multi-select, Ctrl+Z, type-ahead in long lists, a search box for sounds,
clearer tooltips (two of them described the wrong option), and visibly different entries for
objects that look the same but differ.
- https://ugc.aoe2.rocks/scenarios/triggers/
- https://forums.ageofempires.com/t/a-few-ways-to-improve-the-scenario-editor/61767 (forum)

**Classic StarCraft.** A trigger is "players, conditions, actions". Briefings are a separate trigger
list with hand-timed waits after each line, which authors find fiddly.
- https://havonz.github.io/SCRMapDocs/What-are-Triggers
- https://classic.battle.net/scc/faq/triggers.shtml

**References are missing almost everywhere.** In the StarCraft II editor, finding where a trigger
element is used means opening an overview and searching by hand; only third-party script tools
offer "find all references".
- https://www.sc2mapster.com/forums/player-zone/map-suggestions-requests/181569-trigger-template-map (forum)
- https://github.com/talv/plaxtony

**In-game editors.** OpenRA and 0 A.D. open their editors from the game's main menu, as ours will.
0 A.D. Atlas picks the owner of the next placed object with number keys (1-8 players, 0 for nature).
OpenRA's save dialog asks for author, name and visibility at save time, not at creation.
- https://www.openra.net/book/modding/map-making/index.html
- https://trac.wildfiregames.com/wiki/Atlas_Manual_Object_Tab

**Beginner-first editors.** Super Mario Maker uses direct drag-and-drop, changes an object's
variant by "shaking" it instead of opening a dialog, and keeps teaching in an optional lesson mode
(Yamamura's Dojo: beginner, intermediate, advanced). Reviews called its early unlock-over-days
gating strange. Dreams admits a steep curve and leans on ordered tutorials and on remixing other
people's creations to learn how they were made.
- https://www.gamedeveloper.com/design/-i-super-mario-maker-i-nintendo-s-essence-in-your-hands
- https://www.mariowiki.com/Yamamura%27s_Dojo
- https://www.gamesradar.com/super-mario-maker-for-nintendo-3ds-promises-curated-creativity
- https://www.playstation.com/en-us/editorial/dreams-beginners-guide

### 2. Tile editors and automatic transitions

**Tiled terrain brush.** The author paints a terrain; the tool picks matching tiles and also
adjusts neighbours so the edit connects. When two terrains have no direct transition, it inserts an
intermediate terrain (dirt on cobblestone gets sand between them). Holding Ctrl paints a slightly
larger area so at least one full tile appears. Tile probability controls variation; probability 0
keeps a tile out of automatic picks while it still guides neighbours. There is no dedicated manual
override; the author fixes a spot by repainting or undoing.
- https://doc.mapeditor.org/en/stable/manual/terrain/

**Tiled automapping while drawing.** Rules can run live as the author paints. Since 1.9 the
automatic result no longer creates its own undo step, so one stroke is one undo. Users report that
live results can depend on the order shapes were drawn, and some prefer to draw first and apply
once.
- https://doc.mapeditor.org/en/latest/manual/automapping/
- https://discourse.mapeditor.org/t/automapping-while-drawing-stops-working-when-too-small/6221 (forum)

**LDtk auto-layers.** The author paints meaning (an IntGrid value such as "wall") and rules paint
the tiles. One key (Shift+R) hides the painted result to show the raw values underneath.
- https://ldtk.io/docs/general/auto-layers
- https://ldtk.io/docs/general/auto-layers/auto-layer-rules

Lesson for us: authors should paint "what the ground is" and see "what it looks like", with a
one-key view of the first and a stroke-sized undo that includes the computed surroundings.

### 3. Creative tools

**Tool palette plus contextual options.** Photoshop's options bar and Blender's tool settings bar
show only the active tool's settings. Blender 2.80 made tools persistent ("active until you switch")
and added a status bar that shows what each mouse button and modifier does right now, updating as
keys are held.
- https://developer.blender.org/docs/release_notes/2.80/ui/

**Brush size without leaving the canvas.** Photoshop: `[` and `]` step the size and show it in the
options bar; a modifier plus drag scales it live. Procreate keeps size and opacity sliders on a
sidebar next to the free hand, with a fine mode when the finger slides away from the slider.
- https://photoshopessentials.com/?p=29010
- https://help.procreate.com/procreate/handbook/interface-gestures/interface

**Undo that says what it undid.** Procreate shows a short notice naming the undone action.
Photoshop's History panel lists named steps and lets the author take snapshots that outlive the
step limit.
- https://help.procreate.com/procreate/handbook/interface-gestures/gestures
- https://helpx.adobe.com/photoshop/desktop/get-started/set-up-toolbars-panels/history-panel-overview.html

**Figma UI3 lessons from its beta.** Floating panels cramped the canvas and slowed heavy users, so
panels became fixed and resizable. Hiding a current value behind an icon (blend mode) slowed people
who had to hover to read it; an inline labelled dropdown replaced it. A dropdown that added a click
went back to a checkbox. A "minimize UI" mode serves small screens. The beta had an opt-out.
- https://www.figma.com/blog/our-approach-to-designing-ui3/

**Search for every command.** Figma's Actions menu (Cmd/Ctrl+K) finds any action by keyword and
shows its shortcut; Blender has a menu search on F3. Users still complain when some commands are
missing from search.
- https://help.figma.com/hc/en-us/articles/23570416033943-Use-quick-actions

**Defaults that match habits.** Blender switched to left-click select in 2.80 after many users
argued that right-click select drove newcomers away; it kept a legacy keymap for old users.
- https://developer.blender.org/T56702
- https://www.blendernation.com/2018/11/28/left-click-select-is-now-the-default-in-blender/

**Templates and workspaces.** Blender offers task templates at "New file" and workspace tabs that
switch the layout and mode per task. That matches our stage tabs.
- https://developer.blender.org/docs/release_notes/2.80/ui/

**Onboarding.** Nielsen Norman Group finds that push tutorials (card decks, launch tours) are mostly
skipped and forgotten. Help works when it appears at the moment of need, as a short tip with an
optional "learn more", easy to dismiss and easy to find again. Empty states are a natural place for
that first hint.
- https://www.nngroup.com/articles/onboarding-tutorials/
- https://www.appcues.com/blog/user-onboarding

### 4. Visual scripting for non-programmers

**Trigger-action rules are learnable.** In a 226-person study, novices learned to write rules with
several triggers and actions quickly, and most wanted smart-home behaviours fit one trigger and one
action.
- https://typeset.io/pdf/practical-trigger-action-programming-in-the-smart-home-3k8docpusg.pdf

**Event versus state is the main confusion.** Users mix up event triggers ("when it starts raining",
an instant) with state triggers ("while it is raining", a condition that holds). Bugs in trigger-action rules cluster around
timing and control flow. Scratch teachers see the same mistake: children expect a one-time "if" to
keep waiting like a "forever if".
- https://hcrlab.cs.washington.edu/publications/huang2015ubicomp
- https://eprints.soton.ac.uk/494670
- https://scratched.gse.harvard.edu/discussions/teaching-scratch/misconceptions-when-teaching-scratch.html

**Shapes prevent syntax errors.** Scratch blocks only snap where they make sense, so syntax errors
are largely impossible; logic errors remain. A sentence with typed slots filled from lists gives
the same guarantee.
- https://el.media.mit.edu/logo-foundation/resources/papers/pdf/blocks_programming.pdf
- https://arxiv.org/pdf/2410.08835

**Intent first, internals hidden.** Home Assistant is replacing generic triggers ("state changes of
entity X") with purpose-specific ones ("temperature crosses a threshold", "battery is low") that
handle edge cases inside. Forum users had found long generic choice lists overwhelming.
- https://frenck.dev/more-power-less-complexity/
- https://community.home-assistant.io/t/wth-automation-editor-vastly-improved-with-small-changes/1033996 (forum)

**Large rule sets.** Home Assistant lets each row be disabled, duplicated, renamed, annotated with a
note, reordered by drag, and copied between automations, with undo even after save. Lists of
automations get search (matching names and related places), filters, one category per automation,
several labels, grouping, and bulk enable/disable. Grouping was its most requested feature ever;
users then asked for collapsible groups and counts. Warcraft III authors ask for sub-folders and
multi-select; Age of Empires II authors for undo of deletions and type-ahead.
- https://www.home-assistant.io/docs/automation/editor/
- https://www.home-assistant.io/blog/2024/04/03/release-20244/
- https://community.home-assistant.io/t/2024-4-organize-all-the-things/712586 (forum)

### 5. Validation

**Problems panel with click-to-locate.** VS Code keeps a count in the status bar, opens a Problems
list from it, and steps through problems with F8 and Shift+F8 while marking each place inline.
Issue reports complain when the list does not show which entry is current and when stepping
restarts from the top after an edit. Unreal's message log after a map check focuses and selects the actor a line refers to.
- https://code.visualstudio.com/docs/editing/editingevolved
- https://code.visualstudio.com/docs/reference/default-keybindings
- https://answers.unrealengine.com/questions/71959/view.html (forum)

**Refuse only what breaks.** OpenRA runs automated map checks and will not launch a failing map,
which keeps broken maps out of games without blocking deliberate design choices.
- https://github.com/OpenRA/OpenRA/wiki/Mapping

## Recommendations for our editor

Each item names the part of the editor it shapes and a verdict: **adopt**, **consider** or
**avoid**.

### Stage tabs and side panel

1. **Adopt: fixed side panel, no floating palettes.** One docked panel per stage, resizable, with a
   collapse key for small laptop screens. Figma reverted floating panels for crowding the canvas.
2. **Adopt: the panel shows only the active tool's options, at the top.** Tool list first, then the
   chosen tool's settings, then "Advanced" collapsed. This is the options-bar pattern in one place.
3. **Adopt: current values as labelled text, not icon-only.** The selected ground, player and brush
   size are readable without hovering (Figma blend-mode lesson).
4. **Adopt: the status bar explains the mouse.** Next to warnings, size and cursor, show what left
   click, right click and the held modifier do with the current tool (Blender 2.80).
5. **Consider: clicking a map thing that belongs to another stage shows a one-line card** ("Tree,
   edit in Objects") with a button to switch, rather than switching stage by itself. See question 7.
6. **Avoid: stage gating.** Every tab stays reachable from the start; left to right is a suggestion.
   Mario Maker's timed unlocks drew criticism and our authors include experts.

### Terrain brushes

7. **Adopt: paint meaning, compute looks, one stroke one undo.** The stroke, its recomputed
   transitions, slopes and shorelines form a single undo step (Tiled 1.9).
8. **Adopt: a "ground types" view key** that hides transitions and shading and shows flat ground
   colours plus markers on hand-picked cells (LDtk Shift+R). It makes the advanced override and the
   "hand-picked values stay" rule visible.
9. **Adopt: insert an intermediate ground or report it** when two grounds have no transition, the
   way Tiled inserts sand between dirt and stone. Never leave a silent seam.
10. **Adopt: a small set of height modes** (raise, lower, level to a height, smooth), with any
    random mode set to a gentle default. Warcraft III authors avoid Noise for good reason.
11. **Adopt: brush size on `[` and `]`, shown in the panel and as a cursor outline**, plus a
    modifier-drag for live resizing.
12. **Consider: a density and variation slider on scatter brushes** in place of a probability per
    item; Tiled's per-tile probability works but is hidden in another mode.
13. **Adopt: show any per-map limit as a live count** (for example ground types or object count)
    in the panel before it is reached.

### Object placement

14. **Adopt: a searchable, grouped object list with large previews** and type-ahead. Age of Empires
    II users ask for type-ahead; identical-looking entries need a visible difference.
15. **Adopt: the next placed owner on number keys** (1-8 players, 0 nature) as in Atlas, shown in
    the panel and on the cursor.
16. **Consider: cycle a variant with one key while placing** (Mario Maker's shake), instead of
    a variant dialog.
17. **Adopt: copy, paste, move and rotate take terrain and objects together.** Warcraft III authors
    ask for exactly this; the spec already requires it.

### Players and starts

18. **Adopt: one row per seat** with tribe, colour, human or computer, team, start point, in a
    table the author can read at a glance. The per-seat AI table sits behind "Advanced" as the spec
    says.
19. **Adopt: a start point is a draggable marker in the map view**, and selecting a seat row
    centres the view on it.

### Rules list and recipes

20. **Adopt: one sentence per rule, slots filled from typed lists.** Like Scratch shapes, a slot only
    accepts values of its type, so a rule cannot be malformed; an unfilled slot is highlighted and
    counts as a problem.
21. **Adopt: say "once" or "every time" inside the sentence.** "When 10 minutes have passed (once)"
    versus "Every time player 2 loses a building". This addresses both the event/state confusion and
    the Age of Empires II looping pitfall. Default in question 1.
22. **Adopt: rules run in list order, and the list shows it.** Age of Empires II's creation-order
    mode is a documented trap.
23. **Adopt: per-rule enable switch, duplicate, note, rename, drag to reorder, multi-select,
    copy and paste between maps and sub-maps.** All are cheap and each is a named complaint.
24. **Adopt: undo covers rule edits and deletions.** Age of Empires II cannot undo a deleted trigger.
25. **Adopt: search across rule text**, matching player names, point names, goods and the note.
    Filters by player, sub-map and enabled state.
26. **Adopt: one level of folders, collapsible, with a count.** Home Assistant users asked for
    exactly collapsible groups and counts after categories shipped. Tags are not needed for v1.
27. **Adopt: "used by" on every named point, player and text.** Hover or select a marker on the map
    to list the rules that refer to it; select a rule to highlight its points. No mainstream RTS
    editor offers this and authors work around its absence.
28. **Adopt: goals and results named by intent, common ones first, with a description pane** in
    the picker (Home Assistant's purpose-specific triggers). "Player has at least N of a good" beats a raw condition name.
29. **Adopt: recipes produce ordinary rules** in a folder named after the recipe, so the author can
    read and change what was made. A recipe is not a hidden black box.
30. **Adopt: player-visible goals preview the text the player will read** next to the rule, so the
    author sees what "display as objective" means without trial runs.
31. **Adopt: unknown lines appear in place as grey raw-text rows with a warning**, keeping order,
    as the spec requires.
32. **Avoid: a free-form node graph** for v1. The spec chose sentences; graphs add layout work and
    the trigger-action research shows lists are enough for most wanted behaviour.

### Texts and translations

33. **Adopt: a two-column table, required language beside the selected one**, with a "missing only"
    filter and a count in each language tab.
34. **Adopt: a text referenced by a rule links back to it** ("used by" again), and a rule's text
    slot can create a new text in place.
35. **Consider: missing translations as low-severity Check entries** that never block export.

### Check and validation

36. **Adopt: the warning count in the status bar opens the list**; the list shows severity, stage
    and a one-line fix hint, and choosing an entry switches stage, moves the view and selects the
    thing (VS Code, Unreal).
37. **Adopt: next and previous problem on F8 and Shift+F8**, with the current entry highlighted
    and order kept stable while the author edits.
38. **Adopt: markers on the map for located problems** (an unreachable start, a rule point in
    water), shown in every stage.
39. **Adopt: two severities only: "blocks export" and "warning".** The spec's line between what the
    game refuses and what is merely unfair maps onto them.
40. **Adopt: problems update live as the author edits**, not only on demand.
41. **Consider: "accept this warning" per entry** for deliberate unfairness. See question 4.

### First-run experience

42. **Adopt: empty states that teach.** A blank Rules tab says what a rule is and offers the
    recipes; a blank Players tab offers "add the first player". Each hint is one or two lines.
43. **Adopt: contextual tips on first use of a tool**, dismissible, recallable from a help button.
44. **Avoid: a multi-step launch tour.** NN/g finds them skipped and forgotten.
45. **Consider: "open a game map as a copy" on the first screen** next to "new map", so a beginner
    can learn from a finished map the way Dreams players remix. This uses "save under a new
    identity", which the spec already requires, and adds no templates.
46. **Consider: short optional lessons** reachable from help (Mario Maker's lesson mode), one per
    stage, after v1.

### Keyboard and command search

47. **Adopt: creative-tool conventions where they do not fight the game.** Ctrl+Z / Ctrl+Shift+Z
    and Ctrl+Y, Ctrl+C/V/X, Delete, `[` `]` for size, Escape cancels, Space-drag or middle-drag
    pans, wheel zooms, the game's camera keys otherwise.
48. **Adopt: every tooltip shows its shortcut**, and a `?` sheet lists them per stage.
49. **Consider: a command search on Ctrl+K** that finds tools, objects, goals and rules by name.
    It doubles as the "every goal, searchable" requirement for experts. Everything must be in it,
    since Figma users complain about gaps.
50. **Consider: a history list of named steps** reachable from the status bar's undo, with the last
    undone step named in a short notice (Procreate, Photoshop).

## Questions for the owner

1. **Default repetition of a new rule.** Options: (a) runs once, "every time" is a switch; (b) runs
   every time, "once" is a switch; (c) the author must choose when creating it. Recommended: (a).
   Most mission rules are one-off events, and the sentence still shows the choice.
2. **Organising large rule lists.** Options: (a) one folder level; (b) nested folders; (c) folders
   and tags. Recommended: (a) plus search and filters; revisit if real maps outgrow it.
3. **First screen.** Options: (a) blank map only; (b) blank map plus "open a game map as a copy";
   (c) a guided tour. Recommended: (b).
4. **Warnings the author accepts on purpose.** Options: (a) always shown; (b) an "accepted" mark
   stored in the map so it survives export; (c) the mark kept only in the local library. Recommended:
   (b), shown dimmed and counted separately, so an unfair map does not look broken to the next author.
5. **Command search (Ctrl+K) in the first version.** Options: (a) yes; (b) later. Recommended: (a)
   if it reuses the goal and object search the spec already requires; otherwise (b).
6. **Undo scope.** Options: (a) one history per map across all stages and sub-maps; (b) one per
   sub-map; (c) one per stage. Recommended: (a), as in creative tools, with the step name saying
   which stage and sub-map it touched.
7. **Clicking another stage's thing on the map.** Options: (a) ignore it; (b) show a card with a
   "switch stage" button; (c) switch stage at once. Recommended: (b).
8. **How advanced options are revealed.** Options: (a) per-tool "Advanced" expander; (b) one global
   expert switch; (c) both. Recommended: (a). A global switch splits help and screenshots in two.
9. **Points that rules use.** Options: (a) named markers listed in their own panel section, created
   from the map or from a rule slot; (b) coordinates picked inline per rule with no shared list.
   Recommended: (a), with automatic names the author can change, so "used by" and reuse work.
10. **Map-view hints for beginners.** Options: (a) mouse and key hints in the status bar always;
    (b) only until dismissed; (c) none. Recommended: (a), as one compact line, since it costs no
    space the status bar does not already have.
