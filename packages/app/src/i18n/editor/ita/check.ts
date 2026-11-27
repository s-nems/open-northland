import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Verifica',
  summary: 'Se il gioco carica la mappa e che cosa conviene correggere.',
  previous: 'Precedente',
  next: 'Successivo',
  previousTip: 'Problema precedente (Maiusc + F8)',
  nextTip: 'Problema successivo (F8)',
  at: '{at} di {count}',
  listed: '{count} nella lista',
  withEach: '{position} · {each}',
  each: '{at} di {count}',
  none: 'nessun problema',
  sections: {
    blocks: { title: 'Blocca il gioco', note: 'Il gioco non caricherà la mappa finché non lo correggi.' },
    warning: {
      title: 'Da controllare',
      note: 'Il gioco carica la mappa. Se deve essere così, segna la nota come voluta.',
    },
    todo: {
      title: 'Da fare prima della prima partita',
      note: 'Non sono errori, solo i prossimi passi di una nuova mappa.',
    },
    intended: { title: 'Volute', note: 'Non contano come note. Il segno è salvato nella mappa.' },
  },
  sectionLabel: '{title}: {count}',
  stage: 'fase {stage}',
  intended: 'Va bene così',
  intendedAll: 'Va bene così (tutte)',
  intendedTip: 'Resta nella lista, attenuata, e non conta più come nota',
  intendedAllTip:
    'Segna tutte queste note insieme. Restano nella lista, attenuate, e non contano più come note',
  unmark: 'Togli il segno',
  unmarkAll: 'Togli i segni (tutte)',
  showEach: 'Mostra ciascuna ({count})',
  foldEach: 'Chiudi la lista',
  clear: 'Niente da correggere. La mappa è pronta per giocare.',
  notRunning:
    'La verifica della mappa è ancora in costruzione. Qui comparirà ciò che impedisce al gioco di caricare la mappa e ciò che conviene controllare, e ogni riga porterà alla sua correzione.',
  trail: 'Verifica {at} di {count}',
  trailFixed: 'Verifica: corretto, {count} nella lista',
  trailIntended: 'Verifica: voluta, {count} nella lista',
  jumped: '{at} di {count}: {problem}',
  jumpedNoPlace: '{at} di {count}: {problem} (senza posto sulla mappa)',
  backToList: 'Torna alla lista',
  nothingToFix: 'Non c’è niente da correggere.',
  gameRefusals: {
    title: 'Il gioco non caricherà questa mappa:',
    openUnfilled: 'Mostra i campi vuoti',
    openSeat: 'Mostra il giocatore',
  },
  notRunningWalk: 'La verifica della mappa è ancora in costruzione. Non c’è ancora una lista dei problemi.',
} as const satisfies EditorMessages['check'];
