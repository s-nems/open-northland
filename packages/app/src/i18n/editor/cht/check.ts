import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '檢查',
  summary: '遊戲能否載入地圖，以及哪些地方值得修改。',
  previous: '上一個',
  next: '下一個',
  previousTip: '上一個問題（Shift + F4）',
  nextTip: '下一個問題（F4）',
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
  moreLinks: '還有 {count} 個：用 F4 或「下一個」逐一檢視。',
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
    mode: '開啟「其他地圖的模式」',
    file: '顯示檔案',
    map: '在地圖上顯示',
    ending: '設定遊戲如何結束',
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
      defendWithoutCap:
        '在玩家 {seat}（{seatName}）的計畫中，任務 {task} 以至少 {min} 名士兵防守一個區域且沒有上限，而遊戲不會為這樣的防守分配任何人。請設定它的最多士兵，或把最少士兵設為 0。',
      bandLeastPastMost:
        '在玩家 {seat}（{seatName}）的計畫中，任務 {task} 至少需要 {min} 名士兵而最多只要 {max} 名，因此遊戲不會為它分配任何人。請把最少士兵設為不高於最多士兵。',
      offerAtNoComputer:
        '玩家 {seat}（{seatName}）有交易提議，但遊戲只在電腦控制的玩家的建築裡交易：這些提議不起作用。',
      foreignBuildings:
        '玩家 {seat}（{seatName}）擁有其他民族建築套組的建築（{buildings}）。遊戲會放置這些建築，他的人也會在裡面工作，但在「職業發展」開啟時（預設如此），該玩家無法升級它們。所有民族共用的建築套組不計在內。',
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
      repeatWithoutPause: {
        one: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
        few: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
        many: '{count} 條規則重複時沒有自己的間隔，所以只要條件成立，每隔幾秒就會觸發。',
      },
      randomCountPastRules: {
        one: '{count} 個動作要抽取的規則多於它列出的：它會不經抽取直接啟用所有列出的規則。',
        few: '{count} 個動作要抽取的規則多於它列出的：它會不經抽取直接啟用所有列出的規則。',
        many: '{count} 個動作要抽取的規則多於它列出的：它會不經抽取直接啟用所有列出的規則。',
      },
      placeOffMap: {
        one: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
        few: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
        many: '{count} 個地點位於地圖之外：使用它們的規則在那裡什麼也找不到。',
      },
      chestWithoutContents:
        '一條規則放置了未指定內容的箱子「{name}」：打開後得到其大小數字所代表的內容，或者什麼也得不到。',
      endingFolderGone:
        '編輯器為遊戲結束方式寫下的規則資料夾不見了：「遊戲如何結束」的選項不再有對應的規則。',
      noWayToWin: '遊戲執行的規則中沒有一條會帶來勝利：遊戲會載入地圖，但沒有人能贏。',
      endingWaiting: '遊戲結束方式在等待玩家：等地圖上有了真人玩家和對手，它的規則才會寫入。',
      endingOutdated: '遊戲結束的規則是為另一種地圖或與現在不同的玩家寫的：請重新選擇結束方式。',
      victoryOffMultiplayer:
        '這張地圖不是遭遇戰，卻有目標表中的行：遊戲只在遭遇戰中讀取這些行，所以這裡只由規則決定對局如何結束。',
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
        one: '有 {count} 行規則中的動作作用於從未分組的單位：移除、移交、派遣、移動、重建、重新分組、裝備它們，給它們放入貨物，或改變它們的行為或疊加層。這幾乎是所有玩家中該類的全部單位，玩家欄位也不會縮小這個範圍。',
        few: '有 {count} 行規則中的動作作用於從未分組的單位：移除、移交、派遣、移動、重建、重新分組、裝備它們，給它們放入貨物，或改變它們的行為或疊加層。這幾乎是所有玩家中該類的全部單位，玩家欄位也不會縮小這個範圍。',
        many: '有 {count} 行規則中的動作作用於從未分組的單位：移除、移交、派遣、移動、重建、重新分組、裝備它們，給它們放入貨物，或改變它們的行為或疊加層。這幾乎是所有玩家中該類的全部單位，玩家欄位也不會縮小這個範圍。',
      },
      emptyGroupDied: {
        one: '{count} 個條件在等待一個永遠不會有任何東西進入的群組消失：這些條件從對局開始就成立。',
        few: '{count} 個條件在等待一個永遠不會有任何東西進入的群組消失：這些條件從對局開始就成立。',
        many: '{count} 個條件在等待一個永遠不會有任何東西進入的群組消失：這些條件從對局開始就成立。',
      },
      tributeWithoutGoods: {
        one: '{count} 項貢品開啟時沒有貨物：開啟後沒有任何規則為其索取貨物，因此它立即算作已支付。',
        few: '{count} 項貢品開啟時沒有貨物：開啟後沒有任何規則為其索取貨物，因此它們立即算作已支付。',
        many: '{count} 項貢品開啟時沒有貨物：開啟後沒有任何規則為其索取貨物，因此它們立即算作已支付。',
      },
      signalUnheard: {
        one: '{count} 個信號發給了電腦計畫並不等待它的玩家：遊戲會丟棄它。',
        few: '{count} 個信號發給了電腦計畫並不等待它們的玩家：遊戲會丟棄它們。',
        many: '{count} 個信號發給了電腦計畫並不等待它們的玩家：遊戲會丟棄它們。',
      },
      countUngroups: {
        one: '{count} 處計數會把計入的單位移出所有群組，而該玩家有放置在群組中的此類單位：檢查條件時它們就會離開群組。選擇「只計數」可保留群組。',
        few: '{count} 處計數會把計入的單位移出所有群組，而這些玩家有放置在群組中的此類單位：檢查條件時它們就會離開群組。選擇「只計數」可保留群組。',
        many: '{count} 處計數會把計入的單位移出所有群組，而這些玩家有放置在群組中的此類單位：檢查條件時它們就會離開群組。選擇「只計數」可保留群組。',
      },
      readsItself: {
        one: '{count} 條規則在等待自己成立：遊戲無法判斷它，因此它永遠不會觸發。',
        few: '{count} 條規則在等待自己成立：遊戲無法判斷它，因此它永遠不會觸發。',
        many: '{count} 條規則在等待自己成立：遊戲無法判斷它，因此它永遠不會觸發。',
      },
      movedWithinArea: {
        one: '{count} 處「從區域移出」的終點位於該區域之內：此時遊戲不會移動任何人。請選擇區域之外的點。',
        few: '{count} 處「從區域移出」的終點位於該區域之內：此時遊戲不會移動任何人。請選擇區域之外的點。',
        many: '{count} 處「從區域移出」的終點位於該區域之內：此時遊戲不會移動任何人。請選擇區域之外的點。',
      },
      travelOnMultiplayer: {
        one: '{count} 個動作會前往另一張地圖，而多人房間無法開始這樣的地圖。請刪除它，或把地圖移出多人遊戲清單。',
        few: '{count} 個動作會前往另一張地圖，而多人房間無法開始這樣的地圖。請刪除它，或把地圖移出多人遊戲清單。',
        many: '{count} 個動作會前往另一張地圖，而多人房間無法開始這樣的地圖。請刪除它，或把地圖移出多人遊戲清單。',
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
      chestWithoutContents:
        '箱子「{name}」沒有指定內容：打開後得到其等級數字所代表的內容，或者什麼也得不到。',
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
        one: '{count} 人的住所或工作會被遊戲忽略：住所不是住宅、工作地點是住宅、職業不符、屬於其他玩家、建築已滿或未知。',
        few: '{count} 人的住所或工作會被遊戲忽略：住所不是住宅、工作地點是住宅、職業不符、屬於其他玩家、建築已滿或未知。',
        many: '{count} 人的住所或工作會被遊戲忽略：住所不是住宅、工作地點是住宅、職業不符、屬於其他玩家、建築已滿或未知。',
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
    lostRows: '原版中地圖格式無法容納的行，已略去；地圖可能因此玩起來不同：{count}。',
    resolvedLines:
      '轉換時被略去或取代的規則行：遊戲無法執行的動作已略去，遊戲總是同樣判斷的條件已儲存為「立即」或「永不」：{count}。',
    unreadSeatRows:
      '關於玩家的行，因遊戲不會使用而略去（地圖上沒有的玩家的名稱或旗標、與非玩家的關係、禁止遊戲中沒有的東西、重複的電腦條件）：{count}。',
    skippedUnits:
      '與遊戲一樣略去的建築、人物和動物（遊戲資料中沒有其名稱，或位於地圖之外或已被佔用的位置）：{count}。',
    droppedDetails:
      '與遊戲一樣略去的建築和人物細節（遊戲不認識的貨物，或與地圖上不存在之物的關聯）：{count}。',
    missingTexts: '規則提到但地圖資料夾中沒有的文字，保持為空：{count}。',
    missingPages: '規則開啟但地圖資料夾中沒有的簡報頁，保持為空：{count}。',
  },
} as const satisfies EditorMessages['check'];
