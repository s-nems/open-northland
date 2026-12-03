export const chsRefusedMap = {
  draftTag: '草稿',
  newerTag: '来自较新版本的游戏',
  title: '游戏不会载入这张地图。',
  newerTitle: '这张地图暂时还不能玩。',
  draftNote: '这是地图编辑器中的草稿：在编辑器里修好它，它就会作为普通地图回到列表中。',
  openInEditor: '在编辑器中打开',
  cannotPlay: '游戏不会载入这张地图',
  reasons: {
    assetTooLarge: '地图中的某张图片或某段录音太大。',
    tooLarge: '地图太大，游戏无法载入。',
    missingFiles: '地图缺少部分文件。',
    damaged: '地图文件已损坏。',
    tooManySubMaps: '地图的子地图多于游戏能载入的数量（{max}）。',
    newer: '用 {release} 版本制作。请更新游戏后再玩。',
    newerUnnamed: '用较新版本的游戏制作。请更新游戏后再玩。',
    mixedFormats: '地图文件来自不同版本的游戏。',
    unliftable: '地图用较旧版本的游戏制作，无法转换到当前版本。',
    emptyField: '地图规则中还有未填写的字段。',
    dangling: '地图指向了其中已不存在的内容。',
    wrongGroupKind: '地图的一条规则在需要{expected}群组的地方指定了{found}群组。',
    groupKinds: { people: '人员', vehicles: '载具', buildings: '建筑', animals: '动物' },
    subMapStartsItself: '某张子地图会启动它自己。',
    subMapCycle: '子地图相互启动，永无止境。',
    missingNames: {
      tribe: {
        one: '地图使用了此版本游戏中没有的部族：{names}。',
        many: '地图使用了此版本游戏中没有的部族：{names}。',
      },
      species: {
        one: '地图使用了此版本游戏中没有的动物：{names}。',
        many: '地图使用了此版本游戏中没有的动物：{names}。',
      },
      profession: {
        one: '地图使用了此版本游戏中没有的职业：{names}。',
        many: '地图使用了此版本游戏中没有的职业：{names}。',
      },
      monster: {
        one: '地图使用了此版本游戏中没有的怪物：{names}。',
        many: '地图使用了此版本游戏中没有的怪物：{names}。',
      },
      hero: {
        one: '地图使用了此版本游戏中没有的英雄：{names}。',
        many: '地图使用了此版本游戏中没有的英雄：{names}。',
      },
      good: {
        one: '地图使用了此版本游戏中没有的货物：{names}。',
        many: '地图使用了此版本游戏中没有的货物：{names}。',
      },
      vehicle: {
        one: '地图使用了此版本游戏中没有的载具：{names}。',
        many: '地图使用了此版本游戏中没有的载具：{names}。',
      },
      building: {
        one: '地图使用了此版本游戏中没有的建筑：{names}。',
        many: '地图使用了此版本游戏中没有的建筑：{names}。',
      },
      landscape: {
        one: '地图使用了此版本游戏中没有的地形物体：{names}。',
        many: '地图使用了此版本游戏中没有的地形物体：{names}。',
      },
      ground: {
        one: '地图使用了此版本游戏中没有的地面种类：{names}。',
        many: '地图使用了此版本游戏中没有的地面种类：{names}。',
      },
      experienceTrack: {
        one: '地图使用了此版本游戏中没有的经验类型：{names}。',
        many: '地图使用了此版本游戏中没有的经验类型：{names}。',
      },
      palette: {
        one: '地图使用了此版本游戏中没有的居民外观：{names}。',
        many: '地图使用了此版本游戏中没有的居民外观：{names}。',
      },
      buildingSet: {
        one: '地图使用了此版本游戏中没有的建筑套组：{names}。',
        many: '地图使用了此版本游戏中没有的建筑套组：{names}。',
      },
    },
    name: '“{name}”',
    moreNames: '{names}，另外还有 {count} 项',
    buildingNotInSet: '地图使用了套组“{set}”中的建筑“{houseType}”，而此版本游戏的该套组中没有这种建筑。',
    buildingVariantRequired: '地图使用了套组“{set}”中的建筑“{houseType}”，却没有说明是它的哪一种外观。',
    unknownBuildingVariant:
      '地图使用了套组“{set}”中建筑“{houseType}”的外观“{variant}”，而此版本游戏中没有这种外观。',
    buildingStageOutOfRange:
      '地图使用了套组“{set}”中处于第 {stage} 阶段的建筑“{houseType}”，而此版本游戏中它只有 {stages} 个阶段。',
    buildingNotStaged:
      '地图使用了套组“{set}”中处于第 {stage} 阶段的建筑“{houseType}”，而此版本游戏中它只有一个阶段。',
    unfitEquipment: '某个人（“{profession}”）持有“{good}”，但他不能在这个装备栏携带它。',
    unfitBody: '儿童有自己的生命值或大小，但儿童的生命值和大小取决于其年龄。',
    notEquipment: '某条规则给人员“{good}”，但他们的任何装备栏都放不下它。',
    notChest: '地图为“{name}”指定了箱子内容，但它不是箱子。',
    unofferedFigure: '地图使用了部族“{tribe}”的“{who}”，但此版本游戏中该部族没有这种人。',
    unofferedIdentity: '地图使用了“{who}”，但此版本游戏中没有任何部族有这种人。',
    notAPeople: '地图创建了部族“{tribe}”的人，但它是怪物或动物的部族。',
    noOwnPeople: '玩家 {seat} 使用“{tribe}”，这是怪物或动物的部族，而该玩家的某个人没有指明自己的部族。',
    editorNoOwnPeople:
      '某位玩家（编辑器中为玩家 {seat}）使用“{tribe}”，这是怪物或动物的部族，而该玩家的某个人没有指明自己的部族。',
    noSeatTribe: '地图上有东西属于玩家 {seat}，但地图上没有这位玩家，它也没有指明自己的部族。',
    editorNoSeatTribe:
      '地图上有东西属于地图上不存在的玩家（编辑器中为玩家 {seat}），它也没有指明自己的部族。',
    noPeopleNamed: '地图的某条规则创建了人，却没有指明其部族。',
    offMap: '地图上有东西位于地图边界之外。',
    unlistedModuleSeat: '地图的某个机制指向了玩家 {seat}，但地图上没有这位玩家。',
    pageTextTooLong: '某个简报页面的文字太长。',
    assets: '地图的某张图片或某段录音缺失或已损坏。',
    noPersonSeat: '地图上没有可由真人操控的玩家。',
    seatWithoutUnit: '玩家 {seat}（{name}）没有任何单位。',
    unnamedSeatWithoutUnit: '玩家 {seat} 没有任何单位。',
    editorSeatWithoutUnit: '玩家“{name}”（编辑器中为玩家 {seat}）没有任何单位。',
    unnamedEditorSeatWithoutUnit: '编辑器中的玩家 {seat} 没有任何单位。',
    editorUnlistedModuleSeat: '地图的某个机制指向了地图上不存在的玩家（编辑器中为玩家 {seat}）。',
  },
} as const;
