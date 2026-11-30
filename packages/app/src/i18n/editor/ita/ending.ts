import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const ending = {
  waiting: 'in attesa dei giocatori',
  unwritten: 'non scritta',
  byRules: 'decidono le regole della mappa',
  byLastStanding: "fino all'ultimo sulla mappa",
  more: 'Dettagli',
  less: 'Chiudi',
  noWin: 'Nessuna regola dà la vittoria. Il gioco carica comunque la mappa.',
  detail: {
    lastStanding:
      "Vince l'ultimo giocatore o l'ultima squadra rimasta sulla mappa. Ci pensa il gioco stesso, quindi l'editor non scrive nulla.",
    rivals: 'Vince {human} quando sono eliminati: {rivals}.',
    otherHumans:
      'Vince solo {human}. Gli altri giocatori guidati da una persona contano come rivali: {others}.',
    goodsRow:
      'Vince chi per primo raccoglie {goods}. È una riga della tabella degli obiettivi della mappa, non una regola.',
    goodsRule: 'Vince {human} quando raccoglie {goods}.',
    goodsItem: '{amount} × {good}',
    peopleRow:
      'Vince chi per primo ha {people}. È una riga della tabella degli obiettivi della mappa, non una regola.',
    peopleRule: 'Vince {human} quando ha {people}.',
    timeWon: 'Dopo {time} di gioco {human} vince.',
    timeLost: 'Dopo {time} di gioco {human} perde e tutte le regole si spengono.',
    ownRules: "Decidono l'esito le tue regole con le azioni «vince» e «perde».",
    written: "L'editor l'ha scritto come regola normale nella cartella {folder}.",
    edited:
      "Le regole nella cartella {folder} differiscono da ciò che l'editor scriverebbe ora per i giocatori sulla mappa: le hai cambiate tu, oppure sono cambiati i giocatori.",
    editedRows:
      "Hai cambiato le righe della tabella degli obiettivi che chiudono la partita dopo che l'editor le ha scritte.",
    waits:
      "Prima aggiungi i giocatori: uno guidato da una persona e un suo rivale. L'editor scriverà la regola «{choice}» quando saranno sulla mappa.",
    openPlayers: 'Apri la fase Giocatori',
    verdictRules:
      'Le regole di questa mappa annunciano vittoria o sconfitta, quindi il gioco non aggiunge la sua regola «Ultimo sulla mappa»: decidono queste regole.',
    noVerdictRules:
      'Nessuna regola annuncia vittoria o sconfitta e nessuna riga della tabella degli obiettivi conta merci o persone, quindi il gioco chiude la partita con la sua regola «Ultimo sulla mappa».',
    allies: "Non devono essere eliminati quelli che all'inizio sono amichevoli con {human}: {allies}.",
    unwritten: "La regola di questa fine non è scritta: hai annullato la scrittura dell'editor.",
    write: 'Scrivi la regola',
  },
  inhabitants: counted('{count} abitante', '{count} abitanti'),
  soldiers: counted('{count} soldato', '{count} soldati'),
  fields: {
    amount: 'Quanti',
    goods: 'Merci, tutte insieme',
    addGood: 'Aggiungi una merce…',
    removeGood: 'Rimuovi: {name}',
    people: 'Chi',
    inhabitants: 'abitanti',
    soldiers: 'soldati',
    time: 'Dopo',
    outcome: 'Allora il giocatore',
    won: 'vince',
    lost: 'perde',
  },
  ask: {
    title: 'Che fare con le regole nella cartella {folder}?',
    rowsTitle: 'Che fare con le righe cambiate della tabella degli obiettivi?',
    text: "Le regole che contiene differiscono da ciò che l'editor scriverebbe ora per i giocatori sulla mappa: le hai cambiate tu, oppure sono cambiati i giocatori. Puoi tenerle come regole tue: restano e continuano a funzionare accanto alla nuova fine. Oppure eliminarle con la fine precedente. Annulla (Ctrl + Z) riporta tutto.",
    keep: 'Tienile come mie regole',
    remove: 'Elimina queste regole',
    cancel: 'Annulla',
  },
  removed: 'La cartella {folder} è sparita con la fine precedente.',
  emptied: counted(
    "{count} riga di un'altra regola che la nominava ora è vuota.",
    '{count} righe di altre regole che la nominavano ora sono vuote.',
  ),
  rowsRemoved: counted(
    '{count} riga è sparita dalla tabella degli obiettivi.',
    '{count} righe sono sparite dalla tabella degli obiettivi.',
  ),
  pending:
    "Ora la mappa ha i suoi giocatori, quindi l'editor ha scritto la regola di fine partita nella cartella {folder}.",
  pendingAgain:
    "I giocatori sulla mappa sono cambiati, quindi l'editor ha riscritto la regola di fine partita.",
} as const satisfies EditorMessages['rules']['ending'];
