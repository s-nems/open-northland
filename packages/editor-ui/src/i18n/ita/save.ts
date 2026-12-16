export const save = {
  label: 'Stato del salvataggio della mappa',
  state: {
    copy: 'Copia, non salvata',
    copyChanged: 'Copia, modifiche non salvate',
    unsaved: 'Modifiche non salvate',
    saving: 'Salvataggio…',
    savingCopy: 'Salvo la copia…',
    saved: 'Salvata',
    failed: 'Non salvata',
  },
  tipSavedAt: '{state}. Ultimo salvataggio: {time}',
  copyChanges: {
    one: 'Copia: {count} modifica non salvata',
    few: 'Copia: {count} modifiche non salvate',
    many: 'Copia: {count} modifiche non salvate',
  },
  tipCopy: 'Di questa copia non si conserva nulla fino al primo salvataggio (Ctrl+S).',
  newMap: {
    state: { copy: 'Nuova mappa, non salvata', copyChanged: 'Nuova mappa, modifiche non salvate' },
    changes: {
      one: 'Nuova mappa: {count} modifica non salvata',
      few: 'Nuova mappa: {count} modifiche non salvate',
      many: 'Nuova mappa: {count} modifiche non salvate',
    },
    tip: 'Di questa mappa non si conserva nulla fino al primo salvataggio (Ctrl+S).',
    about:
      'Questa è una nuova mappa. Il primo salvataggio la aggiunge a «Le mie mappe», e da allora si salva da sola.',
    aboutManual: 'Questa è una nuova mappa. Il primo salvataggio la aggiunge a «Le mie mappe».',
    leave: 'Questa è una nuova mappa che non è ancora in «Le mie mappe».',
  },
  about: {
    copy: "Questa è una copia di una mappa del gioco. Salvandola entra in «Le mie mappe» come nuova mappa, e la mappa del gioco resta com'è.",
    mission: 'La copia è una mappa a sé, fuori dalla campagna.',
    missionWithSubMaps: 'La copia è una mappa a sé, fuori dalla campagna, con le sottomappe di questa mappa.',
    unsaved: 'La mappa ha modifiche che non sono ancora in «Le mie mappe».',
    saving: 'Salvo la mappa…',
    saved: "La mappa è salvata in «Le mie mappe». Nel gioco la trovi nell'elenco delle mappe.",
  },
  lastSave: 'Ultimo salvataggio: {time}.',
  cause: {
    browser: 'Spazio insufficiente nel browser per questa mappa ({needs} MiB).',
    disk: 'Spazio insufficiente sul disco per questa mappa ({needs} MiB).',
    changed:
      "Nel frattempo questa mappa è stata salvata in un'altra finestra: ora «Le mie mappe» contiene quella versione. Per non sovrascrivere nulla, l'editor non salverà le tue modifiche su di essa.",
    removed:
      "Nel frattempo la mappa salvata è stata rimossa da «Le mie mappe», per esempio in un'altra finestra.",
    binned:
      "Nel frattempo questa mappa è stata spostata nel cestino, per esempio in un'altra finestra. «Ripristina e salva» la toglie dal cestino con le tue modifiche.",
    failed: 'Non è stato possibile salvare la mappa.',
    migrationNotKept:
      "Questa mappa è salvata in un formato più vecchio. Non è stato possibile conservarne una copia in quel formato prima di passarla a quello attuale, quindi l'editor non l'ha sovrascritta.",
    tooLarge:
      'La mappa è troppo grande perché il gioco la carichi: occuperebbe {size} MiB, e il gioco carica al massimo {max} MiB. Rimpicciolisci la mappa o rimuovi una sottomappa, poi salva di nuovo.',
  },
  details: 'Dettagli',
  storedIntact: "L'ultimo salvataggio delle {time} è intatto.",
  notStoredYet: 'Questa mappa non è ancora in «Le mie mappe».',
  changesKept:
    "Le tue modifiche sono nell'editor aperto: continui a lavorare e l'annullamento funziona. Si perdono solo se chiudi l'editor senza salvare.",
  unsavedSteps: {
    one: 'Modifiche non salvate: {count}.',
    few: 'Modifiche non salvate: {count}.',
    many: 'Modifiche non salvate: {count}.',
  },
  action: {
    save: 'Salva',
    saveCopy: 'Salva la copia',
    saveNew: 'Salva la mappa',
    retry: 'Riprova',
    saveAsNew: 'Salva come nuova mappa',
    openStored: 'Carica la versione salvata',
    openLibrary: 'Apri «Le mie mappe»',
    restoreAndSave: 'Ripristina e salva',
    exportFile: 'Salva su file',
  },
  saveKey: 'Ctrl+S',
  autosave: 'Salvataggio automatico',
  autosaveTip:
    "Salva una mappa di «Le mie mappe» poco dopo ogni modifica. Disattivato: la mappa si salva solo con «Salva» o Ctrl+S, e se esci con modifiche non salvate l'editor prima chiede.",
  toast: {
    saved: 'Mappa salvata.',
    savedCopy: "Mappa salvata in «Le mie mappe» come «{name}». D'ora in poi si salva da sola.",
    savedCopyManual: 'Mappa salvata in «Le mie mappe» come «{name}».',
    failed: 'Non è stato possibile salvare la mappa. Il motivo è sotto «Non salvata» nella barra in alto.',
    sessionVersionLost:
      'Mappa salvata, ma non è stato possibile conservarne la versione precedente a questa sessione di modifica.',
  },
  leave: {
    title: 'La mappa non è salvata',
    copy: 'Questa è una copia di una mappa del gioco che non è ancora in «Le mie mappe».',
    lose: 'Se esci senza salvare, le modifiche non salvate vanno perse.',
    stay: "Resta nell'editor",
    discard: 'Esci senza salvare',
    saveAndLeave: 'Salva ed esci',
    saveAsNewAndLeave: 'Salva come nuova mappa ed esci',
    playing: '«Gioca» usa la mappa salvata, quindi prima la mappa deve essere salvata.',
    saveAndPlay: 'Salva e gioca',
    saveAsNewAndPlay: 'Salva come nuova mappa e gioca',
  },
  openStored: {
    title: 'Caricare la versione salvata?',
    body: "L'editor aprirà la mappa com'è salvata in «Le mie mappe». Le modifiche di questa finestra vanno perse.",
    cancel: 'Annulla',
  },
  noDataPack:
    "Questa versione del gioco non conosce il suo pacchetto di dati, quindi l'editor non apre una mappa del gioco come copia.",
} as const;
