import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '检查',
  summary: '游戏能否载入地图，以及哪些地方值得修改。',
  previous: '上一个',
  next: '下一个',
  previousTip: '上一个问题（Shift + F4）',
  nextTip: '下一个问题（F4）',
  at: '第 {at} 个，共 {count} 个',
  listed: '列表中共 {count} 个',
  withEach: '{position} · {each}',
  each: '第 {at} 个，共 {count} 个',
  none: '没有问题',
  sections: {
    blocks: { title: '无法游戏', note: '在你修正之前，游戏不会载入这张地图。' },
    warning: { title: '值得检查', note: '游戏会载入地图。如果本该如此，请把这条提示标为“有意为之”。' },
    todo: { title: '第一次游戏前要做的事', note: '这些不是错误，只是新地图的后续步骤。' },
    intended: { title: '有意为之', note: '它们不计入提示。标记保存在地图中。' },
  },
  sectionLabel: '{title}：{count}',
  stage: '{stage}阶段',
  intended: '有意为之',
  intendedAll: '有意为之（全部）',
  intendedTip: '它会以暗色留在列表中，不再计入提示',
  intendedAllTip: '一次标记所有这些提示。它们会以暗色留在列表中，不再计入提示',
  unmark: '取消标记',
  unmarkAll: '取消标记（全部）',
  showEach: '逐个显示（{count}）',
  foldEach: '收起列表',
  clear: '没有需要修正的地方。这张地图已经可以游玩了。',
  trail: '检查：第 {at} 个，共 {count} 个',
  trailFixed: '检查：已修正，列表中还有 {count} 个',
  trailIntended: '检查：有意为之，列表中还有 {count} 个',
  jumped: '第 {at} 个，共 {count} 个：{problem}',
  jumpedNoPlace: '第 {at} 个，共 {count} 个：{problem}（地图上没有位置）',
  backToList: '返回列表',
  nothingToFix: '没有需要修正的地方。',
  foot: {
    note: '包含地图的文件，可以发给别人或留作副本。在房间中游戏时不必发送：房间会自动把地图传给玩家。',
    draftNote: {
      one: '保存到文件始终可行。现在会生成草稿：编辑器能打开它，游戏会在列表中以灰色显示它并注明原因，因为有 {count} 个问题导致无法游戏。',
      few: '保存到文件始终可行。现在会生成草稿：编辑器能打开它，游戏会在列表中以灰色显示它并注明原因，因为有 {count} 个问题导致无法游戏。',
      many: '保存到文件始终可行。现在会生成草稿：编辑器能打开它，游戏会在列表中以灰色显示它并注明原因，因为有 {count} 个问题导致无法游戏。',
    },
    save: '保存到文件',
    saveDraft: '保存到文件（草稿）',
    tip: '一个包含整张地图的文件，连同它的子地图、图片和录音。',
  },
  steps: {
    intended: '标记为“有意为之”',
    unmarked: '取消“有意为之”标记',
  },
  intendedFull: '地图放不下更多“有意为之”标记。请先取消一个，再标记新的。',
  moreLinks: '还有 {count} 个：用 F4 或“下一个”逐个查看。',
  notRun: '检查游戏能否载入地图的步骤没有运行。列表显示的是编辑器自己检查的内容；下次修改后会再试。',
  omitted: '游戏只列出了部分提示，至少还有 {count} 条没有列出。修正列表中的这些，后面的就会出现。',
  fix: {
    rule: '打开规则 #{number}',
    namedRule: '打开规则 #{number}“{label}”',
    fill: {
      conditions: '补全规则 #{number}：条件 {index}',
      actions: '补全规则 #{number}：动作 {index}',
    },
    line: {
      conditions: '打开规则 #{number}：条件 {index}',
      actions: '打开规则 #{number}：动作 {index}',
    },
    group: '打开群组 {number}',
    namedGroup: '打开群组“{label}”',
    place: '显示地点（{x}, {y}）',
    namedPlace: '显示地点“{label}”',
    seat: '显示玩家 {seat}',
    players: '打开玩家',
    unit: '在地图上显示',
    text: '显示文本',
    page: '打开简报页',
    missingTexts: '显示缺少的文本',
    description: '撰写简介',
    mode: '打开“其他地图的模式”',
    file: '显示文件',
    map: '在地图上显示',
    ending: '设置游戏如何结束',
    plan: '显示玩家 {seat} 的电脑计划',
    fillPlan: '补全玩家 {seat} 的电脑计划',
  },
  problems: {
    players: {
      unlistedSeat: '地图指向了不存在的玩家 {seat}。游戏会跳过与该玩家有关的一切。',
      addPlayers: '添加玩家：这张地图上还没有可以游戏的玩家。',
      placeStarts: '放置玩家的起点：每位玩家开局时所在、带有大本营的地方。',
      subMapWithoutPlayers: {
        one: '{count} 张子地图还没有玩家：请添加要在其中游戏的玩家。',
        few: '{count} 张子地图还没有玩家：请添加要在其中游戏的玩家。',
        many: '{count} 张子地图还没有玩家：请添加要在其中游戏的玩家。',
      },
      computerWithoutUnit: {
        one: '{count} 个由电脑控制的玩家没有任何单位，也没有规则提到：在对局中什么也不会做。',
        few: '{count} 个由电脑控制的玩家没有任何单位，也没有规则提到：在对局中什么也不会做。',
        many: '{count} 个由电脑控制的玩家没有任何单位，也没有规则提到：在对局中什么也不会做。',
      },
      noHeadquarters: {
        one: '{count} 个可由人类扮演的玩家在遭遇战中有单位，却没有大本营，而对局通常从大本营开始。',
        few: '{count} 个可由人类扮演的玩家在遭遇战中有单位，却没有大本营，而对局通常从大本营开始。',
        many: '{count} 个可由人类扮演的玩家在遭遇战中有单位，却没有大本营，而对局通常从大本营开始。',
      },
      closedWithUnits:
        '玩家 {seat}（{seatName}）已关闭，但在地图上有单位（{units}）。这些都不会出现在对局中。',
      closedNamedByRules:
        '玩家 {seat}（{seatName}）已关闭，但有规则使用它（{rules}）。这些规则找不到它的人和建筑。',
      defendWithoutCap:
        '在玩家 {seat}（{seatName}）的计划中，任务 {task} 用至少 {min} 名士兵防守一个区域且没有上限，而游戏不会给这样的防守分配任何人。请设置它的最多士兵，或把最少士兵设为 0。',
      bandLeastPastMost:
        '在玩家 {seat}（{seatName}）的计划中，任务 {task} 至少需要 {min} 名士兵而最多只要 {max} 名，因此游戏不会给它分配任何人。请把最少士兵设为不高于最多士兵。',
      offerAtNoComputer:
        '玩家 {seat}（{seatName}）有交易报价，但游戏只在电脑控制的玩家的建筑里交易：这些报价不起作用。',
      foreignBuildings:
        '玩家 {seat}（{seatName}）拥有其他民族建筑套组的建筑（{buildings}）。游戏会放置这些建筑，他的人也会在里面工作，但在“职业发展”开启时（默认如此），该玩家无法升级它们。所有民族共用的建筑套组不计在内。',
      startApart: {
        one: '{count} 个起点与大多数起点不在同一块陆地上：那里的人无法步行到达其他起点。',
        few: '{count} 个起点与大多数起点不在同一块陆地上：那里的人无法步行到达其他起点。',
        many: '{count} 个起点与大多数起点不在同一块陆地上：那里的人无法步行到达其他起点。',
      },
      startOnScrap: {
        one: '{count} 个起点位于一小块走不出去的陆地上。',
        few: '{count} 个起点位于一小块走不出去的陆地上。',
        many: '{count} 个起点位于一小块走不出去的陆地上。',
      },
    },
    rules: {
      repeatWithoutPause: {
        one: '{count} 条规则重复时没有自己的间隔，所以只要条件成立，每隔几秒就会触发。',
        few: '{count} 条规则重复时没有自己的间隔，所以只要条件成立，每隔几秒就会触发。',
        many: '{count} 条规则重复时没有自己的间隔，所以只要条件成立，每隔几秒就会触发。',
      },
      randomCountPastRules: {
        one: '{count} 个动作要抽取的规则多于它列出的：它会不经抽取直接启用所有列出的规则。',
        few: '{count} 个动作要抽取的规则多于它列出的：它会不经抽取直接启用所有列出的规则。',
        many: '{count} 个动作要抽取的规则多于它列出的：它会不经抽取直接启用所有列出的规则。',
      },
      placeOffMap: {
        one: '{count} 个地点位于地图之外：使用它们的规则在那里什么也找不到。',
        few: '{count} 个地点位于地图之外：使用它们的规则在那里什么也找不到。',
        many: '{count} 个地点位于地图之外：使用它们的规则在那里什么也找不到。',
      },
      chestWithoutContents:
        '一条规则放置了未指定内容的箱子“{name}”：打开后得到其大小数字所代表的内容，或者什么也得不到。',
      endingFolderGone: '编辑器为游戏结束方式写下的规则文件夹不见了：“游戏如何结束”的选项不再有对应的规则。',
      noWayToWin: '游戏执行的规则中没有一条会带来胜利：游戏会载入地图，但没有人能赢。',
      endingWaiting: '游戏结束方式在等待玩家：等地图上有了人类玩家和对手，它的规则才会写入。',
      endingOutdated: '游戏结束的规则是为另一种地图或与现在不同的玩家写的：请重新选择结束方式。',
      victoryOffMultiplayer:
        '这张地图不是遭遇战，却有目标表中的行：游戏只在遭遇战中读取这些行，所以这里只由规则决定对局如何结束。',
      neverSwitchedOn: {
        one: '{count} 条规则开局时未启用，也没有其他规则启用：永远不会触发。',
        few: '{count} 条规则开局时未启用，也没有其他规则启用：永远不会触发。',
        many: '{count} 条规则开局时未启用，也没有其他规则启用：永远不会触发。',
      },
      anyWithoutConditions: {
        one: '{count} 条规则等待“任一条件成立”，却没有任何条件：永远不会触发。',
        few: '{count} 条规则等待“任一条件成立”，却没有任何条件：永远不会触发。',
        many: '{count} 条规则等待“任一条件成立”，却没有任何条件：永远不会触发。',
      },
      pauseUnpaced: {
        one: '{count} 条规则会重复，但最后一个时间条件只有在“所有条件同时成立”时才会暂停重复：这里不会暂停。',
        few: '{count} 条规则会重复，但最后一个时间条件只有在“所有条件同时成立”时才会暂停重复：这里不会暂停。',
        many: '{count} 条规则会重复，但最后一个时间条件只有在“所有条件同时成立”时才会暂停重复：这里不会暂停。',
      },
      untaggedGroup: {
        one: '有 {count} 行规则中的动作作用于从未分组的单位：移除、移交、派遣、移动、重建、重新分组、装备它们，给它们放入货物，或改变它们的行为或叠加层。这几乎是所有玩家中该类的全部单位，玩家字段也不会缩小这个范围。',
        few: '有 {count} 行规则中的动作作用于从未分组的单位：移除、移交、派遣、移动、重建、重新分组、装备它们，给它们放入货物，或改变它们的行为或叠加层。这几乎是所有玩家中该类的全部单位，玩家字段也不会缩小这个范围。',
        many: '有 {count} 行规则中的动作作用于从未分组的单位：移除、移交、派遣、移动、重建、重新分组、装备它们，给它们放入货物，或改变它们的行为或叠加层。这几乎是所有玩家中该类的全部单位，玩家字段也不会缩小这个范围。',
      },
      emptyGroupDied: {
        one: '{count} 个条件在等待一个永远不会有任何东西进入的群组消失：这些条件从对局开始就成立。',
        few: '{count} 个条件在等待一个永远不会有任何东西进入的群组消失：这些条件从对局开始就成立。',
        many: '{count} 个条件在等待一个永远不会有任何东西进入的群组消失：这些条件从对局开始就成立。',
      },
      tributeWithoutGoods: {
        one: '{count} 项贡品开启时没有物资：开启后没有任何规则为其索要物资，因此它立即算作已支付。',
        few: '{count} 项贡品开启时没有物资：开启后没有任何规则为其索要物资，因此它们立即算作已支付。',
        many: '{count} 项贡品开启时没有物资：开启后没有任何规则为其索要物资，因此它们立即算作已支付。',
      },
      signalUnheard: {
        one: '{count} 个信号发给了电脑计划并不等待它的玩家：游戏会丢弃它。',
        few: '{count} 个信号发给了电脑计划并不等待它们的玩家：游戏会丢弃它们。',
        many: '{count} 个信号发给了电脑计划并不等待它们的玩家：游戏会丢弃它们。',
      },
      countUngroups: {
        one: '{count} 处计数会把计入的单位移出所有群组，而该玩家有放置在群组中的此类单位：检查条件时它们就会离开群组。选择“只计数”可保留群组。',
        few: '{count} 处计数会把计入的单位移出所有群组，而这些玩家有放置在群组中的此类单位：检查条件时它们就会离开群组。选择“只计数”可保留群组。',
        many: '{count} 处计数会把计入的单位移出所有群组，而这些玩家有放置在群组中的此类单位：检查条件时它们就会离开群组。选择“只计数”可保留群组。',
      },
      readsItself: {
        one: '{count} 条规则在等待自己成立：游戏无法判断它，因此它永远不会触发。',
        few: '{count} 条规则在等待自己成立：游戏无法判断它，因此它永远不会触发。',
        many: '{count} 条规则在等待自己成立：游戏无法判断它，因此它永远不会触发。',
      },
      movedWithinArea: {
        one: '{count} 处“从区域移出”的终点位于该区域之内：此时游戏不会移动任何人。请选择区域之外的点。',
        few: '{count} 处“从区域移出”的终点位于该区域之内：此时游戏不会移动任何人。请选择区域之外的点。',
        many: '{count} 处“从区域移出”的终点位于该区域之内：此时游戏不会移动任何人。请选择区域之外的点。',
      },
      travelOnMultiplayer: {
        one: '{count} 个动作会前往另一张地图，而多人房间无法开始这样的地图。请删除它，或把地图移出多人游戏列表。',
        few: '{count} 个动作会前往另一张地图，而多人房间无法开始这样的地图。请删除它，或把地图移出多人游戏列表。',
        many: '{count} 个动作会前往另一张地图，而多人房间无法开始这样的地图。请删除它，或把地图移出多人游戏列表。',
      },
      unusedPlace: {
        one: '{count} 个地点没有被任何规则或电脑计划使用：可能是删除规则后留下的。',
        few: '{count} 个地点没有被任何规则或电脑计划使用：可能是删除规则后留下的。',
        many: '{count} 个地点没有被任何规则或电脑计划使用：可能是删除规则后留下的。',
      },
      unusedGroup: {
        one: '{count} 个群组没有被任何规则或电脑计划使用：属于这些群组在对局中不会改变任何东西。',
        few: '{count} 个群组没有被任何规则或电脑计划使用：属于这些群组在对局中不会改变任何东西。',
        many: '{count} 个群组没有被任何规则或电脑计划使用：属于这些群组在对局中不会改变任何东西。',
      },
    },
    texts: {
      missingMainLanguage: {
        one: '{count} 条文本没有地图语言的版本：玩家会看到其他语言的版本，或者什么也看不到。',
        few: '{count} 条文本没有地图语言的版本：玩家会看到其他语言的版本，或者什么也看不到。',
        many: '{count} 条文本没有地图语言的版本：玩家会看到其他语言的版本，或者什么也看不到。',
      },
      unusedFile: {
        one: '地图的 {count} 个文件没有在任何地方使用，但仍计入文件上限。',
        few: '地图的 {count} 个文件没有在任何地方使用，但仍计入文件上限。',
        many: '地图的 {count} 个文件没有在任何地方使用，但仍计入文件上限。',
      },
      writeDescription: '为地图列表添加一段简短的地图简介。',
      missingTranslations: {
        one: '缺少 {count} 条{language}文本：玩家会看到{fallback}版本。',
        few: '缺少 {count} 条{language}文本：玩家会看到{fallback}版本。',
        many: '缺少 {count} 条{language}文本：玩家会看到{fallback}版本。',
      },
    },
    terrain: {
      unknownMaterial: '地图使用了这个游戏版本不认识的地面“{name}”：编辑器不会为它选择图案和地面衔接。',
      unknownPattern:
        '地图使用了这个游戏版本不认识的地面图案“{name}”：游戏会以别的样子显示这些地块，人们会像在普通陆地上一样在上面行走。',
      unknownTransition: '地图使用了这个游戏版本不认识的地面衔接“{name}”：游戏不会绘制它。',
    },
    objects: {
      unknownObjectType: '地图放置了这个游戏版本不认识的物体“{name}”：游戏不会放置它。',
      chestWithoutContents: '箱子“{name}”没有指定内容：打开后得到其等级数字所代表的内容，或者什么也得不到。',
      fishOffWater: {
        one: '{count} 个鱼群位于水域之外：渔夫无法捕捞。',
        few: '{count} 个鱼群位于水域之外：渔夫无法捕捞。',
        many: '{count} 个鱼群位于水域之外：渔夫无法捕捞。',
      },
      unitOffLand: {
        one: '{count} 个单位站在水上或无法行走的地面上：它们在对局中会被困住。',
        few: '{count} 个单位站在水上或无法行走的地面上：它们在对局中会被困住。',
        many: '{count} 个单位站在水上或无法行走的地面上：它们在对局中会被困住。',
      },
      ignoredLink: {
        one: '{count} 人的住所或工作会被游戏忽略：住所不是住宅、工作地点是住宅、职业不符、属于其他玩家、建筑已满或未知。',
        few: '{count} 人的住所或工作会被游戏忽略：住所不是住宅、工作地点是住宅、职业不符、属于其他玩家、建筑已满或未知。',
        many: '{count} 人的住所或工作会被游戏忽略：住所不是住宅、工作地点是住宅、职业不符、属于其他玩家、建筑已满或未知。',
      },
      houseInWater: {
        one: '{count} 座建筑立在水里或门在水里：游戏不会放置它。',
        few: '{count} 座建筑立在水里或门在水里：游戏不会放置它们。',
        many: '{count} 座建筑立在水里或门在水里：游戏不会放置它们。',
      },
    },
    check: {
      staleMark: {
        one: '{count} 个“有意为之”标记针对的东西已不在地图上：它们不再标记任何东西。',
        few: '{count} 个“有意为之”标记针对的东西已不在地图上：它们不再标记任何东西。',
        many: '{count} 个“有意为之”标记针对的东西已不在地图上：它们不再标记任何东西。',
      },
    },
    blocks: {
      emptyField: {
        one: '规则中有 {count} 个空的“{field}”字段（含此类字段的规则：{subjects} 条）。补全之前，游戏不会载入地图。',
        few: '规则中有 {count} 个空的“{field}”字段（含此类字段的规则：{subjects} 条）。补全之前，游戏不会载入地图。',
        many: '规则中有 {count} 个空的“{field}”字段（含此类字段的规则：{subjects} 条）。补全之前，游戏不会载入地图。',
      },
      emptyPlanField: {
        one: '玩家 {seat}（{seatName}）的电脑计划有 {count} 个空字段。补全之前，游戏不会载入地图。',
        few: '玩家 {seat}（{seatName}）的电脑计划有 {count} 个空字段。补全之前，游戏不会载入地图。',
        many: '玩家 {seat}（{seatName}）的电脑计划有 {count} 个空字段。补全之前，游戏不会载入地图。',
      },
    },
  },
  conversion: {
    noScript: '地图没有脚本：没有玩家、建筑、人物或规则。',
    noTexts: '地图没有文本：没有简介、规则文本或简报页。',
    lostRows: '原版中地图格式无法容纳的行，已略去；地图可能因此玩起来不同：{count}。',
    resolvedLines:
      '转换时被略去或替换的规则行：游戏无法执行的动作已略去，游戏总是同样判断的条件已保存为“立即”或“永不”：{count}。',
    unreadSeatRows:
      '关于玩家的行，因游戏不会使用而略去（地图上没有的玩家的名称或标志、与非玩家的关系、禁止游戏中没有的东西、重复的电脑条件）：{count}。',
    skippedUnits:
      '与游戏一样略去的建筑、人物和动物（游戏数据中没有其名称，或位于地图之外或已被占用的位置）：{count}。',
    droppedDetails:
      '与游戏一样略去的建筑和人物细节（游戏不认识的物资，或与地图上不存在之物的关联）：{count}。',
    missingTexts: '规则提到但地图文件夹中没有的文本，保持为空：{count}。',
    missingPages: '规则打开但地图文件夹中没有的简报页，保持为空：{count}。',
  },
} as const satisfies EditorMessages['check'];
