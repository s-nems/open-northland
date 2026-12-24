import type { EditorMessages } from '../eng/index.js';

export const mapFile = {
  name: '{name}.zip',
  draftName: '{name} (bozza).zip',
  unnamed: 'Mappa',
  saving: 'Salvo il file…',
  saved: 'File «{file}» salvato.',
  savedAsOpen:
    "File «{file}» salvato con la mappa com'è aperta ora. In «Le mie mappe» resta l'ultimo salvataggio.",
  savedCopy: 'File «{file}» salvato. Questa copia non è ancora in «Le mie mappe».',
  saveFailed: 'Non è stato possibile salvare il file con la mappa.',
  editorDropped: {
    newer:
      "Le note dell'editor di questa mappa vengono da una versione più recente, quindi sono state tralasciate: i segni «Va bene così» e la fine della partita sono stati letti di nuovo dalla mappa. Salvando la mappa verranno sostituite con le note attuali dell'editor.",
    unliftable:
      "Le note dell'editor di questa mappa vengono da una versione più vecchia e non è stato possibile convertirle, quindi sono state tralasciate: i segni «Va bene così» e la fine della partita sono stati letti di nuovo dalla mappa. Salvando la mappa verranno sostituite con le note attuali dell'editor.",
    unreadable:
      "Non è stato possibile leggere le note dell'editor di questa mappa, quindi sono state tralasciate: i segni «Va bene così» e la fine della partita sono stati letti di nuovo dalla mappa. Salvando la mappa verranno sostituite con le note attuali dell'editor.",
  },
  missing: {
    mapPicture: "Il file non è stato salvato: manca l'immagine della mappa.",
    picture: "Il file non è stato salvato: manca un'immagine della pagina di briefing «{page}».",
    recording:
      'Il file non è stato salvato: manca una registrazione ({language}) della pagina di briefing «{page}».',
    unusedPicture: "Il file non è stato salvato: manca un'immagine elencata dalla mappa.",
    unusedRecording: 'Il file non è stato salvato: manca una registrazione elencata dalla mappa.',
    film: 'Il file non è stato salvato: manca un video della pagina di briefing «{page}».',
    unusedFilm: 'Il file non è stato salvato: manca un video elencato dalla mappa.',
    unusedSubtitles: 'Il file non è stato salvato: mancano dei sottotitoli elencati dalla mappa.',
    unusedGraphics: 'Il file non è stato salvato: manca una grafica elencata dalla mappa.',
    fix: 'Aggiungilo di nuovo o rimuovilo in «{stage}», nella scheda «{tab}».',
  },
  loadTip:
    'Una mappa salvata con «Salva su file» o una mappa del vecchio gioco: ZIP, RAR, C2M, un EXE di installazione o un solo file map.dat.',
  folderTip: 'Una cartella di mappa: copiata da «Le mie mappe» o del vecchio gioco, con il file map.dat.',
  loading: 'Carico «{file}»…',
  progress: '«{file}»: {step}',
  cancel: 'Annulla',
  cancelled: 'Caricamento di «{file}» interrotto. In «Le mie mappe» non è cambiato nulla.',
  loaded: 'Mappa «{name}» caricata.',
  loadedRenamed: "Mappa caricata come «{name}»: nell'elenco c'è già una mappa con questo nome.",
  replaced: 'Mappa «{name}» sostituita. Lo stato precedente è tra le versioni di questa mappa.',
  draft: 'È una bozza. {reason}',
  refused: 'Il file «{file}» non è stato caricato. {reason}',
  refusedFolder: 'La cartella «{file}» non è stata caricata. {reason}',
  refusal: {
    tooLarge: 'Il file è più grande della mappa più grande ({size} MiB).',
    noMap: "Questo file non contiene una mappa salvata nell'editor.",
    damaged: 'Il file è danneggiato o incompleto.',
    locked: 'Il file è cifrato o compresso in un modo che il gioco non sa leggere.',
    overfull: 'Il file contiene più di quanto stia in una mappa.',
    badName: 'Il file contiene una voce con un nome non ammesso o un collegamento al posto di un file.',
    sameName: 'Il file contiene due voci con lo stesso nome.',
    severalMaps: 'Il file contiene due o più mappe. Carica ciascuna da un file a sé.',
    assets: "Manca un'immagine o una registrazione della mappa, oppure una di esse è danneggiata.",
    language:
      "I suoi testi sono scritti in una lingua che questa versione dell'editor non conosce: {language}.",
    full: 'Spazio insufficiente per questa mappa ({needs} MiB).',
    failed: 'Non è stato possibile caricare la mappa.',
    changed: "Nel frattempo questa mappa è stata modificata in un'altra finestra. Carica di nuovo il file.",
    notKept:
      'Non è stato possibile conservare prima la tua mappa come versione, quindi non è stata sostituita.',
    openNotSaved: 'Non è stato possibile salvare la mappa aperta, quindi non è stata sostituita.',
    noDataPack:
      'Questa versione del gioco non conosce il suo pacchetto di dati, quindi non carica una mappa da file.',
    noOriginalMap:
      'Non contiene una mappa. Scegli un file salvato con «Salva su file» o un archivio con una cartella di mappa del vecchio gioco, quella con map.dat.',
    noMapInFolder:
      'Non contiene una mappa. Scegli una cartella di mappa copiata da «Le mie mappe» o una del vecchio gioco, quella con map.dat.',
    severalInFolder: 'Questa cartella contiene più mappe. Scegli la cartella di una sola mappa.',
    emptyFolder: 'In questa cartella non ci sono file. Scegli la cartella in cui si trova la mappa.',
    brokenMapDat:
      'Non riesco a leggere il terreno della mappa: il file map.dat è danneggiato o viene da un altro gioco.',
  },
  held: {
    title: 'Hai già questa mappa',
    unnamed: 'Mappa',
    verdict: {
      identical: 'La mappa «{name}» di questo file è già in «Le mie mappe», nella stessa versione.',
      newer: 'Il file contiene una versione più recente della mappa «{name}».',
      older: 'Il file contiene una versione della mappa «{name}» più vecchia della tua.',
      diverged:
        "Il file contiene un'altra copia della stessa versione della mappa «{name}»: stesso numero di salvataggio, contenuto diverso. Forse qualcuno ha modificato la mappa insieme a te.",
    },
    incoming: 'Nel file',
    yours: 'La tua',
    noVersion: 'senza nome di versione',
    revision: 'salvataggio {revision}',
    saved: 'salvata il {date}',
    author: 'autore: {author}',
    olderWarning: 'Sostituendola, la tua mappa torna alla versione più vecchia.',
    divergedWarning: 'Sostituendola, la copia del file prende il posto della tua.',
    savedGames:
      'Le partite salvate sulla tua mappa non si caricheranno più, perché la mappa del file ha altre regole.',
    binned: 'La tua mappa è nel cestino. Sostituendola, esce dal cestino.',
    open: "Questa mappa è aperta nell'editor. Dopo la sostituzione si riapre.",
    kept: "Prima di sostituirla, l'editor conserva la tua mappa come versione automatica «Prima dell'importazione».",
    notReplaceable:
      'Questa mappa viene dal catalogo o dal vecchio gioco, quindi non si può sostituire. Puoi tenerle entrambe.',
    replace: 'Sostituisci',
    keepBoth: 'Tienile entrambe',
    cancel: 'Annulla',
    close: 'Chiudi',
    openHeld: 'Apri',
  },
  choose: {
    title: 'Quali mappe caricare?',
    subtitle: {
      one: "In «{name}» c'è {count} mappa",
      few: 'In «{name}» ci sono {count} mappe',
      many: 'In «{name}» ci sono {count} mappe',
    },
    note: "Ogni mappa spuntata entra in «Le mie mappe» come copia a sé. Il file sul disco resta com'è.",
    unconverted: 'Questa mappa non si può caricare. {reason}',
    load: 'Carica le spuntate',
    cancel: 'Annulla',
  },
  several: {
    title: {
      one: 'Mappe caricate: {done} su {count}',
      few: 'Mappe caricate: {done} su {count}',
      many: 'Mappe caricate: {done} su {count}',
    },
    note: "Ogni mappa caricata è una copia nel nuovo formato, già salvata in «Le mie mappe». Il file sul disco resta com'è.",
    notes: 'Non riportato: {lost}, cambiato: {changed}. Vedrai i dettagli quando apri questa mappa.',
    whole: 'È stato riportato tutto.',
    draft: 'Bozza: {reason}',
    ok: 'OK',
  },
  converted: {
    title: 'Mappa caricata',
    intro:
      "È una copia nel nuovo formato, già salvata in «Le mie mappe». Il file sul disco resta com'è, e l'editor non salva mappe nel vecchio formato.",
    terrainOnly:
      'È stato caricato solo il terreno. Per caricare tutta la mappa, scegli la sua cartella e non il solo file map.dat.',
    draft: 'La copia è una bozza. Il gioco non la caricherà finché non correggi questo: {reason}',
    lost: 'Non riportato',
    resolved: 'Righe delle regole tralasciate o sostituite',
    resolvedLine: {
      dropped: 'Regola {rule}, azione {line}: tralasciata, perché il gioco non può eseguirla.',
      always:
        'Regola {rule}, condizione {line}: salvata come «subito», perché per il gioco è sempre soddisfatta.',
      never:
        'Regola {rule}, condizione {line}: salvata come «mai», perché per il gioco non è mai soddisfatta.',
    },
    changed: 'Cambiato nella conversione',
    recordings: 'Registrazioni del narratore salvate in formato Ogg Opus: {count}, in tutto {size} MiB.',
    roads: 'Le strade dipinte ora sono strade su cui camminano i coloni.',
    neverHolds:
      'Regole la cui condizione il gioco non soddisfa mai, salvate come regole che non scattano mai: {count}.',
    keptGroups:
      'Conteggi di veicoli ed edifici che davano ai contati il gruppo 12345, ora contano senza cambiare gruppo, quindi i contati restano nei loro gruppi: {count}.',
    filmlessEnd:
      'Finali con un filmato che la campagna non ha, salvati come finali semplici. Se giochi da solo dopo una sconfitta o una vittoria, ora il gioco li salta invece di lasciare la mappa: {count}.',
    roundedTimes:
      'Tempi dei piani del computer che non cadevano su un secondo intero, arrotondati al secondo più vicino: {count}.',
    ok: 'OK',
    whole: 'La mappa «{name}» è stata caricata come copia nel nuovo formato. È stato riportato tutto.',
  },
} as const satisfies EditorMessages['mapFile'];
