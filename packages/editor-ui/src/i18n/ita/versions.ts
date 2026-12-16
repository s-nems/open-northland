import type { EditorMessages } from '../eng/index.js';

export const versions = {
  open: 'Versioni',
  openTip: "Copie conservate dell'intera mappa a cui puoi tornare",
  chipTip: "Ora: {version}. Le versioni sono copie conservate dell'intera mappa a cui puoi tornare",
  title: 'Versioni',
  close: 'Torna alla mappa',
  current: {
    named: 'Ora: {version}',
    none: 'Ora: ancora nessuna versione con nome',
  },
  changed: '{label} + modifiche',
  name: {
    label: 'Nome della versione',
    action: 'Salva versione',
    tip: 'Salva la mappa e la conserva come versione con questo nome',
    empty: 'Scrivi un nome per la versione.',
    notLine: 'Il nome di una versione è una sola riga di testo semplice.',
    long: {
      one: 'Il nome di una versione ha al massimo {count} carattere.',
      few: 'Il nome di una versione ha al massimo {count} caratteri.',
      many: 'Il nome di una versione ha al massimo {count} caratteri.',
    },
  },
  description: {
    label: 'Descrizione (facoltativa)',
    placeholder: 'Per esempio, che cosa è cambiato in questa versione',
    long: {
      one: 'La descrizione di una versione ha al massimo {count} carattere.',
      few: 'La descrizione di una versione ha al massimo {count} caratteri.',
      many: 'La descrizione di una versione ha al massimo {count} caratteri.',
    },
    more: 'Mostra tutta la descrizione',
    less: 'Mostra meno',
  },
  named: 'Versioni con nome',
  auto: {
    heading: 'Versioni automatiche ({count})',
    about:
      "L'editor conserva la mappa da sé all'inizio di ogni sessione di modifica e prima di un ripristino, di un'importazione o di un aggiornamento del formato. Tiene fino alle ultime {count}.",
  },
  reason: {
    session: 'Inizio della sessione',
    beforeRestore: 'Prima del ripristino',
    beforeImport: "Prima dell'importazione",
    beforeMigration: "Prima dell'aggiornamento del formato",
  },
  now: { same: 'ora', changed: 'ora, con modifiche' },
  basedOn: 'basata su {label}',
  revision: 'Revisione {revision}',
  release: 'gioco {release}',
  format: 'formato mappa {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Ripristina',
    openAsMap: 'Apri come mappa separata',
    restoreTip: 'La mappa torna a questa versione. Il suo stato attuale resta conservato.',
    openAsMapTip:
      'Salva questa versione come una nuova mappa separata in «Le mie mappe». Questa mappa e le sue versioni restano come sono.',
    download: 'Scarica',
    remove: 'Elimina',
  },
  newerTip:
    'Creata con una versione più recente del gioco (formato mappa {format}). Aggiorna il gioco per ripristinarla o aprirla.',
  restore: {
    title: 'Ripristinare «{version}»?',
    body: "La mappa prende il contenuto di questa versione. L'editor conserva prima il suo stato attuale come versione automatica «{before}», così non perdi nulla.",
    others: "Le altre versioni restano nell'elenco e puoi tornare a ognuna di esse.",
    unsaved: 'Le modifiche non salvate vengono salvate prima.',
    confirm: 'Ripristina',
    cancel: 'Annulla',
    failed: 'La versione non è stata ripristinata.',
  },
  restored: {
    notice:
      '«{version}» ripristinata. Lo stato precedente della mappa è conservato come versione automatica «{before}».',
    undo: 'Annulla il ripristino',
    show: 'Mostra le versioni',
  },
  replace: {
    title: 'La versione {version} esiste già',
    question: 'Sostituirla con lo stato attuale?',
    warning: "Se l'hai già inviata a qualcuno, esisteranno due mappe diverse con lo stesso nome di versione.",
    all: {
      one: 'Questo sostituisce {count} versione con questo nome.',
      few: 'Questo sostituisce tutte le {count} versioni con questo nome.',
      many: 'Questo sostituisce tutte le {count} versioni con questo nome.',
    },
    confirm: 'Sostituisci',
  },
  remove: {
    title: 'Eliminare «{version}»?',
    trash: 'La versione finisce nel cestino del sistema.',
    permanent: 'La versione viene eliminata per sempre. Non si può annullare.',
    confirm: 'Elimina',
  },
  toast: {
    named: 'Versione «{version}» salvata.',
    replaced: 'Versione «{version}» sostituita con lo stato attuale.',
    replacedTrash: 'Versione «{version}» sostituita. Quella vecchia è nel cestino del sistema.',
    removed: 'Versione «{version}» eliminata.',
    trashed: 'Versione «{version}» spostata nel cestino.',
    removeFailed: 'Non è stato possibile eliminare la versione.',
  },
  failure: {
    notSaved: 'La mappa non è stata salvata, quindi nessuna versione è stata salvata.',
    oldKept:
      "Versione «{version}» salvata, ma non è stato possibile rimuovere quella vecchia. Nell'elenco ci sono entrambe.",
    notKept:
      'La mappa è stata salvata con questo nome di versione, ma non è stato possibile conservarne la copia.',
    full: 'Lo spazio non basta.',
    missing: "Questa versione non c'è più. Forse è stata eliminata in un'altra finestra.",
    removed: 'La mappa non è più in «Le mie mappe», oppure è nel cestino.',
    changed: "Nel frattempo la mappa è stata salvata in un'altra finestra.",
    newer:
      'È stata creata con una versione più recente del gioco (formato mappa {format}), che questa versione non sa leggere.',
    beforeNotKept: 'Non è stato possibile conservare prima lo stato attuale della mappa come versione.',
    failed: 'Non è stato possibile scrivere la mappa.',
    noDataPack:
      'Questa versione del gioco non conosce il suo pacchetto di dati, quindi non può aprire una versione come mappa.',
    notOpened: 'La versione non è stata aperta come mappa.',
  },
  total: 'Le versioni di questa mappa occupano in tutto {size}.',
  empty:
    "Una versione è una copia conservata dell'intera mappa a cui puoi tornare. La mappa su cui lavori continua a salvarsi come sempre.",
  noNamed: 'Ancora nessuna versione con nome.',
  nameInEditor:
    "Una nuova versione si salva nell'editor: apri la mappa e fai clic sul pulsante della versione accanto al suo nome.",
  unavailable: 'Non è stato possibile leggere le versioni.',
} as const satisfies EditorMessages['versions'];
