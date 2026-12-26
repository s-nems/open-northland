import type { ArticleGroup } from '../article.js';

export const WORLD: ArticleGroup = {
  group: 'World',
  items: [
    {
      id: 'goals',
      name: 'Mission Goals and Game End',
      lead: "You lose when you have no adult man left. A hero counts, women, Cyra and children don't.",
      blocks: [
        {
          h: 'How a map ends',
        },
        {
          table: {
            head: ['Map', 'Victory', 'Defeat'],
            rows: [
              [
                'Multiplayer map, solo play included',
                'Map goals, see the table below',
                'No adult man, or a defeat announced by the mission',
              ],
              ['Story mission', 'Announced by the mission', 'Announced by the mission, or no adult man'],
              ['Map with no mission', 'Last one standing', 'No adult man'],
              [
                'Ranked game',
                "The map's goal, or defeating the opponent",
                "No adult man, or the opponent's victory",
              ],
            ],
          },
        },
        {
          h: 'Multiplayer map goals',
        },
        {
          table: {
            head: ['Goal', 'What counts', 'Result'],
            rows: [
              [
                'Goods',
                "Stock in buildings. Ground piles, ship holds and goods in hand don't count",
                'Victory once you have every required amount',
              ],
              [
                '"Inhabitants"',
                "All the player's people, children included",
                'Victory at the required number',
              ],
              [
                '"Soldiers"',
                'Adult men in a soldier profession, no heroes',
                'Victory at the required number',
              ],
              [
                'Mission announcement',
                "The mission announces the player's victory or defeat",
                'Victory or defeat',
              ],
              [
                'Last one standing',
                'At least one player is out and all the others are friendly to each other: [[article:diplomacy|Diplomacy]]',
                'Victory for everyone left',
              ],
            ],
            foot: 'The game shows progress on goods, "Inhabitants" and "Soldiers" as current/required. Last one standing applies only when the map has no goods or people goals and the mission announces no win. A player the mission declares defeated is out.',
          },
        },
        {
          list: [
            'For the first {{match.graceSeconds}} s of play, having no men does not mean defeat.',
            'The result is settled once and for good. A winner stays a winner even if he loses his people later.',
            "One player's victory doesn't end the game for the others, except in a ranked game: [[article:ranked|Ranked Games]].",
            'In a network game you can surrender from the game menu. Your tribe is defeated as if its last man had died, and you watch the rest of the game. A ranked game ends right then.',
          ],
        },
        {
          h: "What's left of a defeated player",
        },
        {
          p: "On a multiplayer map the defeated player's buildings, vehicles and signposts vanish, his people on land turn into wild chickens and his animals go wild. In story missions and on maps with no mission only vehicles vanish, and the computer stops playing.",
        },
        {
          h: 'The summary after the match',
        },
        {
          p: 'When the match ends, the result window shows every player: a chart over the whole game and a table of Points, the peak, people, losses, kills and buildings. Hover the chart to read every player at that minute, and click a row to hide or show its line. Save snapshot downloads a picture of the summary. In a ranked game the same window has the ranked points and places of both players.',
        },
        {
          list: [
            'Military: living soldiers, weighed by their weapons, armour and experience, plus the enemy soldiers they killed and the enemy buildings they razed.',
            'Economy: what the settlement produced over the last {{match.scoreEconomyMinutes}} minutes, each good by the work that goes into it.',
            'Settlement: adults, children, standing buildings (worth more with their posts filled) and discovered technologies.',
          ],
        },
        {
          p: "Points decide nothing: only the map's goals decide who wins. Ranked points are counted separately.",
        },
      ],
      see: ['article:ranked', 'article:diplomacy', 'article:family', 'article:heroes'],
    },
    {
      id: 'vehicles',
      name: 'Vehicles and Ships',
      lead: 'A vehicle with no commander goes nowhere. A Ship carries more people, a Big Ship more goods.',
      blocks: [
        {
          p: "Each vehicle's card gives its hold, passenger places, health and cost: [[vehicle:handcart|Handcart]], [[vehicle:oxcart|Ox Cart]], [[vehicle:ship_small|Ship]], [[vehicle:ship_big|Big Ship]], [[vehicle:catapult|Catapult]]. Which workshop makes what is on the cards of [[building:work_joinery_02|Carpenter's Shop 3]] and [[building:work_joinery_03|4]].",
        },
        {
          table: {
            head: ['Vehicle', 'Who boards'],
            rows: [
              [
                '[[good:handcart|Handcart]], [[good:oxcart|Ox Cart]]',
                '[[job:carrier|Carrier]], [[job:trader|Merchant]]',
              ],
              ['[[good:ship_small|Ship]], [[good:ship_big|Big Ship]]', 'any adult'],
              ['[[good:catapult|Catapult]]', 'soldier, hero'],
            ],
          },
        },
        {
          list: [
            'The passenger count on the card does not include the commander. The first one assigned becomes commander, and when he leaves the next passenger takes over.',
            'The [[job:joiner|Carpenter]] puts a vehicle up on a site next to the workshop, and a ship on water within the workshop\'s reach. With no such water, the build window warns "No ship water in reach".',
            'Whoever boards loses his workplace. Only a Carrier with a workplace and a Merchant pull the cart themselves and keep their work.',
            'The commander and any adult man aboard load the goods, but soldiers, heroes, [[job:scout|Scouts]] and [[job:druid|Druids]] only when they are in command. With nobody to load you get "No carrier".',
          ],
        },
        {
          h: 'Which cart to choose',
        },
        {
          list: [
            'The [[good:handcart|Handcart]] suits short routes, the [[good:oxcart|Ox Cart]] long ones: it carries {{haul.oxcart}} pieces and hardly slows down when loaded.',
            'Give [[job:carrier|Carriers]] Handcarts: on short runs between buildings they move more goods in the same time.',
            'Give [[job:trader|Merchants]] Ox Carts: on long trade routes they carry more. Where the line lies: [[article:trade|Trade]].',
          ],
        },
        {
          h: 'Speed with a load',
        },
        {
          table: {
            head: ['Vehicle', 'Road: empty', 'Road: full'],
            rows: [
              ['[[good:handcart|Handcart]]', '{{pace.cartRoad}}', '{{pace.handcartRoadFull}}'],
              ['[[good:oxcart|Ox Cart]]', '{{pace.cartRoad}}', '{{pace.oxcartRoadFull}}'],
              ['[[good:catapult|Catapult]]', '{{pace.catapultRoad}}', '-'],
            ],
            num: [1, 2],
            foot: 'Hexes per second. Full means {{haul.handcart}} pieces on the Handcart and {{haul.oxcart}} on the Ox Cart. Over land: the table below. Picking a cart for a route: [[article:trade|Trade]].',
          },
        },
        {
          h: 'How much a load slows a cart',
        },
        {
          table: {
            head: [
              'Load',
              'Handcart: speed loss',
              'Handcart: hexes/s on land',
              'Ox Cart: speed loss',
              'Ox Cart: hexes/s on land',
            ],
            rows: [
              [
                '{{vehicle.fill.0}}%',
                '{{vehicle.handcartLoss.0}}%',
                '{{pace.handcartLand.0}}',
                '{{vehicle.oxcartLoss.0}}%',
                '{{pace.oxcartLand.0}}',
              ],
              [
                '{{vehicle.fill.25}}%',
                '{{vehicle.handcartLoss.25}}%',
                '{{pace.handcartLand.25}}',
                '{{vehicle.oxcartLoss.25}}%',
                '{{pace.oxcartLand.25}}',
              ],
              [
                '{{vehicle.fill.50}}%',
                '{{vehicle.handcartLoss.50}}%',
                '{{pace.handcartLand.50}}',
                '{{vehicle.oxcartLoss.50}}%',
                '{{pace.oxcartLand.50}}',
              ],
              [
                '{{vehicle.fill.75}}%',
                '{{vehicle.handcartLoss.75}}%',
                '{{pace.handcartLand.75}}',
                '{{vehicle.oxcartLoss.75}}%',
                '{{pace.oxcartLand.75}}',
              ],
              [
                '{{vehicle.fill.100}}%',
                '{{vehicle.handcartLoss.100}}%',
                '{{pace.handcartLand.100}}',
                '{{vehicle.oxcartLoss.100}}%',
                '{{pace.oxcartLand.100}}',
              ],
            ],
            num: [0, 1, 2, 3, 4],
            foot: "Load is the share of the cart's hold in use. The loss grows evenly with the load: a full Handcart goes {{vehicle.handcartLoss.100}}% slower, a half-full one {{vehicle.handcartLoss.50}}%. A full Ox Cart loses {{vehicle.oxcartLoss.100}}%. For comparison: a settler in shoes walks {{pace.walkerLand}} hexes/s on land (a step every {{step.landBrief}} s).",
          },
        },
        {
          list: [
            "That's how a cart with a commander moves. Shoes change nothing here.",
            'A Carrier or Merchant pulling a cart himself goes at his own pace, faster in shoes. The load slows him by the same percentage: a shod Merchant with a full Handcart takes {{step.traderFullCart}} s per step on land.',
            'A [[good:catapult|Catapult]] moves over land at {{pace.catapultLand}} hexes/s.',
            "A loaded Ship doesn't slow down and sails about {{pace.ship}} hexes/s.",
          ],
        },
        {
          h: 'An Ox for the Ox Cart',
        },
        {
          p: 'A finished Ox Cart waits for its draught animal and takes the nearest adult [[good:cattle|Ox]] from the same landmass. Every Cattle Farm keeps {{draught.kept}} adult Oxen for itself and the same number stays from a herd with no farm, so the Ox Cart only gets an Ox beyond that number.',
        },
        {
          h: 'Ships',
        },
        {
          table: {
            head: ['Ship', 'Vehicle places', 'Vehicles'],
            rows: [
              ['[[good:ship_small|Ship]]', '{{vehicle.shipSlots}}', 'Handcart, Ox Cart, Catapult'],
              ['[[good:ship_big|Big Ship]]', '{{vehicle.bigShipSlots}}', 'Handcart, Ox Cart'],
            ],
            num: [1],
          },
        },
        {
          list: [
            "A vehicle goes aboard if its crew fits on the ship. A ship pinned to a Merchant's route takes no vehicle.",
            '"Moor": pick a shore and the ship stops {{vehicle.mooringDistance}} hexes from it. No harbour needed.',
            'Nobody boards or leaves at sea.',
            'Ctrl/Cmd + right-click moors and lands everyone but the commander, so the ship can sail off at once. Alt + right-click moors and lands everyone.',
          ],
        },
        {
          h: 'Hold',
        },
        {
          list: [
            '"target" is the number of pieces you want in the hold. Targets can\'t sum past capacity.',
            '"by the carrier": a Carrier pulls the cart and picks the load himself on each trip. You can\'t set targets then.',
            'Whoever loads carries 1 piece at a time. He looks for goods within {{vehicle.cargoSearch}} hexes of the cart first, then anywhere the signposts reach.',
            'The good must lie on the same landmass as the cart or ship. Nobody takes food from dwellings.',
            'When you lower a target, the surplus goes to the nearest Warehouse or Headquarters with room, within {{vehicle.cargoSearch}} hexes of the cart. With none, it lands on the ground.',
          ],
        },
        {
          h: 'Ships in battle',
        },
        {
          list: [
            'Up to {{deck.archers}} soldiers with a bow shoot from the deck of a [[vehicle:ship_small|Ship]], the one that carries a Catapult, at enemies you can see. Enemy ships come first. A Big Ship has no archers on deck.',
            'From the deck a bow reaches {{deck.rangeLoss}} hexes less than ashore, waits {{deck.slowerPct}}% longer between shots and scatters wider: [[article:aim|Hitting and Shooting]].',
            'A Catapult stone takes {{ship.stoneFactor}} times as much from a ship as from another vehicle.',
            'Below {{ship.firePct}}% health a ship burns and loses {{ship.fireLoss}} health a second until it sinks. Builders mend a moored ship like a building, and the fire goes out once it is back at {{ship.firePct}}%.',
          ],
        },
        {
          h: 'Losing a vehicle',
        },
        {
          table: {
            head: ['Vehicle', 'Crew aboard', 'Carried vehicle', 'Cargo'],
            rows: [
              [
                'Cart, [[good:catapult|Catapult]]',
                'Gets off beside it',
                '-',
                'Scattered within {{vehicle.spill}} hexes',
              ],
              ['Ship moored', 'Gets off on the shore', 'Stops on the shore', 'Lost'],
              ['Ship at sea', 'Sinks', 'Sinks with its crew', 'Lost'],
            ],
            foot: 'While the vehicle holds, nobody can hit the crew inside it.',
          },
        },
      ],
      see: ['article:hauling', 'article:trade', 'article:catapult', 'article:livestock', 'good:handcart'],
    },
    {
      id: 'diplomacy',
      name: 'Diplomacy',
      lead: 'Attitude runs one way: yours to them and theirs to you are two separate settings.',
      blocks: [
        {
          h: 'What attitude does',
        },
        {
          table: {
            head: ['Effect', 'Hostile', 'Neutral', 'Friendly'],
            rows: [
              ['You attack their people and buildings', 'yes', 'no', 'no'],
              ['[[job:scout|Scouts]] take their Oxen and Sheep', 'yes', 'no', 'no'],
              ['[[job:trader|Merchant]] trade at their buildings with offers', 'no', 'no', 'yes, both sides'],
              ['Shared map view', 'no', 'no', 'yes, both sides'],
              ['Shared "Last one standing" victory', 'no', 'no', 'yes, both sides'],
            ],
            foot: 'A shared view also needs "Shared allied map" in the match settings and mutual contact on the map.',
          },
        },
        {
          h: 'What changes attitude',
        },
        {
          table: {
            head: ['Event', 'Result'],
            rows: [
              ['Map start', 'The map sets attitudes. Where it gives none, you start neutral'],
              ['Someone attacks you', 'Your attitude to him turns hostile by itself'],
              ['You set hostile toward a neutral computer', 'The computer turns hostile too'],
              ['Neutral computer on an island map', 'Turns hostile to players by itself'],
              [
                'You lower your attitude to a friendly computer',
                'The computer lowers its own too, to your level',
              ],
              ['Hostile computer', 'Never makes peace on its own'],
              ['Mission', 'Can change attitude, also after a paid tribute'],
              ['"Attitude set by the scenario"', "You can't change it in the Diplomacy window"],
            ],
          },
        },
        {
          h: 'Peace time',
        },
        {
          list: [
            'You set "Peace time" before the game; in a ranked game the server sets it. Players under it can\'t fight each other.',
            "You can't send people or build within {{peace.keepOut}} hexes of that player's building, unless the spot lies closer to your own building.",
            'Warnings come {{peace.noticeFirstMinutes}} min and {{peace.noticeLastMinutes}} min before the end.',
          ],
        },
        {
          h: 'First contact',
        },
        {
          p: 'Under fog, a tribe enters the Diplomacy window when you see one of its people, buildings or vehicles, or when it attacks you. After that it stays there for good.',
        },
        {
          h: 'Tributes',
        },
        {
          p: 'Only a mission demands a tribute. "Pay" in the Diplomacy window takes the goods at once, nobody carries them, and "Storage minimum" doesn\'t protect them.',
        },
        {
          p: "The goods come from [[building:headquarters|Headquarters]], Warehouses and workshops, from a workshop only its own products. Dwellings, towers, the [[building:barracks|Barracks]], the [[building:school|School]] and ground piles don't pay.",
        },
      ],
      see: ['article:trade', 'article:fog', 'article:walls'],
    },
    {
      id: 'fog',
      name: 'Fog and Vision',
      lead: 'The Scout sees {{vision.scout}} hexes, Headquarters {{vision.headquarters}}. A construction site sees nothing.',
      blocks: [
        {
          h: 'Map modes',
        },
        {
          table: {
            head: ['Setting', 'Start', 'Terrain out of sight'],
            rows: [
              ['Revealed', 'everything visible', 'no fog'],
              ['Classic', 'black map', 'once revealed, stays visible'],
              ['Classic + Fog of war', 'black map', 'grey terrain, no people or animals'],
              ['Recon', 'grey terrain, no people or animals', 'once revealed, stays visible'],
              [
                'Recon + Fog of war',
                'grey terrain, no people or animals',
                'grey terrain, no people or animals',
              ],
            ],
          },
        },
        {
          p: "Grey terrain shows buildings, goods, resources and vehicles as they were when you last saw them. People and animals don't show there.",
        },
        {
          h: 'Vision range',
        },
        {
          figure: {
            id: 'vision',
            caption: 'Vision range',
          },
        },
        {
          table: {
            head: ['Who', 'Range, hexes'],
            rows: [
              ['[[job:scout|Scout]]', '{{vision.scout}}'],
              ['[[building:headquarters|Headquarters]]', '{{vision.headquarters}}'],
              ['Hero', '{{vision.hero}}'],
              ['[[good:ship_small|Ship]], [[good:ship_big|Big Ship]]', '{{vision.ship}}'],
              ['Soldier', '{{vision.soldier}}'],
              ['Any other building', '{{vision.building}}'],
              ['[[good:handcart|Handcart]], [[good:oxcart|Ox Cart]]', '{{vision.cart}}'],
              ['[[good:catapult|Catapult]]', '{{vision.siege}}'],
              ['Other adults, your animals', '{{vision.adult}}'],
              ['Child', '{{vision.child}}'],
              ['Construction site', '0'],
            ],
            num: [1],
            foot: 'Stockades, roads and signposts reveal nothing. Soldiers and [[job:hunter|Hunters]] find targets in fog too, but a [[good:catapult|Catapult]] fires on its own only at what it can see.',
          },
        },
      ],
      see: ['article:scout', 'article:stances', 'article:catapult', 'article:diplomacy', 'job:scout'],
    },
    {
      id: 'scout',
      name: 'Scout',
      lead: 'A Scout has no workplace and does nothing without an order.',
      blocks: [
        {
          p: "He places [[article:roads|signposts]] with no material and claims wild Oxen and Sheep when he walks past them: [[article:livestock|Livestock]]. He can walk the whole map, signposts don't limit him.",
        },
        {
          h: '"Explore"',
        },
        {
          list: [
            'He uncovers land wider and wider around the spot you point at.',
            "He won't leave his landmass. Only a [[article:vehicles|ship]] can take him to another.",
            'He skips narrow strips along shores and map edges, so small patches may stay unexplored.',
          ],
        },
        {
          h: 'When he finishes',
        },
        {
          table: {
            head: ['Event', 'Result'],
            rows: [
              ['Nothing left to explore', 'Notice "Land explored", the Scout waits'],
              [
                'More than {{explore.maxFailedLegs}} times in a row he failed to get there',
                'The rest counts as unreachable, "Land explored"',
              ],
              ['New order or change of profession', 'Exploring stops'],
              ['Shift order', 'Carried out after exploring ends'],
            ],
          },
        },
      ],
      see: ['article:roads', 'article:livestock', 'article:fog', 'job:scout'],
    },
    {
      id: 'wildlife',
      name: 'Wild Animals and Hunting',
      lead: 'An aggressive herd rushes people within {{wild.aggro}} hexes of where it grazes. It chases at most {{wild.giveUp}} hexes, then turns back.',
      blocks: [
        {
          p: "An animal's card in the Encyclopedia gives its health, herd size and whether it can be tamed.",
        },
        {
          h: 'Aggression',
        },
        {
          table: {
            head: ['Group', 'Animals', 'Behaviour'],
            rows: [
              ['Aggressive', 'Wolf, Lion, Lioness, Polar Bear', 'Attack on their own'],
              [
                'Fight back when struck',
                'Bear, Elephant',
                'Dangerous for {{wild.angrySeconds}} s from the last blow. An attack in progress lasts until the target dies or hides',
              ],
              ['Skittish', 'The rest', 'A struck leader flees up to {{wild.flight}} hexes, the herd follows'],
            ],
            foot: 'The Ibex neither attacks nor flees.',
          },
        },
        {
          list: [
            'When you strike an animal, others of its species within {{wild.kinAlarm}} hexes react too.',
            "Animals don't attack buildings or vehicles.",
          ],
        },
        {
          h: 'Herd growth',
        },
        {
          p: 'Only about 1 herd in {{wild.breedingShare}} grows. Such a herd gains 1 adult every {{wild.growthMinutes}} min, if it has at least 2 animals and fewer than "Herd" on the animal card says.',
        },
        {
          h: 'What a Hunter hunts',
        },
        {
          list: [
            'The hunting ground reaches {{flag.hunter}} hexes from the work flag or workplace. In a chase the Hunter goes at most {{wild.huntChase}} hexes past it.',
            'He goes for the weakest animal first, even if it is far away.',
            "The Hunter's shot takes {{wild.hunterShot}} health from an animal and reaches from {{hunterBow.min}} to {{hunterBow.max}} hexes.",
            "He won't hunt an adult Ibex on his own, but he will hunt its young.",
            "He doesn't hunt animals that belong to someone, or those on another landmass.",
            'On an animal card, "Hunter: on his own" is game he hunts by himself, and "on orders" is game he attacks only when you order it.',
          ],
        },
        {
          h: 'Kill',
        },
        {
          p: 'What an adult animal leaves is on its card. A young one killed by a Hunter gives half of that, a young Horse just 1 [[good:leather|Leather]]. A young one killed by anyone else leaves nothing.',
        },
      ],
      see: ['article:damage', 'article:gathering', 'article:livestock', 'job:hunter'],
    },
    {
      id: 'livestock',
      name: 'Livestock',
      lead: 'The Stock Farmer breeds animals only when he has exactly {{livestock.pair}} adults of a species. He slaughters a third one first.',
      blocks: [
        {
          figure: {
            id: 'livestock-cycle',
            caption: 'The breeding cycle',
          },
        },
        {
          h: 'Where to get animals',
        },
        {
          table: {
            head: ['Who', 'What he does', 'Range, hexes'],
            rows: [
              [
                '[[job:scout|Scout]]',
                'Walking past, he claims wild Oxen and Sheep and the animals of an enemy. Those a little further away scatter',
                'claim {{livestock.captureRange}}, scatter {{livestock.scatterRange}}',
              ],
              [
                '[[job:breeder|Stock Farmer]]',
                'Brings your nearest animal from outside a farm to the Cattle Farm. When he lacks a pair, he also takes the surplus from another of your farms',
                'same landmass',
              ],
            ],
            foot: 'A Scout standing still claims nothing.',
          },
        },
        {
          h: 'Slaughter',
        },
        {
          table: {
            head: ['Animal', 'Slaughter gives'],
            rows: [
              [
                '[[good:sheep|Sheep]]',
                '{{livestock.sheepWool}} [[good:wool|Wool]], {{livestock.sheepMeat}} [[good:meat|Meat]]',
              ],
              [
                '[[good:cattle|Ox]]',
                '{{livestock.cattleLeather}} [[good:leather|Leather]], {{livestock.cattleMeat}} [[good:meat|Meat]]',
              ],
            ],
            foot: "You pick the species in the Stock Farmer's production. What a young animal costs and takes, and how many goods the farm holds, is on the [[building:work_animal_farm|Cattle Farm]] card.",
          },
        },
        {
          list: [
            'A [[building:work_animal_farm|Cattle Farm]] holds {{livestock.farmHerd}} animals in total, counting both species and young on the way.',
            "Young take {{livestock.growMinutes}} min to grow and don't count toward the pair until then.",
          ],
        },
        {
          h: 'Cattle Farm status',
        },
        {
          table: {
            head: ['Message', 'Meaning'],
            rows: [
              ['"No animals"', 'Not a single animal, you need a Scout'],
              ['"Only one animal"', 'You need a second one'],
              ['"Young growing up"', 'Breeding resumes once a pair is grown'],
              ['"Herd full"', 'The Stock Farmer waits for the young to grow up'],
            ],
          },
        },
      ],
      see: ['article:vehicles', 'article:wildlife', 'article:food', 'building:work_animal_farm'],
    },
    {
      id: 'religion',
      name: 'Religion and the Temple',
      lead: "Religion drops only when making weapons and armour. At 0% a craftsman doesn't make weapons or armour.",
      blocks: [
        {
          h: 'What each item costs in Religion',
        },
        {
          table: {
            head: [
              'Profession',
              'Costs {{piety.lowPct}}% Religion per piece',
              'Costs {{piety.highPct}}% Religion per piece',
            ],
            rows: [
              [
                '[[job:armorer|Armourer]]',
                '[[good:bow_short|Short Bow]], [[good:spear_wooden|Wooden Spear]]',
                '[[good:bow_long|Longbow]]',
              ],
              [
                '[[job:smith|Blacksmith]]',
                '[[good:spear_iron|Iron Spear]], [[good:sword_short|Shortsword]]',
                '[[good:sword_long|Longsword]], [[good:armor_chain|Chain Mail]], [[good:armor_plate|Plate Armour]]',
              ],
              [
                '[[job:sewer|Tailor]]',
                '[[good:armor_wool|Tunic]], [[good:armor_leather|Leather Armour]]',
                '-',
              ],
            ],
            foot: 'The same in every tribe. Other products of these professions cost no Religion.',
          },
        },
        {
          list: [
            'Below {{need.drivePct}}% the Armourer, Blacksmith and Tailor go to pray on their own. When they have nowhere to go, you get "Wants to pray" at {{need.criticalPct}}%.',
            'They finish an item already started, even at 0%.',
          ],
        },
        {
          h: 'Where to pray',
        },
        {
          table: {
            head: ['Place', 'Condition'],
            rows: [
              ['Dwelling', 'When a holy fire burns in it. Then a settler prays at home first'],
              [
                '[[building:work_temple|Temple]], [[building:headquarters|Headquarters]]',
                'Only finished and yours',
              ],
            ],
            foot: 'A prayer takes {{pray.seconds}} s and gives +{{pray.pct}}% Religion.',
          },
        },
        {
          h: 'Holy fire',
        },
        {
          p: 'You can light it in Dwelling 3 and up. 1 [[good:holy_oil|Oil]] lasts {{oil.burnTime}}, a full stock in the dwelling {{oil.fullBurnTime}}. The fire burns even when nobody is praying.',
        },
        {
          h: 'Temple aura',
        },
        {
          table: {
            head: ['Effect', 'Value'],
            rows: [
              ['Range', '{{aura.range}} hexes'],
              ['Health', '+{{aura.perSecond}} per second, up to {{aura.ceiling}}'],
              ['Religion', '+{{aura.pietyPct}}% per second while the bar is at {{need.satedPct}}% or less'],
              ['For whom', 'Your people and your [[article:diplomacy|allies]], children only health'],
              ['Condition', 'Temple finished, undamaged and burning [[good:holy_oil|Oil]]'],
              [
                'Oil',
                '1 lasts {{aura.oilBurnTime}}, a full store of {{aura.oilUnits}} {{aura.oilFullBurnTime}}',
              ],
              ['Several Temples', "Auras don't stack"],
            ],
            foot: 'Health above {{health.human}} stays until wounds take it.',
          },
        },
        {
          p: '[[job:druid|Druids]] carry Oil to the Temples within their [[article:roads|signposts]] themselves, except to one with a [[job:carrier|Carrier]] posted there: he brings its Oil. A [[job:trader|Merchant]] can bring it too. A new Temple starts with the Oil of its building cost. Without Oil, or while damaged, its glow and fire go out. You can also put the fire out yourself in the Temple panel: it then keeps its Oil and blesses no one until you light it again.',
        },
      ],
      see: ['article:needs', 'article:health', 'building:work_temple', 'good:holy_oil'],
    },
    {
      id: 'chests',
      name: 'Chests and Papers',
      lead: 'Papers from chests put up a building at once, with no construction, materials or required discoveries.',
      blocks: [
        {
          p: 'Any adult can open a Chest, but only a [[job:druid|Druid]] or hero a Magic Chest. The order is "Open chest". The settler must be able to walk to it.',
        },
        {
          h: 'Contents',
        },
        {
          table: {
            head: ['Reward', 'Chest', 'Magic'],
            rows: [
              ['Potion or amulet', '{{chest.singleWooden}}', '{{chest.singleMagical}}'],
              ['Large potions, 1 kind', '{{chest.bulkWooden}}', '{{chest.bulkMagical}}'],
              [
                '[[good:armor_chain|Chain Mail]], [[good:armor_plate|Plate Armour]] or [[good:shoes|Shoes]]',
                '{{chest.wearWooden}}',
                '{{chest.wearMagical}}',
              ],
              ['[[good:bread|Food]]', '{{chest.foodWooden}}', '{{chest.foodMagical}}'],
              ['[[good:catapult|Catapult]]', '1', '1'],
              [
                'Civilians, Women, Longsword Fighters or Longbow Archers',
                '{{chest.settlers}}',
                '{{chest.settlers}}',
              ],
              [
                'Wolves or Lions. They come out wild and attack at once',
                '{{chest.wolves}} or {{chest.lions}}',
                '{{chest.wolves}} or {{chest.lions}}',
              ],
            ],
            num: [1, 2],
            foot: "The map sets each chest's contents, not chance.",
          },
        },
        {
          h: 'Papers',
        },
        {
          table: {
            head: ['Paper', 'Effect'],
            rows: [
              ['Place a building of your choice', 'Any building in the build list, up at once'],
              ["Place 'name'", 'The named building, up at once'],
              [
                "Place 'name' and fill its store",
                'The named building, with full stocks of the goods it uses',
              ],
            ],
            foot: 'A paper disappears once used, unless the spot doesn\'t fit. You find your papers in the build window under "Papers". For a building with more than one look, such as the [[building:headquarters|Headquarters]], you choose which one stands.',
          },
        },
        {
          h: 'Papers with a workshop',
        },
        {
          table: {
            head: ['Stocked building', 'Settler', 'Permanently discovers'],
            rows: [
              [
                '[[building:work_smithy_01|Smithy 2]]',
                '1 [[job:smith|Blacksmith]]',
                '[[good:sword_long|Longsword]]',
              ],
              [
                "[[building:work_armory_00|Armourer's Shop 1]]",
                '1 [[job:armorer|Armourer]]',
                '[[good:bow_short|Short Bow]]',
              ],
              [
                '[[building:work_coin_mint|Coin Mint]]',
                '1 [[job:coin_maker|Mint Worker]]',
                '[[good:coin|Coin]]',
              ],
              [
                "[[building:work_druid_00|Alchemist's Hut 1]]",
                '1 [[job:druid|Druid]]',
                '[[good:holy_oil|Oil]]',
              ],
              [
                "[[building:work_druid_01|Alchemist's Hut 2]]",
                '1 [[job:druid|Druid]]',
                '[[good:holy_oil|Oil]], small potions',
              ],
            ],
            foot: 'Such a chest also gives a settler in that profession and unlocks the profession.',
          },
        },
        {
          p: 'The "Papers" advanced setting, chosen before a game starts, can turn them off. Then nobody gets papers from chests or the map; a workshop chest gives its settler and discoveries without the paper. A player keeps only the [[building:headquarters|Headquarters]] paper a map starts them with.',
        },
      ],
      see: ['article:construction', 'article:trades', 'article:draughts'],
    },
    {
      id: 'match-rules',
      name: 'Match Rules',
      lead: 'Before a game starts, the host can change the rules below in the advanced settings. Ranked games always play the standard game. The numbers elsewhere in Knowledge describe the standard game.',
      blocks: [
        {
          table: {
            head: ['Setting', 'What it changes'],
            rows: [
              [
                'AI damage',
                "The damage of blows and shots by the units of computer players and the map's AI.",
              ],
              ['Player damage', "The damage of blows and shots by the human players' units."],
              ['Building durability', 'The hitpoints of buildings, walls and gates.'],
              ['AI unit health', "The hitpoints of the units of computer players and the map's AI."],
              ['Player unit health', "The hitpoints of the human players' units."],
              [
                'Building cost',
                'Multiplies the materials of buildings, upgrades, walls, gates, roads and yard-built ships and vehicles. Demolition returns half of the multiplied bill.',
              ],
              [
                'Production cost',
                'Multiplies every good a workshop recipe takes, food, smelting and breeding included. The product and the batch time stay the same.',
              ],
              ['Needs rate', 'How fast hunger, fatigue and the need for company rise on their own.'],
              [
                'Work slowdown',
                'Gathering, fishing, workshop batches, growing fields, trees and mushrooms, wells, hives and farm animals take that many times longer. Walking, hauling, building, fighting, school and wild animals keep their pace.',
              ],
              [
                'Population limit',
                'The most people one player can have, children and births under way included. At the limit no new child is born.',
              ],
              [
                'Learning slowdown',
                'A profession needs that many times the experience, and a school course takes that many times longer.',
              ],
              [
                'Food per child',
                'The food a couple spends on a child, for every player. The standard game takes {{family.childFood}}.',
              ],
              [
                'Childhood length',
                'A baby and a child take that many times longer to grow up. The age shown still reaches the same years.',
              ],
            ],
            foot: 'Storage capacity is described in [[article:hauling|Carriers and Warehouses]], basic resources and ore deposits in [[article:gathering|Gathering and Farming]].',
          },
        },
      ],
      see: ['article:ranked', 'article:workshops', 'article:family', 'article:needs'],
    },
    {
      id: 'ranked',
      name: 'Ranked Games',
      lead: "A match of one player against another for points in the season's table. It is played on the official servers and needs an account.",
      blocks: [
        { h: 'How to start' },
        {
          steps: [
            'Open the multiplayer screen and sign in, or create an account.',
            'Create a room and choose the "Ranked" game type, or join a ranked room from the list. Players in every region see these rooms and share one chat, so you can arrange a game there. The list shows the region a room is played over and your ping to it: the lower, the sooner your orders are carried out.',
            'In the room its creator chooses the map and the speed, and each player picks a nation.',
            'Get ready. The match starts once both players are. Another map or speed takes your readiness back.',
          ],
        },
        { p: 'To play a particular person, set a room password and give it only to them.' },
        { h: 'Map and nation' },
        {
          list: [
            '"Map veto": each of you secretly strikes out maps you would rather not play. Once you are both ready, one of the rest is picked at random. Your choice comes back in the next room.',
            "A chosen map: the room's creator picks it from the ranked maps, and nobody strikes anything out.",
            'Nation: pick one, or turn on "Random from several" and tick those one is picked from. Your opponent sees it only when the match starts.',
            'Who starts where on the map is always random.',
          ],
        },
        { h: 'What is fixed' },
        {
          list: [
            'The server decides the ranked maps, the nations, how many maps you may strike out, which speeds there are and the length of "Peace time". It can change them during a season too; the room shows what applies now.',
            'It is the standard game, with no settings changed: [[article:match-rules|Match Rules]].',
            'There are no observers and no saves, and the speed chosen in the room stays for the whole match.',
            'The other player seats on the map stay empty.',
          ],
        },
        { h: 'How to win' },
        {
          p: 'Defeat your opponent: a player with no adult man left loses. Some maps also have a goal of their own, and whoever reaches it first wins. You see the goal before the start, and later under "Mission objectives".',
        },
        {
          p: 'The first result ends the match for both players. There are no draws and no time limit.',
        },
        { h: 'Pauses' },
        {
          p: 'Each player has {{ranked.pauses}} pauses in a match. A pause lasts as long as you like, and either of you can end it. The game runs on {{ranked.resumeSeconds}} s later, and until then orders do not work.',
        },
        { h: 'Leaving and losing the connection' },
        {
          table: {
            head: ['What happens', 'Result'],
            rows: [
              ['You give up or leave the match', 'You lose, even while the game still loads or counts down'],
              [
                'You lose the connection',
                'The game waits {{ranked.awaySeconds}} s for you. After that your opponent can take the win or keep waiting',
              ],
              ['You both lose the connection at once and neither returns', 'No result'],
              ['The server stops during the match', 'No result'],
              ["A player's game does not load, though the player is connected", 'No result'],
            ],
            foot: 'These are real minutes and seconds, not the time on the match clock.',
          },
        },
        {
          p: 'Once you are back, the game still waits until you have caught up, and runs on {{ranked.resumeSeconds}} s later. Orders do not work until then.',
        },
        {
          p: 'Those {{ranked.awaySeconds}} s have to last the whole match. Every absence uses them up, and so does a computer that cannot keep up with the game at all. They slowly come back while the game runs. If your opponent chooses nothing, he wins after {{ranked.claimMinutes}} min. Until he has the win, you can return and play on.',
        },
        { h: 'Points' },
        {
          list: [
            'Everyone starts a season with {{ranked.startPoints}} points and gets a place in the table with the first finished match.',
            'Matches at every speed count in the same table.',
            'A win over a stronger player gives more points than one over a weaker player, and a loss to a weaker one costs more. Before the match the room shows how much you can gain and lose.',
            'Your first matches move you the most. Later changes are smaller.',
            'A win in a match that counts in full gives at least +{{ranked.leastWin}}.',
            'Each of your first {{ranked.bonusGames}} matches of a season adds +{{ranked.bonus}}, even if you lose.',
            'Against the same person {{ranked.fullRepeats}} matches within a week count in full, and each further one counts {{ranked.repeatPercent}}%.',
            'You lose no points by not playing.',
          ],
        },
        { h: 'Seasons' },
        {
          p: 'A season lasts until the operator starts the next one. Then everyone begins again with the same number of points. A match belongs to the season it started in.',
        },
        {
          p: 'Past seasons stay. Pick one in the "Ranking" window to see its table and matches. The best players keep a medal for it in their profile.',
        },
        { h: 'What others see' },
        {
          p: 'Everyone can see your account name, your points, your places and your ranked matches. Nobody sees which maps you strike out.',
        },
        {
          p: 'No other player can watch your matches. The server keeps a recording of each, with the chat of the room and of the game, for checking, and only the operator can open it.',
        },
        {
          p: 'If you delete your account, your matches stay under the name "Deleted player", and what you wrote is later taken out of the recordings.',
        },
        { h: 'Replays and reports' },
        {
          list: [
            'Your own game records a replay of the match as well. "Watch replay" beside the result plays it, and later you find it under "Replays" in the main menu. A replay runs only on the version of the game the match was played on.',
            '"Report player" on the page of a match is for cheating, a fixed match, insults or an offensive name. You have to sign in first.',
            'The operator can cancel an unfair match and take back its points.',
            "If the two players' games drift apart, the server checks the result from the recording, and the points follow later.",
          ],
        },
      ],
      see: ['article:goals', 'article:match-rules', 'article:diplomacy'],
    },
  ],
};
