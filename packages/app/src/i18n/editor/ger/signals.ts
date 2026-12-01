import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const signals = {
  tributes: 'Tribute',
  signals: 'Signale',
  noTributes: 'Die Karte hat noch keine Tribute.',
  noSignals: 'Die Karte hat noch keine Signale.',
  addMenu: {
    tribute: {
      name: 'Tribut',
      hint: 'Eine Zahlung in Waren, die ein Spieler im Diplomatiefenster leistet.',
    },
    signal: {
      name: 'Signal',
      hint: 'Ein Zeichen an einen Computerspieler, auf das sein Plan wartet.',
    },
  },
  asks: '{amount} × {good}',
  asksMore: { one: 'und {count} weitere', few: 'und {count} weitere', many: 'und {count} weitere' },
  introTitle: 'Tribute und Signale',
  intro:
    'Ein Tribut ist eine Zahlung in Waren, die ein Spieler im Diplomatiefenster leistet. Ein Signal ist ein Zeichen für den Computer eines Spielers: Eine Regel sendet es, und der Plan des Computers wartet darauf. Wähle eines aus der Liste oder füge ein neues hinzu.',
  tributeName: 'Name des Tributs',
  signalName: 'Name des Signals',
  aboutTribute:
    'Den Namen sieht nur der Autor. Das Spiel kennt diesen Tribut als Nr. {slot}, die der Editor selbst vergeben hat.',
  aboutSignal:
    'Den Namen sieht nur der Autor. Das Spiel kennt dieses Signal als Nr. {slot}, die der Editor selbst vergeben hat: Eine Computerbedingung mit dieser Nummer wartet darauf.',
  tributeLead:
    'Der zahlende Spieler sieht den Tribut im Diplomatiefenster als Forderung nach Waren und kann ihn bezahlen. Die Zahlung allein ändert nichts: Etwas geschieht erst in einer Regel, die auf die Bedingung „Tribut ist bezahlt“ wartet.',
  signalLead:
    'Ein Signal ist ein Zeichen für den Computer eines Spielers. Sendet eine Regel es mit der Aktion „sende Signal“, gilt im Plan dieses Computers die Bedingung, die auf diese Nummer wartet, und der Computer tut, was der Plan daran knüpft.',
  usedBy: 'Von Regeln verwendet',
  tributeRoles: {
    opens: 'Öffnen den Tribut',
    goods: 'Fordern Waren',
    paid: 'Warten auf die Zahlung',
    withdraws: 'Ziehen den Tribut zurück',
  },
  signalRoles: { sends: 'Senden das Signal', withdraws: 'Widerrufen das Signal' },
  unusedTribute:
    'Keine Regel verwendet diesen Tribut. Der Spieler sieht ihn erst, wenn eine Regel ihn öffnet.',
  unusedSignal: 'Keine Regel verwendet dieses Signal.',
  unpaid: 'Keine Regel wartet auf die Zahlung, also ändert die Zahlung nichts.',
  addPaidRule: 'Regel hinzufügen, die auf die Zahlung wartet',
  paidRuleName: 'Nach Zahlung des Tributs {name}',
  unsent: 'Keine Regel sendet dieses Signal: Die Aktion „sende Signal“ in einer Regel sendet es.',
  addSendingRule: 'Regel hinzufügen, die es sendet',
  sendingRuleName: 'Signal {name} senden',
  neverOpened:
    'Keine Regel öffnet diesen Tribut, daher sieht der Spieler ihn nie, und „Tribut ist bezahlt“ ist nie erfüllt.',
  waits: 'Computer, die darauf warten',
  wait: '{seat}, Bedingung Nr. {slot}',
  waitNamed: '{seat}, Bedingung Nr. {slot} {name}',
  raisedAtStart: 'zu Beginn gesendet',
  notSent: 'keine Regel sendet es an diesen Spieler',
  noWaits: 'Kein Computerplan wartet auf dieses Signal.',
  opening: {
    title: 'Eröffnungsregel hinzufügen',
    openedTitle: 'Eröffnungsregel',
    once: 'Einen Tribut öffnet eine einzige Regel: Jedes weitere Öffnen beginnt ihn von vorn, ohne die geforderten Waren.',
    lead: 'Eine neue Regel, zu Beginn eingeschaltet, öffnet diesen Tribut und fordert sofort seine Waren.',
    payer: 'Von Spieler',
    payerHint: 'Dieser Spieler zahlt den Tribut.',
    receiver: 'Für Spieler',
    receiverHint:
      'Im Diplomatiefenster des Zahlenden steht der Tribut bei diesem Spieler, sobald der Zahlende ihn getroffen hat und keine Sperre das Paar verbirgt. Dieser Spieler bekommt nichts.',
    text: 'Beschreibung ({language})',
    textTip: 'Der Spieler liest sie im Diplomatiefenster.',
    goods: 'Waren (höchstens {count})',
    good: 'Ware',
    group: 'oder andere Nahrung dieser Gruppe',
    amount: 'Wie viele',
    goodsFull: 'Ein Tribut fordert höchstens {count} Waren.',
    folder: 'Ordner',
    choose: 'Wählen',
    missing: 'Es fehlt: {parts}.',
    parts: { payer: 'von Spieler', receiver: 'für Spieler', text: 'Beschreibung', goods: 'eine Ware' },
    joiner: ', ',
    sameSeat: 'Ein Spieler kann keinen Tribut an sich selbst zahlen.',
    add: 'Eröffnungsregel hinzufügen',
    ruleName: 'Tribut {name} öffnen',
    added: 'Regel {rule} im Ordner {folder} hinzugefügt.',
  },
  deleting: {
    tribute: 'Tribut {name} löschen?',
    signal: 'Signal {name} löschen?',
    lines: counted('In {count} Zeile der Regeln verwendet.', 'In {count} Zeilen der Regeln verwendet.'),
    waits: 'Die Computerbedingungen, die auf dieses Signal warten, verschwinden mit ihm: {conditions}.',
    emptied: 'Was auf sie gewartet hat, musst du neu ausfüllen: {rows}.',
    counted:
      'Dieses Signal lässt sich nicht löschen: Andere Bedingungen zählen die Zeit ab den Bedingungen, die darauf warten: {rows}. Ändere zuerst diese.',
    seatRow: '{seat}, {row}',
    confirmTribute: 'Tribut löschen',
    confirmSignal: 'Signal löschen',
    deletedTribute: 'Tribut {name} gelöscht.',
    deletedSignal: 'Signal {name} gelöscht.',
  },
} as const satisfies EditorMessages['rules']['signals'];
