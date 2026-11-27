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
  missing: {
    mapPicture: "Il file non è stato salvato: manca l'immagine della mappa.",
    picture: "Il file non è stato salvato: manca un'immagine della pagina di briefing «{page}».",
    recording:
      'Il file non è stato salvato: manca una registrazione ({language}) della pagina di briefing «{page}».',
    unusedPicture: "Il file non è stato salvato: manca un'immagine elencata dalla mappa.",
    unusedRecording: 'Il file non è stato salvato: manca una registrazione elencata dalla mappa.',
    fix: 'Aggiungilo di nuovo o rimuovilo in «{stage}», nella scheda «{tab}».',
  },
  loadTip: 'Una mappa salvata in precedenza con «Salva su file», su questo o un altro computer.',
  loading: 'Carico «{file}»…',
  loaded: 'Mappa «{name}» caricata.',
  loadedRenamed: "Mappa caricata come «{name}»: nell'elenco c'è già una mappa con questo nome.",
  draft: 'È una bozza. {reason}',
  refused: 'Il file «{file}» non è stato caricato. {reason}',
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
    full: 'Spazio insufficiente per questa mappa ({needs} MiB).',
    failed: 'Non è stato possibile caricare la mappa.',
    noDataPack:
      'Questa versione del gioco non conosce il suo pacchetto di dati, quindi non carica una mappa da file.',
    oneFile: 'Scegli un solo file con una mappa.',
  },
} as const satisfies EditorMessages['mapFile'];
