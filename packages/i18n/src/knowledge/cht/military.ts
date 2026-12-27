import type { ArticleGroup } from '../article.js';

export const MILITARY: ArticleGroup = {
  group: '軍事',
  items: [
    {
      id: 'damage',
      name: '傷害計算器',
      lead: '人有{{health.human}}點生命值。表中是一次攻擊扣除的數值。',
      blocks: [
        {
          data: 'matrix',
        },
        {
          figure: {
            id: 'direction',
            caption: '攻擊方向',
          },
        },
        {
          h: '影響傷害的因素',
        },
        {
          table: {
            head: ['倍率', '數值'],
            rows: [
              ['攻擊者的[[article:exp-combat|戰鬥經驗]]（僅近戰）', '最高×{{combat.fightCapFactor}}'],
              ['目標的[[article:exp-combat|戰鬥經驗]]', '最低×{{combat.fightTakenFactor}}'],
              ['從後側攻擊', '×{{combat.backSideFactor}}'],
              ['從背後攻擊', '×{{combat.behindFactor}}'],
            ],
            foot: '從正面和前側攻擊不改變傷害。 力量、精準和防禦護符見[[article:draughts|飲品與護符]]。',
          },
        },
        {
          list: [
            '攻擊者的經驗不加強箭矢、石彈，也不加強對載具和木柵欄的攻擊。目標的經驗會減少打在人身上的每次攻擊和射擊。',
            '攻擊方向對人和怪物起作用，防禦護符只對人起作用。箭矢的方向按射出的位置計算。',
            '維京人、法蘭克人、拜占庭人和埃及人的[[good:sword_short|短劍]]士兵帶著盾牌：能擋住從正面和側面射來的{{combat.shieldPct}}%箭矢，建築射出的箭也算，但擋不住背後射來的箭，也擋不住投石機的石彈。被擋住的箭不造成傷害，也不給任何人經驗。撒拉遜人的短劍沒有盾牌。',
            '投石機不能使用力量護符。',
            '木柵欄按「建築」列受傷：[[article:walls|木柵欄與柵門]]。',
            '兒童不會受傷。',
          ],
        },
        {
          h: '民族差異',
        },
        {
          p: '表格按你在視窗頂部選中徽章的民族計算武器。士兵的武器在每個民族的傷害和射程都相同，只有[[good:sword_short|短劍]]例外：撒拉遜人的短劍傷害更高，但沒有盾牌。英雄有自己的數值。',
        },
        {
          h: '動物與怪物',
        },
        {
          p: '「動物」一欄是野生動物受到的傷害，「怪物」一欄是蛇人或狼人受到的傷害。龍沒有獸皮，受到「無甲」一欄的傷害，和不穿護甲的人一樣。怪物不穿護甲、不戴護符，也沒有戰鬥經驗；攻擊方向和對人一樣起作用。龍有{{dragon.hitpoints}}點生命值。沒有民族能訓練龍：龍只出現在地圖放置牠的地方。',
        },
        {
          h: '護甲',
        },
        {
          data: 'armour',
        },
        {
          p: '重武器和護甲會拖慢步速：[[article:walking|步速]]。',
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
      name: '士兵裝備',
      lead: '軍隊用助手視窗裡的計數器來武裝。單個居民的裝備在他自己的面板裡更換。',
      blocks: [
        {
          p: '軍隊計數器和兵營徵兵見[[article:assistant|助手]]。',
        },
        {
          h: '武器和護甲排序欄',
        },
        {
          p: '每個兵種有自己的排序欄。士兵從左起拿倉庫裡有的第一件，跳過劃掉的。一開始最強的裝備排在左邊。點擊可劃掉某件裝備，拖動可調整順序。',
        },
        {
          list: [
            '沒有武器時，士兵會等待，視窗顯示「人等待武器」。',
            '沒有護甲時，他不穿護甲就出發，之後只有你下令才會穿上。',
          ],
        },
        {
          h: '新兵訓練後',
        },
        {
          table: {
            head: ['兵營裡有', '新兵'],
            rows: [
              ['武器和護甲', '穿戴整齊出營'],
              ['只有武器或只有護甲', '拿上現有的，再去倉庫取另一樣'],
              ['都沒有', '先取武器，再取護甲'],
            ],
            foot: '範圍內的倉庫有排序欄上更好的物品時，新兵會去取它，而不拿兵營裡較差的。',
          },
        },
        {
          h: '集結點',
        },
        {
          list: [
            '在[[building:barracks|兵營]]面板裡可以插上集結旗，也可以只選取兵營時右鍵點擊地面。',
            '此後兵營訓練出的士兵會走到旗幟處，各自在旗幟周圍的隊列中佔一個位置作為崗位守著。先去取武器的新兵會在旗幟處結束這趟路。',
            '沒有旗幟時，新士兵留在兵營門口。',
          ],
        },
        {
          h: '兵營存放',
        },
        {
          table: {
            head: ['貨物', '數量'],
            rows: [
              [
                '各種武器、護甲、[[good:shoes|鞋子]]、[[good:mead|蜂蜜酒]]、各種藥水和護符',
                '{{barracks.gearStock}}',
              ],
              ['食物', '{{barracks.foodStock}}'],
              ['[[good:coin|金幣]]', '{{barracks.coinStock}}'],
            ],
            num: [1],
            foot: '你設為優先的貨物，兵營的搬運工會自己從倉庫運來：[[article:hauling|搬運工與倉庫]]。',
          },
        },
        {
          h: '手動更換',
        },
        {
          table: {
            head: ['對象', '可更換'],
            rows: [
              ['士兵', '武器、護甲、鞋子、裝備'],
              ['有職業的男性', '工具、鞋子、裝備'],
              ['英雄', '僅背包：[[article:heroes|英雄]]'],
              ['婦女、兒童', '無'],
            ],
          },
        },
        {
          list: [
            '換上新武器會立即改變士兵的兵種。卸下武器後，他就成為普通[[job:soldier_unarmed|士兵]]。',
            '用過的鞋子、工具和開過封的瓶子在更換和卸下時消失。沒用過的回到倉庫。',
            '武器、護甲和護符不會耗損，總會回到倉庫。',
          ],
        },
        {
          h: '誰能用更好的武器',
        },
        {
          p: '不管經驗多少，士兵都能拿倉庫裡的任何武器。限制在生產環節：[[good:spear_iron|鐵矛]]和[[good:sword_long|長劍]]只有有經驗的[[job:smith|鐵匠]]做得出，[[good:bow_long|長弓]]只有有經驗的[[job:armorer|武器匠]]做得出。需要多少經驗，寫在這幾種武器各自的卡片上。',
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
      name: '命中與射擊',
      lead: '近戰只有在目標已經走出武器範圍時才會落空。弓手命中的次數越多，射得越準。',
      blocks: [
        {
          h: '遠程武器',
        },
        {
          table: {
            head: ['武器', '普通射程', '塔上射程', '停下射擊的距離'],
            rows: [
              [
                '[[good:bow_short|短弓]]',
                '{{shortBow.min}}-{{shortBow.max}}',
                '0-{{shortBow.towerMax}}',
                '{{shortBow.min}}-{{shortBow.standoff}}',
              ],
              [
                '[[good:bow_long|長弓]]',
                '{{longBow.min}}-{{longBow.max}}',
                '0-{{longBow.towerMax}}',
                '{{longBow.min}}-{{longBow.standoff}}',
              ],
              [
                '[[job:heroine_bow_xena|希拉]]',
                '{{heroBow.min}}-{{heroBow.max}}',
                '-',
                '{{heroBow.min}}-{{heroBow.standoff}}',
              ],
            ],
            num: [1, 2, 3],
            foot: '射程單位為格。弓手走向目標時會停在比射程稍近的地方，免得目標跑出射程。目標近於射程下限時，弓手不射擊，站在箭塔上時除外。射擊間隔，包括獵人的弓和投石機，見[[article:damage|傷害計算器]]裡的表。',
          },
        },
        {
          h: '命中率',
        },
        {
          table: {
            head: ['點數', '射準的機率'],
            rows: [
              ['0', '{{aim.basePct}}%'],
              ['50', '{{aim.samplePct}}%'],
              ['{{aim.noSpreadPoints}}+', '總是落在目標上'],
            ],
            num: [0, 1],
            foot: '每一點[[article:exp-combat|戰鬥經驗]]增加1%，操練和用其他武器戰鬥得到的點數也算。{{aim.noSpreadPoints}}點起，沒射準的箭也會落在目標上。[[article:catapult|投石機]]單獨累計自己的命中，但用同一張表。英雄百發百中。',
          },
        },
        {
          h: '未命中箭矢的散佈',
        },
        {
          list: [
            '沒射準的箭落在目標附近：[[good:bow_short|短弓]]最多{{aim.spreadShort}}格，[[good:bow_long|長弓]]最多{{aim.spreadLong}}格，箭塔上的長弓最多{{aim.spreadTower}}格。距離越遠偏得越多。',
            '沒射準的箭可能傷到落點處的其他敵人。',
            '箭不會傷到己方、盟友和中立單位。',
            '弓手會對行走中的敵人提前瞄準，而建築射向敵人射擊瞬間所在的位置。',
          ],
        },
        {
          h: '箭塔職位',
        },
        {
          list: [
            '職位上的弓手打不到，敵人只能射擊箭塔。',
            '塔上的射程從箭塔最近的牆算起。塔上的每種弓至少能射到地面上射得最遠的弓那麼遠。',
          ],
        },
      ],
      see: ['article:exp-combat', 'article:defence', 'building:tower_00', 'building:tower_01'],
    },
    {
      id: 'stances',
      name: '姿態',
      lead: '姿態決定士兵是否主動找敵人，以及追多遠。新的士兵和英雄處於防禦姿態。',
      blocks: [
        {
          figure: {
            id: 'leash',
            caption: '追擊距離',
          },
        },
        {
          p: '無視姿態下，目標離駐守點超過{{stance.ignoreLeash}}格時，士兵就放過它。',
        },
        {
          table: {
            head: ['姿態', '索敵位置', '半徑', '放棄條件', '受擊時'],
            rows: [
              [
                '進攻',
                '自身周圍',
                '{{stance.search}}，武器射程更遠時按射程',
                '目標死亡或無法到達',
                '衝向攻擊者',
              ],
              [
                '防禦',
                '駐守點周圍',
                '{{stance.search}}，武器射程更遠時按射程',
                '目標離駐守點超過{{stance.defendLeash}}',
                '衝向攻擊者',
              ],
              [
                '無視',
                '僅武器範圍內，不接近',
                '武器範圍',
                '目標離駐守點超過{{stance.ignoreLeash}}',
                '留在原地',
              ],
            ],
            foot: '距離單位為格。駐守點是你更換姿態時士兵所站的位置。移動或攻擊命令會重新設定它。',
          },
        },
        {
          list: [
            '進攻姿態的士兵戰鬥結束時若離駐守點超過{{stance.attackReturn}}格，就返回駐守點。',
            '士兵在[[article:fog|迷霧]]中也能發現敵人。',
            '攻擊命令在任何姿態下都有效。',
            '職位上的弓手在任何姿態下都會射擊範圍內的所有目標。',
            '下達普通移動命令後，士兵即使挨打也繼續走。下達「沿途攻擊」命令後，他會和攻擊者交戰。',
          ],
        },
        {
          h: '攻擊優先順序',
        },
        {
          p: '士兵先打能還手的目標：士兵、英雄、投石機、箭塔和會射擊的建築。平民、其他建築和無武裝載具放到後面。',
        },
        {
          p: '士兵不會主動攻擊木柵欄和防禦牆：[[article:walls|木柵欄與柵門]]。',
        },
        {
          h: '誰會響應攻擊',
        },
        {
          table: {
            head: ['對象', '與傷者的距離', '做什麼'],
            rows: [
              ['進攻或防禦姿態的士兵和英雄', '{{stance.soldierAlarm}}', '衝向攻擊者'],
              ['無視姿態的士兵和英雄', '-', '只打武器範圍內的目標'],
              [
                '平民和偵察兵',
                '{{stance.peopleAlarm}}',
                '逃開{{stance.fleeMin}}-{{stance.fleeMax}}格後回去工作',
              ],
            ],
            num: [1],
            foot: '距離單位為格。只有人被攻擊才會驚動別人，建築或動物挨打不會。',
          },
        },
        {
          h: '平民',
        },
        {
          list: [
            '平民不戰鬥。只有士兵和英雄能設定姿態。',
            '平民不會一看見敵人就逃跑。',
            '平民逃跑時會扔下攜帶的貨物，搬運工會丟下推車。',
          ],
        },
        {
          h: '「進食與睡眠」開關',
        },
        {
          p: '設為「禁止」時，士兵不會自己去吃飯、睡覺或禱告，連隨身帶的和箭塔存糧裡的食物也不吃，飢餓也不會打斷長命令。只有附近沒有敵人時，他才會停下來喝蜂蜜酒。沒有藥水和蜂蜜酒的話，他最後會挨餓。下達進食命令或改回「允許」就能解決。',
        },
        {
          p: '藥水、護符以及進食、睡覺、禱告命令在兩種設定下都有效。命令選單裡這兩種設定叫「允許休息恢復」和「禁止休息恢復」。',
        },
        {
          h: '戰鬥附近的休息',
        },
        {
          table: {
            head: ['附近情況', '格數', '士兵'],
            rows: [
              ['戰鬥', '{{alert.restClearance}}以內', '不睡覺、不禱告、不交談'],
              ['進攻或防禦姿態的敵方士兵，地圖上可見', '{{alert.standTo}}以內', '同上'],
            ],
            foot: '體力降到{{need.criticalPct}}%時才去吃飯。無視姿態下士兵照常休息。',
          },
        },
      ],
      see: ['article:defence', 'article:aim', 'article:fog', 'article:needs'],
    },
    {
      id: 'heroes',
      name: '英雄',
      lead: '英雄由地圖提供，不能訓練，也不能換職業。',
      blocks: [
        {
          table: {
            head: ['項目', '士兵', '英雄'],
            rows: [
              ['視野（格）', '{{vision.soldier}}', '{{vision.hero}}'],
              ['弓箭命中率', '隨戰鬥經驗上升', '百發百中'],
              ['戰鬥經驗', '增長', '只有任務允許時才增長'],
              ['吃飯和睡覺', '需要', '不需要'],
              ['武器、護甲、鞋子', '可更換，鞋子會磨損', '固定，鞋子不磨損'],
              ['裝備重量', '減速', '不減速'],
              ['住所和工作地點', '可以有', '沒有'],
              ['魔法箱子', '打不開', '能開啟'],
            ],
          },
        },
        {
          h: '英雄的武器',
        },
        {
          table: {
            head: ['英雄', '武器', '護甲'],
            rows: [
              ['[[job:hero_spear_siegfried|西格德]]', '矛', '[[good:armor_plate|板甲]]'],
              ['[[job:hero_sword_bjarni|比亞尼]]', '劍', '[[good:armor_chain|鎖甲]]'],
              ['[[job:hero_saber_hatschi|哈奇]]', '彎刀', '[[good:armor_chain|鎖甲]]'],
              ['[[job:heroine_bow_xena|希拉]]', '弓', '[[good:armor_leather|皮甲]]'],
            ],
            foot: '射程、攻擊間隔和傷害見[[article:damage|傷害計算器]]裡的表，打開「英雄」即可。其他民族的英雄打法略有不同：在視窗頂部選擇該民族的徽章。',
          },
        },
        {
          h: '背包',
        },
        {
          list: [
            '英雄的背包只能裝：[[good:amulet_strength|力量護符]]、[[good:amulet_defense|防禦護符]]、[[good:amulet_crithit|精準護符]]、[[good:amulet_speed|疾風護符]]、[[good:amulet_frost|寒霜護符]]、[[good:potion_heal_small|小型治療藥水]]、[[good:potion_heal_big|大型治療藥水]]。',
          ],
        },
      ],
      see: ['article:damage', 'article:chests', 'article:fog', 'article:exp-combat'],
    },
    {
      id: 'defence',
      name: '箭塔與防禦模式',
      lead: '防禦模式下建築會自行向敵人射擊。裡面每多躲一個人，每秒多射{{shelter.shotsPerSeat}}箭。',
      blocks: [
        {
          h: '防禦模式',
        },
        {
          list: [
            '「啟動防禦模式」作用於一座建築，「全城」作用於所有防禦建築。',
            '防禦模式由你開啟。聚落挨打不會自動開啟。',
            '防禦模式不會自己解除，會一直持續到你點「解除防禦模式」或建築被摧毀。',
          ],
        },
        {
          h: '誰去避難',
        },
        {
          list: [
            '平民、婦女和兒童跑向最近、走得到的有空位的建築。',
            '士兵、英雄和[[job:scout|偵察兵]]留在外面。',
            '找不到位置的人繼續工作。',
            '防禦模式一開，居民就會中斷吃飯和睡覺。躲在裡面不工作，吃隨身帶的或建築庫存裡的食物。',
            '躲進去的居民不會受到攻擊。',
            '建築被摧毀時，躲在裡面的人會出來。',
          ],
        },
        {
          h: '防禦建築',
        },
        {
          table: {
            head: ['建築', '名額', '每秒箭數'],
            rows: [
              ['[[building:headquarters|大本營]]', '{{shelter.hq}}', '{{shelter.hqShots}}'],
              ['[[building:tower_01|二級箭塔]]', '{{shelter.tower2}}', '{{shelter.tower2Shots}}'],
              ['[[building:tower_00|一級箭塔]]', '{{shelter.tower1}}', '{{shelter.tower1Shots}}'],
              ['[[building:barracks|兵營]]', '{{shelter.barracks}}', '{{shelter.barracksShots}}'],
            ],
            num: [1, 2],
            foot: '每秒箭數按建築住滿計算。弓手職位見箭塔卡片，不佔避難名額。箭塔裡雇用的弓手自己射擊，無需防禦模式：[[article:aim|命中與射擊]]。',
          },
        },
        {
          h: '建築射出的箭',
        },
        {
          p: '一支箭造成多少傷害，見[[article:damage|傷害計算器]]表中「建築射出的箭」這一行。',
        },
        {
          list: [
            '建築從最近的牆起射程{{shelter.range}}格，連牆腳下的敵人也打得到。',
            '建築也會射擊迷霧中的敵人。',
            '箭不耗材料，也不給經驗。',
            '建築先射士兵和英雄，平民排在最後。',
          ],
        },
        {
          h: '箭塔儲備',
        },
        {
          table: {
            head: ['箭塔', '可存蜂蜜酒', '可存食物', '每種武器可存'],
            rows: [
              ['[[building:tower_00|一級箭塔]]', '{{tower1.mead}}', '{{tower1.food}}', '{{tower1.weapon}}'],
              ['[[building:tower_01|二級箭塔]]', '{{tower2.mead}}', '{{tower2.food}}', '{{tower2.weapon}}'],
            ],
            num: [1, 2, 3],
            foot: '職位和搬運工名額見箭塔卡片。',
          },
        },
        {
          h: '箭塔駐軍',
        },
        {
          list: [
            '只有對應的弓手才能就職：[[job:soldier_bow_short|短弓手]]或[[job:soldier_bow_long|長弓手]]。指派方式與工作地點相同。',
            '弓手拿了別的武器就失去職位。',
            '駐軍吃箭塔的存糧，在職位上睡覺。存糧吃完了才下塔找吃的。',
            '助手只會派弓手下箭塔去取[[good:mead|蜂蜜酒]]。其他裝備由你親自下令。',
            '「撤出駐軍」會讓弓手離開箭塔並選中他們，方便你馬上下命令。移動命令也能讓弓手離崗。',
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
      name: '木柵欄與柵門',
      lead: '木柵欄承受攻擊在「建築」列的全部傷害，不除也不取整。所以凡是能傷到建築的攻擊和射擊，都能傷到它。',
      blocks: [
        {
          table: {
            head: ['部件', '生命值', '每擊修復', '成本'],
            rows: [
              ['木柵欄段', '{{wall.segmentHp}}', '{{wall.segmentRepair}}', '1份[[good:wood|木材]]'],
              ['柵門', '{{wall.gateHp}}', '{{wall.gateRepair}}', '免費，由柵欄段改建'],
            ],
            num: [1, 2],
            foot: '修理不花材料。一段柵欄同時只能由一名建築工人修理。',
          },
        },
        {
          h: '建造柵門',
        },
        {
          list: [
            '柵門佔用連成直線的{{wall.gateSegments}}段自家已完工柵欄。每段至少要有{{wall.gateMinHealthPct}}%生命值，位於平地，通道內不能有人。',
            '柵門立即建成，處於關閉狀態，生命值是滿的，即使原來的柵欄段受過損。',
          ],
        },
        {
          h: '柵門模式',
        },
        {
          table: {
            head: ['模式', '效果'],
            rows: [
              ['開啟', '誰都能過，包括敵人'],
              ['關閉', '誰也過不去，包括自己人'],
              ['自動', '保持開啟。敵人走近到{{wall.gateEnemyNear}}格內時關閉，敵人離開後再開啟'],
            ],
            foot: '與你交戰的玩家的任何人或載具都會讓柵門關閉，平民也算。動物不會。',
          },
        },
        {
          list: ['通道內沒人時柵門才關閉。'],
        },
        {
          h: '木柵欄多快倒下',
        },
        {
          table: {
            head: ['武器', '每擊生命值', '帶力量護符', '擊數：柵欄段', '擊數：柵門', '用時：柵欄段'],
            rows: [
              [
                '[[building:catapult|投石機]]',
                '{{wall.catapult.blow}}',
                '-',
                '{{wall.catapult.segmentHits}}',
                '{{wall.catapult.gateHits}}',
                '{{wall.catapult.segmentSeconds}}',
              ],
              [
                '英雄近戰',
                '{{wall.hero.blow}}',
                '{{wall.hero.strongBlow}}',
                '{{wall.hero.segmentHits}}',
                '{{wall.hero.gateHits}}',
                '{{wall.hero.segmentSeconds}}',
              ],
              [
                '[[good:spear_iron|鐵矛]]',
                '{{wall.ironSpear.blow}}',
                '{{wall.ironSpear.strongBlow}}',
                '{{wall.ironSpear.segmentHits}}',
                '{{wall.ironSpear.gateHits}}',
                '{{wall.ironSpear.segmentSeconds}}',
              ],
              [
                '[[good:sword_long|長劍]]',
                '{{wall.longSword.blow}}',
                '{{wall.longSword.strongBlow}}',
                '{{wall.longSword.segmentHits}}',
                '{{wall.longSword.gateHits}}',
                '{{wall.longSword.segmentSeconds}}',
              ],
              [
                '[[good:sword_short|短劍]]',
                '{{wall.shortSword.blow}}',
                '{{wall.shortSword.strongBlow}}',
                '{{wall.shortSword.segmentHits}}',
                '{{wall.shortSword.gateHits}}',
                '{{wall.shortSword.segmentSeconds}}',
              ],
              [
                '[[good:spear_wooden|木矛]]',
                '{{wall.woodenSpear.blow}}',
                '{{wall.woodenSpear.strongBlow}}',
                '{{wall.woodenSpear.segmentHits}}',
                '{{wall.woodenSpear.gateHits}}',
                '{{wall.woodenSpear.segmentSeconds}}',
              ],
              [
                '[[good:bow_long|長弓]]',
                '{{wall.longBow.blow}}',
                '{{wall.longBow.strongBlow}}',
                '{{wall.longBow.segmentHits}}',
                '{{wall.longBow.gateHits}}',
                '{{wall.longBow.segmentSeconds}}',
              ],
              [
                '[[good:bow_short|短弓]]',
                '{{wall.shortBow.blow}}',
                '{{wall.shortBow.strongBlow}}',
                '{{wall.shortBow.segmentHits}}',
                '{{wall.shortBow.gateHits}}',
                '{{wall.shortBow.segmentSeconds}}',
              ],
              [
                '拳頭',
                '{{wall.fist.blow}}',
                '{{wall.fist.strongBlow}}',
                '{{wall.fist.segmentHits}}',
                '{{wall.fist.gateHits}}',
                '{{wall.fist.segmentSeconds}}',
              ],
              ['建築射出的箭', '{{wall.houseBow.blow}}', '-', '-', '-', '-'],
            ],
            num: [1, 2, 3, 4, 5],
            foot: '用時按一名士兵計算。建築不會射擊柵欄，只有流矢會射中它。投石機和建築不能使用力量護符。希拉每箭打掉柵欄{{wall.heroBow.blow}}點生命值，法蘭克人的希拉{{wall.frankHeroBow.blow}}點。',
          },
        },
        {
          list: [
            '戰鬥經驗不會加強對木柵欄的攻擊。',
            '士兵不會主動攻擊木柵欄。只有下令或柵欄擋住去敵人的路時才會砍。',
            '一段柵欄倒下後，士兵會穿過缺口，不再砍旁邊的柵欄。',
            '被摧毀的木柵欄或柵門會留下其所有者的地基。只有在該所有者的敵人不在{{wall.foundationEnemyNear}}格內時，建築工人才會重建；即使敵人就在附近，也會留下地基。',
          ],
        },
        {
          h: '石牆',
        },
        {
          table: {
            head: ['部件', '生命值', '每擊修復', '成本'],
            rows: [
              [
                '直段或轉角',
                '{{stoneWall.wallHp}}',
                '{{stoneWall.wallRepair}}',
                '[[good:stone|毛石]] ×{{stoneWall.wallStone}}',
              ],
              [
                '大門',
                '{{stoneWall.gateHp}}',
                '{{stoneWall.gateRepair}}',
                '[[good:stone|毛石]] ×{{stoneWall.gateStone}}, [[good:iron|鐵礦]] ×{{stoneWall.gateIron}}',
              ],
            ],
            num: [1, 2],
          },
        },
        {
          list: [
            '石牆要一段一段地砌：兩個方向的直段、四種轉角和大門。可在工具提示條裡的一排圖示中或用旋轉鍵選擇牆段。下一段會自動接到城牆空著的一端。',
            '如果一段牆的末端會落在城牆另一端旁邊卻對不上，工具會顯示能把城牆合攏的幾段牆，點一下就全部放下。',
            '建築工像蓋房子一樣砌牆：幾個人同時砌一段，一段要做的活和它的造價一樣多。',
            '石牆大門是單獨的一段，開關方式和柵門一樣。建好的大門一開始就是自動模式。',
            '石牆和木柵欄一樣受傷，傷害看「建築」列，士兵對待它的方式也一樣。被摧毀的牆段或城門也會像木柵欄一樣留下地基。',
            '地圖上作為建築擺放的防禦牆仍是建築。地圖上的地牢牆是佈景，無法拆毀。',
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
      name: '投石機',
      lead: '石彈傷及落點和周圍六格內的一切，你自己的人也不例外。',
      blocks: [
        {
          figure: {
            id: 'catapult-splash',
            caption: '石彈落點',
          },
        },
        {
          p: '投石機由1名士兵或英雄指揮，拿什麼武器都行。沒有指揮官就不能移動也不能射擊。石彈不耗材料。生命值、射程、射擊間隔和造價見[[building:catapult|投石機]]卡片。',
        },
        {
          h: '石彈',
        },
        {
          p: '石彈對人、載具和建築的傷害，見[[article:damage|傷害計算器]]表中投石機這一行。木柵欄受到的和建築一樣：[[article:walls|木柵欄與柵門]]。',
        },
        {
          table: {
            head: ['建築', '生命值', '摧毀所需石彈', '1台投石機用時'],
            rows: [
              [
                '[[building:tower_00|一級箭塔]]',
                '{{hp.tower1}}',
                '{{stone.tower1}}',
                '{{stone.tower1Seconds}}',
              ],
              [
                '[[building:tower_01|二級箭塔]]',
                '{{hp.tower2}}',
                '{{stone.tower2}}',
                '{{stone.tower2Seconds}}',
              ],
              [
                '[[building:headquarters|大本營]]，維京人',
                '{{hp.hq}}',
                '{{stone.hq}}',
                '{{stone.hqSeconds}}',
              ],
            ],
            num: [1, 2, 3],
            foot: '法蘭克人大本營：{{hp.frankHq}}點生命值，{{stone.frankHq}}發石彈，{{stone.frankHqSeconds}}。',
          },
        },
        {
          h: '誰會被砸中',
        },
        {
          table: {
            head: ['石彈下方', '石彈'],
            rows: [
              ['敵人', '受傷'],
              ['己方人員、載具、建築、木柵欄', '受傷'],
              ['中立方和盟友', '受傷，不影響態度'],
              ['在大廳設定為和平的玩家', '避開'],
              ['兒童', '避開'],
              ['建築內的人', '避開'],
              ['樹木', '砸倒'],
            ],
          },
        },
        {
          h: '命中率',
        },
        {
          p: '命中率增長與弓手相同：[[article:aim|命中與射擊]]。在{{catapult.max}}格處，未命中的石彈偏離目標：0次命中時最多{{stone.spread.0}}格，25次{{stone.spread.25}}格，50次{{stone.spread.50}}格。石彈不會落到射程之外：本會飛出射程的石彈改為落在目標前方。命中{{aim.noSpreadPoints}}次起落在目標上。命中次數歸指揮官：每發造成損傷的石彈都算，打建築也算，但即使打中多個目標也只算一次。',
        },
        {
          h: '投石機的姿態',
        },
        {
          table: {
            head: ['姿態', '索敵位置', '半徑', '是否移動'],
            rows: [
              ['進攻', '自身周圍', '{{catapult.searchRadius}}', '是'],
              ['防禦', '駐守位置周圍', '{{catapult.searchRadius}}', '是，離駐守位置最多{{catapult.leash}}格'],
              ['無視', '駐守位置周圍', '{{catapult.min}}-{{catapult.max}}', '否'],
            ],
            foot: '新投石機為無視姿態。它只會主動攻擊看得見的目標。攻擊命令在任何姿態下都有效。',
          },
        },
        {
          list: [
            '在{{catapult.min}}-{{catapult.max}}格射程內，它先打箭塔、大本營、兵營、有人從裡面射擊的房屋和敵方投石機，再打弓箭手等射手，然後是其他士兵，最後才是其他房屋和人。',
            '不在無視姿態時，如果射程內沒有前兩類目標，{{catapult.priorityReach}}格內的這類目標會把它吸引過去：箭塔、大本營、兵營、有人從裡面射擊的房屋、敵方投石機，或弓手和其他遠程士兵。即使射程內還有其他士兵，或身邊圍著敵人，它也會駛過去。',
            '射程內沒有目標時，它會從近於{{catapult.min}}格的單個敵人身邊後撤；若有兩個或更多敵人這麼近，它就原地不動。目標遠於{{catapult.max}}格時，它會開到{{catapult.bandMin}}-{{catapult.max}}格處。',
            '只在靜止時射擊。互相接觸的投石機中只有一臺射擊：已經在那裡射擊的那一臺。其餘的會駛到空位上，沒有空位時就在原地等待。',
            '可以命令它射擊地面上的任意位置。只有下令它才會打木柵欄。',
          ],
        },
        {
          h: '什麼能摧毀投石機',
        },
        {
          table: {
            head: ['武器', '傷害', '摧毀所需命中數'],
            rows: [
              ['另一臺投石機', '{{stone.vehicle}}', '{{stone.vehicleKills}}'],
              ['矛、[[good:sword_long|長劍]]', '{{vs.catapult.spear}}', '{{vs.catapult.spearHits}}'],
              ['[[good:bow_long|長弓]]', '{{vs.catapult.longBow}}', '{{vs.catapult.longBowHits}}'],
              ['[[good:sword_short|短劍]]', '{{vs.catapult.shortSword}}', '{{vs.catapult.shortSwordHits}}'],
              [
                '撒拉遜人的[[good:sword_short|短劍]]',
                '{{vs.catapult.saracenShortSword}}',
                '{{vs.catapult.saracenShortSwordHits}}',
              ],
              ['[[good:bow_short|短弓]]', '{{vs.catapult.shortBow}}', '{{vs.catapult.shortBowHits}}'],
              ['拳頭', '{{vs.catapult.fist}}', '{{vs.catapult.fistHits}}'],
              ['建築射出的箭', '{{arrow.vehicle}}', '{{vs.catapult.arrowHits}}'],
            ],
            num: [1, 2],
            foot: '經驗對載具無效，攻擊者的護符有效。',
          },
        },
      ],
      see: ['article:vehicles', 'article:walls', 'article:aim', 'article:exp-combat', 'building:catapult'],
    },
  ],
};
