import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const ending = {
  waiting: '等待玩家',
  unwritten: '未寫入',
  byRules: '由地圖規則決定',
  byLastStanding: '最後的倖存者獲勝',
  more: '詳情',
  less: '收合',
  noWin: '沒有任何規則能帶來勝利。遊戲仍會載入這張地圖。',
  detail: {
    lastStanding: '地圖上最後一名玩家或最後一支隊伍獲勝。遊戲會自行判定，所以編輯器不寫入任何內容。',
    rivals: '以下玩家全部出局後，{human}獲勝：{rivals}。',
    otherHumans: '只有{human}獲勝。其他由真人控制的玩家也算作對手：{others}。',
    goodsRow: '最先收集到 {amount} × {good} 的玩家獲勝。這是地圖目標表中的一行，不是規則。',
    goodsRule: '{human}收集到 {amount} × {good} 時獲勝。',
    peopleRow: '最先擁有 {people}的玩家獲勝。這是地圖目標表中的一行，不是規則。',
    peopleRule: '{human}擁有 {people}時獲勝。',
    timeWon: '遊戲進行 {time}後，{human}獲勝。',
    timeLost: '遊戲進行 {time}後，{human}失敗，所有規則隨之關閉。',
    ownRules: '結果由你的規則透過動作「獲勝」和「失敗」來決定。',
    written: '編輯器已把它作為普通規則寫入資料夾{folder}。',
    edited:
      '資料夾{folder}中的規則與編輯器現在會為地圖上的玩家寫入的規則不同：你修改了它們，或者玩家有了變化。',
    editedRows: '編輯器寫入目標表中結束遊戲的那些行之後，你又修改了它們。',
    waits: '請先新增玩家：一名由真人控制的玩家和他的對手。他們出現在地圖上後，編輯器會寫入規則「{choice}」。',
    openPlayers: '開啟「玩家」階段',
    verdictRules:
      '這張地圖的規則會宣布勝利或失敗，所以遊戲不會加入自己的「最後的倖存者」規則：由這些規則決定結局。',
    noVerdictRules:
      '沒有規則宣布勝利或失敗，目標表中也沒有統計貨物或人數的行，所以遊戲用自己的「最後的倖存者」規則結束對局。',
    allies: '開局時與{human}友好的玩家不必出局：{allies}。',
    unwritten: '這種結束方式的規則沒有寫入：你復原了編輯器的寫入。',
    write: '寫入規則',
  },
  inhabitants: anyCount('{count} 名居民'),
  soldiers: anyCount('{count} 名士兵'),
  fields: {
    amount: '數量',
    good: '貨物',
    people: '人員',
    inhabitants: '居民',
    soldiers: '士兵',
    time: '多久之後',
    outcome: '屆時該玩家',
    won: '獲勝',
    lost: '失敗',
  },
  ask: {
    title: '如何處理資料夾{folder}中的規則？',
    rowsTitle: '如何處理目標表中被修改的行？',
    text: '其中的規則與編輯器現在會為地圖上的玩家寫入的規則不同：你修改了它們，或者玩家有了變化。你可以把它們保留為自己的規則：它們會留下，並與新的結束方式一起繼續生效；也可以把它們與之前的結束方式一起刪除。復原（Ctrl + Z）可以恢復一切。',
    keep: '保留為我的規則',
    remove: '刪除這些規則',
    cancel: '取消',
  },
  removed: '資料夾{folder}已隨之前的結束方式一起刪除。',
  emptied: anyCount('其他規則中曾指定它的 {count} 行現在是空的。'),
  rowsRemoved: anyCount('目標表中刪去了 {count} 行。'),
  pending: '地圖上已經有玩家了，所以編輯器把結束規則寫入了資料夾{folder}。',
  pendingAgain: '地圖上的玩家有了變化，所以編輯器重新寫入了結束規則。',
} as const satisfies EditorMessages['rules']['ending'];
