import type { EditorMessages } from '../eng/index.js';

export const versions = {
  open: 'Versioni…',
  openTip: "Copie conservate dell'intera mappa a cui puoi tornare",
  title: 'Versioni',
  close: 'Torna alla mappa',
  current: {
    named: 'Ora: {version}, revisione {revision}',
    none: 'Ora: ancora nessuna versione, revisione {revision}',
  },
  changed: '{label} + modifiche',
  name: {
    label: 'Nome della versione',
    action: 'Dai un nome alla versione',
    tip: 'Salva la mappa e la conserva come versione con questo nome',
    empty: 'Scrivi un nome per la versione.',
    long: {
      one: 'Il nome di una versione ha al massimo {count} carattere.',
      few: 'Il nome di una versione ha al massimo {count} caratteri.',
      many: 'Il nome di una versione ha al massimo {count} caratteri.',
    },
  },
  named: 'Versioni con nome',
  auto: {
    heading: 'Versioni automatiche ({count})',
    about:
      "L'editor conserva la mappa da sé all'inizio di ogni sessione di modifica e prima di un ripristino, di un'importazione o di un aggiornamento del formato. Tiene le ultime {count}.",
  },
  reason: {
    session: 'Inizio della sessione',
    beforeRestore: 'Prima del ripristino',
    beforeImport: "Prima dell'importazione",
    beforeMigration: "Prima dell'aggiornamento del formato",
  },
  kind: { manual: 'con nome', auto: 'automatica' },
  revision: 'Revisione {revision}',
  release: 'gioco {release}',
  format: 'formato mappa {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Ripristina',
    openAsMap: 'Apri come mappa separata',
    download: 'Scarica',
    remove: 'Elimina',
  },
  newerTip:
    'Creata con una versione più recente del gioco (formato mappa {format}). Aggiorna il gioco per ripristinarla o aprirla.',
  restore: {
    title: 'Ripristinare «{version}»?',
    body: 'La mappa torna a questa versione. Il suo stato attuale viene prima conservato come versione automatica, così puoi tornarci.',
    unsaved: 'Le modifiche non salvate vengono salvate prima.',
    confirm: 'Ripristina',
    cancel: 'Annulla',
    failed: 'La versione non è stata ripristinata.',
  },
  remove: {
    title: 'Eliminare «{version}»?',
    trash: 'La versione finisce nel cestino del sistema.',
    permanent: 'La versione viene eliminata per sempre. Non si può annullare.',
    confirm: 'Elimina',
    cancel: 'Annulla',
  },
  toast: {
    named: 'Versione «{version}» conservata.',
    removed: 'Versione «{version}» eliminata.',
    trashed: 'Versione «{version}» spostata nel cestino.',
    removeFailed: 'Non è stato possibile eliminare la versione.',
  },
  failure: {
    notSaved: 'La mappa non è stata salvata, quindi nessuna versione ha ricevuto un nome.',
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
  unavailable: 'Non è stato possibile leggere le versioni.',
} as const satisfies EditorMessages['versions'];
