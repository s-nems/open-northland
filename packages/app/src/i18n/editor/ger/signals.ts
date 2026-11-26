import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const signals = {
  tributes: 'Tribute',
  signals: 'Signale',
  tributesLabel: 'Tribute der Karte',
  signalsLabel: 'Signale der Karte',
  add: 'Hinzufügen',
  noTributes: 'Die Karte hat noch keine Tribute.',
  noSignals: 'Die Karte hat noch keine Signale.',
  noRules: 'keine Regeln',
  introTitle: 'Tribute und Signale',
  intro:
    'Ein Tribut ist eine Zahlung in Waren, die ein Spieler im Diplomatiefenster leistet. Ein Signal ist ein Zeichen für den Computer eines Spielers: Eine Regel sendet es, und der Plan des Computers wartet darauf. Wähle eines aus der Liste oder füge ein neues hinzu.',
  tributeName: 'Name des Tributs',
  signalName: 'Name des Signals',
  aboutTribute:
    'Den Namen sieht nur der Autor. Das Spiel kennt diesen Tribut als Nr. {slot}, die der Editor selbst vergeben hat.',
  aboutSignal:
    'Den Namen sieht nur der Autor. Das Spiel kennt dieses Signal als Nr. {slot}, die der Editor selbst vergeben hat: Eine Computerbedingung mit dieser Nummer wartet darauf.',
  nameEmpty: 'Der Name darf nicht leer sein.',
  delete: 'Löschen',
  tributeLead:
    'Ein Tribut nimmt einem Spieler Waren ab, sobald er ihn im Diplomatiefenster bezahlt. Der Spieler, bei dem der Tribut dort steht, bekommt nichts.',
  signalLead:
    'Ein Signal ist ein Zeichen für den Computer eines Spielers: Eine Regel sendet oder widerruft es, und der Plan des Computers wartet darauf mit einer Bedingung derselben Nummer.',
  usedBy: 'Regeln, die ihn verwenden',
  showUsers: 'Diese Regeln in der Liste zeigen ({count})',
  tributeRoles: {
    opens: 'Öffnen ihn',
    goods: 'Fordern Waren',
    paid: 'Warten auf die Zahlung',
    withdraws: 'Ziehen ihn zurück',
  },
  signalRoles: { sends: 'Senden es', withdraws: 'Widerrufen es' },
  unusedTribute:
    'Keine Regel verwendet diesen Tribut. Der Spieler sieht ihn erst, wenn eine Regel ihn öffnet.',
  unusedSignal: 'Keine Regel sendet dieses Signal.',
  neverOpened:
    'Keine Regel öffnet diesen Tribut, daher sieht der Spieler ihn nie, und „ist bezahlt“ ist nie erfüllt.',
  waits: 'Computer, die darauf warten',
  wait: 'Spieler {seat}, Bedingung Nr. {slot}',
  waitNamed: 'Spieler {seat}, Bedingung Nr. {slot} {name}',
  raisedAtStart: 'zu Beginn gesendet',
  notSent: 'keine Regel sendet es an diesen Spieler',
  noWaits: 'Kein Computerplan wartet auf dieses Signal.',
  waitsLater: 'Den Plan eines Computers änderst du in der Stufe Spieler, die noch im Bau ist.',
  opening: {
    title: 'Eröffnungsregel hinzufügen',
    openedTitle: 'Eröffnungsregel',
    once: 'Eine Regel öffnet einen Tribut: Jedes weitere Öffnen beginnt ihn von vorn, ohne die geforderten Waren.',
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
    lines: counted('{count} Zeile der Regeln verwendet es.', '{count} Zeilen der Regeln verwenden es.'),
    keep: 'In diesen Zeilen bleibt ein leeres Feld: Die Karte startet nicht, bis du es füllst.',
    waits: 'Die Computer, die auf Signal Nr. {slot} warten, warten weiter, aber keine Regel sendet es mehr.',
    cancel: 'Abbrechen',
    confirmTribute: 'Tribut löschen',
    confirmSignal: 'Signal löschen',
    deletedTribute: 'Tribut {name} gelöscht.',
    deletedSignal: 'Signal {name} gelöscht.',
  },
} as const satisfies EditorMessages['rules']['signals'];
