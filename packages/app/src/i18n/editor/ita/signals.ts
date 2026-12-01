import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const signals = {
  tributes: 'Tributi',
  signals: 'Segnali',
  noTributes: 'La mappa non ha ancora tributi.',
  noSignals: 'La mappa non ha ancora segnali.',
  addMenu: {
    tribute: {
      name: 'Tributo',
      hint: 'Un pagamento in merci che un giocatore versa nella finestra della diplomazia.',
    },
    signal: {
      name: 'Segnale',
      hint: "Un'indicazione per un giocatore del computer, che il suo piano aspetta.",
    },
  },
  asks: '{amount} × {good}',
  asksMore: { one: 'e {count} altro', few: 'e altri {count}', many: 'e altri {count}' },
  introTitle: 'Tributi e segnali',
  intro:
    "Un tributo è un pagamento in merci che un giocatore versa nella finestra della diplomazia. Un segnale è un'indicazione per il computer di un giocatore: una regola lo invia e il piano del computer lo aspetta. Scegline uno dall'elenco o aggiungine uno nuovo.",
  tributeName: 'Nome del tributo',
  signalName: 'Nome del segnale',
  aboutTribute:
    "Il nome lo vede solo l'autore. Il gioco conosce questo tributo come n. {slot}, assegnato dall'editor.",
  aboutSignal:
    "Il nome lo vede solo l'autore. Il gioco conosce questo segnale come n. {slot}, assegnato dall'editor: una condizione del computer con questo numero lo aspetta.",
  tributeLead:
    'Il giocatore che paga vede il tributo nella finestra della diplomazia come una richiesta di merci e può pagarlo. Il pagamento da solo non cambia nulla: succede qualcosa solo in una regola che aspetta la condizione «il tributo è stato pagato».',
  signalLead:
    "Un segnale è un'indicazione per il computer di un giocatore. Quando una regola lo invia con l'azione «invia il segnale», nel piano di quel computer vale la condizione che aspetta questo numero, e il computer fa ciò che il piano vi collega.",
  usedBy: 'Usato dalle regole',
  tributeRoles: {
    opens: 'Lo aprono',
    goods: 'Chiedono merci',
    paid: 'Aspettano il pagamento',
    withdraws: 'Lo ritirano',
  },
  signalRoles: { sends: 'Lo inviano', withdraws: 'Lo ritirano' },
  unusedTribute: 'Nessuna regola usa questo tributo. Il giocatore lo vedrà solo quando una regola lo aprirà.',
  unusedSignal: 'Nessuna regola usa questo segnale.',
  unpaid: 'Nessuna regola aspetta il pagamento, quindi pagare non cambia nulla.',
  addPaidRule: 'Aggiungi una regola che aspetta il pagamento',
  paidRuleName: 'Dopo il pagamento del tributo {name}',
  unsent: "Nessuna regola invia questo segnale: lo invia l'azione «invia il segnale» in una regola.",
  addSendingRule: 'Aggiungi una regola che lo invia',
  sendingRuleName: 'Invia il segnale {name}',
  neverOpened:
    'Nessuna regola apre questo tributo, quindi il giocatore non lo vedrà mai e «è stato pagato» non sarà mai vero.',
  waits: 'Computer che lo aspettano',
  wait: '{seat}, condizione n. {slot}',
  waitNamed: '{seat}, condizione n. {slot} {name}',
  raisedAtStart: "inviato all'inizio",
  notSent: 'nessuna regola lo invia a questo giocatore',
  noWaits: 'Il piano di nessun computer aspetta questo segnale.',
  opening: {
    title: 'Aggiungi una regola di apertura',
    openedTitle: 'Regola di apertura',
    once: 'Una sola regola apre un tributo: ogni nuova apertura lo ricomincia da capo, senza le merci che chiedeva.',
    lead: "Una nuova regola, attiva all'inizio, apre questo tributo e chiede subito le sue merci.",
    payer: 'Dal giocatore',
    payerHint: 'Questo giocatore paga il tributo.',
    receiver: 'Al giocatore',
    receiverHint:
      'Nella finestra della diplomazia di chi paga il tributo compare accanto a questo giocatore, una volta che chi paga lo ha incontrato e nessun blocco nasconde la coppia. Questo giocatore non riceve nulla.',
    text: 'Descrizione ({language})',
    textTip: 'Il giocatore la legge nella finestra della diplomazia.',
    goods: 'Merci (al massimo {count})',
    good: 'Merce',
    group: 'o altro cibo dello stesso gruppo',
    amount: 'Quante',
    goodsFull: 'Un tributo chiede al massimo {count} merci.',
    folder: 'Cartella',
    choose: 'Scegli',
    missing: 'Manca: {parts}.',
    parts: { payer: 'dal giocatore', receiver: 'al giocatore', text: 'la descrizione', goods: 'una merce' },
    joiner: ', ',
    sameSeat: 'Un giocatore non può pagare un tributo a sé stesso.',
    add: 'Aggiungi la regola di apertura',
    ruleName: 'Apri il tributo {name}',
    added: 'Aggiunta la regola {rule} nella cartella {folder}.',
  },
  deleting: {
    tribute: 'Eliminare il tributo {name}?',
    signal: 'Eliminare il segnale {name}?',
    lines: counted('Lo usa {count} riga delle regole.', 'Lo usano {count} righe delle regole.'),
    waits: 'Spariscono con esso le condizioni del computer che aspettano questo segnale: {conditions}.',
    emptied: 'Bisognerà completare ciò che le aspettava: {rows}.',
    counted:
      'Questo segnale non si può eliminare: altre condizioni contano il tempo dalle condizioni che lo aspettano: {rows}. Cambia prima quelle.',
    seatRow: '{seat}, {row}',
    confirmTribute: 'Elimina il tributo',
    confirmSignal: 'Elimina il segnale',
    deletedTribute: 'Tributo {name} eliminato.',
    deletedSignal: 'Segnale {name} eliminato.',
  },
} as const satisfies EditorMessages['rules']['signals'];
