import type { ArticleGroup } from '../article.js';

export const MILITARY: ArticleGroup = {
  group: 'Military',
  items: [
    {
      id: 'damage',
      name: 'Damage calculator',
      lead: 'A person has {{health.human}} health. The table shows how much one blow takes.',
      blocks: [
        {
          data: 'matrix',
        },
        {
          figure: {
            id: 'direction',
            caption: 'Direction of the blow',
          },
        },
        {
          h: 'What changes damage',
        },
        {
          table: {
            head: ['Multiplier', 'Value'],
            rows: [
              [
                "Attacker's [[article:exp-combat|combat experience]] (melee only)",
                'up to ×{{combat.fightCapFactor}}',
              ],
              ["Target's [[article:exp-combat|combat experience]]", 'down to ×{{combat.fightTakenFactor}}'],
              ['Blow from the rear flank', '×{{combat.backSideFactor}}'],
              ['Blow from behind', '×{{combat.behindFactor}}'],
            ],
            foot: "A blow from the front or front flank doesn't change the damage. Amulets of Strength, Precision and Defence: [[article:draughts|Potions and Amulets]].",
          },
        },
        {
          list: [
            "The attacker's experience doesn't strengthen arrows, stones or blows on vehicles and stockades. The target's experience cuts every blow and shot on a person.",
            'Blow direction counts against people and monsters, the Amulet of Defence only against people. For an arrow, direction is taken from where it was fired.',
            'A [[good:sword_short|Shortsword]] soldier of the Vikings, Franks, Byzantines or Egyptians carries a shield: it stops {{combat.shieldPct}}% of arrows from the front and the sides, those from buildings too, but none from behind and no Catapult stone. A stopped arrow does no damage and gives no one experience. The Saracen Shortsword has no shield.',
            'A Catapult cannot take an Amulet of Strength.',
            'A stockade takes damage from the Building column: [[article:walls|Stockades and Gates]].',
            "Children can't be hurt.",
          ],
        },
        {
          h: 'Tribe differences',
        },
        {
          p: "The table counts the weapons of the tribe whose emblem you pick at the top of the window. A soldier's weapon deals the same damage and reaches as far in every tribe except the [[good:sword_short|Shortsword]]: the Saracen one hits harder but has no shield. Heroes have values of their own.",
        },
        {
          h: 'Animals and monsters',
        },
        {
          p: 'The Animal column is what a wild animal takes, the Monster column what a Weresnake or a Werewolf takes. A Dragon wears no hide and takes the No armour column, like an unarmoured person. A monster wears no armour or amulet and has no combat experience; the direction of a blow counts as on a person. The Dragon has {{dragon.hitpoints}} health. No tribe trains one: a Dragon stands only where a map places it.',
        },
        {
          h: 'Armour',
        },
        {
          data: 'armour',
        },
        {
          p: 'Heavy weapons and armour slow walking: [[article:walking|Walking Speed]].',
        },
      ],
      see: [
        'article:exp-combat',
        'article:aim',
        'article:walking',
        'good:spear_iron',
        'good:sword_long',
        'good:armor_chain',
        'good:armor_plate',
      ],
    },
    {
      id: 'equip',
      name: 'Equipping Soldiers',
      lead: "You arm your army with the counters in the Assistant window. You change one settler's equipment in his own panel.",
      blocks: [
        {
          p: 'Army counters and the call-up to the Barracks are covered in [[article:assistant|Assistant]].',
        },
        {
          h: 'Weapon and Armour strips',
        },
        {
          p: 'Each kind of soldier has its own strips. A soldier takes the first item from the left that a store holds and skips crossed-out ones. At first the strongest items stand on the left. Click an item to cross it out, drag it to change the order.',
        },
        {
          list: [
            'If there is no weapon, he waits, and the window shows "waits for a weapon".',
            'If there is no armour, he goes without and later puts it on only when you order it.',
          ],
        },
        {
          h: 'A recruit after drill',
        },
        {
          table: {
            head: ['Barracks has', 'Recruit'],
            rows: [
              ['Weapon and armour', 'Walks out fully equipped'],
              ['Only the weapon or only the armour', 'Takes what is there and fetches the rest from a store'],
              ['Nothing', 'Goes for a weapon, then armour'],
            ],
            foot: 'If a better item on the strip lies in a store in reach, the recruit goes for it instead of taking the worse one from the Barracks.',
          },
        },
        {
          h: 'Rally point',
        },
        {
          list: [
            'In the [[building:barracks|Barracks]] panel you can plant a rally flag, or right-click the ground with only the Barracks selected.',
            'Soldiers the Barracks trains after that walk to the flag and each takes his own place in the ranks around it as his post. A recruit who first goes for a weapon ends that walk at the flag.',
            'Without a flag, new soldiers stay at the Barracks door.',
          ],
        },
        {
          h: 'What the Barracks holds',
        },
        {
          table: {
            head: ['Good', 'How many'],
            rows: [
              [
                'Every weapon and armour, [[good:shoes|Shoes]], [[good:mead|Mead]], every potion and amulet',
                '{{barracks.gearStock}}',
              ],
              ['Food', '{{barracks.foodStock}}'],
              ['[[good:coin|Coin]]', '{{barracks.coinStock}}'],
            ],
            num: [1],
            foot: "The Barracks' Carriers fetch goods you give priority from the warehouses themselves: [[article:hauling|Carriers and Warehouses]].",
          },
        },
        {
          h: 'Changing by hand',
        },
        {
          table: {
            head: ['Who', 'Can change'],
            rows: [
              ['Soldier', 'Weapon, Armour, Shoes, Equipment'],
              ['Man with a profession', 'Tools, Shoes, Equipment'],
              ['Hero', 'Bag only: [[article:heroes|Heroes]]'],
              ['Woman, child', 'Nothing'],
            ],
          },
        },
        {
          list: [
            'A new weapon changes the kind of soldier at once. With the weapon removed, he becomes a plain [[job:soldier_unarmed|Soldier]].',
            'When replaced or removed, worn Shoes, used tools and opened bottles are lost. Unused ones go back to the store.',
            "Weapons, armour and amulets don't wear out and always go back to the store.",
          ],
        },
        {
          h: 'Who can carry a better weapon',
        },
        {
          p: "Any soldier takes any weapon from a store, whatever his experience. The limit is on making it: only an experienced [[job:smith|Blacksmith]] makes the [[good:spear_iron|Iron Spear]] and [[good:sword_long|Longsword]], and only an experienced [[job:armorer|Armourer]] the [[good:bow_long|Longbow]]. Each of these weapons' cards says how much experience it takes.",
        },
      ],
      see: [
        'article:damage',
        'article:assistant',
        'article:exp-combat',
        'article:hauling',
        'building:barracks',
      ],
    },
    {
      id: 'aim',
      name: 'Hitting and Shooting',
      lead: 'A melee blow misses only if the target has already moved out of weapon range. The more an archer has hit, the more accurately he shoots.',
      blocks: [
        {
          h: 'Ranged weapons',
        },
        {
          table: {
            head: ['Weapon', 'Normal range', 'Range on tower', 'Stops to shoot at'],
            rows: [
              [
                '[[good:bow_short|Short Bow]]',
                '{{shortBow.min}}-{{shortBow.max}}',
                '0-{{shortBow.towerMax}}',
                '{{shortBow.min}}-{{shortBow.standoff}}',
              ],
              [
                '[[good:bow_long|Longbow]]',
                '{{longBow.min}}-{{longBow.max}}',
                '0-{{longBow.towerMax}}',
                '{{longBow.min}}-{{longBow.standoff}}',
              ],
              [
                '[[job:heroine_bow_xena|Cyra]]',
                '{{heroBow.min}}-{{heroBow.max}}',
                '-',
                '{{heroBow.min}}-{{heroBow.standoff}}',
              ],
            ],
            num: [1, 2, 3],
            foot: "Range in hexes. An archer walking up to a target stops a little closer than he can reach, so the target doesn't slip out of range. He won't shoot at a target closer than the lower end of his range unless he stands on a tower. Shot rate, also for the Hunter's bow and the Catapult, is in the table in [[article:damage|Damage calculator]].",
          },
        },
        {
          h: 'Accuracy',
        },
        {
          table: {
            head: ['Points', 'Chance of an accurate shot'],
            rows: [
              ['0', '{{aim.basePct}}%'],
              ['50', '{{aim.samplePct}}%'],
              ['{{aim.noSpreadPoints}}+', 'Always on target'],
            ],
            num: [0, 1],
            foot: 'Each point of [[article:exp-combat|combat experience]] adds 1%, points from the coin drill and from fighting with another weapon too. From {{aim.noSpreadPoints}} points even an inaccurate arrow lands on target. The [[article:catapult|Catapult]] counts its own hits, but on the same table. A hero always hits.',
          },
        },
        {
          h: 'Scatter of a stray arrow',
        },
        {
          list: [
            'A stray arrow lands close to the target: up to {{aim.spreadShort}} hexes from a [[good:bow_short|Short Bow]], up to {{aim.spreadLong}} from a [[good:bow_long|Longbow]], up to {{aim.spreadTower}} from a Longbow on a tower. Scatter grows with distance.',
            'A stray arrow can wound another enemy where it lands.',
            "Arrows don't wound your own side, allies or neutrals.",
            'An archer leads a moving enemy, while a building shoots at where the enemy is at the moment of the shot.',
          ],
        },
        {
          h: 'Tower post',
        },
        {
          list: [
            "An archer on post can't be hit. An enemy can shoot only at the tower.",
            "Reach on a tower counts from the tower's nearest wall. On a tower every bow reaches at least as far as the farthest-shooting bow on the ground.",
          ],
        },
      ],
      see: ['article:exp-combat', 'article:defence', 'building:tower_00', 'building:tower_01'],
    },
    {
      id: 'stances',
      name: 'Stances',
      lead: 'A stance says whether a soldier looks for enemies on his own and how far he follows them. New soldiers and heroes stand on Defence.',
      blocks: [
        {
          figure: {
            id: 'leash',
            caption: 'How far he chases',
          },
        },
        {
          p: 'On Ignorant a soldier lets a target go once it moves more than {{stance.ignoreLeash}} hexes from his standing point.',
        },
        {
          table: {
            head: ['Stance', 'Seeks enemies', 'Radius', 'Gives up when', 'When struck'],
            rows: [
              [
                'Attack',
                'Around himself',
                "{{stance.search}}, or the weapon's reach if longer",
                "Target dies or can't be reached",
                'Goes for the attacker',
              ],
              [
                'Defence',
                'Around his standing point',
                "{{stance.search}}, or the weapon's reach if longer",
                'Target moves more than {{stance.defendLeash}} from the standing point',
                'Goes for the attacker',
              ],
              [
                'Ignorant',
                "Only within weapon range, doesn't close in",
                'Weapon range',
                'Target moves more than {{stance.ignoreLeash}} from the standing point',
                'Stays put',
              ],
            ],
            foot: 'Distances in hexes. The standing point is where the soldier stood when you changed his stance. A move or attack order sets it anew.',
          },
        },
        {
          list: [
            'A soldier on Attack returns to his standing point if the fight ends more than {{stance.attackReturn}} hexes from it.',
            'A soldier spots enemies in [[article:fog|fog]] too.',
            'An attack order works in every stance.',
            'In every stance an archer on post shoots at anything in range.',
            'After a plain move order a soldier keeps going, even when someone strikes him. After "Attack on the way" he turns to fight his attacker.',
          ],
        },
        {
          h: 'Who he attacks first',
        },
        {
          p: 'A soldier first strikes those who can hit back: soldiers, heroes, catapults, towers and buildings that shoot. Civilians, other buildings and unarmed vehicles come later.',
        },
        {
          p: 'A soldier never attacks a Stockade or Defence wall on his own: [[article:walls|Stockades and Gates]].',
        },
        {
          h: 'Who reacts to a blow',
        },
        {
          table: {
            head: ['Who', 'Distance from the wounded', 'What they do'],
            rows: [
              ['Soldiers and heroes on Attack or Defence', '{{stance.soldierAlarm}}', 'Go for the attacker'],
              ['Soldiers and heroes on Ignorant', '-', "Strike only what's within weapon range"],
              [
                'Civilians and Scouts',
                '{{stance.peopleAlarm}}',
                'Flee {{stance.fleeMin}}-{{stance.fleeMax}} hexes and go back to work',
              ],
            ],
            num: [1],
            foot: 'Distance in hexes. Only a blow on a person alarms anyone, not one on a building or animal.',
          },
        },
        {
          h: 'Civilians',
        },
        {
          list: [
            "A civilian doesn't fight. You set stances only for soldiers and heroes.",
            "A civilian doesn't flee at the mere sight of an enemy.",
            "When fleeing, a civilian drops what he's carrying, and a Carrier leaves his handcart behind.",
          ],
        },
        {
          h: 'The "Eating and sleeping" switch',
        },
        {
          p: 'On "Prohibited" a soldier doesn\'t go to eat, sleep or pray on his own. He doesn\'t even eat what he carries or from the tower\'s stock, and hunger doesn\'t break off a long order. He stops to drink Mead only when no enemy is near. Without potions or Mead he will starve in the end. An Eat order or switching back to "Allowed" helps.',
        },
        {
          p: 'Potions, amulets and the Eat, Sleep and Pray orders work with either setting. In the order menu the settings are called "Allow Regeneration" and "Prohibit Regeneration".',
        },
        {
          h: 'Resting near a fight',
        },
        {
          table: {
            head: ['What is close', 'Hexes', 'The soldier'],
            rows: [
              ['Fight', 'up to {{alert.restClearance}}', "Doesn't sleep, pray or talk"],
              [
                'Enemy soldier on Attack or Defence, visible on the map',
                'up to {{alert.standTo}}',
                'The same',
              ],
            ],
            foot: 'He goes to eat only once Energy drops to {{need.criticalPct}}%. On Ignorant a soldier rests as usual.',
          },
        },
      ],
      see: ['article:defence', 'article:aim', 'article:fog', 'article:needs'],
    },
    {
      id: 'heroes',
      name: 'Heroes',
      lead: "A hero comes from the map. You can't train one or change his profession.",
      blocks: [
        {
          table: {
            head: ['Trait', 'Soldier', 'Hero'],
            rows: [
              ['Vision range in hexes', '{{vision.soldier}}', '{{vision.hero}}'],
              ['Bow accuracy', 'Grows with combat experience', 'Always true'],
              ['Combat experience', 'Grows', 'Grows only if the mission allows it'],
              ['Eating and sleeping', 'Needs them', "Doesn't need them"],
              ['Weapon, armour, Shoes', 'Can change, Shoes wear out', "Fixed, Shoes don't wear out"],
              ['Equipment weight', 'Slows him', "Doesn't slow him"],
              ['Dwelling and workplace', 'Can have', 'Has none'],
              ['Magic Chest', "Doesn't open", 'Opens'],
            ],
          },
        },
        {
          h: 'Hero weapons',
        },
        {
          table: {
            head: ['Hero', 'Weapon', 'Armour'],
            rows: [
              ['[[job:hero_spear_siegfried|Sigurd]]', 'Spear', '[[good:armor_plate|Plate Armour]]'],
              ['[[job:hero_sword_bjarni|Bjarni]]', 'Sword', '[[good:armor_chain|Chain Mail]]'],
              ['[[job:hero_saber_hatschi|Hatchie]]', 'Sabre', '[[good:armor_chain|Chain Mail]]'],
              ['[[job:heroine_bow_xena|Cyra]]', 'Bow', '[[good:armor_leather|Leather Armour]]'],
            ],
            foot: 'Range, blow rate and damage are in the table in [[article:damage|Damage calculator]] with Heroes turned on. Heroes of another tribe fight a little differently: pick its emblem at the top of the window.',
          },
        },
        {
          h: 'Bag',
        },
        {
          list: [
            'A hero puts only these in his bag: [[good:amulet_strength|Amulet of Strength]], [[good:amulet_defense|Amulet of Defence]], [[good:amulet_crithit|Amulet of Precision]], [[good:amulet_speed|Wind Amulet]], [[good:amulet_frost|Amulet of Frost]], [[good:potion_heal_small|Small Healing Potion]], [[good:potion_heal_big|Large Healing Potion]].',
          ],
        },
      ],
      see: ['article:damage', 'article:chests', 'article:fog', 'article:exp-combat'],
    },
    {
      id: 'defence',
      name: 'Towers and Alarm',
      lead: 'A building on alarm shoots at enemies by itself. Each person hiding inside adds {{shelter.shotsPerSeat}} arrows per second.',
      blocks: [
        {
          h: 'Alarm',
        },
        {
          list: [
            '"Start defence mode" acts on one building, "Whole town" on all defensive buildings.',
            "You raise the alarm yourself. An attack on the settlement doesn't.",
            'The alarm doesn\'t switch itself off. It lasts until "Stop defence mode" or until the building is destroyed.',
          ],
        },
        {
          h: 'Who hides',
        },
        {
          list: [
            'Civilians, Women and children run to the nearest building with a free place that they can walk to.',
            'Soldiers, heroes and the [[job:scout|Scout]] stay outside.',
            'Anyone who finds no place keeps working.',
            "On alarm a settler breaks off eating and sleeping. Inside he doesn't work and eats what he carries or from the building's stock.",
            "Someone hidden inside can't be attacked.",
            'When the building is destroyed, those hidden inside come out.',
          ],
        },
        {
          h: 'Defensive buildings',
        },
        {
          table: {
            head: ['Building', 'Places', 'Arrows per second'],
            rows: [
              ['[[building:headquarters|Headquarters]]', '{{shelter.hq}}', '{{shelter.hqShots}}'],
              ['[[building:tower_01|Defence Tower 2]]', '{{shelter.tower2}}', '{{shelter.tower2Shots}}'],
              ['[[building:tower_00|Defence Tower 1]]', '{{shelter.tower1}}', '{{shelter.tower1Shots}}'],
              ['[[building:barracks|Barracks]]', '{{shelter.barracks}}', '{{shelter.barracksShots}}'],
            ],
            num: [1, 2],
            foot: "Arrows per second with the building full. Archer posts, shown on the tower's card, don't use up hiding places. An archer employed in a tower shoots by himself, no alarm needed: [[article:aim|Hitting and Shooting]].",
          },
        },
        {
          h: 'Arrows from a building',
        },
        {
          p: 'How much one arrow takes is in the "Arrows from a building" row of the table in [[article:damage|Damage calculator]].',
        },
        {
          list: [
            'A building shoots {{shelter.range}} hexes from its nearest wall, also at an enemy right under the walls.',
            'A building also shoots at enemies in fog.',
            'Arrows cost nothing and give no experience.',
            'It shoots at soldiers and heroes first and at civilians last.',
          ],
        },
        {
          h: 'Tower stock',
        },
        {
          table: {
            head: ['Tower', 'Holds Mead', 'Holds Food', 'Holds of each weapon'],
            rows: [
              [
                '[[building:tower_00|Defence Tower 1]]',
                '{{tower1.mead}}',
                '{{tower1.food}}',
                '{{tower1.weapon}}',
              ],
              [
                '[[building:tower_01|Defence Tower 2]]',
                '{{tower2.mead}}',
                '{{tower2.food}}',
                '{{tower2.weapon}}',
              ],
            ],
            num: [1, 2, 3],
            foot: "Posts and Carrier places are on the tower's card.",
          },
        },
        {
          h: 'Tower crew',
        },
        {
          list: [
            'Only the right archer can take a post: [[job:soldier_bow_short|Short Bow Archer]] or [[job:soldier_bow_long|Longbow Archer]]. You assign him like a workplace.',
            'An archer who takes a different weapon loses the post.',
            "The crew eats from the tower's stock and sleeps at the post. They come down for food only when the stock runs out.",
            "The Assistant sends a tower's archers down only for [[good:mead|Mead]]. Other equipment you order for them yourself.",
            '"Release the garrison" brings the archers out of the tower and selects them, so you can give them an order right away. A move order also takes an archer off his post.',
          ],
        },
      ],
      see: [
        'article:aim',
        'article:stances',
        'building:tower_00',
        'building:tower_01',
        'building:headquarters',
        'building:barracks',
        'article:equip',
      ],
    },
    {
      id: 'walls',
      name: 'Stockades and Gates',
      lead: 'A stockade loses the whole damage of a blow from the Building column, with nothing divided or rounded. So every blow and shot that hurts a building hurts it too.',
      blocks: [
        {
          table: {
            head: ['Part', 'Health', 'Repair per stroke', 'Cost'],
            rows: [
              ['Stockade segment', '{{wall.segmentHp}}', '{{wall.segmentRepair}}', '1 [[good:wood|Wood]]'],
              ['Gate', '{{wall.gateHp}}', '{{wall.gateRepair}}', 'Free, made from segments'],
            ],
            num: [1, 2],
            foot: 'Repairs cost nothing. Only one Builder at a time repairs a segment.',
          },
        },
        {
          h: 'Building a gate',
        },
        {
          list: [
            'A gate takes {{wall.gateSegments}} of your finished segments in a straight line. Each must have at least {{wall.gateMinHealthPct}}% health and stand on level ground, and nobody may be standing in the passage.',
            'The gate appears at once, closed and at full health, even if the segments were damaged.',
          ],
        },
        {
          h: 'Gate modes',
        },
        {
          table: {
            head: ['Mode', 'Effect'],
            rows: [
              ['Open', 'Anyone passes, enemies too'],
              ['Close', 'Nobody passes, your own people too'],
              [
                'Automatic',
                'Open. Shuts when an enemy comes within {{wall.gateEnemyNear}} hexes and opens again when he leaves',
              ],
            ],
            foot: "Any person or vehicle of a player you are at war with shuts the gate, civilians too. Animals don't.",
          },
        },
        {
          list: ['A gate shuts only once nobody is standing in the passage.'],
        },
        {
          h: 'How fast a stockade falls',
        },
        {
          table: {
            head: [
              'Weapon',
              'Health per blow',
              'With Amulet of Strength',
              'Blows per segment',
              'Blows per gate',
              'Time per segment',
            ],
            rows: [
              [
                '[[building:catapult|Catapult]]',
                '{{wall.catapult.blow}}',
                '-',
                '{{wall.catapult.segmentHits}}',
                '{{wall.catapult.gateHits}}',
                '{{wall.catapult.segmentSeconds}}',
              ],
              [
                'Hero, melee',
                '{{wall.hero.blow}}',
                '{{wall.hero.strongBlow}}',
                '{{wall.hero.segmentHits}}',
                '{{wall.hero.gateHits}}',
                '{{wall.hero.segmentSeconds}}',
              ],
              [
                '[[good:spear_iron|Iron Spear]]',
                '{{wall.ironSpear.blow}}',
                '{{wall.ironSpear.strongBlow}}',
                '{{wall.ironSpear.segmentHits}}',
                '{{wall.ironSpear.gateHits}}',
                '{{wall.ironSpear.segmentSeconds}}',
              ],
              [
                '[[good:sword_long|Longsword]]',
                '{{wall.longSword.blow}}',
                '{{wall.longSword.strongBlow}}',
                '{{wall.longSword.segmentHits}}',
                '{{wall.longSword.gateHits}}',
                '{{wall.longSword.segmentSeconds}}',
              ],
              [
                '[[good:sword_short|Shortsword]]',
                '{{wall.shortSword.blow}}',
                '{{wall.shortSword.strongBlow}}',
                '{{wall.shortSword.segmentHits}}',
                '{{wall.shortSword.gateHits}}',
                '{{wall.shortSword.segmentSeconds}}',
              ],
              [
                '[[good:spear_wooden|Wooden Spear]]',
                '{{wall.woodenSpear.blow}}',
                '{{wall.woodenSpear.strongBlow}}',
                '{{wall.woodenSpear.segmentHits}}',
                '{{wall.woodenSpear.gateHits}}',
                '{{wall.woodenSpear.segmentSeconds}}',
              ],
              [
                '[[good:bow_long|Longbow]]',
                '{{wall.longBow.blow}}',
                '{{wall.longBow.strongBlow}}',
                '{{wall.longBow.segmentHits}}',
                '{{wall.longBow.gateHits}}',
                '{{wall.longBow.segmentSeconds}}',
              ],
              [
                '[[good:bow_short|Short Bow]]',
                '{{wall.shortBow.blow}}',
                '{{wall.shortBow.strongBlow}}',
                '{{wall.shortBow.segmentHits}}',
                '{{wall.shortBow.gateHits}}',
                '{{wall.shortBow.segmentSeconds}}',
              ],
              [
                'Fists',
                '{{wall.fist.blow}}',
                '{{wall.fist.strongBlow}}',
                '{{wall.fist.segmentHits}}',
                '{{wall.fist.gateHits}}',
                '{{wall.fist.segmentSeconds}}',
              ],
              ['Arrows from a building', '{{wall.houseBow.blow}}', '-', '-', '-', '-'],
            ],
            num: [1, 2, 3, 4, 5],
            foot: "Time for one soldier. A building does not shoot at a stockade, only a stray arrow hits it. A Catapult and a building cannot take an Amulet of Strength. Cyra takes {{wall.heroBow.blow}} stockade health per shot, the Franks' Cyra {{wall.frankHeroBow.blow}}.",
          },
        },
        {
          list: [
            "Combat experience doesn't strengthen blows on a stockade.",
            "A soldier doesn't attack a stockade on his own. He strikes it on orders or when it blocks his way to an enemy.",
            'Once one segment falls, soldiers go through the breach and leave the neighbouring ones standing.',
            'A destroyed stockade or gate leaves a foundation for its owner. Builders rebuild it only once no enemy of that owner is within {{wall.foundationEnemyNear}} hexes; the foundation appears even while enemies are near.',
          ],
        },
        {
          h: 'Stone wall',
        },
        {
          table: {
            head: ['Part', 'Health', 'Repair per stroke', 'Cost'],
            rows: [
              [
                'Wall or corner',
                '{{stoneWall.wallHp}}',
                '{{stoneWall.wallRepair}}',
                '[[good:stone|Quarrystone]] ×{{stoneWall.wallStone}}',
              ],
              [
                'Gate',
                '{{stoneWall.gateHp}}',
                '{{stoneWall.gateRepair}}',
                '[[good:stone|Quarrystone]] ×{{stoneWall.gateStone}}, [[good:iron|Iron]] ×{{stoneWall.gateIron}}',
              ],
            ],
            num: [1, 2],
          },
        },
        {
          list: [
            'You lay a stone wall piece by piece: a straight piece along either of two lines, four corners and a gate. Pick the piece in the row of icons on the tool strip or with the turn key. The next piece joins the open end of the wall by itself.',
            'Where a piece would end beside another end of the wall without meeting it, the tool shows the few pieces that close the wall and lays them in one click.',
            'Builders raise a wall like a building: several work on one piece at once, and a piece takes as much work as it costs.',
            'The gate is a piece of its own. It opens and closes like a stockade gate. A finished gate starts in automatic mode.',
            'A stone wall takes damage like a stockade, from the Building column, and a soldier treats it the same way. A destroyed piece or gate leaves a foundation, as a stockade does.',
            'A Defence wall that a map stands as a building stays a building. The dungeon walls on maps are scenery and cannot be torn down.',
          ],
        },
      ],
      see: [
        'article:damage',
        'article:catapult',
        'article:construction',
        'good:stone',
        'good:iron',
        'good:wood',
      ],
    },
    {
      id: 'catapult',
      name: 'Catapults',
      lead: 'A stone wounds everything on the hex where it lands and the six hexes around it, your own people included.',
      blocks: [
        {
          figure: {
            id: 'catapult-splash',
            caption: 'Where the stone lands',
          },
        },
        {
          p: 'A Catapult is led by 1 soldier or hero, with any weapon. Without a commander it neither moves nor shoots. Stones cost nothing. Health, range, shot rate and cost are on the [[building:catapult|Catapult]] card.',
        },
        {
          h: 'Stone',
        },
        {
          p: 'What a stone takes from people, vehicles and buildings is in the Catapult row of the table in [[article:damage|Damage calculator]]. A stockade takes the same as a building: [[article:walls|Stockades and Gates]].',
        },
        {
          table: {
            head: ['Building', 'Health', 'Stones to destroy', 'Time for 1 Catapult'],
            rows: [
              [
                '[[building:tower_00|Defence Tower 1]]',
                '{{hp.tower1}}',
                '{{stone.tower1}}',
                '{{stone.tower1Seconds}}',
              ],
              [
                '[[building:tower_01|Defence Tower 2]]',
                '{{hp.tower2}}',
                '{{stone.tower2}}',
                '{{stone.tower2Seconds}}',
              ],
              [
                '[[building:headquarters|Headquarters]], Viking',
                '{{hp.hq}}',
                '{{stone.hq}}',
                '{{stone.hqSeconds}}',
              ],
            ],
            num: [1, 2, 3],
            foot: 'Frankish Headquarters: {{hp.frankHq}} health, {{stone.frankHq}} stones, {{stone.frankHqSeconds}}.',
          },
        },
        {
          h: 'What gets hit',
        },
        {
          table: {
            head: ['Under the stone', 'Stone'],
            rows: [
              ['Enemy', 'Wounded'],
              ['Your own people, vehicles, buildings, stockades', 'Wounded'],
              ['Neutrals and allies', 'Wounded, attitude unharmed'],
              ['A player at peace by lobby setting', 'Spared'],
              ['Children', 'Spared'],
              ['People inside buildings', 'Spared'],
              ['Trees', 'Knocked down'],
            ],
          },
        },
        {
          h: 'Accuracy',
        },
        {
          p: 'Accuracy grows as with an archer: [[article:aim|Hitting and Shooting]]. At {{catapult.max}} hexes an inaccurate stone lands up to {{stone.spread.0}} hexes from the target at 0 hits, {{stone.spread.25}} at 25, {{stone.spread.50}} at 50. It never lands out of range: a stone that would fly past the far reach falls short of the target instead. From {{aim.noSpreadPoints}} hits it lands on target. The commander collects the hits: every stone that damaged something counts, a building included, but only once, even if it hit several targets.',
        },
        {
          h: 'Catapult stances',
        },
        {
          table: {
            head: ['Stance', 'Seeks enemies', 'Radius', 'Moves'],
            rows: [
              ['Attack', 'Around itself', '{{catapult.searchRadius}}', 'Yes'],
              [
                'Defence',
                'Around its position',
                '{{catapult.searchRadius}}',
                'Yes, up to {{catapult.leash}} hexes from its position',
              ],
              ['Ignorant', 'Around its position', '{{catapult.min}}-{{catapult.max}}', 'No'],
            ],
            foot: 'A new Catapult starts on Ignorant. On its own it attacks only targets it can see. An attack order works in every stance.',
          },
        },
        {
          list: [
            'In its {{catapult.min}}-{{catapult.max}} hex reach it fires first at towers, the Headquarters, the Barracks, houses shooting from inside and enemy Catapults, then at archers and other soldiers who shoot, then at the other soldiers, and only then at other houses and people.',
            'Outside Ignorant, when none of the targets from the first two groups is in reach, one of them up to {{catapult.priorityReach}} hexes away draws it closer: a tower, the Headquarters, the Barracks, a house shooting from inside, an enemy Catapult, or archers and other soldiers who shoot. It drives up even when other soldiers are in reach or enemies crowd its side.',
            'With nothing in reach it backs off from a lone enemy closer than {{catapult.min}} hexes, but stays put when two or more are that close. If the target is farther than {{catapult.max}}, it moves up to {{catapult.bandMin}}-{{catapult.max}} hexes.',
            'It fires only standing still. Of Catapults that touch each other only one fires: the one already firing there. The others drive to a free spot, or wait where they are when there is none.',
            'You can order it to fire at any spot on the ground. It shoots at a stockade only on orders.',
          ],
        },
        {
          h: 'What destroys a Catapult',
        },
        {
          table: {
            head: ['Weapon', 'Damage', 'Hits to destroy'],
            rows: [
              ['A second Catapult', '{{stone.vehicle}}', '{{stone.vehicleKills}}'],
              ['Spears, [[good:sword_long|Longsword]]', '{{vs.catapult.spear}}', '{{vs.catapult.spearHits}}'],
              ['[[good:bow_long|Longbow]]', '{{vs.catapult.longBow}}', '{{vs.catapult.longBowHits}}'],
              [
                '[[good:sword_short|Shortsword]]',
                '{{vs.catapult.shortSword}}',
                '{{vs.catapult.shortSwordHits}}',
              ],
              [
                'Saracen [[good:sword_short|Shortsword]]',
                '{{vs.catapult.saracenShortSword}}',
                '{{vs.catapult.saracenShortSwordHits}}',
              ],
              ['[[good:bow_short|Short Bow]]', '{{vs.catapult.shortBow}}', '{{vs.catapult.shortBowHits}}'],
              ['Fists', '{{vs.catapult.fist}}', '{{vs.catapult.fistHits}}'],
              ['Arrow from a building', '{{arrow.vehicle}}', '{{vs.catapult.arrowHits}}'],
            ],
            num: [1, 2],
            foot: "Experience doesn't work on vehicles. The attacker's amulets do.",
          },
        },
      ],
      see: ['article:vehicles', 'article:walls', 'article:aim', 'article:exp-combat', 'building:catapult'],
    },
  ],
};
