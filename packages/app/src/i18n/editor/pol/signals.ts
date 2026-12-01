import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

export const signals = {
  tributes: 'Trybuty',
  signals: 'Sygnały',
  noTributes: 'Mapa nie ma jeszcze trybutów.',
  noSignals: 'Mapa nie ma jeszcze sygnałów.',
  addMenu: {
    tribute: {
      name: 'Trybut',
      hint: 'Opłata w towarach, którą gracz płaci w oknie dyplomacji.',
    },
    signal: {
      name: 'Sygnał',
      hint: 'Znak dla komputera gracza, na który czeka jego plan.',
    },
  },
  asks: '{amount} × {good}',
  asksMore: { one: 'i {count} inny', few: 'i {count} inne', many: 'i {count} innych' },
  introTitle: 'Trybuty i sygnały',
  intro:
    'Trybut to opłata w towarach, którą gracz płaci w oknie dyplomacji. Sygnał to znak dla komputera gracza: reguła go nadaje, a plan komputera na niego czeka. Wybierz jeden z listy albo dodaj nowy.',
  tributeName: 'Nazwa trybutu',
  signalName: 'Nazwa sygnału',
  aboutTribute: 'Nazwę widzi tylko autor. Gra zna ten trybut jako nr {slot}, który edytor nadał sam.',
  aboutSignal:
    'Nazwę widzi tylko autor. Gra zna ten sygnał jako nr {slot}, który edytor nadał sam: na ten numer czeka warunek komputera.',
  tributeLead:
    'Gracz, który płaci, widzi trybut w oknie dyplomacji jako żądanie towarów i może je zapłacić. Sama zapłata niczego nie zmienia: coś dzieje się dopiero w regule, która czeka na warunek „trybut jest zapłacony”.',
  signalLead:
    'Sygnał to znak dla komputera gracza. Gdy reguła nada go skutkiem „nadaj sygnał”, w planie komputera tego gracza spełnia się warunek, który czeka na ten numer, a komputer robi to, co plan do niego przypisał.',
  usedBy: 'Używają go reguły',
  tributeRoles: {
    opens: 'Otwierają go',
    goods: 'Proszą o towary',
    paid: 'Czekają na zapłatę',
    withdraws: 'Wycofują go',
  },
  signalRoles: { sends: 'Nadają go', withdraws: 'Cofają go' },
  unusedTribute: 'Żadna reguła nie używa tego trybutu. Gracz zobaczy go dopiero, gdy reguła go otworzy.',
  unusedSignal: 'Żadna reguła nie używa tego sygnału.',
  unpaid: 'Żadna reguła nie czeka na zapłatę, więc zapłata niczego nie zmieni.',
  addPaidRule: 'Dodaj regułę, która czeka na zapłatę',
  paidRuleName: 'Po zapłacie trybutu {name}',
  unsent: 'Żadna reguła nie nadaje tego sygnału: nada go skutek „nadaj sygnał” w regule.',
  addSendingRule: 'Dodaj regułę, która go nadaje',
  sendingRuleName: 'Nadaj sygnał {name}',
  neverOpened:
    'Żadna reguła nie otwiera tego trybutu, więc gracz go nie zobaczy, a „jest zapłacony” nigdy nie będzie spełnione.',
  waits: 'Czekają na niego komputery',
  wait: '{seat}, warunek nr {slot}',
  waitNamed: '{seat}, warunek nr {slot} {name}',
  raisedAtStart: 'nadany na starcie',
  notSent: 'żadna reguła nie nadaje go temu graczowi',
  noWaits: 'Plan żadnego komputera nie czeka na ten sygnał.',
  opening: {
    title: 'Dodaj regułę otwierającą',
    openedTitle: 'Reguła otwierająca',
    once: 'Trybut otwiera jedna reguła: każde kolejne otwarcie zaczyna go od nowa, bez towarów, o które prosił.',
    lead: 'Nowa reguła, włączona na starcie, otworzy ten trybut i od razu poprosi o jego towary.',
    payer: 'Od gracza',
    payerHint: 'Ten gracz płaci trybut.',
    receiver: 'Dla gracza',
    receiverHint:
      'W oknie dyplomacji płacącego trybut stoi przy tym graczu, gdy płacący już go spotkał, a żadna blokada nie ukrywa ich pary. Ten gracz niczego nie dostaje.',
    text: 'Opis ({language})',
    textTip: 'Gracz czyta go w oknie dyplomacji.',
    goods: 'Towary (najwyżej {count})',
    good: 'Towar',
    group: 'lub inna żywność tej grupy',
    amount: 'Ile',
    goodsFull: 'Trybut prosi najwyżej o {count} towarów.',
    folder: 'Folder',
    choose: 'Wybierz',
    missing: 'Brakuje: {parts}.',
    parts: { payer: 'od gracza', receiver: 'dla gracza', text: 'opis', goods: 'towar' },
    joiner: ', ',
    sameSeat: 'Gracz nie może płacić trybutu samemu sobie.',
    add: 'Dodaj regułę otwierającą',
    ruleName: 'Otwórz trybut {name}',
    added: 'Dodano regułę {rule} w folderze {folder}.',
  },
  deleting: {
    tribute: 'Usunąć trybut {name}?',
    signal: 'Usunąć sygnał {name}?',
    lines: forms(
      'Używa go {count} linia reguł.',
      'Używają go {count} linie reguł.',
      'Używa go {count} linii reguł.',
    ),
    waits: 'Znikną warunki komputerów, które czekają na ten sygnał: {conditions}.',
    emptied: 'Trzeba będzie uzupełnić to, co na nie czekało: {rows}.',
    counted:
      'Tego sygnału nie da się usunąć: od warunków, które na niego czekają, liczą czas inne warunki: {rows}. Najpierw je zmień.',
    seatRow: '{seat}, {row}',
    confirmTribute: 'Usuń trybut',
    confirmSignal: 'Usuń sygnał',
    deletedTribute: 'Usunięto trybut {name}.',
    deletedSignal: 'Usunięto sygnał {name}.',
  },
} as const satisfies EditorMessages['rules']['signals'];
