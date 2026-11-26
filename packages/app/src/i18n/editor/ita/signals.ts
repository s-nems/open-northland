import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const signals = {
  tributes: 'Tributi',
  signals: 'Segnali',
  tributesLabel: 'Tributi della mappa',
  signalsLabel: 'Segnali della mappa',
  add: 'Aggiungi',
  noTributes: 'La mappa non ha ancora tributi.',
  noSignals: 'La mappa non ha ancora segnali.',
  noRules: 'nessuna regola',
  introTitle: 'Tributi e segnali',
  intro:
    'Un tributo è un pagamento in merci che un giocatore versa nella finestra della diplomazia. Un segnale è un avviso per il computer di un giocatore: una regola lo invia e il piano del computer lo aspetta. Scegline uno dalla lista o aggiungine uno nuovo.',
  tributeName: 'Nome del tributo',
  signalName: 'Nome del segnale',
  aboutTribute:
    "Il nome lo vede solo l'autore. Il gioco conosce questo tributo come n. {slot}, assegnato dall'editor.",
  aboutSignal:
    "Il nome lo vede solo l'autore. Il gioco conosce questo segnale come n. {slot}, assegnato dall'editor: una condizione del computer con questo numero lo aspetta.",
  nameEmpty: 'Il nome non può essere vuoto.',
  delete: 'Elimina',
  tributeLead:
    'Un tributo toglie merci a un giocatore quando lo paga nella finestra della diplomazia. Il giocatore accanto al quale il tributo compare lì non riceve nulla.',
  signalLead:
    'Un segnale è un avviso per il computer di un giocatore: una regola lo invia o lo ritira, e il piano del computer lo aspetta con una condizione dello stesso numero.',
  usedBy: 'Regole che lo usano',
  showUsers: "Mostra queste regole nell'elenco ({count})",
  tributeRoles: {
    opens: 'Lo aprono',
    goods: 'Chiedono merci',
    paid: 'Aspettano il pagamento',
    withdraws: 'Lo ritirano',
  },
  signalRoles: { sends: 'Lo inviano', withdraws: 'Lo ritirano' },
  unusedTribute: 'Nessuna regola usa questo tributo. Il giocatore lo vedrà solo quando una regola lo aprirà.',
  unusedSignal: 'Nessuna regola invia questo segnale.',
  neverOpened:
    'Nessuna regola apre questo tributo, quindi il giocatore non lo vedrà mai e «è pagato» non sarà mai vero.',
  waits: 'Computer che lo aspettano',
  wait: 'giocatore {seat}, condizione n. {slot}',
  waitNamed: 'giocatore {seat}, condizione n. {slot} {name}',
  raisedAtStart: "inviato all'inizio",
  notSent: 'nessuna regola lo invia a questo giocatore',
  noWaits: 'Il piano di nessun computer aspetta questo segnale.',
  waitsLater: 'Il piano del computer si modifica nella fase Giocatori, ancora in costruzione.',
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
    keep: 'In quelle righe resterà un campo vuoto: la mappa non partirà finché non lo riempi.',
    waits:
      'I computer che aspettano il segnale n. {slot} continuano ad aspettare, ma nessuna regola lo invierà più.',
    cancel: 'Annulla',
    confirmTribute: 'Elimina il tributo',
    confirmSignal: 'Elimina il segnale',
    deletedTribute: 'Tributo {name} eliminato.',
    deletedSignal: 'Segnale {name} eliminato.',
  },
} as const satisfies EditorMessages['rules']['signals'];
