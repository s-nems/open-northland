import type { ArticleGroup } from '../article.js';

export const ECONOMY: ArticleGroup = {
  group: 'Economy',
  items: [
    {
      id: 'construction',
      name: 'Building, Upgrades and Repairs',
      lead: 'One Builder puts up Dwelling 1 in {{build.noviceSeconds}} s, or {{build.noviceIronSeconds}} s with an Iron Tool. Hauling the material comes on top of that.',
      blocks: [
        {
          h: 'Where you can build',
        },
        {
          table: {
            head: ['What', 'Rule'],
            rows: [
              [
                'Terrain',
                "You can build on land, sand, beach and stony desert. Mountains, snow, water and swamp won't do.",
              ],
              [
                '[[building:work_well_00|Well]], [[building:work_hive_00|Beehive]]',
                'At least the edge of the building has to stand on grass.',
              ],
              [
                'Space',
                'A building takes the room its top level will need right away, plus a narrow margin around it. The margins of two buildings cannot overlap.',
              ],
              [
                'Tree, rock, deposit, stockade',
                "They must stand outside the room for the building's top level.",
              ],
              [
                'Enemy soldier, cart or ship',
                "You can't build within {{contest.radius}} hexes of one, about {{contest.diagonal}} on the slant. Only those you can see count, and a tower's crew doesn't. A paper from a chest places its building even there, near a catapult too, but not on top of them.",
              ],
              [
                'Enemy catapult',
                "You can't build within {{contest.siegeRadius}} hexes of it, as far as it looks for a target, crewed or empty. Only catapults you can see count.",
              ],
              [
                'Building of a player you are at peace with',
                "You can't build within {{peace.keepOut}} hexes of his building or site, unless your own building stands closer to the spot than his.",
              ],
              ['Ground under fog', "You can't build there. The spot must be visible right now."],
              [
                'Signpost reach',
                "Doesn't matter. You can place a site outside the network, but the Builder only arrives once the network gets there.",
              ],
            ],
          },
        },
        {
          h: 'How long building takes',
        },
        {
          table: {
            head: ['[[building:home_level_00|Dwelling 1]], 1 Builder', 'Strokes', 'Time'],
            rows: [
              ['No experience, no tool', '{{build.noviceSwings}}', '{{build.noviceSeconds}} s'],
              [
                'No experience, [[good:tool_iron|Iron Tool]]',
                '{{build.noviceIronSwings}}',
                '{{build.noviceIronSeconds}} s',
              ],
              [
                'Master, [[good:tool_iron|Iron Tool]]',
                '{{build.masterIronSwings}}',
                '{{build.masterIronSeconds}} s',
              ],
            ],
            num: [1, 2],
            foot: 'Dwelling 1 costs {{build.homeUnits}} pieces of material. Times cover the strokes alone, and 1 stroke takes {{build.swingSeconds}} s.',
          },
        },
        {
          h: 'Strokes per 1 piece of material',
        },
        {
          table: {
            head: ['Experience', 'No tool', 'Wooden', 'Iron'],
            rows: [
              ['0-9%', '{{build.perUnit.0.bare}}', '{{build.perUnit.0.wooden}}', '{{build.perUnit.0.iron}}'],
              [
                '10-21%',
                '{{build.perUnit.10.bare}}',
                '{{build.perUnit.10.wooden}}',
                '{{build.perUnit.10.iron}}',
              ],
              [
                '22-49%',
                '{{build.perUnit.22.bare}}',
                '{{build.perUnit.22.wooden}}',
                '{{build.perUnit.22.iron}}',
              ],
              [
                '50-78%',
                '{{build.perUnit.50.bare}}',
                '{{build.perUnit.50.wooden}}',
                '{{build.perUnit.50.iron}}',
              ],
              [
                '79-89%',
                '{{build.perUnit.79.bare}}',
                '{{build.perUnit.79.wooden}}',
                '{{build.perUnit.79.iron}}',
              ],
              [
                '90-100%',
                '{{build.perUnit.90.bare}}',
                '{{build.perUnit.90.wooden}}',
                '{{build.perUnit.90.iron}}',
              ],
            ],
            num: [1, 2, 3],
            foot: "A [[job:builder|Builder]]'s experience grows only from strokes that moved the work on: [[article:exp-work|Work Experience]].",
          },
        },
        {
          p: 'Builders and workers assigned to the site carry the material to it, 1 piece at a time.',
        },
        {
          h: 'What a Builder does first',
        },
        {
          p: 'A Builder repairs first, then puts up buildings, and leaves stockades and roads for last. If you assign him to a site, he stays there even when there is work elsewhere. A site you give priority in its panel comes before every site without priority and calls even the last Builder away from such a site.',
        },
        {
          h: 'Upgrades',
        },
        {
          list: [
            'Costs the materials of the levels gained. You can skip several levels at once if they are all unlocked.',
            'Goods the upgrade needs that the building already has in stock go straight into the work.',
            'Workers and residents move out during the upgrade and return to their places afterwards.',
            'On completion the building has the full health of the new level.',
            'If you cancel the upgrade, the building gets its stock back, but delivered material is lost.',
          ],
        },
        {
          h: 'Repairs',
        },
        {
          p: 'A Builder restores {{repair.minPerSwing}}-{{repair.maxPerSwing}} health to a building per stroke, and at most {{repair.crew}} Builders repair one building at once. Repairs cost no material. Stockades and gates are repaired differently, and experience and tools change nothing there: [[article:walls|Stockades and Gates]]. He mends your damaged ship the same way while it lies moored: [[article:vehicles|Vehicles and Ships]].',
        },
        {
          p: "A Builder won't repair on his own for {{repair.calmSeconds}} s after the last hit, or while a fight is on within {{alert.standTo}} hexes. On your order he goes right away.",
        },
        {
          h: 'What is lost and what comes back',
        },
        {
          table: {
            head: ['Situation', 'What is left'],
            rows: [
              ['Demolishing a site', 'Delivered material stays on the ground'],
              ['Demolishing or destroying a building', 'Contents plus half the cost, rounded up'],
            ],
            foot: "Goods land on the ground up to {{reach.spill}} hexes from the building. What doesn't fit is lost.",
          },
        },
      ],
      see: ['article:tools', 'article:walls', 'article:roads', 'article:exp-work', 'job:builder'],
    },
    {
      id: 'workshops',
      name: 'Workshops and Product Choice',
      lead: 'The counter next to a product says how many cycles the worker will run: 0 is stop, ∞ is no limit. A cycle is one run of the recipe.',
      blocks: [
        {
          h: 'Counter values',
        },
        {
          table: {
            head: ['Counter', 'Workshop', 'Extractor'],
            rows: [
              ['0', "Doesn't make this product", "Doesn't gather this good"],
              [
                '1-{{workshop.counterMax}}',
                'That many cycles, the counter drops by 1 as each starts',
                'That many pieces, the counter drops by 1 for each one gathered',
              ],
              ['∞', 'No limit, the counter never drops', 'No limit, the counter never drops'],
            ],
            foot: 'Experience and tools give more pieces per cycle: [[article:tools|Tools]].',
          },
        },
        {
          h: 'Buttons',
        },
        {
          table: {
            head: ['Button', 'Click', 'Shift', 'Ctrl'],
            rows: [
              [
                'Good icon, "Only this product"',
                'This good ∞, rest 0',
                '-',
                'Switches this good between 0 and ∞, rest unchanged',
              ],
              ['Less', '-1. From 0 jumps to ∞, from ∞ to {{workshop.counterMax}}', '-10', 'To 0'],
              ['More', '+1. From {{workshop.counterMax}} jumps to ∞, from ∞ to 0', '+10', 'To ∞'],
            ],
          },
        },
        {
          h: 'What happens to counters',
        },
        {
          p: 'Each worker has his own counters, so 2 men in one workshop can make 2 different products. The counters are gone when a worker changes profession, is released or goes to a different kind of workshop, including when the building is demolished. A move straight to a workshop of the same kind, at any level, and an upgrade leave them alone, and products he could not make before start at 0.',
        },
        {
          h: 'Several products at once',
        },
        {
          p: 'A worker takes turns on all products with a counter above 0, 1 cycle each, in panel order.',
        },
        {
          table: {
            head: ['When', 'What the worker does'],
            rows: [
              ['Product stock is full', 'Moves on to the next product'],
              ['An ingredient is missing', 'Moves on to the next product'],
              [
                'Only part of the ingredients is there',
                "Waits for the rest. When there's nowhere to get it, moves on to the next product.",
              ],
              [
                'Not enough experience for a product',
                'The panel shows "locked" instead of a counter, and the worker skips that product',
              ],
              [
                'All products with a counter are locked',
                'Makes what he already knows, even products with a counter of 0',
              ],
            ],
          },
        },
        {
          h: 'Vehicles',
        },
        {
          p: "A vehicle isn't made inside the workshop. The craftsman places a site next to it, hauls the material there himself and builds. With no room for a site next to the workshop, he moves on to the next product.",
        },
        {
          h: 'Extractors',
        },
        {
          table: {
            head: ['Situation', 'Result'],
            rows: [
              ['"Only this good"', 'This good ∞, rest 0'],
              [
                'Right-click a resource',
                'The "Gather" order: this good ∞, rest 0, and the work flag moves to the resource. Without a flag only the good changes.',
              ],
              [
                'Ctrl + right-click',
                'The flag moves to that spot, and on a resource the good changes as above',
              ],
              ['All counters at 0', 'The Extractor shows "All set to 0" and gathers nothing'],
              [
                'Goods already lie on the ground',
                'The counter covers extraction only. The Extractor keeps hauling logs and piles, even at 0.',
              ],
            ],
          },
        },
      ],
      see: [
        'article:work-flag',
        'article:tools',
        'article:gathering',
        'article:exp-work',
        'article:vehicles',
      ],
    },
    {
      id: 'gathering',
      name: 'Gathering and Farming',
      lead: 'A tree gives {{gather.treeYield}} pieces of Wood after {{gather.strokes}} strokes. Rock takes that many strokes for every piece, so Wood comes about {{gather.treeYield}} times faster than Quarrystone.',
      blocks: [
        {
          h: 'What a resource gives',
        },
        {
          table: {
            head: [
              'Resource',
              'Who',
              'Gives',
              'Strokes with no experience',
              'Time per tree, piece or field',
              'Tool helps',
            ],
            rows: [
              [
                'Tree',
                '[[job:collector|Extractor]]',
                '{{gather.treeYield}} [[good:wood|Wood]]',
                '{{gather.strokes}} per tree',
                '{{gather.treeSeconds}} s',
                'yes',
              ],
              [
                'Rock',
                '[[job:collector|Extractor]]',
                '4-5 [[good:stone|Quarrystone]]',
                '{{gather.strokes}} per piece',
                '{{gather.stoneSeconds}} s',
                'yes',
              ],
              [
                'Deposit',
                '[[job:collector|Extractor]]',
                '5 [[good:mud|Clay]], [[good:iron|Iron]] or [[good:gold|Gold]]',
                '{{gather.strokes}} per piece',
                '{{gather.oreSeconds}} s',
                'yes',
              ],
              [
                'Mushroom',
                '[[job:collector|Extractor]]',
                '1 [[good:mushroom|Mushroom]]',
                '1 pickup',
                '{{gather.mushroomSeconds}} s',
                'no',
              ],
              [
                'Wheat field',
                '[[job:farmer|Farmer]]',
                '1 [[good:wheat|Wheat]]',
                '{{gather.wheatStrokes}} per field',
                '{{gather.wheatSeconds}} s',
                'yes',
              ],
              [
                'Herb field',
                '[[job:herb_mush_guy|Herbalist]]',
                '1 [[good:herb|Herb]]',
                '{{gather.herbStrokes}} per field',
                '{{gather.herbSeconds}} s',
                'yes',
              ],
              [
                'Shoal',
                '[[job:fisher|Fisherman]]',
                '1 [[good:fish|Fish]]',
                '{{gather.casts}} casts',
                '{{gather.fishSeconds}} s',
                'yes',
              ],
            ],
            foot: 'Working time only, with no experience and no tool, not counting the walk.',
          },
        },
        {
          p: 'A felled tree stays as a log with {{gather.treeYield}} pieces, and the Extractor carries them off 1 at a time. Every piece from a rock or deposit drops on the ground beside it. The advanced settings "Basic resources" and "Ore deposits", chosen before the game starts, multiply the stock of the trees, mushrooms, rocks and deposits the map places at the start.',
        },
        {
          h: 'Iron and Gold',
        },
        {
          p: 'An Extractor discovers [[good:iron|Iron]] and [[good:gold|Gold]] by mining {{gather.oreNeed}} pieces of [[good:mud|Clay]] and [[good:stone|Quarrystone]] himself, counted together in any mix. The same requirement opens both goods. The first one to manage it discovers them for the whole settlement, and after that they can also be learned at the [[building:school|School]]. Until then the panel shows "locked".',
        },
        {
          h: 'Field',
        },
        {
          figure: {
            id: 'field-stages',
            caption: 'From sowing to harvest',
          },
        },
        {
          p: 'Each watering raises that field and 6 neighbouring ones by 1 stage, so one field needs at most {{field.waterings}} waterings. Without water a field grows by itself too, only slowly: 1 stage every {{field.stageSeconds}} s. After the harvest 1 piece of crop is left, and the spot can be sown again.',
        },
        {
          p: 'Sowing and watering cost nothing, not even Water.',
        },
        {
          table: {
            head: ['Building', 'Fields', 'Radius'],
            rows: [
              ['[[building:work_farm_00|Farm]]', '{{field.max}}', '{{field.radius}} hexes'],
              ['[[building:work_herb_hut|Herb Hut]]', '{{field.max}}', '{{field.radius}} hexes'],
            ],
            num: [1],
            foot: "On the slant the radius is about {{field.diagonal}} hexes. The field limit belongs to the plot, not to each worker, so more people means faster harvests but not more fields. A worker given a work flag sows his own plot around it. The building's card gives its crew and stock.",
          },
        },
        {
          p: "You can't sow a field on sand or on a road. Wild fields from the map and fields left by a demolished or destroyed building count toward the plot's limit if they lie within its radius and can be reached. A building's own field that nobody can reach from its door for {{field.reclaimSeconds}} s disappears and frees a place in the limit.",
        },
        {
          h: 'What grows back',
        },
        {
          table: {
            head: ['Source', 'Rate', 'Limit'],
            rows: [
              [
                '[[building:work_well_00|Well]]',
                '+1 [[good:water|Water]] per second, no worker',
                '{{well.stock}} in the building',
              ],
              [
                '[[building:work_hive_00|Beehive]]',
                '+1 [[good:honey|Honey]] per second, no worker',
                '{{hive.stock}} in the building',
              ],
              [
                'Fruit bush',
                'One step every {{bush.stageSeconds}} s, bloom then fruit: up to {{bush.regrowSeconds}} s',
                '1 meal',
              ],
              ['Shoal', '+1 fish every {{fish.regrowSeconds}} s', '{{fish.swarmMax}} fish'],
              [
                'Tree',
                'A felled tree, {{regrow.inTen}} times in 10, seeds a sapling nearby after {{regrow.minMinutes}}-{{regrow.maxMinutes}} min, on a free spot with at least {{regrow.forestTrees}} trees around it and no road within {{regrow.roadHexes}} hexes. The sapling grows a stage every {{tree.growMinutes}} min',
                '1 sapling per felled tree, fellable only full-grown',
              ],
              [
                'Mushroom',
                'A picked mushroom, {{regrow.inTen}} times in 10, grows back nearby after {{regrow.mushroomMinMinutes}}-{{regrow.mushroomMaxMinutes}} min, on a free spot with at least {{regrow.forestTrees}} trees around it and no road within {{regrow.roadHexes}} hexes',
                '1 mushroom per picked one, only in a forest',
              ],
              ['Rock, deposit', 'Never grow back', '-'],
            ],
          },
        },
      ],
      see: [
        'article:tools',
        'article:hauling',
        'article:workshops',
        'article:work-flag',
        'article:exp-work',
        'job:collector',
        'job:farmer',
        'job:fisher',
      ],
    },
    {
      id: 'tools',
      name: 'Tools',
      lead: 'A tool cuts strokes, gives more pieces in a workshop and lasts {{tool.uses}} uses.',
      blocks: [
        {
          h: 'Where a settler gets a tool',
        },
        {
          p: 'Tools are handed out by the [[article:assistant|Assistant]] once you switch its tool rows on, or by your own order. A settler with no tool then goes to a store for one by himself and takes an Iron one, or a Wooden one if there is no Iron. The Assistant swaps a Wooden one for an Iron one when its "Iron tools" and "Replace wooden ones" switches are on and a store has a spare Iron one. A part-used Wooden tool is lost in the swap, an unused one goes back to the store.',
        },
        {
          h: 'Who benefits',
        },
        {
          table: {
            head: ['Who', 'What he gains'],
            rows: [
              ['Workshop craftsman', 'More pieces per cycle'],
              ['[[job:collector|Extractor]]', 'Fewer strokes, except mushrooms'],
              ['[[job:farmer|Farmer]], [[job:herb_mush_guy|Herbalist]]', 'Fewer harvest strokes'],
              ['[[job:fisher|Fisherman]]', 'Fewer casts'],
              [
                '[[job:builder|Builder]]',
                'Fewer strokes per piece of material: [[article:construction|Building]]',
              ],
              ['[[job:hunter|Hunter]], [[job:carrier|Carrier]]', 'Nothing'],
              ['Soldiers, heroes', 'Carry no tools'],
            ],
          },
        },
        {
          h: 'Gathering strokes',
        },
        {
          table: {
            head: ['Settler with no experience', 'No tool', 'Wooden', 'Iron'],
            rows: [
              [
                'Strokes per tree, or per piece of stone, clay or ore',
                '{{tool.strokes.bare}}',
                '{{tool.strokes.wooden}}',
                '{{tool.strokes.iron}}',
              ],
              ['Casts per 1 fish', '{{tool.casts.bare}}', '{{tool.casts.wooden}}', '{{tool.casts.iron}}'],
            ],
            num: [1, 2, 3],
            foot: 'Strokes at a tree, rock, deposit or herb field. Experience takes its own strokes off this, but at least 1 always remains: [[article:exp-work|Work Experience]].',
          },
        },
        {
          p: 'A [[good:wheat|Wheat]] field takes {{gather.wheatStrokes}} strokes with no tool, and with a tool or from {{exp.savedStrokePct}}% experience 1 is enough.',
        },
        {
          h: 'Pieces per workshop cycle',
        },
        {
          p: 'A tool adds a fixed bonus to every cycle: Wooden +{{tool.bonus.wooden}}, Iron +{{tool.bonus.iron}} pieces. It adds to the experience bonus, which [[article:exp-work|Work Experience]] gives. A 2-piece recipe gets double the bonus. Ingredients and working time stay the same.',
        },
        {
          p: 'Fractions of a piece add up. Once a whole piece is there, it goes into stock, even over capacity.',
        },
        {
          h: 'Wear',
        },
        {
          p: 'Every stroke, rod cast, watering and finished workshop cycle uses the tool once, failed ones too. Sowing and picking mushrooms use nothing. After {{tool.uses}} uses the tool is gone and the settler works bare-handed until he gets a new one. An Iron Tool lasts a settler with no experience {{tool.ironTrees}} trees.',
        },
      ],
      see: [
        'good:tool_wooden',
        'good:tool_iron',
        'article:exp-work',
        'article:construction',
        'article:gathering',
      ],
    },
    {
      id: 'hauling',
      name: 'Carriers and Warehouses',
      lead: 'A Carrier with no cart hauls {{haul.carry}} piece at a time. One spot on the ground holds up to {{haul.groundStack}} pieces of a good.',
      blocks: [
        {
          p: 'How much a warehouse holds and how many people work there is on the cards of [[building:stock_00|Warehouse 1]], [[building:stock_01|2]], [[building:stock_02|3]] and [[building:headquarters|Headquarters]]. The "Storage capacity" advanced setting, chosen before a game starts, can multiply these amounts. Workshops are not affected.',
        },
        {
          h: 'Priority',
        },
        {
          p: "You set priority in a warehouse, Headquarters, Barracks or tower. That building's Carriers then bring the good in from other warehouses, workshops and piles as long as there is room for it. A newly built Barracks starts with priority on [[good:coin|Coins]]; once you take it off in any of your Barracks, Barracks you build later start without it until the end of the match.",
        },
        {
          h: 'Storage minimum',
        },
        {
          p: 'The minimum, up to {{haul.minimumMax}} pieces of a good, counts all warehouses and Headquarters together. While the total is lower, Carriers bring the good in from workshops, Wells, Beehives and piles, and nobody takes it from a store.',
        },
        {
          p: 'That goes for food too: if all your food fits inside the minimum, nobody eats it from the store. A priority store gets only what is above the minimum from another store.',
        },
        {
          h: 'Sharing with allies',
        },
        {
          p: "In a warehouse's panel you can open it to a player you are friendly with both ways: [[article:diplomacy|Diplomacy]]. Their people then take goods from it and bring goods to it as to a warehouse of their own, and their Merchant can put it on a route like one of their own. The goods stay yours, and your storage minimum and the warehouse's capacity still hold. Sharing ends when either of you stops being friendly or the warehouse is upgraded, and does not come back by itself. A computer player takes goods from it but never brings its own. Headquarters and a warehouse with trade offers cannot be shared.",
        },
        {
          h: 'Cart',
        },
        {
          p: 'With a cart a Carrier takes as much per trip as the cart holds: [[vehicle:handcart|Handcart]], [[vehicle:oxcart|Ox Cart]]. How much a load slows a cart: [[article:vehicles|Vehicles and Ships]].',
        },
        {
          list: [
            'Only a Carrier who has a workplace and a [[job:trader|Merchant]] take a cart.',
            'The cart must be yours, free and on the same landmass.',
            'A warehouse Carrier with room left on the cart keeps collecting, other goods too: the piles of his pickup area, nearest first, then piles and workshops within {{haul.cartTopUp}} hexes. He takes only what his warehouse has room for.',
            'A workshop Carrier with a cart takes the finished goods out and brings the missing materials back in one round trip, several kinds at once. If one source has too little, he drives on to the next. An idle workshop waiting on his load gets it first.',
          ],
        },
        {
          h: 'Piles on the ground',
        },
        {
          p: 'A pile on the ground belongs to nobody, and anyone can take it. Your people leave a pile lying within the shot of a bowman standing on an enemy tower, {{shortBow.towerMax}} hexes from the nearest wall of the tower with a short bow and {{longBow.towerMax}} with a long bow, so nobody walks under his fire for it. An enemy tower with no bowman on it keeps nobody away. Your own order to put on a piece of gear still sends a man there, and so does a work flag you plant for a Carrier. Where a Carrier picks up piles: [[article:work-flag|Work flag]].',
        },
      ],
      see: [
        'article:work-flag',
        'article:roads',
        'article:vehicles',
        'article:construction',
        'job:carrier',
        'building:stock_00',
      ],
    },
    {
      id: 'work-flag',
      name: 'Work flag',
      lead: 'The work flag (just "flag" on the buttons) marks where a worker works. It stores nothing, so an Extractor with no workplace leaves goods on the ground.',
      blocks: [
        {
          figure: {
            id: 'flag-flow',
            caption: 'Where goods from a flag go',
          },
        },
        {
          h: 'With and without a workplace',
        },
        {
          table: {
            head: ['Trait', 'No workplace', 'With a workplace'],
            rows: [
              [
                'Who',
                '[[job:collector|Extractor]], [[job:fisher|Fisherman]], [[job:hunter|Hunter]]',
                'The same, plus a [[job:carrier|Carrier]] from a warehouse, Headquarters or workshop, and a [[job:farmer|Farmer]] or [[job:herb_mush_guy|Herbalist]]',
              ],
              [
                'Where the flag comes from',
                'Appears at his feet when he takes the profession',
                'Only from the "Plant a flag" order',
              ],
              ['Where he works', 'Around the flag', 'Around the flag, and without one as in the table below'],
              ['Which goods', 'Everything his profession gathers', 'Only those the building stores'],
              ['Where the load goes', 'Onto a pile by the flag', 'To his building'],
              ['Taking the flag away', "Can't be done, it can only be moved", '"Take the flag away"'],
            ],
          },
        },
        {
          h: 'After the flag is taken away',
        },
        {
          table: {
            head: ['Who', 'No flag'],
            rows: [
              ['Extractor', 'Full signpost reach'],
              ['Warehouse Carrier', 'Piles within {{flag.radius}} hexes of the building'],
              ['Hunter', 'Around the workplace'],
              ['Farmer, Herbalist', 'Around the workplace'],
              ['Fisherman', 'Fishes from where he stands'],
            ],
          },
        },
        {
          h: 'Work area',
        },
        {
          table: {
            head: ['Who', 'Measured from', 'Across, up and down', 'On the slant'],
            rows: [
              ['[[job:collector|Extractor]]', 'Work flag', '{{flag.radius}}', 'about {{flag.diagonal}}'],
              ['Carrier', 'Work flag or building', '{{flag.radius}}', 'about {{flag.diagonal}}'],
              ['[[job:hunter|Hunter]]', 'Work flag', '{{flag.hunter}}', '{{flag.hunter}}'],
              ['[[job:fisher|Fisherman]]', 'Work flag', '{{flag.fisher}}', 'about {{flag.fisherDiagonal}}'],
              [
                '[[job:farmer|Farmer]], [[job:herb_mush_guy|Herbalist]]',
                'Work flag or building',
                '{{field.radius}}',
                'about {{field.diagonal}}',
              ],
            ],
            num: [2, 3],
            foot: 'In hexes. Anyone who needs signposts works only within their reach.',
          },
        },
        {
          p: "You can't plant a work flag for Carriers at a Farm, Herb Hut, Well, Beehive, tower or Barracks.",
        },
        {
          h: 'The pile by the flag',
        },
        {
          list: [
            'Only a Carrier who has a workplace takes a pile from under a flag.',
            "When the Extractor's flag is more than {{flag.radius}} hexes from a warehouse, plant a flag for the warehouse Carrier next to it.",
            'When you move the flag, the piles stay where they were.',
          ],
        },
        {
          h: 'Planting a flag',
        },
        {
          p: '"Plant a flag" places the flag on the spot you pick or moves it there, just like Ctrl + right-click. If the spot is taken, the flag goes to a free one on the same shore within {{flag.snap}} hexes, and if there is none, the order is lost.',
        },
        {
          p: "In the [[article:assistant|Assistant]] you can let Extractors move their flags themselves. An Extractor then plants it {{assistant.flagMin}}-{{assistant.flagMax}} hexes from the resource, and once everything nearby runs out, he moves to the resource nearest his building. Hunters and Fishermen don't do this.",
        },
        {
          p: 'You can plant a flag outside the network, but the worker will stand still until the network gets there: [[article:roads|Roads and Signposts]].',
        },
      ],
      see: ['article:hauling', 'article:workshops', 'article:roads', 'article:assistant', 'job:collector'],
    },
    {
      id: 'roads',
      name: 'Roads and Signposts',
      lead: 'A road costs 1 Quarrystone and cuts a shod step on land from {{step.landBrief}} s to {{step.road}} s.',
      blocks: [
        {
          h: 'Signpost',
        },
        {
          p: 'Signposts are placed by a [[job:scout|Scout]] and cost no material.',
        },
        {
          figure: {
            id: 'reach',
            caption: 'Network reach',
          },
        },
        {
          p: 'Without signposts a settler reaches a target at most {{reach.walk}} hexes away, a [[job:carrier|Carrier]] {{reach.carrier}}. Further out signposts lead the way: if one stands within that reach, the settler can use its whole linked network, and the target must lie within the same reach of one of its signposts.',
        },
        {
          p: 'The way there counts, not the straight line: the walk to a target or a signpost may be at most {{reach.walkRoute}} hexes long, {{reach.carrierRoute}} for a Carrier. A target across a river with a far crossing is out of reach until signposts lead to the crossing.',
        },
        {
          list: [
            'Two signposts link when they stand closer than {{reach.link}} hexes and the walk between them is at most {{reach.linkRoute}} hexes.',
            'Your new signpost has to stand at least {{reach.spacing}} hexes from another one.',
            'A settler looks for goods closer than {{reach.goods}} hexes from himself or from signposts within that reach.',
            "A building placed on a signpost moves it up to {{reach.displace}} hexes aside, and if that isn't possible, the signpost is gone.",
            'A new signpost pushes a work flag aside and clears its spot of mushrooms, clay, crops, herbs, bushes, stumps and opened chests.',
          ],
        },
        {
          table: {
            head: ['Terrain', 'Goods search range, hexes'],
            rows: [
              ['Road, land', 'under {{reach.goods}}'],
              ['Sand', 'about {{reach.goodsSand}}'],
              ['Mountains', 'about {{reach.goodsMountain}}'],
              ['Snow', 'about {{reach.goodsSnow}}'],
            ],
            num: [1],
            foot: 'The worse the terrain, the closer a settler looks for goods.',
          },
        },
        {
          p: 'Scouts, soldiers, heroes, [[job:hunter|Hunters]] and [[job:druid|Druids]] go anywhere, signposts or not.',
        },
        {
          p: 'A worker whose workplace or flag ends up out of reach gets status "Lost" and waits until the network gets there. He still delivers what he\'s carrying.',
        },
        {
          h: 'Signpost panel',
        },
        {
          table: {
            head: ['In the panel', 'Meaning'],
            rows: [
              [
                '"Network goods"',
                'All goods within reach of the linked network: in buildings, on piles, carts and in hands.',
              ],
              [
                '"Demolish"',
                'The signpost vanishes at once, with no question asked. If it joined two parts of the network, the network splits.',
              ],
            ],
            foot: 'The "Signposts" map overlay shows networks.',
          },
        },
        {
          h: 'Road',
        },
        {
          table: {
            head: ['Terrain under the road', 'Road step shorter by'],
            rows: [
              ['Land', '{{step.roadSavedOnLandPct}}%'],
              ['Sand', '{{step.roadSavedOnSandPct}}%'],
              ['Mountains', '{{step.roadSavedOnMountainPct}}%'],
              ['Snow', '{{step.roadSavedOnSnowPct}}%'],
            ],
            num: [1],
            foot: 'A shod settler with no load. The step on each terrain: [[article:walking|Walking Speed]]. Shoes wear {{shoes.roadWear}} times slower on road than on land.',
          },
        },
        {
          list: [
            'A segment costs 1 [[good:stone|Quarrystone]] and 1 [[job:builder|Builder]] stroke.',
            'One Quarrystone also paves up to 6 neighbouring segments, as long as no Builder has taken them yet and no Quarrystone lies on them.',
            'Settlers take the road on their own when it gets them there faster.',
            'Some maps start with roads already laid. They work like the roads you build.',
          ],
        },
      ],
      see: [
        'article:walking',
        'article:hauling',
        'article:work-flag',
        'article:construction',
        'job:scout',
        'good:stone',
      ],
    },
    {
      id: 'walking',
      name: 'Walking Speed',
      lead: 'A step on land takes {{step.landBrief}} s in shoes and {{step.landBare}} s barefoot.',
      blocks: [
        {
          p: 'A hex is the smallest cell of movement: a settler crosses 1 hex in 1 step.',
        },
        {
          h: 'Step by terrain',
        },
        {
          table: {
            head: ['Terrain', 'Step in shoes', 'Step barefoot', 'Steps per pair of shoes'],
            rows: [
              ['Road, paving', '{{step.road}} s', '{{step.roadBare}} s', '{{shoes.road}}'],
              ['Land', '{{step.land}} s', '{{step.landBare}} s', '{{shoes.land}}'],
              ['Sand, beach, stony desert', '{{step.sand}} s', '{{step.sandBare}} s', '{{shoes.sand}}'],
              ['Mountains', '{{step.mountain}} s', '{{step.mountainBare}} s', '{{shoes.mountain}}'],
              ['Snow', '{{step.snow}} s', '{{step.snowBare}} s', '{{shoes.snow}}'],
            ],
            num: [1, 2, 3],
            foot: 'With a load in hand, shoes wear {{shoes.carryWear}} times faster. How much Energy walking barefoot costs: [[article:needs|Needs]]. What a road gives: [[article:roads|Roads and Signposts]].',
          },
        },
        {
          h: 'What changes a step',
        },
        {
          table: {
            head: ['State', 'Change'],
            rows: [
              ['Load in hand', '+{{step.carryExtra}} s'],
              ['Stamina at {{need.drivePct}}% or less', '+{{step.tiredExtra}} s'],
              ['Child', '+{{step.childExtra}} s'],
              ['Baby', 'step × 2'],
              [
                'Weapon and armour weigh {{step.weightLowFrom}}-{{step.weightLowTo}} together',
                '+{{step.weightLowExtra}} s',
              ],
              [
                'Weapon and armour weigh {{step.weightHighFrom}}-{{step.weightHighTo}} together',
                '+{{step.weightHighExtra}} s',
              ],
              ['[[good:amulet_speed|Wind Amulet]]', '-{{step.amuletSaved}} s'],
            ],
            foot: 'A step never takes less than {{step.shortest}} s. Weight does not slow heroes. How much a cart slows: [[article:vehicles|Vehicles and Ships]].',
          },
        },
        {
          h: 'Weapon and armour weight',
        },
        {
          table: {
            head: ['Weapon', 'Weight'],
            rows: [
              ['[[good:sword_short|Shortsword]], [[good:bow_short|Short Bow]]', '{{weight.shortSword}}'],
              ['[[good:spear_wooden|Wooden Spear]], [[good:bow_long|Longbow]]', '{{weight.woodenSpear}}'],
              ['[[good:spear_iron|Iron Spear]], [[good:sword_long|Longsword]]', '{{weight.ironSpear}}'],
            ],
            num: [1],
            foot: 'The same for all tribes. Add the weapon weight to the armour weight from the Armour table: [[article:damage|Damage calculator]].',
          },
        },
        {
          h: 'Examples',
        },
        {
          table: {
            head: ['Who', 'Terrain', 'Step'],
            rows: [
              ['Carrier, in shoes, with goods', 'Road', '{{step.carrierOnRoad}} s'],
              ['Soldier, Longsword, Plate Armour, in shoes', 'Land', '{{step.plateSoldierOnLand}} s'],
            ],
            num: [2],
          },
        },
      ],
      see: [
        'good:shoes',
        'good:amulet_speed',
        'article:roads',
        'article:needs',
        'article:vehicles',
        'article:damage',
      ],
    },
    {
      id: 'trade',
      name: 'Trade',
      lead: 'A Merchant runs between {{trade.stops}} buildings, and with no cart he takes {{haul.carry}} piece at a time.',
      blocks: [
        {
          h: 'Carried by',
        },
        {
          table: {
            head: ['Carried by', 'Loading or unloading a piece'],
            rows: [
              ['Hands', '{{trade.handsSeconds}} s'],
              ['[[good:handcart|Handcart]]', '{{trade.handcartSeconds}} s'],
              ['[[good:oxcart|Ox Cart]]', '{{trade.oxcartSeconds}} s'],
            ],
            num: [1],
            foot: "A cart's capacity is on its card, and its speed loss in [[article:vehicles|Vehicles and Ships]].",
          },
        },
        {
          p: "With a cart, each piece is lifted at the cart for the time above and carried between the cart and the building's door. Handing it over inside takes as long as with hands.",
        },
        {
          p: 'With the cart full one way and empty on the way back, both carts move the same amount on a route of about {{trade.cartParLand}} hexes over land or {{trade.cartParRoad}} hexes by road. On a shorter route the Handcart is better, on a longer one the Ox Cart.',
        },
        {
          h: 'Route',
        },
        {
          list: [
            'A route links {{trade.stops}} finished buildings with stock. At most 1 of them can belong to someone else.',
            'While a building is being upgraded, the [[job:trader|Merchant]] waits until it is done.',
            'A Merchant takes no food from a Dwelling.',
          ],
        },
        {
          h: 'Across the sea',
        },
        {
          list: [
            'When the route buildings lie on different shores, the route shows "across the sea". Click "Pin a ship" and pick your own [[good:ship_small|Ship]] or [[good:ship_big|Big Ship]] at the Merchant\'s shore, with no crew and no vehicle aboard. The Merchant sails his route on it.',
            "A [[job:carrier|Carrier]] seated on that ship helps the Merchant load and unload at the shore by your own building. At another player's building the Merchant carries alone.",
          ],
        },
        {
          h: 'Your own buildings',
        },
        {
          p: 'A and B are the two route buildings.',
        },
        {
          table: {
            head: ['Setting', 'Result'],
            rows: [
              ['Good marked in building B', 'Takes it from A and brings it to B'],
              ['Good marked in both buildings', 'Evens out stock between them'],
              ['Nothing marked in either building', 'The Merchant carries nothing'],
              ['up to N', 'Stops delivering once the destination will hold N pieces, load included'],
              ['keep N', 'N pieces stay in the source building'],
              [
                'settlement',
                'Takes goods from the whole settlement: this warehouse first, then other warehouses and workshops within its signpost network. Once this warehouse is full, delivers into another warehouse of the settlement',
              ],
            ],
            foot: "You can turn on the settlement option only in a warehouse or Headquarters. Both route buildings can have it at once only when their settlements share no building, e.g. on two islands. The Merchant won't take goods below the storage minimum.",
          },
        },
        {
          h: 'Trading with the computer',
        },
        {
          list: [
            'A map can give a finished building of a computer player an offer.',
            "To add the building to a route, both sides must be friendly to each other. After that it's enough that the Merchant's tribe is friendly: [[article:diplomacy|Diplomacy]].",
            'An offer is N pieces of one good for M of another, with the numbers set by the map. A route works one offer at a time.',
            "The computer pays out of the offer, not out of the building's stock, so the Merchant never waits for goods.",
            '"keep N" leaves N pieces of the sale good in your building. Return limit N ends the trade once your building holds N pieces of payment.',
          ],
        },
        {
          h: 'Player trade offers',
        },
        {
          list: [
            'You can post up to {{trade.offerMaxOpen}} offers at each of your finished storehouses. Each offer gives {{trade.offerMaxAmount}} or fewer pieces of one good for {{trade.offerMaxAmount}} or fewer of another; the storehouse must be able to store both goods and must not be shared with allies.',
            'Set how many exchanges the offer accepts, up to {{trade.offerMaxCount}}, or choose unlimited. Your friends see the offer in the diplomacy window and can pick it on a trade route; posting it sends them a message.',
            'An exchange happens all at once: the Merchant must carry the whole amount of both goods, and the storehouse must hold the goods it gives. If either is missing, the Merchant waits; there is no partial exchange.',
            'Each completed exchange lowers a limited count by one and removes the offer at zero; an unlimited offer stays. The Merchant gains experience and trade record for the goods taken.',
            'You can withdraw an offer at any time. Goods already on their way back return to the storehouse. An offer ends when the storehouse is destroyed, changes owner, loses its storage or stops being a storehouse; an upgrade pauses it until finished.',
          ],
        },
      ],
      see: [
        'article:diplomacy',
        'article:vehicles',
        'article:hauling',
        'article:roads',
        'job:trader',
        'good:handcart',
      ],
    },
  ],
};
