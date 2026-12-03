export const chtRefusedMap = {
  draftTag: '草稿',
  newerTag: '來自較新版本的遊戲',
  title: '遊戲不會載入這張地圖。',
  newerTitle: '這張地圖暫時還不能玩。',
  draftNote: '這是地圖編輯器中的草稿：在編輯器裡修好它，它就會作為普通地圖回到列表中。',
  openInEditor: '在編輯器中開啟',
  cannotPlay: '遊戲不會載入這張地圖',
  reasons: {
    assetTooLarge: '地圖中的某張圖片或某段錄音太大。',
    tooLarge: '地圖太大，遊戲無法載入。',
    missingFiles: '地圖缺少部分檔案。',
    damaged: '地圖檔案已損壞。',
    tooManySubMaps: '地圖的子地圖多於遊戲能載入的數量（{max}）。',
    newer: '用 {release} 版本製作。請更新遊戲後再玩。',
    newerUnnamed: '用較新版本的遊戲製作。請更新遊戲後再玩。',
    mixedFormats: '地圖檔案來自不同版本的遊戲。',
    unliftable: '地圖用較舊版本的遊戲製作，無法轉換到目前版本。',
    emptyField: '地圖規則中還有未填寫的欄位。',
    dangling: '地圖指向了其中已不存在的內容。',
    wrongGroupKind: '地圖的一條規則在需要{expected}群組的地方指定了{found}群組。',
    groupKinds: { people: '人員', vehicles: '載具', buildings: '建築', animals: '動物' },
    subMapStartsItself: '某張子地圖會啟動它自己。',
    subMapCycle: '子地圖相互啟動，永無止境。',
    missingNames: {
      tribe: {
        one: '地圖使用了此版本遊戲中沒有的部族：{names}。',
        many: '地圖使用了此版本遊戲中沒有的部族：{names}。',
      },
      species: {
        one: '地圖使用了此版本遊戲中沒有的動物：{names}。',
        many: '地圖使用了此版本遊戲中沒有的動物：{names}。',
      },
      profession: {
        one: '地圖使用了此版本遊戲中沒有的職業：{names}。',
        many: '地圖使用了此版本遊戲中沒有的職業：{names}。',
      },
      monster: {
        one: '地圖使用了此版本遊戲中沒有的怪物：{names}。',
        many: '地圖使用了此版本遊戲中沒有的怪物：{names}。',
      },
      hero: {
        one: '地圖使用了此版本遊戲中沒有的英雄：{names}。',
        many: '地圖使用了此版本遊戲中沒有的英雄：{names}。',
      },
      good: {
        one: '地圖使用了此版本遊戲中沒有的貨物：{names}。',
        many: '地圖使用了此版本遊戲中沒有的貨物：{names}。',
      },
      vehicle: {
        one: '地圖使用了此版本遊戲中沒有的載具：{names}。',
        many: '地圖使用了此版本遊戲中沒有的載具：{names}。',
      },
      building: {
        one: '地圖使用了此版本遊戲中沒有的建築：{names}。',
        many: '地圖使用了此版本遊戲中沒有的建築：{names}。',
      },
      landscape: {
        one: '地圖使用了此版本遊戲中沒有的地形物件：{names}。',
        many: '地圖使用了此版本遊戲中沒有的地形物件：{names}。',
      },
      ground: {
        one: '地圖使用了此版本遊戲中沒有的地面種類：{names}。',
        many: '地圖使用了此版本遊戲中沒有的地面種類：{names}。',
      },
      experienceTrack: {
        one: '地圖使用了此版本遊戲中沒有的經驗類型：{names}。',
        many: '地圖使用了此版本遊戲中沒有的經驗類型：{names}。',
      },
      palette: {
        one: '地圖使用了此版本遊戲中沒有的居民外觀：{names}。',
        many: '地圖使用了此版本遊戲中沒有的居民外觀：{names}。',
      },
      buildingSet: {
        one: '地圖使用了此版本遊戲中沒有的建築套組：{names}。',
        many: '地圖使用了此版本遊戲中沒有的建築套組：{names}。',
      },
    },
    name: '「{name}」',
    moreNames: '{names}，另外還有 {count} 項',
    buildingNotInSet: '地圖使用了套組「{set}」中的建築「{houseType}」，而此版本遊戲的該套組中沒有這種建築。',
    buildingVariantRequired: '地圖使用了套組「{set}」中的建築「{houseType}」，卻沒有說明是它的哪一種外觀。',
    unknownBuildingVariant:
      '地圖使用了套組「{set}」中建築「{houseType}」的外觀「{variant}」，而此版本遊戲中沒有這種外觀。',
    buildingStageOutOfRange:
      '地圖使用了套組「{set}」中處於第 {stage} 階段的建築「{houseType}」，而此版本遊戲中它只有 {stages} 個階段。',
    buildingNotStaged:
      '地圖使用了套組「{set}」中處於第 {stage} 階段的建築「{houseType}」，而此版本遊戲中它只有一個階段。',
    unfitEquipment: '某個人（「{profession}」）持有「{good}」，但他不能在這個裝備欄攜帶它。',
    unfitBody: '兒童有自己的生命值或大小，但兒童的生命值和大小取決於其年齡。',
    notEquipment: '某條規則給人員「{good}」，但他們的任何裝備欄都放不下它。',
    notChest: '地圖為「{name}」指定了箱子內容，但它不是箱子。',
    unofferedFigure: '地圖使用了部族「{tribe}」的「{who}」，但此版本遊戲中該部族沒有這種人。',
    unofferedIdentity: '地圖使用了「{who}」，但此版本遊戲中沒有任何部族有這種人。',
    notAPeople: '地圖建立了部族「{tribe}」的人，但它是怪物或動物的部族。',
    noOwnPeople: '玩家 {seat} 使用「{tribe}」，這是怪物或動物的部族，而該玩家的某個人沒有指明自己的部族。',
    editorNoOwnPeople:
      '某位玩家（編輯器中為玩家 {seat}）使用「{tribe}」，這是怪物或動物的部族，而該玩家的某個人沒有指明自己的部族。',
    noSeatTribe: '地圖上有東西屬於玩家 {seat}，但地圖上沒有這位玩家，它也沒有指明自己的部族。',
    editorNoSeatTribe:
      '地圖上有東西屬於地圖上不存在的玩家（編輯器中為玩家 {seat}），它也沒有指明自己的部族。',
    noPeopleNamed: '地圖的某條規則建立了人，卻沒有指明其部族。',
    offMap: '地圖上有東西位於地圖邊界之外。',
    unlistedModuleSeat: '地圖的某個機制指向了玩家 {seat}，但地圖上沒有這位玩家。',
    pageTextTooLong: '某個簡報頁面的文字太長。',
    assets: '地圖的某張圖片或某段錄音缺失或已損壞。',
    noPersonSeat: '地圖上沒有可由真人操控的玩家。',
    seatWithoutUnit: '玩家 {seat}（{name}）沒有任何單位。',
    unnamedSeatWithoutUnit: '玩家 {seat} 沒有任何單位。',
    editorSeatWithoutUnit: '玩家「{name}」（編輯器中為玩家 {seat}）沒有任何單位。',
    unnamedEditorSeatWithoutUnit: '編輯器中的玩家 {seat} 沒有任何單位。',
    editorUnlistedModuleSeat: '地圖的某個機制指向了地圖上不存在的玩家（編輯器中為玩家 {seat}）。',
  },
} as const;
