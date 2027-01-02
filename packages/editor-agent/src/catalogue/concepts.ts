import { MISSION_QUESTION_MAX_ANSWERS, MISSION_QUESTION_MIN_ANSWERS, SEAT_MAX } from '@open-northland/data';
import type { CatalogueEntry } from './entry.js';
import { toolConcepts } from './tool-concepts.js';

/** The most soldiers of one seat its plan's tasks share: the game lists no more. */
const PLAN_SOLDIER_LIST = 200;
/** How often the game checks a seat's plan: one turn per 60 ticks of 12 a second, each seat on its own
 *  tick of that round; the area conditions on every tenth turn. */
export const PLAN_CHECK_SECONDS = 5;
const SELDOM_CHECKS = 10;
/** How far a wild animal of an attacking species looks for a victim round its stay point, and how far
 *  from it it hunts before it lets go, in nodes. */
const ANIMAL_AGGRO_NODES = 20;
const ANIMAL_LEASH_NODES = 40;

export interface Concept {
  readonly name: string;
  readonly sentence: string;
  readonly facts: readonly string[];
  readonly terms: readonly string[];
}

/** How rules and plans run, in short English facts; `checkSeconds` is the game time between passes. */
function concepts(checkSeconds: number): readonly Concept[] {
  return [
    {
      name: 'passes',
      sentence: `The game checks the rules every ${checkSeconds} seconds of game time, in run order: folders in order, the rules of each in order.`,
      facts: [
        "A firing rule's actions run before the next rule is checked.",
        'A rule switched on by an earlier rule is checked in the same pass; by a later rule, in the next pass.',
        "showPage ends the pass once the rest of its rule's actions ran.",
      ],
      terms: ['check', 'clock', 'order', 'interval', 'tick'],
    },
    {
      name: 'require',
      sentence:
        'require says how many conditions must hold: "all", "any", "half" (at least half, rounded up) or "none".',
      facts: [
        'Without conditions, "all", "half" and "none" hold and "any" does not.',
        'Every condition is judged on each check, in order. A condition of kind never holds on no check: a rule that requires all of its conditions, never among them, never fires.',
        'A divider is a rule labelled by a run of hyphens ("--- Act 2 ---"), off at the start, not visible, without objective, action or repeat, with no condition but never, and named by no line: the editor draws it as a line between rules and no check calls it never switched on.',
      ],
      terms: ['all', 'any', 'half', 'none', 'never', 'conditions', 'and', 'or', 'divider', 'separator'],
    },
    {
      name: 'active',
      sentence:
        'A rule with "active": true is on at the start; any other rule waits until a switchOnRule action switches it on.',
      facts: [
        'A rule that fires is switched off, runs its actions in order, and with repeat switches itself on again.',
        'switchOffRule stops a rule; ruleActive, ruleLastHeld and ruleHolds read another rule.',
        "runRuleActions runs another rule's actions at once, in its own place, without judging that rule's conditions or switching it on or off; that rule's last action does not run where it switches that rule itself on, as its repeat does, and a run that leads back to a rule already running does nothing.",
      ],
      terms: ['start', 'on', 'off', 'switch', 'activate', 'run', 'runRuleActions'],
    },
    {
      name: 'counters',
      sentence:
        'A counter ("ct<n>", in the script\'s counters with its start value; apply_edits creates one as type counter) holds a whole number for the match: setCounter sets it, addToCounter adds an amount of either sign or with "operation" takes it away, multiplies or divides by it, counterIs compares it, showInfoCounter prints it on an info line, and a rule\'s objectiveCounter prints it at the first %d of its objective text.',
      facts: [
        'A shared counter ("sc<n>") is how a main map and its sub-maps tell each other things: entering a sub-map copies its value in, ending the sub-map copies it back.',
        'A result past the 32-bit range stops at its end; dividing rounds down, and dividing by 0 leaves the counter as it was.',
        'Any condition may carry "not": true, which turns a known answer round and leaves an unknown one unknown; a negated timePassed paces no repeat.',
        'casualtyCount with "since": "activation" counts only the casualties since its rule was last switched on.',
        'A number read from the map of kind peopleLost, soldiersLost or peopleKilled is the seat\'s casualty tally since the match started; for an exact reward for every 5 kills, one repeating rule sets a counter to peopleKilled and adds a counter of the kills already paid with "operation": "subtract", and another repeating rule, while that counter is at least 5, pays and adds 5 to the kills paid, where a repeating casualtyCount since activation drops the kills past its count.',
        'chance holds with chancePct in 100 at each judging, a ruleHolds probe included; switchOnRandomRules switches on count distinct listed rules drawn at random, every one when count is at least the list.',
      ],
      terms: [
        'number',
        'counter',
        'variable',
        'score',
        'not',
        'negate',
        'chance',
        'random',
        'since',
        'activation',
      ],
    },
    {
      name: 'moving places',
      sentence:
        'A point or an area with "follows": "<group id>" stands where that group stands each time a line reads it, so an action can happen round a walking hero; movePlace puts a point or an area where a group stands now and leaves it there, so a later rule can act where something happened.',
      facts: [
        'A group stands where its member longest on the map stands, a carried one where its carrier is.',
        'While the group has no member on the map, a condition on its place does not hold (under not it does) and an action on it does nothing.',
        "What an action made stays where it ran. A computer seat's plan takes only places that stay, and movePlace only places that follow no group.",
      ],
      terms: ['follow', 'moving', 'position', 'coordinates', 'where', 'hero', 'remember', 'place', 'x', 'y'],
    },
    {
      name: 'hitpoints',
      sentence:
        'Lines of hit points take unit "points" or "percent", a share of each target\'s full hit points: damagePeopleInArea and damagePeople wound as a blow does, healPeopleInAreaBy and healPeople heal up to full (beyondFull: up to full and half again, as a temple blesses), damageBuildingsInArea takes from buildings (unit absent is points), repairBuildings fills up to full, setBuildingHitpoints and setVehicleHitpoints set a value; groupHealthAtMost holds while some living member of its group has at most healthPct percent of its full hit points, or with "comparison": "below" less than that, so below 100 is any damage.',
      facts: [
        "A person brought to zero by damagePeopleInArea or damagePeople dies and counts among his seat's losses; invulnerable people, children and people aboard a vehicle are spared. A building brought to zero is razed.",
        "killPeople kills every living member of its group in its area, or on the whole map, and spares nobody: no draught saves him, and invulnerable people, children and people aboard a vehicle die too. Each dies as one fallen in a fight, counted among his seat's losses, with bones and gear where he fell (one aboard leaves neither); removeGroup takes people away without a death.",
        `setPeopleBehaviorInArea sets or clears traits on the people of a seat in an area without regrouping them; with seconds above 0 each trait it changed goes back once the time runs out (rounded up to the ${checkSeconds}-second pass), 0 holds for good. Like healPeopleInAreaBy it does not reach people aboard a vehicle.`,
        'Percent damage and repair round up, so four lines of 25 take a whole pool; a set rounds down and never goes below 1, so it never destroys.',
        'An empty or dead group does not hold groupHealthAtMost (groupGone says that); a foundation still rising is no member of it.',
        "A rule's objectiveCountdown {seconds} prints the time left since the rule was switched on, as mm:ss, at the first %t of its objective; showInfoCountdown does the same on an info line from when it ran.",
        "A rule's objectiveSeat lists its objective in that seat's mission objectives alone, and a showPage line's seat shows its page to that seat alone; a rule without seats runs alike for every seat.",
        'showNotice shows a title and an optional second line in the middle of the screen once; spawnFish adds fish to the water nodes of an area as fishable swarms, removeFishInArea empties them.',
      ],
      terms: ['hitpoints', 'health', 'damage', 'repair', 'percent', 'countdown', 'notice', 'fish'],
    },
    {
      name: 'highlights',
      sentence:
        "A tutorial points at the interface: highlightControl pulses a control (a beam button, a construction tool, the orders medallion of the settler or group panel or an order of the ring), highlightBuilding the construction window's entry of a building type and highlightPeople the humans of a group with arrows that follow them, each with an optional bubble text, until clearHighlights takes the seat's highlights away.",
      facts: [
        'highlightPeople takes the group as it stands when the line runs, at most twelve of it; one born or tagged later is not pointed at.',
        "A highlight shows only while its control is on screen: one inside a selected unit's panel or the orders ring appears when the player opens it, so a tutorial highlights every step of a path at once.",
        "No condition reads a click on the game's interface; a step ends on what the click changes in the world, such as buildingCount or workerCount. A map's own buttons are read by buttonPressed.",
        'Set again for the same seat and control, a highlight takes the new text; clearHighlights of a seat leaves the highlights set for every seat.',
      ],
      terms: ['highlight', 'tutorial', 'button', 'control', 'pulse', 'hint', 'arrows'],
    },
    {
      name: 'buttons',
      sentence:
        'A button ("bt<n>", in the script\'s buttons with its caption text and icon; apply_edits creates one as type button) is a command of the map a seat presses: showButton gives it to a seat and hideButton takes it away, lockButton refuses that seat\'s press with an optional reason its hover gives and unlockButton takes the press again, and buttonPressed holds as that seat presses it.',
      facts: [
        "Each seat holds a button on its own, in two things each changed alone: whether it holds it shown, hidden at the start unless the button says shownAtStart (which shows it to every seat with no rule), and whether it is locked. Locking shows nothing: a locked button the seat does not hold stays hidden, so a rule that offers a button not yet usable shows it and locks it. A button with a cost takes those goods from the pressing seat's houses; a seat whose houses do not hold all of it sees the button greyed with its price and presses nothing. Anything else a button asks for is for the rule's other conditions to judge.",
        'A press judges at once, without waiting for the next pass, only the rules that are on and wait for a buttonPressed of that button and seat. buttonPressed holds in that judging alone: a press nothing waits for is lost, and a rule that asks for more fires only when the rest holds at the press.',
        "Where a rule fired for a press, once takes the button away from the seat that pressed until a rule shows it again (unless one of those rules showed it), cooldownSeconds makes that seat wait before its next press, and the cost leaves the seat's houses after those rules ran; a press no rule answered spends none of the three. pinned also puts it on the main screen's shortcut row.",
        'A rule that waits for a press and repeats fires once per press and takes no pause.',
        'buttonPressed names one seat, so one rule per seat tells who pressed. A computer seat presses nothing.',
      ],
      terms: [
        'button',
        'press',
        'click',
        'shortcut',
        'command',
        'cooldown',
        'once',
        'pinned',
        'icon',
        'lock',
        'unlock',
        'cost',
        'price',
      ],
    },
    {
      name: 'questions',
      sentence: `A question ("q<n>", in the script's questions with its title text, an optional picture and ${MISSION_QUESTION_MIN_ANSWERS} to ${MISSION_QUESTION_MAX_ANSWERS} answers; apply_edits creates one as type question) is something the map asks a seat, which the player sees as a choice of options: askQuestion opens it before that seat, closeQuestion takes it back unanswered, and questionAnswered holds as that seat picks one answer of it.`,
      facts: [
        'An asked question stays open for the seat until it picks an answer, and a seat may have several open; asking a seat a question it has open changes nothing. An answer closes it; closeQuestion closes it unanswered, and an answer sent for it after that is lost.',
        'Its picture, a picture file of the map, shows beside its words, such as the portrait of the one who speaks.',
        'An answer judges at once, as a press of a button does, only the rules that are on and wait for a questionAnswered of that question, answer and seat. questionAnswered holds in that judging alone: an answer nothing waits for is lost.',
        'questionAnswered names one seat and one answer, counted from 1 in the order of the answers, so one rule per seat and answer tells who picked what.',
        "A computer seat picks the question's computerAnswer at the next judging of the rules; a question without one stays open for it.",
        'A rule that waits for an answer and repeats fires once per answer and takes no pause.',
      ],
      terms: [
        'choice',
        'option',
        'pick',
        'dialogue',
        'question',
        'decision',
        'answer',
        'ask',
        'close',
        'portrait',
      ],
    },
    {
      name: 'darkness',
      sentence:
        "setDarkness darkens the whole world toward a night for every seat, darknessPct of the way from the map's own light to a full night, until another setDarkness changes it; 0 lifts it.",
      facts: [
        "It changes no tint: tintArea's colours stay on the ground under it, and a map already as dark keeps its own darkness.",
        'Over a map in daylight the lamps of houses and fires come up from about 35; 100 is as dark as a full night. Each change fades over three seconds of game time, and a save keeps the level.',
      ],
      terms: ['darkness', 'dark', 'night', 'dusk', 'evening', 'light', 'setDarkness'],
    },
    {
      name: 'camera',
      sentence: `moveCamera glides every seat's view to a point and lets the player move it again at once; fixCamera glides a seat's view, or every seat's, there and holds it, zoom included, so the player cannot move it until its seconds run out (rounded up to the ${checkSeconds}-second pass), or with 0 seconds until unfixCamera frees it.`,
      facts: [
        "A later fixCamera for the same seat moves the hold; fixCamera or unfixCamera for every seat replaces each seat's own hold.",
        'While a view is held, moveCamera and selectPerson do not move it.',
      ],
      terms: ['camera', 'view', 'fix', 'lock', 'hold', 'cutscene', 'moveCamera', 'fixCamera', 'unfixCamera'],
    },
    {
      name: 'reveals',
      sentence:
        'revealArea shows a seat an area for good, as its own eye would, even under fog of war; revealAreaFor shows it for its seconds of game time, after which fog of war leaves it explored ground without the units on it.',
      facts: [
        'Without fog of war whatever a seat has seen stays in sight, so there revealAreaFor reveals for good as revealArea does; with fog off neither does anything.',
        'Allies sharing vision see what either line shows the seat.',
        'seatBuildingRevealed holds once a building of owner, a construction site included, stands on ground the sight of seat has reached; unlike seatMet, a unit of owner wandering into sight does not make it hold. Unlike groupRevealed, terrain known from the start does not count, so it waits until seat actually sees a building. With fog off it holds while owner has any building.',
      ],
      terms: [
        'reveal',
        'explore',
        'fog',
        'scout',
        'glimpse',
        'revealArea',
        'revealAreaFor',
        'seatBuildingRevealed',
        'discover',
        'village',
      ],
    },
    {
      name: 'sight',
      sentence:
        'limitSight shrinks the sight of every eye of a seat, or of every seat, its people, buildings and vehicles alike, to at most its range in hexes, until a limitSight with range "normal" gives each eye its own sight back.',
      facts: [
        "Soldiers and archers on foot still spot and attack enemies as far as before, into ground the seat cannot see; archers on a ship's deck and war machines aim only at what the seat sees, so the limit shortens their reach, its people keep watch only for enemies it sees, and only enemies it sees keep it from building near them. A reveal line still shows its area.",
        'Allies sharing vision still see what their own eyes see, so a limited seat sees through an unlimited ally.',
        'Under fog of war the ground out of the shrunken sight turns grey at the next fog refresh. Without fog of war ground once seen stays in sight, so there the line only slows what the seat explores next; with fog off it does nothing.',
      ],
      terms: ['sight', 'vision', 'blind', 'fog', 'night', 'limitSight'],
    },
    {
      name: 'repeat',
      sentence:
        'Without repeat a rule fires once, and again only when a rule switches it on; with repeat it is on again after each firing.',
      facts: [
        'A repeating rule without a timePassed fires on every check while its conditions hold.',
        'timePassed counts from the last switch-on, so it spaces the firings of a repeating rule, under require "all" only.',
        'The editor reads the first timePassed of a repeating rule as its interval (every n seconds) and a timePassed that is last but not alone as a pause (not more often than every n seconds).',
      ],
      terms: ['once', 'every', 'interval', 'pause', 'loop', 'again'],
    },
    {
      name: 'timePassed',
      sentence:
        'timePassed of n seconds holds once n seconds of game time passed since the rule was last switched on, for a rule on at the start since the start.',
      facts: [
        `The rule fires on the next check after that, up to ${checkSeconds} seconds later.`,
        'Switching on a rule that is already on restarts no time.',
        'So it is game time only in a rule active from the start. N seconds after the map starts: a rule with "active": true and timePassed N that nothing switches on again.',
      ],
      terms: ['time', 'timer', 'wait', 'delay', 'seconds', 'minutes'],
    },
    {
      name: 'chaining',
      sentence:
        'To run rules one after another, leave the later rule off at the start and end the earlier rule with switchOnRule naming it.',
      facts: [
        "The later rule's timePassed then counts from that switch-on.",
        "setRuleVisible shows the next objective in the mission book; its text is the rule's objective.",
        'To share actions among rules, put them in one rule that is off at the start, and add runRuleActions naming it to each rule that needs them.',
      ],
      terms: [
        'next',
        'sequence',
        'follow',
        'objective',
        'mission',
        'switchOnRule',
        'reuse',
        'runRuleActions',
      ],
    },
    {
      name: 'ending',
      sentence:
        'loseMatch decides its seat for good and a seat that dies out loses; winMatch is final on a multiplayer map, while on a scenario a later loss outranks it.',
      facts: [
        'On a map listed for multiplayer, while no played rule holds a winMatch or loseMatch and the victory table counts no goods or inhabitants, the seats left standing win once every rival is out, if they are all friends both ways.',
        'One winMatch or loseMatch in any rule that is not skipped turns that default off: the map then ends only by its rules, its victory table and seats dying out.',
      ],
      terms: ['win', 'lose', 'victory', 'defeat', 'end', 'last', 'standing', 'winMatch', 'loseMatch'],
    },
    {
      name: 'groups',
      sentence:
        'A group id names its kind and number: gp people, gv vehicles, gb buildings, ga animals; each kind numbers apart, so gp3 and gv3 are two groups.',
      facts: [
        '"untaggedPeople", "untaggedVehicles", "untaggedBuildings" and "untaggedAnimals" in a group field stand for every unit of that kind never given a group, of every seat; "none" in a field that gives a group gives none and takes the units out of any; "keep" in a count leaves what it counts in the groups it has.',
        'A field of several kinds, group(people|vehicles) in a signature, takes a group or untagged form of any kind it lists; that kind picks what the line does.',
        'An action on a group without living members does nothing.',
        'groupGone holds while nothing of the group is left, also before anything joined it.',
        'Placing for, or handing to, a seat nobody plays does nothing.',
        "A people group's palettes dress each person placed in it or spawned into it later. dressPeople dresses its living members as the line runs, [] giving each his own look back; people who join the group later wear the group's palettes, not the line's.",
      ],
      terms: [
        'group',
        'untagged',
        'none',
        'keep',
        'tag',
        'gp',
        'gv',
        'gb',
        'ga',
        'palettes',
        'clothing',
        'look',
      ],
    },
    {
      name: 'seats',
      sentence: `Seats are 0..${SEAT_MAX}. A seat field takes a seat; "wild" in a wildSeat field is the owner of wild animals, "every" in an everySeat field every existing player.`,
      facts: [
        '"others" is taken only by the seat field of the plan conditions someoneInArea and buildingInArea: any seat but the plan\'s own.',
        'A seat out of the match (closed, or left empty in the lobby) has none of its start units or buildings placed. Its rules still run, but a line that places a unit for it or hands it something does nothing; other lines naming it (setStance, equipPeople) still run. An idle seat of a multiplayer map nobody took keeps its start units and receives nothing either.',
        'So groupGone of its groups holds at once (a goal "destroy the buildings of gb2" is won at the start), and seatDefeated never holds for it. Guard such a goal with a rule that checks the seat\'s units first.',
        `A seat is defeated (out) when the game finds it without a living grown man or hero: a soldier and the heroine count, women, children and buildings do not, so destroying a headquarters defeats nobody. The check starts after the first minute and repeats about every ten seconds; a seat that gives up is out too. A seat that never dies (neverDies) is never out, and the eliminate ending does not wait for it.`,
        'In single player a room seat nobody takes is played by the computer, a human seat stands idle. read_players prints what each control means.',
      ],
      terms: [
        'seat',
        'player',
        'wild',
        'every',
        'others',
        'room',
        'lobby',
        'closed',
        'empty',
        'control',
        'defeated',
        'out',
        'seatDefeated',
      ],
    },
    {
      name: 'each seat',
      sentence:
        'A rule with "seats": [0, 1, 2] runs once for each seat it lists, each run a rule of its own with its own switch, timePassed and firing; in it a seat field, the seat of a number read from the map and objectiveSeat take "thisSeat", the seat of the run.',
      facts: [
        'A counter, group, tribute, point or area with "perSeat": true is one for every seat: a rule with seats names it by its one id and reads and writes its run\'s own, so "3 kills give 1 gold to that seat\'s storage" is one rule, not one per seat. A perSeat counter gives no option, and a perSeat tribute takes a slot of the game\'s for each seat.',
        'Only what gives a seat names a perSeat thing: a rule with seats, a placed unit of a seat, a perSeat place following a perSeat group, a computer seat\'s plan; a rule that runs once, a place for all and a page are refused (references.perSeatOutside), and "thisSeat" in a rule that runs once too (references.thisSeatOutside).',
        "A line naming a rule with seats means the run of its own seat where that rule runs for it. Elsewhere switchOnRule and switchOffRule switch every run, while a condition on it, and a plan's switchOnRule of a seat it does not run for, are refused (references.seatRuleAmbiguous).",
      ],
      terms: ['each', 'every', 'per', 'player', 'seats', 'perSeat', 'thisSeat', 'own', 'copy', 'duplicate'],
    },
    {
      name: 'scopes',
      sentence:
        'The main map and each sub-map are scopes: each has its own terrain, rules, places, groups, signals, tributes, counters, buttons, questions, texts and briefing, and an id names something only within its scope.',
      facts: [
        'A sub-map is a single-player mission played inside the map. travelToMap starts it; returnToMainMap in its rules leaves it.',
        'Both act once the pass of rules is over; a return beats a start in the same pass, and of several starts the last wins.',
        'The main map waits as it was left and goes on from there on the return.',
        "A sub-map's rules start when it starts: its active rules are on from then.",
        "A sub-map's travelToMap may not start itself or a sub-map that leads back to it.",
        'A rule names ids of its own scope only: to act inside a sub-map, write in the rules it runs on entry, which get_map_overview names with the rules entering and leaving it.',
      ],
      terms: [
        'sub-map',
        'submap',
        'mission',
        'travel',
        'return',
        'main',
        'scope',
        'travelToMap',
        'returnToMainMap',
      ],
    },
    {
      name: 'stock',
      sentence:
        "goodsAmount counts the goods a seat's buildings hold as their own: everything in a storage, home or tower, and of a workplace only what it makes, not the inputs delivered to it; built or not.",
      facts: [
        'Goods on the ground or carried by people count for none of the building conditions.',
        "goodsAmountInGroup of a buildings group counts every slot of the group's buildings.",
        "goodsAmountInBuildingsInArea counts the own goods of the seat's finished buildings in range; goodsAmountInArea adds the piles on the ground in range, whoever's.",
        'goodsAmountInGroup of a vehicles group and goodsAmountInVehiclesInArea count the goods aboard the vehicles.',
      ],
      terms: ['goods', 'stock', 'storage', 'store', 'warehouse', 'have', 'own', 'count', 'goodsAmount'],
    },
    {
      name: 'objectives',
      sentence:
        'A rule with "visible": true and an objective text is listed in the player\'s objectives, in script order: marked open while the rule is on, done from its first firing on, and dimmed without a mark before either.',
      facts: [
        "The listed words are the objective text; the rule's conditions decide when it is done.",
        'setRuleVisible shows or hides a rule there while the map runs.',
        'A rule that is not visible, or has no objective, is never listed.',
        'Without objectiveSeat every human player sees the objective with the same mark; in a rule with seats, objectiveSeat "thisSeat" shows each player the objective of his own run.',
      ],
      terms: ['objective', 'quest', 'goal', 'mission', 'book', 'visible', 'task', 'setRuleVisible'],
    },
    {
      name: 'headquarters',
      sentence:
        'No line names a seat\'s building directly: to act at a seat\'s headquarters, create a point on a node find_spots gives near {"seat": n} and name it.',
      facts: [
        'find_spots near {"seat": n} searches from the seat\'s headquarters, else its first unit, and says which; get_map_overview prints each start.',
        'Place fields take only a point, area, square or route id, each of the kind its field names.',
        'A seat without a headquarters ("first unit" in get_map_overview) starts at that unit. A place stays on the node it was written at: nothing in the format follows a building, so a point at the start stays there if the player builds elsewhere.',
        'To make a seat lose when its headquarters falls: the recipe op defeatOnDeath with {"headquarters": n, "loser": n}. Without it the seat is out only once its people die out.',
        'apply_edits writes a headquarters as a unit of kind building, {"building": "headquarters"} at {"near": {"seat": n}} for the nearest spot that fits; a seat\'s last one goes, by delete or a seat patch, only with another created in the batch or "uses": "leave_empty".',
      ],
      terms: [
        'headquarters',
        'hq',
        'base',
        'home',
        'castle',
        'start',
        'village',
        'point',
        'find_spots',
        'lose',
        'destroyed',
        'falls',
      ],
    },
    {
      name: 'fighting',
      sentence:
        'Units attack only units and buildings of a seat their own seat holds "enemy" toward, and not while a lobby peace binds the two.',
      facts: [
        "Soldiers sendGroup sends march as on an attack order unless the line is peaceful, which only walks them, and a plan's attack task marches its soldiers to a node; toward a neutral or friendly seat they fight nobody.",
        "To march a group through several waypoints, draw a route (apply_edits type route) and send the group along it with one sendGroup line naming the route in destination, instead of a rule per leg with a point each: each member goes through its nodes in order, fighters and siege vehicles fighting what they meet on the way unless the line is peaceful, and atEnd says whether they stay, loop or go it back and forth. A plan's patrol task walks its band round a route.",
        'Write setStance {"from": their seat, "to": the target seat, "stance": "enemy"} first; a plan has a setStance task too. Stances are one way: each seat fights by its own stance.',
        'The stances at the start are apply_edits type stance, id "from->to", with mutual for both ways. The format has no teams: allies are friend both ways, enemies enemy.',
        "Seat 0's soldiers start no fight against seat 1 while 0 -> 1 is not enemy; the first blow seat 1 strikes makes 0 -> 1 enemy for good, and from then on 0 fights back. A computer seat neutral toward a seat that holds it enemy turns enemy on its own turn.",
        'A lobby peace stops fighting between the seats it binds until it ends and leaves the stances as written; it never binds a mapAi seat.',
        'peaceHolds has no fields and holds while that peace lasts, for the whole match alike; without a peace time it never holds, so a rule that waits for the fighting to be open takes it with "not": true.',
        "Relation flags (read_players prints them, the player sets them in the editor's Players stage): locked keeps both players of the pair from changing their stance in the diplomacy window; hidden does that and leaves each out of the other's diplomacy window; detailsHidden refuses a declaration by the reason that details are hidden.",
        'No flag stops a rule: setStance changes a locked pair, and setStanceLocked locks or unlocks a pair during the match.',
      ],
      terms: [
        'fight',
        'attack',
        'war',
        'enemy',
        'stance',
        'neutral',
        'hostile',
        'peace',
        'peaceHolds',
        'sendGroup',
        'peaceful',
        'route',
        'waypoint',
        'march',
        'patrol',
        'setStance',
        'locked',
        'hidden',
        'relation',
        'diplomacy',
      ],
    },
    {
      name: 'spawns',
      sentence:
        'spawnPeople gives a soldier its class weapon and no armour, a hero his own weapon, armour and shoes, any other person nothing.',
      facts: [
        "equipPeople gives a good to every living member of a group: write it after the spawn, naming the spawn's group.",
        "The attackWaves recipe's arming gives a troop its own group and writes an equipPeople line per good after its spawn; equipping a group arms the survivors of earlier waves again.",
        'equipPeople with sharePct gives the good to each member who could take it with that chance, drawn anew each time the line runs, so a repeating rule reaches a growing share of the group and its newcomers; without it every member gets it and nothing is drawn.',
        'peopleCarryEquipment holds while some living member of its people group carries the good in his equipment, a carried good in any misc place; with "members": "every" each living member must, and a group with no living member holds neither way.',
        "replacePeopleWeapon trades every living member's weapon for a fresh newWeapon, his class following it and his stance kept; a man posted to a tower keeps his weapon, since each tower post takes one bow class.",
        'setSeatLootless makes the fallen people of a seat drop nothing of what they wore and carried, until a line sets it back to false.',
      ],
      terms: [
        'spawn',
        'arm',
        'armour',
        'armor',
        'weapon',
        'equip',
        'equipPeople',
        'soldier',
        'hero',
        'share',
        'rearm',
        'replacePeopleWeapon',
        'peopleCarryEquipment',
        'carry',
        'loot',
        'setSeatLootless',
      ],
    },
    {
      name: 'animals',
      sentence:
        'A placed animal or a spawnAnimal line puts one animal on its node; its species decides its hit points, its range and whether it attacks.',
      facts: [
        'A herd roams by itself: its leader grazes in legs round a stay point that starts on its node, within the distances its species sets, and moves its range away from buildings unless the species ignores houses.',
        `The species wolves, lions, lionesses, ibexes and "evil_hares" attack unprovoked; bears and elephants fight back for a while after a blow; the others never fight. Only a grown herd leader looks for a victim, within ${ANIMAL_AGGRO_NODES} nodes of its stay point, and lets go past ${ANIMAL_LEASH_NODES}; the herd takes its leader's target.`,
        "It strikes the nearest of the first kind it finds: soldiers and heroes, then angry animals, then other people, then a seat's animals while angry. It never attacks buildings or vehicles, nor a person with the trait hiddenFromAnimals or invulnerable. A young animal of an attacking species attacks nobody.",
        'Fields: seat "wild" for a wild animal (a seat owns a tame one, which does not keep the wild range); age "young" gives the young hit points; into names its animals group for rules; behavior: fixedPlace keeps its range where it is, staysClose narrows it, neverBreeds, takesNoDamage (hunters leave it).',
        'No field sets a count, a territory or hit points: write one line per animal, at the node its territory starts from.',
        "sendAnimals walks the wild animals of a group into an area and keeps them there from then on: each grazes no farther from the area's centre than its range (at least 3), and the range no longer drifts from buildings. A fight or a flight may carry one out, and it comes back after; animals bred in the herd stay bound too, the bound animals leave any herd they shared with unbound ones, a later line moves them all again, and a tame animal is not reached. Give a big herd an area with room for it: a crowded one may stand up to 2 points past the edge.",
        'setAnimalsHoldPlace makes the wild animals of a group stand each on its own point (where it was placed, or the centre sendAnimals sent it to) in no herd, leaving it only to fight or flee and walking straight back; false lets them roam again. A placed animal holds its place with its own holdsPlace field.',
      ],
      terms: [
        'animal',
        'wolf',
        'wolves',
        'lion',
        'bear',
        'predator',
        'wild',
        'herd',
        'spawnAnimal',
        'sendAnimals',
        'setAnimalsHoldPlace',
        'territory',
        'pasture',
      ],
    },
    {
      name: 'buildings',
      sentence:
        "Each level of a building chain is its own houseType; an upgraded building turns into the next level's type, so buildingCount of the base type no longer counts it.",
      facts: [
        'buildingCount and buildingCountInArea take a houseType and count finished buildings of exactly that type: to count every level, write one condition per level under require "any", or count the highest level asked for.',
        'A building stands as a look of a building set: houseType, set, variant where the set has several looks of the type, and stage from 0 (search_catalogue in "house"); a unit and spawnBuilding name all four, houseType is what a building is.',
        'seatDefenceless holds while the seat owns no building that can be put in defence mode (headquarters, barracks and towers in the standard content); a foundation still rising does not count, a building being upgraded does. With a soldierCount of 1 marked "not": true beside it, a rule sees a seat lose its army and its defences without waiting for its last civilian.',
        "seatNearBuildings holds while a person or vehicle of seat stands within range hexes of a building of owner, a construction site included, measured to the building's own node as groupNear measures; it tells a seat has reached another's village.",
      ],
      terms: [
        'upgrade',
        'level',
        'tier',
        'buildingCount',
        'houseType',
        'house',
        'look',
        'set',
        'stage',
        'chain',
        'seatDefenceless',
        'defence',
        'tower',
        'seatNearBuildings',
        'near',
      ],
    },
    {
      name: 'texts',
      sentence:
        'The check texts.missingTranslations counts, per language any text of the map is written in, the texts written in the main language that miss it and that the player can see.',
      facts: [
        'A text the player sees: one a line, an objective, a group name or a page shows. A text nothing names, or named only by a skipped rule or a seat\'s short name, is not counted; find_things still prints "missing" on its row.',
        'The player sees a missing language in the main language instead.',
      ],
      terms: ['translation', 'language', 'missing', 'missingTranslations', 'text'],
    },
    {
      name: 'plan',
      sentence:
        "A computer seat's plan runs beside the game's computer player: conditions, each named by its id c<n> (a signal condition by its signal sg<n>), and tasks that wait for one of them.",
      facts: [
        'A task names its condition by that id or signal, or "always" or "never". defend, attack, attackSeat, patrol, landing, build and manTowers run while it holds; spawnPeople, setStance and disband run once it holds; setParts and switchOnRule act each time it turns true.',
        `The game checks a seat's plan every ${PLAN_CHECK_SECONDS} s of game time (someoneInArea, buildingInArea, forceInArea and enemyNearBuildings every ${PLAN_CHECK_SECONDS * SELDOM_CHECKS} s). It judges the tasks again only at the first check and at a check where some condition of the plan turned on or off, never at a check where nothing changed.`,
        'At such a check a spawnPeople task whose condition holds spawns its count; once: true lets it do so only the first time ever. setStance and disband run the first time and never again. A held defend or attack keeps its soldiers between checks, and each change gathers the attack bands anew.',
        `Example: a timerCycle on for 10 s, nothing else changing: the check it turns on is the only change in its window, so a spawnPeople task on it spawns its count once per window (2 swordsmen and 2 archers per cycle with two tasks of count 2); each other condition of the plan that turns on or off inside the window adds one more spawn. The window spans about onSeconds / ${PLAN_CHECK_SECONDS} checks.`,
        `The soldiers a plan shares: the seat's fighters and heroes who work in no building and ride nothing, the first ${PLAN_SOLDIER_LIST} of them.`,
        "Each pass the tasks whose condition holds share them by weight. First every attack, attackSeat, patrol and landing task, and every defend task with min above 0 and a max, takes its weight's share of the soldiers still free, rounded, at most its max; a task whose share is below its min gets none this pass, and the others share again. Then the defend tasks with min 0 or no max share what is left.",
        'A share is counted from the soldiers alive at that pass, so no tool can tell it ahead: keep a min the seat can field, or it waits until enough soldiers are free.',
        'A defend task with soldiers.min above 0 and no max takes nobody: give it a max, or min 0.',
        'An inactive task never runs.',
        'switchedOff ["military"]: the computer player\'s own army play stops; soldiers stand at their post and serve only the tasks.',
        'planOnly: the computer player is off and only the tasks run. disabled: neither runs.',
        'A setParts task turns parts of the computer player on or off during the match, over switchedOff: "passive until it meets you" is switchedOff ["military"] and a setParts {parts: ["military"], on: true} on a seatMet condition.',
        "A rule's setSignal raises a signal; a signalRaised condition of the plan holds while it is raised, from the start with raisedAtStart.",
        'Attack tasks whose areas share a centre fold into one band: their weights and soldier bounds add up and it gathers at the average of their rallies. An attack band takes no hero.',
        "An attack band attacks the building of a seat it holds as enemy that covers its area's centre; with none there it attack-moves to the area.",
        "A build task orders its sites through the seat's own placement and builders; they count among the seat's open sites.",
        "A manTowers task mans the seat's towers before any band takes its soldiers: the towers take free archers of the classes their posts take, a band's archers too once they stand, and no band takes a man off a tower. It makes nobody; spawnPeople tasks make the archers.",
        "An attackSeat band strikes its target seat's building nearest its rally, then the next once it falls, then the seat's people; it takes no hero and does nothing while the seat does not stand as an enemy to the target.",
      ],
      terms: [
        'ai',
        'computer',
        'playbook',
        'soldiers',
        'weight',
        'defend',
        'attack',
        'military',
        'task',
        'tower',
        'archers',
      ],
    },
  ];
}

export function conceptEntries(checkSeconds: number): readonly CatalogueEntry[] {
  return [...concepts(checkSeconds), ...toolConcepts()].map(({ name, sentence, facts, terms }) => ({
    section: 'concepts',
    name,
    signature: null,
    sentence,
    example: null,
    notes: facts,
    terms,
    legend: [],
  }));
}
