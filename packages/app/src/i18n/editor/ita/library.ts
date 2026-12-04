export const library = {
  title: 'Le mie mappe',
  subtitle: "Queste mappe sono anche nell'elenco delle mappe del gioco.",
  close: 'Torna alla mappa',
  binToggle: 'Cestino ({count})',
  binTip: "Mappe tolte dall'elenco. Il cestino le tiene per {days} giorni.",
  search: {
    placeholder: 'Cerca una mappa…',
    label: 'Cerca una mappa',
    tip: 'Cerca nei nomi delle mappe, in ogni loro lingua',
  },
  order: { label: 'Ordine', recent: 'Modificate di recente', name: 'Per nome' },
  kind: { skirmish: 'Schermaglia', scenario: 'Scenario' },
  cells: '{width} x {height} caselle',
  players: { one: '{count} giocatore', few: '{count} giocatori', many: '{count} giocatori' },
  savedToday: 'oggi, {time}',
  size: '{size} MiB',
  copyOf: 'Copia della mappa «{name}»',
  copyOfGone: 'Copia di una mappa che non esiste più',
  unnamed: 'Mappa senza nome',
  missing: 'Mancano alcuni file di questa mappa, quindi non si può aprire.',
  unreadable: {
    newer: 'Salvata con una versione più recente del gioco. Aggiorna il gioco per aprirla.',
    older:
      'Salvata da una versione precedente del gioco che questa versione non sa leggere. Il gioco la conserva: puoi salvarne i file su file.',
    broken:
      'I dati salvati di questa mappa sono danneggiati, quindi non si può aprire. Il gioco la conserva: puoi salvarne i file su file.',
  },
  action: {
    open: 'Apri',
    play: 'Gioca',
    duplicate: 'Duplica',
    exportFile: 'Salva su file',
    remove: 'Elimina',
    restore: 'Ripristina',
    showFolder: 'Apri la cartella delle mappe',
  },
  playTip: 'Apre la mappa e chiede se avviare la partita',
  playOpenTip: 'Chiede se avviare la partita sulla mappa aperta',
  playDraft: "Il gioco non carica una bozza. Apri la mappa: l'editor dice cosa correggere.",
  draftLine: 'Bozza: il gioco non la carica ancora.',
  removeOpen: "Non puoi eliminare questa mappa mentre è aperta nell'editor.",
  duplicating: 'Duplico…',
  toast: {
    binned: '«{name}» è nel cestino. Il cestino tiene le mappe per {days} giorni.',
    restored: 'Mappa «{name}» ripristinata.',
    duplicated: 'Mappa duplicata come «{name}».',
    removedForGood: {
      one: '{count} mappa eliminata per sempre.',
      few: '{count} mappe eliminate per sempre.',
      many: '{count} mappe eliminate per sempre.',
    },
    changed:
      "Nel frattempo questa mappa è stata cambiata in un'altra finestra, quindi è rimasta com'era. L'elenco la mostra com'è ora.",
    keptChanged: "Le mappe cambiate nel frattempo in un'altra finestra sono rimaste dove sono ora.",
    failed:
      "Non è stato possibile cambiare l'elenco delle mappe. L'elenco mostra le mappe come sono salvate.",
    trashed: 'La mappa «{name}» è nel cestino del sistema.',
    notTrashed: "Il cestino del sistema non ha accettato la mappa, che è rimasta dov'era.",
  },
  copyFailed: {
    unreadable: 'Questa mappa non si può aprire, quindi non si può duplicare.',
    full: 'Spazio insufficiente per una copia di questa mappa ({needs} MiB).',
    failed: 'Non è stato possibile duplicare la mappa.',
    noDataPack:
      'Questa versione del gioco non conosce il suo pacchetto di dati, quindi non duplica la mappa.',
  },
  bin: {
    note: "Una mappa nel cestino non è nell'elenco delle mappe del gioco. Il cestino la elimina per sempre {days} giorni dopo che è stata tolta.",
    since: 'Nel cestino dal {date}. Sparisce per sempre il {until}.',
    empty: 'Il cestino è vuoto.',
    emptyAction: 'Svuota il cestino',
    emptyTitle: 'Svuotare il cestino?',
    emptyBody: {
      one: '{count} mappa sparirà per sempre. Non si può annullare.',
      few: '{count} mappe spariranno per sempre. Non si può annullare.',
      many: '{count} mappe spariranno per sempre. Non si può annullare.',
    },
    confirm: 'Elimina per sempre',
    cancel: 'Annulla',
  },
  removeToTrash: {
    title: 'Eliminare la mappa «{name}»?',
    body: 'La mappa finisce nel cestino del sistema.',
    confirm: 'Elimina',
  },
  removeMissing: {
    title: 'Eliminare per sempre la mappa «{name}»?',
    body: 'Mancano i suoi file, quindi non si può né aprire né spostare nel cestino. Non si può annullare.',
  },
  removeKept: {
    title: 'Eliminare per sempre la mappa «{name}»?',
    body: 'Questa versione del gioco non sa leggerla, ma i suoi file sono conservati. Eliminandola li perdi per sempre e non si può annullare. Per tenerli, salvali prima su file.',
  },
  none: 'Non hai ancora nessuna mappa salvata. Salva la mappa aperta e comparirà qui.',
  noneWithoutMap:
    'Non hai ancora nessuna mappa salvata. Inizia una nuova mappa o apri una copia di una mappa del gioco.',
  noMatch: 'Niente corrisponde a questa ricerca.',
  unavailable: "Non è stato possibile leggere l'elenco delle mappe.",
  mayEvict:
    'Il browser non ha promesso di conservare queste mappe: quando gli manca spazio, può eliminarle senza chiedere. Puoi consentirlo nelle impostazioni di questo sito nel browser (archiviazione persistente).',
} as const;
