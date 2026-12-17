import type { ArticleGroup } from '../article.js';

export const SETTLERS: ArticleGroup = {
  group: '居民',
  items: [
    {
      id: 'needs',
      name: '需求',
      lead: '需求条降到{{need.drivePct}}%时，居民会丢下工作去补足。',
      blocks: [
        {
          p: '大厅选项“居民需求：关闭”会冻结所有需求条，也不会再有人挨饿。',
        },
        {
          h: '需求条',
        },
        {
          table: {
            head: ['需求条', '随时间下降', '工作时下降', '补充方式', '降到0%时'],
            rows: [
              [
                '体力',
                '{{need.drainMinutes}}分钟掉100%',
                '是',
                '[[article:food|进餐]]',
                '[[article:health|{{health.starveTime}}后死亡]]',
              ],
              [
                '耐力',
                '{{need.drainMinutes}}分钟掉100%',
                '是',
                '睡觉',
                '没有别的影响，步子从{{need.drivePct}}%起就已变慢',
              ],
              ['社交', '{{need.drainMinutes}}分钟掉100%', '否', '聊天', '无惩罚'],
              ['信仰', '否', '仅武器和护甲', '[[article:religion|祈祷]]', '不制作武器和护甲'],
            ],
            foot: '地图开始时每条需求随机为{{need.startMinPct}}-100%。没有[[good:shoes|鞋子]]时，走{{need.barefootSampleSteps}}步在道路上扣{{need.barefootRoadPct}}%体力，在陆地上扣{{need.barefootLandPct}}%，在最难走的地形上最多扣{{need.barefootMaxPct}}%，负重时翻倍。',
          },
        },
        {
          h: '阈值',
        },
        {
          figure: {
            id: 'need-bar',
            caption: '需求条各段的含义',
          },
        },
        {
          table: {
            head: ['数值', '发生什么'],
            rows: [
              ['{{need.criticalPct}}%', '发出体力、耐力或信仰通知。'],
              [
                '{{need.drivePct}}%',
                '做完手头动作后丢下工作。体力到此值时，干活走路途中也会停下，先吃自己搬运的食物。耐力到此值时，每步慢{{step.tiredExtra}}秒。',
              ],
              ['{{need.satedPct}}%', '居民在家先补耐力，再补体力，补到此值后出门。'],
              ['{{need.overfillPct}}%', '需求条上限。在家进餐或睡觉可以存下超过100%的部分。'],
            ],
          },
        },
        {
          h: '睡眠',
        },
        {
          table: {
            head: ['对象', '睡眠时长', '每次睡眠恢复耐力：在外', '在家'],
            rows: [
              ['男性', '{{sleep.manSeconds}}秒', '+{{sleep.manAwayPct}}%', '+{{sleep.manHomePct}}%'],
              [
                '[[job:woman|妇女]]',
                '{{sleep.womanSeconds}}秒',
                '+{{sleep.womanAwayPct}}%',
                '+{{sleep.womanHomePct}}%',
              ],
              ['商人、侦察兵（总按在家算）', '{{sleep.manSeconds}}秒', '+{{sleep.manHomePct}}%', '-'],
              ['士兵（无论睡在哪里）', '{{sleep.soldierSeconds}}秒', '+{{sleep.soldierPct}}%', '-'],
            ],
            num: [1, 2, 3],
          },
        },
        {
          h: '例外',
        },
        {
          table: {
            head: ['对象', '需求条'],
            rows: [
              ['婴儿、儿童', '没有。成年时每条都是100%。'],
              ['[[article:heroes|英雄]]', '没有。'],
              ['怪物、动物', '没有。'],
              ['士兵', '没有社交。'],
              ['车上乘客', '需求条不下降，生命值不变。'],
              [
                '船上乘客',
                '先喝随身带的饮品。船靠岸时上岸吃饭，在海上吃货舱里的食物。按在外睡觉，可以聊天。上岸后才去祈祷。',
              ],
            ],
          },
        },
        {
          h: '信仰与社交',
        },
        {
          p: '居民会一直祈祷，直到信仰到100%，或体力、耐力降到{{need.drivePct}}%。谁会祈祷、在哪里祈祷、能回多少：[[article:religion|信仰与神庙]]。',
        },
        {
          table: {
            head: ['活动', '时长', '效果'],
            rows: [
              ['聊天', '{{talk.shortSeconds}}-{{talk.longSeconds}}秒', '社交最多+{{talk.pct}}%。'],
              ['已婚者待在家里', '-', '社交100%。'],
            ],
            num: [1],
          },
        },
        {
          p: '孤单的居民会挑让村子少耽误工作的人聊天：最好是附近闲着的人，或同样想聊天的人。社交越低，他走得越远，也越会把不需要聊天的人从工作中叫走。在那之前，社交一旦低于{{need.passingChatPct}}%，他会在两件活之间和身边闲着或同样想聊天的人聊上一小段，最多走开几步。',
        },
      ],
      see: [
        'article:food',
        'article:health',
        'article:draughts',
        'article:religion',
        'article:walking',
        'article:stances',
      ],
    },
    {
      id: 'food',
      name: '饮食',
      lead: '食物包括面包、肉和鱼。在家吃的一餐，体力为{{home.factor}}倍。',
      blocks: [
        {
          h: '进餐效果',
        },
        {
          table: {
            head: ['食物', '在外体力', '在家体力', '社交'],
            rows: [
              ['[[good:bread|食物]]', '+{{meal.plainPct}}%', '+{{meal.plainHomePct}}%', '-'],
              [
                '[[good:candy|饼干]]',
                '+{{meal.candyPct}}%',
                '+{{meal.candyHomePct}}%',
                '+{{meal.candyCompanyPct}}%',
              ],
              ['成熟的灌木', '+{{meal.plainPct}}%', '-', '-'],
            ],
            num: [1, 2, 3],
            foot: '一餐{{meal.seconds}}秒，吃掉1份。士兵不在家吃饭，饼干对他和普通食物一样：+{{meal.plainPct}}%。',
          },
        },
        {
          p: '居民也吃工坊库存里的食物。在仓库先拿食物，然后拿饼干。',
        },
        {
          h: '在哪里吃',
        },
        {
          steps: [
            '自家存粮，住所门口最多{{reach.walk}}格远。',
            '{{reach.goods}}格内最近的仓库、工坊或地面堆垛，或{{reach.bushAtHand}}格内的成熟灌木。',
            '{{reach.goods}}格内最近的成熟灌木。',
            '居民走得到的任何地方最近的食物，包括较远的自家。',
          ],
        },
        {
          p: '别家的存粮和其他玩家的储备都吃不到，灌木不归任何人。[[article:roads|路标]]能扩大这些范围。低于[[article:hauling|最低库存]]的物资，没人会吃，也没人会拿回家。',
        },
        {
          h: '往家里运粮',
        },
        {
          steps: [
            '有已建成住所的[[job:woman|妇女]]先取最近的[[building:work_animal_farm|畜牧场]]里的[[good:meat|肉]]，否则取住所以外最近的食物。',
            '拿{{haul.carry}}份回家。',
            '家里有[[good:crockery|陶器]]时，每次运回都算{{haul.crockeryDelivery}}份存粮。',
          ],
        },
        {
          p: '妇女一直运，直到存粮满。存粮上限见[[article:family|家庭与住所]]。',
        },
      ],
      see: ['article:needs', 'article:family', 'article:gathering', 'good:bread', 'good:candy'],
    },
    {
      id: 'health',
      name: '生命与治疗',
      lead: '人有{{health.human}}点生命值，{{health.regenMinutes}}分钟可自动回满。',
      blocks: [
        {
          h: '生命值的增减',
        },
        {
          table: {
            head: ['来源', '变化', '条件', '{{health.human}}点生命值所需时间'],
            rows: [
              [
                '自动恢复',
                '+{{health.regenPerSecond}}/秒',
                '体力高于0%，战斗中也有效',
                '{{health.regenTime}}',
              ],
              [
                '[[article:religion|神庙光环]]',
                '+{{aura.perSecond}}/秒',
                '距[[building:work_temple|神庙]]{{aura.range}}格',
                '{{aura.time}}',
              ],
              ['饥饿', '-{{health.starvePerSecond}}/秒', '体力0%', '{{health.starveTime}}'],
            ],
            num: [1, 3],
            foot: '自动恢复和光环加起来是每秒{{aura.totalPerSecond}}。自动恢复到{{health.human}}为止，但光环可超上限治疗到{{aura.ceiling}}。',
          },
        },
        {
          p: '生命值到{{health.nearDeath}}时，游戏会通知该居民濒临死亡。',
        },
        {
          h: '治疗药水',
        },
        {
          list: [
            '[[good:potion_heal_small|小型治疗药水]]有{{draught.smallUses}}口，共{{draught.healSmallTotal}}点生命值。[[good:potion_heal_big|大型治疗药水]]有{{draught.bigUses}}口，共{{draught.healBigTotal}}点生命值。',
            '一击会让生命值降到{{draught.healBelow}}以下时，居民会立刻一口接一口地喝，直到生命值重新至少有{{draught.healBelow}}点，或者药水喝完。',
            '只要药水够抵消伤害，致命一击也杀不死。',
            '饿到生命值低于{{draught.healBelow}}时也会喝。',
          ],
        },
      ],
      see: ['article:draughts', 'article:needs', 'article:religion', 'good:potion_heal_small'],
    },
    {
      id: 'family',
      name: '家庭与住所',
      lead: '生一个孩子需要{{family.childFood}}份食物。',
      blocks: [
        {
          h: '分配住所',
        },
        {
          list: [
            '只有“分配住所”命令能给人住所。没人会自己搬进去，结婚也只会搬动配偶。',
            '一座住所能住几户，看等级表的“家庭”列，有[[good:furniture|家具]]时更多。住满后命令无效。',
            '重新分配会搬走全家：本人、配偶和未成年的孩子。',
          ],
        },
        {
          h: '结婚',
        },
        {
          list: [
            '结婚要下“结婚”命令。',
            '命令把居民和最近的异性成人配对，须同一民族、同一玩家。妇女优先选有职业的男人，其次才是平民。',
            '对象必须在该居民的[[article:roads|路标]]范围内。找不到对象时命令作废，显示“无人可婚”。',
            '士兵、英雄、侦察兵，以及被派往[[building:barracks|兵营]]或[[building:school|学校]]的居民不能结婚。',
            '夫妇住在妻子家。妻子没有住所时住在丈夫家。',
          ],
        },
        {
          h: '成长',
        },
        {
          table: {
            head: ['阶段', '年龄', '出生后'],
            rows: [
              ['婴儿', '不满{{age.childYears}}岁', '0-{{age.childTime}}'],
              ['儿童', '{{age.childYears}}-{{age.adultYears}}岁', '{{age.childTime}}-{{age.adultTime}}'],
              ['成人', '{{age.adultYears}}岁起', '{{age.adultTime}}起'],
            ],
            foot: '一岁等于{{age.yearSeconds}}秒，居民面板按整岁显示年龄。儿童在家附近活动。成年后男孩成为[[job:civilian|平民]]，女孩成为[[job:woman|妇女]]。没有人会老死。',
          },
        },
        {
          h: '住所等级',
        },
        {
          figure: {
            id: 'home-levels',
            caption: '住所等级',
          },
        },
        {
          data: 'homes',
        },
        {
          p: '存粮的食物和饼干分开计算：一级民居可存{{home.larder}} + {{home.candyLarder}}份。居民可以住在同一玩家其他民族的住所里。',
        },
        {
          h: '家中用品',
        },
        {
          table: {
            head: ['物资', '起始等级', '效果', '1份可用', '妇女补货线'],
            rows: [
              [
                '[[good:crockery|陶器]]',
                '1级民居',
                '每次运粮算{{haul.crockeryDelivery}}份',
                '{{home.crockeryDeliveries}}次运粮',
                '{{home.crockeryFetchBelow}}',
              ],
              [
                '[[good:furniture|家具]]',
                '1级民居',
                '可多住几户家庭',
                '{{home.furnitureChildren}}个孩子、{{home.furnitureSleeps}}次睡眠或{{home.furnitureMeals}}顿饭',
                '缺少备用家具时',
              ],
              [
                '[[good:holy_oil|油]]',
                '3级民居',
                '[[article:religion|圣火]]：可在屋前祈祷',
                '{{oil.burnTime}}',
                '{{home.oilFetchBelow}}',
              ],
            ],
            num: [4],
            foot: '陶器和油每种最多存{{home.wareUnits}}份。民居能多住几户家庭，就备存几件家具。油一直燃烧，没人祈祷时也一样。',
          },
        },
        {
          list: [
            '一件家具可多住一户家庭，最多住到等级表“有家具时”列的数量。最后搬进来的家庭算多住的家庭。只要玩家允许使用家具，这些名额就一直有效。',
            '每户多住的家庭消耗自己的那件家具：怀上孩子、在家睡觉和从存粮里吃饭都会用掉一些。其他家庭不消耗家具。一件用完后，这户家庭从民居的存货里取下一件。',
          ],
        },
        {
          p: '在住所面板可以为全聚落关闭陶器、家具的使用和油的运送。已存入的油继续燃烧。',
        },
        {
          h: '谁会失去住所',
        },
        {
          table: {
            head: ['对象', '结果'],
            rows: [
              ['鳏夫', '孩子成年或夭折后失去住所。'],
              ['寡妇', '留在家中。'],
              ['成年子女', '成年时失去住所。'],
              [
                '超出基础户数的家庭',
                '自己的家具用完而民居没有存货时，或玩家禁止家具时搬走，游戏会显示“搬出”。开启“组建家庭”时，[[article:assistant|助手]]会把它安排到有空位的住所。',
              ],
              ['商人、侦察兵、士兵', '住所留给家人，但他本人不在家吃住。'],
            ],
          },
        },
      ],
      see: [
        'article:food',
        'article:religion',
        'article:assistant',
        'building:home_level_00',
        'good:crockery',
        'good:furniture',
      ],
    },
    {
      id: 'assistant',
      name: '助手',
      lead: '计数器用来下订单：还要生几个孩子、再训练几名新兵。订单每完成一次，计数器就减少。开关把库存装备发下去。',
      blocks: [
        {
          h: '计数器',
        },
        {
          table: {
            head: ['计数器', '带来', '执行者', '何时减少', '可设为∞'],
            rows: [
              ['女儿', '女孩', '有住所的已婚妇女', '出生时', '否'],
              ['儿子', '男孩', '有住所的已婚妇女', '出生时', '是'],
              ['徒手士兵', '新兵', '[[job:civilian|平民]]', '训练完成后', '是'],
              ['剑兵、矛兵、弓箭手', '武器，然后新兵', '徒手士兵，然后平民', '拿到武器时', '是'],
            ],
            foot: '计数器可设为0到{{assistant.counterMax}}。对单个人下的命令优先于助手。武器和护甲的顺序见[[article:equip|士兵装备]]。',
          },
        },
        {
          h: '开关',
        },
        {
          table: {
            head: ['开关', '初始', '发给谁'],
            rows: [
              ['[[good:shoes|鞋子]]', '关', '成年男性'],
              ['铁质工具、木质工具', '关', '除士兵、[[job:scout|侦察兵]]和平民外的所有在职者'],
              ['铁质工具：替换木质工具', '开', '拿着木质工具的在职者，前提是铁质工具开关已开'],
              ['[[good:mead|蜂蜜酒]]', '关', '平民、工人、士兵'],
              ['营养药水、耐力药水、治疗药水', '关', '平民、工人、士兵'],
              ['护符：营养、耐力、力量、防御、精准、疾风', '关', '平民、工人、士兵'],
              ['学校毕业生自动分配到工坊', '关', '[[building:school|学校]]毕业生'],
              ['采集者自动移动旗帜', '关', '插了旗的[[job:collector|采集者]]'],
              ['组建家庭', '关', '无家的妇女、有住所的妇女、搬出去的家庭'],
            ],
            foot: '饮品和护符可用“平民”（无职业）、“工人”和“士兵”按钮选择发放对象；三个都关时，整个开关即为关。关掉不会收回已发的东西。关着的开关对应的货物在仓库里、又有人缺它时，会有通知提醒你；采集者的旗帜旁采空时，会提醒旗帜开关。',
          },
        },
        {
          h: '生育',
        },
        {
          list: [
            '先生女儿，再生儿子。所以女儿计数器不能设为∞，否则永远生不出儿子。',
            '计数器为3时，最多3对夫妇同时等着生孩子。',
          ],
        },
        {
          h: '家庭',
        },
        {
          list: [
            '开启“组建家庭”后，无家可归的成年[[job:woman|妇女]]会搬进她能走到的、最近的有空位的住所。',
            '有住所的妇女在有单身男人时会收到“结婚”命令。助手不会让无家可归的妇女结婚。',
            '因缺少[[good:furniture|家具]]而搬出的家庭也会搬到空位上，有家具的空位也算：[[article:family|家庭与住所]]。',
          ],
        },
        {
          h: '征兵去兵营',
        },
        {
          list: [
            '只有没工作、闲着的未婚成年平民才去兵营。助手不会把人从工作中抽走。',
            '剑兵、矛兵或弓箭手计数器优先武装范围内有武器可拿的徒手士兵。之后他会到最近的兵营集合。',
            '只有兵营范围内的仓库里有这类武器留给他时，这类计数器才会征新兵。武器用完的新兵会转到另一个他能拿到武器的计数器。',
          ],
        },
        {
          table: {
            head: ['征兵停止的原因', '解决办法'],
            rows: [
              ['没有建成的[[building:barracks|兵营]]', '建完兵营。'],
              ['没有空闲平民', '手动派人去兵营。'],
              ['徒手士兵在等这类武器', '提供武器。在此之前他占着新兵的名额。'],
              ['兵营范围内的仓库没有这类武器', '制造武器，或把它运近一些。'],
            ],
            foot: '去兵营路上的新兵已计入计数器。',
          },
        },
        {
          h: '发放',
        },
        {
          list: [
            '助手不给妇女、儿童和[[article:heroes|英雄]]发东西。箭塔驻军只发[[good:mead|蜂蜜酒]]。',
            '低于[[article:hauling|最低库存]]的物资助手不会发放。',
            '它会补空位，铁质工具先于木质工具。开了“替换木质工具”后，它还会让拿着木质工具的在职者去换铁质工具：[[article:tools|工具]]。其他东西它不会换成更好的。',
            '每个居民有{{amulet.slots}}个饮品和护符栏位：[[article:draughts|饮品与护符]]。',
          ],
        },
        {
          h: '毕业生',
        },
        {
          list: [
            '毕业生去本职业的空缺，在建的工坊也算。建好的工坊优先于工地，还没有本职业工人的工坊优先于已有人的，其次是能做他所学产品的工坊，条件相同时去最近的。',
            '没有空缺就在学校旁等待。助手不给[[job:collector|采集者]]、[[job:hunter|猎人]]、[[job:fisher|渔夫]]和士兵分配工作。',
          ],
        },
        {
          p: '采集者如何自己移动旗帜：[[article:work-flag|工作旗帜]]。',
        },
        {
          p: '“臣民”窗口显示有多少居民缺少住所、工作、工具、鞋子、配偶、孩子、武器或蜂蜜酒。',
        },
      ],
      see: [
        'article:family',
        'article:equip',
        'article:draughts',
        'article:tools',
        'article:work-flag',
        'building:barracks',
      ],
    },
    {
      id: 'draughts',
      name: '饮品与护符',
      lead: '药水居民原地饮用，手上的事不停。喝蜂蜜酒时会像吃饭一样在路上停下来。护符不会耗损。',
      blocks: [
        {
          h: '饮品',
        },
        {
          table: {
            head: ['饮品', '口数', '每口效果', '何时饮用'],
            rows: [
              [
                '[[good:mead|蜂蜜酒]]',
                '{{draught.meadUses}}',
                '体力+{{draught.meadPct}}%，耐力+{{draught.meadPct}}%',
                '体力或耐力降到{{need.drivePct}}%',
              ],
              [
                '[[good:potion_food_small|小型]] / [[good:potion_food_big|大型营养药水]]',
                '{{draught.smallUses}} / {{draught.bigUses}}',
                '体力+{{draught.potionPct}}%',
                '体力降到{{need.drivePct}}%',
              ],
              [
                '[[good:potion_stamina_small|小型]] / [[good:potion_stamina_big|大型耐力药水]]',
                '{{draught.smallUses}} / {{draught.bigUses}}',
                '耐力+{{draught.potionPct}}%',
                '耐力降到{{need.drivePct}}%',
              ],
            ],
            num: [1],
            foot: '治疗药水：[[article:health|生命与治疗]]。',
          },
        },
        {
          h: '护符',
        },
        {
          table: {
            head: ['护符', '效果', '触发时机'],
            rows: [
              [
                '[[good:amulet_food|营养护符]]',
                '体力+{{amulet.needPct}}%',
                '每次体力降到{{need.drivePct}}%时',
              ],
              [
                '[[good:amulet_stamina|耐力护符]]',
                '耐力+{{amulet.needPct}}%',
                '每次耐力降到{{need.drivePct}}%时',
              ],
              ['[[good:amulet_strength|力量护符]]', '造成伤害×{{amulet.strengthFactor}}', '每次攻击'],
              [
                '[[good:amulet_crithit|精准护符]]',
                '{{amulet.critChancePct}}%几率伤害×{{amulet.critFactor}}',
                '每次攻击',
              ],
              ['[[good:amulet_defense|防御护符]]', '受到伤害×{{amulet.defenseFactor}}', '每次受击'],
              ['[[good:amulet_speed|疾风护符]]', '每步快{{step.amuletSaved}}秒', '每一步'],
            ],
          },
        },
        {
          h: '同时佩戴',
        },
        {
          list: [
            '相同护符第二枚无效。',
            '不同护符同时生效：力量加精准，触发时×{{amulet.comboFactor}}。',
            '暴击可以在被击中的敌人出手前打断其攻击，并使其眩晕{{amulet.stunSeconds}}秒。几率为{{amulet.stunBasePct}}%加上这一击夺走的生命值百分比。对载具无效。',
            '有营养护符的居民从不去吃饭，有耐力护符的从不去睡觉。',
          ],
        },
        {
          h: '谁能佩戴',
        },
        {
          table: {
            head: ['对象', '可携带'],
            rows: [
              ['成年男性', '饮品和护符共{{amulet.slots}}个栏位，任何职业都一样。'],
              ['妇女、儿童', '无。'],
            ],
            foot: '英雄能带什么：[[article:heroes|英雄]]。',
          },
        },
      ],
      see: ['article:needs', 'article:health', 'article:heroes', 'article:damage', 'article:walking'],
    },
  ],
};
