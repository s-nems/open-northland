import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const questions = {
  part: 'Scelte',
  none: 'La mappa non ha ancora scelte.',
  add: {
    name: 'Scelta',
    hint: "Una domanda che una regola pone a un giocatore in una finestra; l'opzione scelta avvia le regole che la aspettano.",
  },
  name: 'Nome della scelta',
  lead: 'Una scelta è una domanda che la mappa pone a un giocatore: una regola la propone, il gioco apre una finestra con titolo, testo e opzioni, e la finestra aspetta finché il giocatore non ne sceglie una. Ogni opzione avvia le regole che la aspettano.',
  about:
    "Il nome lo vede solo l'autore; senza nome l'editor mostra il titolo. Il gioco conosce questa scelta come n. {slot}.",
  title: 'Titolo ({language})',
  titleNote: 'Il titolo della finestra. Le traduzioni si aggiungono nella fase «Testi e file».',
  titleKept: 'Una scelta ha sempre un titolo: se lo svuoti, resta quello di prima.',
  text: 'Testo ({language})',
  textNote:
    'Il testo più lungo sotto il titolo, per esempio ciò che dice un personaggio. Può restare vuoto. Invio va a capo; **parole** appare in grassetto e *parole* in corsivo.',
  textNone: 'nessuno',
  picture: "Immagine dell'interlocutore",
  pictureNote: 'Appare accanto al testo della scelta, per esempio il ritratto del personaggio che parla.',
  answers: 'Opzioni',
  answersNote:
    "Il giocatore sceglie una delle opzioni, da {min} a {max}. Una regola aspetta un'opzione per il suo numero: se ne togli una, quelle dopo salgono di un posto e le regole le seguono.",
  answer: 'Opzione {number} ({language})',
  answerKept: "Un'opzione ha sempre un testo: se lo svuoti, resta quello di prima.",
  answerIcon: "Immagine dell'opzione {number}",
  noIcon: 'Nessuna immagine',
  removeAnswer: "Rimuovi l'opzione {number}",
  addAnswer: 'Aggiungi opzione',
  answerProposed: 'Opzione {number}',
  answersFull: 'Una scelta ha al massimo {count} opzioni.',
  answersFew: 'Una scelta ha almeno {count} opzioni.',
  answerDeleting: {
    title: "Rimuovere l'opzione {number}?",
    confirm: "Rimuovi l'opzione",
    deleted: 'Opzione {number} rimossa.',
    lines: plural('La aspetta {count} riga delle regole.', 'La aspettano {count} righe delle regole.'),
  },
  computer: 'Un giocatore del computer sceglie',
  computerNote:
    'Un giocatore del computer sceglie questa opzione appena una regola gli propone la scelta. Senza, la scelta resta aperta per lui.',
  computerNone: 'niente (la scelta resta aperta)',
  computerAnswer: 'opzione {number}: {text}',
  usedBy: 'Usata dalle regole',
  roles: {
    asks: 'La propongono',
    closes: 'La chiudono',
    answered: 'Aspettano una scelta',
  },
  unasked: 'Nessuna regola propone questa scelta, quindi nessun giocatore la vedrà mai.',
  addAsking: 'Aggiungi una regola che la propone',
  askingRuleName: 'Proponi la scelta {name}',
  unanswered: "Nessuna regola aspetta l'opzione {number}, quindi sceglierla non cambia nulla.",
  addAnswered: "Aggiungi una regola che aspetta l'opzione {number}",
  answeredRuleName: "Dopo l'opzione {number} della scelta {name}",
  proposed: 'Scelta {number}',
  full: 'La mappa ha già tutte le scelte che può avere: {count}.',
  detail: 'n. {slot} · {answers}',
  answerCount: plural('{count} opzione', '{count} opzioni'),
  deleting: {
    title: 'Eliminare la scelta {name}?',
    confirm: 'Elimina la scelta',
    deleted: 'Scelta {name} eliminata.',
    lines: plural('La usa {count} riga delle regole.', 'La usano {count} righe delle regole.'),
  },
} as const satisfies EditorMessages['rules']['questions'];
