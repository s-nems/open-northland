import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '檢查',
  summary: '遊戲能否載入地圖，以及哪些地方值得修改。',
  previous: '上一個',
  next: '下一個',
  previousTip: '上一個問題（Shift + F8）',
  nextTip: '下一個問題（F8）',
  at: '第 {at} 個，共 {count} 個',
  listed: '清單中共 {count} 個',
  withEach: '{position} · {each}',
  each: '第 {at} 個，共 {count} 個',
  none: '沒有問題',
  sections: {
    blocks: { title: '無法遊戲', note: '在你修正之前，遊戲不會載入這張地圖。' },
    warning: { title: '值得檢查', note: '遊戲會載入地圖。如果本該如此，請把這條提示標為「有意為之」。' },
    todo: { title: '第一次遊戲前要做的事', note: '這些不是錯誤，只是新地圖的後續步驟。' },
    intended: { title: '有意為之', note: '它們不計入提示。標記儲存在地圖中。' },
  },
  sectionLabel: '{title}：{count}',
  stage: '{stage}階段',
  intended: '有意為之',
  intendedAll: '有意為之（全部）',
  intendedTip: '它會以暗色留在清單中，不再計入提示',
  intendedAllTip: '一次標記所有這些提示。它們會以暗色留在清單中，不再計入提示',
  unmark: '取消標記',
  unmarkAll: '取消標記（全部）',
  showEach: '逐一顯示（{count}）',
  foldEach: '收合清單',
  clear: '沒有需要修正的地方。這張地圖已經可以遊玩了。',
  trail: '檢查：第 {at} 個，共 {count} 個',
  trailFixed: '檢查：已修正，清單中還有 {count} 個',
  trailIntended: '檢查：有意為之，清單中還有 {count} 個',
  jumped: '第 {at} 個，共 {count} 個：{problem}',
  jumpedNoPlace: '第 {at} 個，共 {count} 個：{problem}（地圖上沒有位置）',
  backToList: '返回清單',
  nothingToFix: '沒有需要修正的地方。',
  foot: {
    note: '包含地圖的檔案，可以發給別人或留作副本。在房間中遊戲時不必傳送：房間會自動把地圖傳給玩家。',
    draftNote: {
      one: '儲存到檔案始終可行。現在會產生草稿：編輯器能開啟它，遊戲會在清單中以灰色顯示它並註明原因，因為有 {count} 個問題導致無法遊戲。',
      few: '儲存到檔案始終可行。現在會產生草稿：編輯器能開啟它，遊戲會在清單中以灰色顯示它並註明原因，因為有 {count} 個問題導致無法遊戲。',
      many: '儲存到檔案始終可行。現在會產生草稿：編輯器能開啟它，遊戲會在清單中以灰色顯示它並註明原因，因為有 {count} 個問題導致無法遊戲。',
    },
    save: '儲存到檔案',
    saveDraft: '儲存到檔案（草稿）',
    tip: '一個包含整張地圖的檔案，連同它的子地圖、圖片和錄音。',
  },
  steps: {
    intended: '標記為「有意為之」',
    unmarked: '取消「有意為之」標記',
  },
  intendedFull: '地圖放不下更多「有意為之」標記。請先取消一個，再標記新的。',
  moreLinks: '還有 {count} 個：用 F8 或「下一個」逐一檢視。',
  notRun: '檢查遊戲能否載入地圖的步驟沒有執行。清單顯示的是編輯器自己檢查的內容；下次修改後會再試。',
  omitted: '遊戲只列出了部分提示，至少還有 {count} 條沒有列出。修正清單中的這些，後面的就會出現。',
  fix: {
    rule: '開啟規則 #{number}',
    namedRule: '開啟規則 #{number}「{label}」',
    fill: {
      conditions: '補全規則 #{number}：條件 {index}',
      actions: '補全規則 #{number}：動作 {index}',
    },
    line: {
      conditions: '開啟規則 #{number}：條件 {index}',
      actions: '開啟規則 #{number}：動作 {index}',
    },
    group: '開啟群組 {number}',
    namedGroup: '開啟群組「{label}」',
    place: '顯示地點（{x}, {y}）',
    namedPlace: '顯示地點「{label}」',
    seat: '顯示玩家 {seat}',
    players: '開啟玩家',
    unit: '在地圖上顯示',
    text: '顯示文字',
    page: '開啟簡報頁',
    missingTexts: '顯示缺少的文字',
    description: '撰寫簡介',
    file: '顯示檔案',
    map: '在地圖上顯示',
    ending: '設定遊戲如何結束',
    addon: {
      siege: '開啟「圍城」',
      gearSchedule: '開啟「定時裝備補給」',
      heroes: '開啟「英雄」',
      deathDrops: '開啟「陣亡者不留戰利品」',
      demobilizedStart: '開啟「無軍隊開局」',
      mode: '開啟「本地圖的模式」',
    },
    plan: '顯示玩家 {seat} 的電腦計畫',
    fillPlan: '補全玩家 {seat} 的電腦計畫',
  },
  problems: {
    players: {
      unlistedSeat: '地圖指向了不存在的玩家 {seat}。遊戲會跳過與該玩家有關的一切。',
      addPlayers: '新增玩家：這張地圖上還沒有可以遊戲的玩家。',
      placeStarts: '放置玩家的起點：每位玩家開局時所在、帶有大本營的地方。',
      subMapWithoutPlayers: {
        one: '{count} 張子地圖還沒有玩家：請新增要在其中遊戲的玩家。',
        few: '{count} 張子地圖還沒有玩家：請新增要在其中遊戲的玩家。',
        many: '{count} 張子地圖還沒有玩家：請新增要在其中遊戲的玩家。',
      },
      computerWithoutUnit: {
        one: '{count} 個由電腦控制的玩家沒有任何單位，也沒有規則提到：在對局中什麼也不會做。',
        few: '{count} 個由電腦控制的玩家沒有任何單位，也沒有規則提到：在對局中什麼也不會做。',
        many: '{count} 個由電腦控制的玩家沒有任何單位，也沒有規則提到：在對局中什麼也不會做。',
      },
      noHeadquarters: {
        one: '{count} 個可由真人扮演的玩家在遭遇戰中有單位，卻沒有大本營，而對局通常從大本營開始。',
        few: '{count} 個可由真人扮演的玩家在遭遇戰中有單位，卻沒有大本營，而對局通常從大本營開始。',
        many: '{count} 個可由真人扮演的玩家在遭遇戰中有單位，卻沒有大本營，而對局通常從大本營開始。',
      },
      closedWithUnits:
        '玩家 {seat}（{seatName}）已關閉，但在地圖上有單位（{units}）。這些都不會出現在對局中。',
      closedNamedByRules:
        '玩家 {seat}（{seatName}）已關閉，但有規則使用它（{rules}）。這些規則找不到它的人和建築。',
      offerAtNoComputer:
        '玩家 {seat}（{seatName}）有交易提議，但遊戲只在電腦控制的玩家的建築裡交易：這些提議不起作用。',
      foreignBuildings:
        "Player {seat} ({seatName}) owns buildings of another tribe ({buildings}). The game stands them and its people work in them, but with the professions' progression on, as it is by default, the player cannot upgrade them.",
      keptLobbyRows: {
        one: '房間設定中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        few: '房間設定中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        many: '房間設定中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
      },
      keptPlanRows: {
        one: '玩家 {seat}（{seatName}）的電腦計畫中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        few: '玩家 {seat}（{seatName}）的電腦計畫中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        many: '玩家 {seat}（{seatName}）的電腦計畫中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
      },
      startApart: {
        one: '{count} 個起點與大多數起點不在同一塊陸地上：那裡的人無法步行到達其他起點。',
        few: '{count} 個起點與大多數起點不在同一塊陸地上：那裡的人無法步行到達其他起點。',
        many: '{count} 個起點與大多數起點不在同一塊陸地上：那裡的人無法步行到達其他起點。',
      },
      startOnScrap: {
        one: '{count} 個起點位於一小塊走不出去的陸地上。',
        few: '{count} 個起點位於一小塊走不出去的陸地上。',
        many: '{count} 個起點位於一小塊走不出去的陸地上。',
      },
    },
    rules: {
      rawCondition: {
        one: '{count} 個規則條件的寫法遊戲無法理解。遊戲會把它們視為始終成立。',
        few: '{count} 個規則條件的寫法遊戲無法理解。遊戲會把它們視為始終成立。',
        many: '{count} 個規則條件的寫法遊戲無法理解。遊戲會把它們視為始終成立。',
      },
      rawAction: {
        one: '{count} 個規則動作的寫法遊戲無法理解。遊戲不會執行它們。',
        few: '{count} 個規則動作的寫法遊戲無法理解。遊戲不會執行它們。',
        many: '{count} 個規則動作的寫法遊戲無法理解。遊戲不會執行它們。',
      },
      repeatWithoutPause: {
        one: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
        few: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
        many: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
      },
      wildSeatUnread: {
        one: '有 {count} 行規則在遊戲只讀取地圖玩家的位置選擇了「野生」：這些行不會起作用。',
        few: '有 {count} 行規則在遊戲只讀取地圖玩家的位置選擇了「野生」：這些行不會起作用。',
        many: '有 {count} 行規則在遊戲只讀取地圖玩家的位置選擇了「野生」：這些行不會起作用。',
      },
      animalsReadBuildings: {
        one: '有 {count} 行規則在遊戲尋找動物的位置放了建築群組：遊戲一隻動物也找不到。',
        few: '有 {count} 行規則在遊戲尋找動物的位置放了建築群組：遊戲一隻動物也找不到。',
        many: '有 {count} 行規則在遊戲尋找動物的位置放了建築群組：遊戲一隻動物也找不到。',
      },
      placeOffMap: {
        one: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
        few: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
        many: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
      },
      endingFolderGone:
        '編輯器為遊戲結束方式寫下的規則資料夾不見了：「遊戲如何結束」的選項不再有對應的規則。',
      noWayToWin: '遊戲執行的規則中沒有一條會帶來勝利：遊戲會載入地圖，但沒有人能贏。',
      endingWaiting: '遊戲結束方式在等待玩家：等地圖上有了真人玩家和對手，它的規則才會寫入。',
      endingOutdated: '遊戲結束的規則是為另一種地圖或與現在不同的玩家寫的：請重新選擇結束方式。',
      neverSwitchedOn: {
        one: '{count} 條規則開局時未啟用，也沒有其他規則啟用：永遠不會觸發。',
        few: '{count} 條規則開局時未啟用，也沒有其他規則啟用：永遠不會觸發。',
        many: '{count} 條規則開局時未啟用，也沒有其他規則啟用：永遠不會觸發。',
      },
      anyWithoutConditions: {
        one: '{count} 條規則等待「任一條件成立」，卻沒有任何條件：永遠不會觸發。',
        few: '{count} 條規則等待「任一條件成立」，卻沒有任何條件：永遠不會觸發。',
        many: '{count} 條規則等待「任一條件成立」，卻沒有任何條件：永遠不會觸發。',
      },
      pauseUnpaced: {
        one: '{count} 條規則會重複，但最後一個時間條件只有在「所有條件同時成立」時才會暫停重複：這裡不會暫停。',
        few: '{count} 條規則會重複，但最後一個時間條件只有在「所有條件同時成立」時才會暫停重複：這裡不會暫停。',
        many: '{count} 條規則會重複，但最後一個時間條件只有在「所有條件同時成立」時才會暫停重複：這裡不會暫停。',
      },
      untaggedGroup: {
        one: '有 {count} 行規則選擇了「所有沒有群組的」：這幾乎包括所有玩家的每個人和每座建築，玩家欄位也不會縮小這個範圍。',
        few: '有 {count} 行規則選擇了「所有沒有群組的」：這幾乎包括所有玩家的每個人和每座建築，玩家欄位也不會縮小這個範圍。',
        many: '有 {count} 行規則選擇了「所有沒有群組的」：這幾乎包括所有玩家的每個人和每座建築，玩家欄位也不會縮小這個範圍。',
      },
      emptyGroupDied: {
        one: '{count} 個「已無人存活」條件檢視的群組裡不會有任何人：這些條件從對局開始就成立。',
        few: '{count} 個「已無人存活」條件檢視的群組裡不會有任何人：這些條件從對局開始就成立。',
        many: '{count} 個「已無人存活」條件檢視的群組裡不會有任何人：這些條件從對局開始就成立。',
      },
      unusedPlace: {
        one: '{count} 個地點沒有被任何規則或電腦計畫使用：可能是刪除規則後留下的。',
        few: '{count} 個地點沒有被任何規則或電腦計畫使用：可能是刪除規則後留下的。',
        many: '{count} 個地點沒有被任何規則或電腦計畫使用：可能是刪除規則後留下的。',
      },
      unusedGroup: {
        one: '{count} 個群組沒有被任何規則或電腦計畫使用：屬於這些群組在對局中不會改變任何東西。',
        few: '{count} 個群組沒有被任何規則或電腦計畫使用：屬於這些群組在對局中不會改變任何東西。',
        many: '{count} 個群組沒有被任何規則或電腦計畫使用：屬於這些群組在對局中不會改變任何東西。',
      },
      keptRuleRows: {
        one: '{count} 條規則有原樣沿用自原版的行：編輯器不顯示也不修改它們。',
        few: '{count} 條規則有原樣沿用自原版的行：編輯器不顯示也不修改它們。',
        many: '{count} 條規則有原樣沿用自原版的行：編輯器不顯示也不修改它們。',
      },
      keptMapRows: {
        one: '地圖資料中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        few: '地圖資料中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
        many: '地圖資料中有 {count} 行原樣沿用自原版：編輯器不顯示也不修改它們。',
      },
    },
    texts: {
      missingMainLanguage: {
        one: '{count} 條文字沒有地圖語言的版本：玩家會看到其他語言的版本，或者什麼也看不到。',
        few: '{count} 條文字沒有地圖語言的版本：玩家會看到其他語言的版本，或者什麼也看不到。',
        many: '{count} 條文字沒有地圖語言的版本：玩家會看到其他語言的版本，或者什麼也看不到。',
      },
      unusedFile: {
        one: '地圖的 {count} 個檔案沒有在任何地方使用，但仍計入檔案上限。',
        few: '地圖的 {count} 個檔案沒有在任何地方使用，但仍計入檔案上限。',
        many: '地圖的 {count} 個檔案沒有在任何地方使用，但仍計入檔案上限。',
      },
      writeDescription: '為地圖清單新增一段簡短的地圖簡介。',
      missingTranslations: {
        one: '缺少 {count} 條{language}文字：玩家會看到{fallback}版本。',
        few: '缺少 {count} 條{language}文字：玩家會看到{fallback}版本。',
        many: '缺少 {count} 條{language}文字：玩家會看到{fallback}版本。',
      },
    },
    terrain: {
      unknownMaterial: '地圖使用了這個遊戲版本不認識的地面「{name}」：編輯器不會為它選擇圖案和地面銜接。',
      unknownPattern:
        '地圖使用了這個遊戲版本不認識的地面圖案「{name}」：遊戲會以別的樣子顯示這些地塊，人們會像在普通陸地上一樣在上面行走。',
      unknownTransition: '地圖使用了這個遊戲版本不認識的地面銜接「{name}」：遊戲不會繪製它。',
    },
    objects: {
      unknownObjectType: '地圖放置了這個遊戲版本不認識的物件「{name}」：遊戲不會放置它。',
      fishOffWater: {
        one: '{count} 個魚群位於水域之外：漁夫無法捕撈。',
        few: '{count} 個魚群位於水域之外：漁夫無法捕撈。',
        many: '{count} 個魚群位於水域之外：漁夫無法捕撈。',
      },
      unitOffLand: {
        one: '{count} 個單位站在水上或無法行走的地面上：它們在對局中會被困住。',
        few: '{count} 個單位站在水上或無法行走的地面上：它們在對局中會被困住。',
        many: '{count} 個單位站在水上或無法行走的地面上：它們在對局中會被困住。',
      },
      ignoredLink: {
        one: '{count} person has a home or workplace the game ignores: another trade, another player, a full or unknown building.',
        few: '{count} people have a home or workplace the game ignores: another trade, another player, a full or unknown building.',
        many: '{count} people have a home or workplace the game ignores: another trade, another player, a full or unknown building.',
      },
      houseInWater: {
        one: '{count} 座建築立在水裡或門在水裡：遊戲不會放置它。',
        few: '{count} 座建築立在水裡或門在水裡：遊戲不會放置它們。',
        many: '{count} 座建築立在水裡或門在水裡：遊戲不會放置它們。',
      },
    },
    check: {
      staleMark: {
        one: '{count} 個「有意為之」標記針對的東西已不在地圖上：它們不再標記任何東西。',
        few: '{count} 個「有意為之」標記針對的東西已不在地圖上：它們不再標記任何東西。',
        many: '{count} 個「有意為之」標記針對的東西已不在地圖上：它們不再標記任何東西。',
      },
    },
    blocks: {
      emptyField: {
        one: '規則中有 {count} 個空的「{field}」欄位（含此類欄位的規則：{subjects} 條）。補全之前，遊戲不會載入地圖。',
        few: '規則中有 {count} 個空的「{field}」欄位（含此類欄位的規則：{subjects} 條）。補全之前，遊戲不會載入地圖。',
        many: '規則中有 {count} 個空的「{field}」欄位（含此類欄位的規則：{subjects} 條）。補全之前，遊戲不會載入地圖。',
      },
      emptyPlanField: {
        one: '玩家 {seat}（{seatName}）的電腦計畫有 {count} 個空欄位。補全之前，遊戲不會載入地圖。',
        few: '玩家 {seat}（{seatName}）的電腦計畫有 {count} 個空欄位。補全之前，遊戲不會載入地圖。',
        many: '玩家 {seat}（{seatName}）的電腦計畫有 {count} 個空欄位。補全之前，遊戲不會載入地圖。',
      },
    },
  },
  conversion: {
    noScript: '地圖沒有腳本：沒有玩家、建築、人物或規則。',
    noTexts: '地圖沒有文字：沒有簡介、規則文字或簡報頁。',
    keptAsText: '因編輯器無法理解而以文字儲存的規則行（遊戲仍照舊讀取）：{count}。',
    unreadRows: '因遊戲從不讀取而略去的規則行：{count}。',
    skippedUnits:
      '與遊戲一樣略去的建築、人物和動物（遊戲資料中沒有其名稱，或位於地圖之外或已被佔用的位置）：{count}。',
    droppedDetails:
      '與遊戲一樣略去的建築和人物細節（遊戲不認識的貨物，或與地圖上不存在之物的關聯）：{count}。',
    missingTexts: '規則提到但地圖資料夾中沒有的文字，保持為空：{count}。',
    missingPages: '規則開啟但地圖資料夾中沒有的簡報頁，保持為空：{count}。',
  },
} as const satisfies EditorMessages['check'];
