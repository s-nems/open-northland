import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Verifica',
  summary: 'Se il gioco carica la mappa e che cosa conviene correggere.',
  previous: 'Precedente',
  next: 'Successivo',
  previousTip: 'Problema precedente (Maiusc + F4)',
  nextTip: 'Problema successivo (F4)',
  at: '{at} di {count}',
  listed: '{count} nella lista',
  withEach: '{position} · {each}',
  each: '{at} di {count}',
  none: 'nessun problema',
  sections: {
    blocks: { title: 'Blocca il gioco', note: 'Il gioco non caricherà la mappa finché non lo correggi.' },
    warning: {
      title: 'Da controllare',
      note: "Il gioco carica la mappa. Se deve essere così, segna l'avviso con «Va bene così».",
    },
    todo: {
      title: 'Da fare prima della prima partita',
      note: 'Non sono errori, solo i prossimi passi di una nuova mappa.',
    },
    intended: { title: 'Voluti', note: 'Non contano come avvisi. Il segno è salvato nella mappa.' },
  },
  sectionLabel: '{title}: {count}',
  stage: 'fase {stage}',
  intended: 'Va bene così',
  intendedAll: 'Va bene così (tutti)',
  intendedTip: 'Resta nella lista, attenuato, e non conta più come avviso',
  intendedAllTip:
    'Segna tutti questi avvisi insieme. Restano nella lista, attenuati, e non contano più come avvisi',
  unmark: 'Togli il segno',
  unmarkAll: 'Togli i segni (tutti)',
  showEach: 'Mostrali uno per uno ({count})',
  foldEach: 'Chiudi la lista',
  clear: 'Niente da correggere. La mappa è pronta per giocare.',
  trail: 'Verifica {at} di {count}',
  trailFixed: 'Verifica: corretto, {count} nella lista',
  trailIntended: 'Verifica: voluto, {count} nella lista',
  jumped: '{at} di {count}: {problem}',
  jumpedNoPlace: '{at} di {count}: {problem} (senza posto sulla mappa)',
  backToList: 'Torna alla lista',
  nothingToFix: "Non c'è niente da correggere.",
  foot: {
    note: 'Un file con la mappa, da mandare a qualcuno o da tenere come copia. In una stanza non serve mandarlo: la stanza passa da sé la mappa ai giocatori.',
    draftNote: {
      one: "Salvare su file funziona sempre. Ora nasce una bozza: l'editor la apre, e il gioco la mostra nell'elenco in grigio con il motivo, perché {count} problema blocca il gioco.",
      few: "Salvare su file funziona sempre. Ora nasce una bozza: l'editor la apre, e il gioco la mostra nell'elenco in grigio con il motivo, perché {count} problemi bloccano il gioco.",
      many: "Salvare su file funziona sempre. Ora nasce una bozza: l'editor la apre, e il gioco la mostra nell'elenco in grigio con il motivo, perché {count} problemi bloccano il gioco.",
    },
    save: 'Salva su file',
    saveDraft: 'Salva su file (bozza)',
    tip: 'Un solo file con tutta la mappa: le sue sottomappe, immagini e registrazioni.',
  },
  steps: {
    intended: 'segnato «Va bene così»',
    unmarked: 'tolto il segno «Va bene così»',
  },
  intendedFull: 'La mappa non contiene altri segni «Va bene così». Togline uno per segnarne un altro.',
  moreLinks: 'E altri {count}: scorrili con F4 o con «Successivo».',
  notRun:
    "Il controllo se il gioco carica la mappa non è partito. L'elenco mostra ciò che l'editor ha controllato da sé; riproverà dopo la prossima modifica.",
  omitted:
    "Il gioco ha elencato solo una parte degli avvisi (ne ha tralasciati almeno {count}). Correggi quelli dell'elenco e appariranno i successivi.",
  fix: {
    rule: 'Apri la regola #{number}',
    namedRule: 'Apri la regola #{number} «{label}»',
    fill: {
      conditions: 'Completa la regola #{number}: condizione {index}',
      actions: 'Completa la regola #{number}: azione {index}',
    },
    line: {
      conditions: 'Apri la regola #{number}: condizione {index}',
      actions: 'Apri la regola #{number}: azione {index}',
    },
    group: 'Apri il gruppo {number}',
    namedGroup: 'Apri il gruppo «{label}»',
    place: 'Mostra il luogo ({x}, {y})',
    namedPlace: 'Mostra il luogo «{label}»',
    seat: 'Mostra il giocatore {seat}',
    players: 'Apri i giocatori',
    unit: 'Mostra sulla mappa',
    text: 'Mostra il testo',
    page: 'Apri la pagina del briefing',
    missingTexts: 'Mostra i testi mancanti',
    description: 'Scrivi una descrizione',
    file: 'Mostra il file',
    map: 'Mostra sulla mappa',
    ending: 'Imposta come finisce la partita',
    addon: {
      siege: 'Apri «Assedio»',
      gearSchedule: 'Apri «Forniture di armi nel tempo»',
      deathDrops: 'Apri «Nessun bottino dai caduti»',
      mode: 'Apri «Modalità di questa mappa»',
    },
    plan: 'Mostra il piano del computer del giocatore {seat}',
    fillPlan: 'Completa il piano del computer del giocatore {seat}',
  },
  problems: {
    players: {
      unlistedSeat:
        "La mappa indica il giocatore {seat}, che non c'è. Il gioco salta tutto ciò che lo riguarda.",
      addPlayers: 'Aggiungi i giocatori: su questa mappa non gioca ancora nessuno.',
      placeStarts: 'Posiziona le partenze dei giocatori: dove ognuno comincia, con il quartier generale.',
      subMapWithoutPlayers: {
        one: '{count} sottomappa non ha ancora giocatori: aggiungi quelli che devono giocarci.',
        few: '{count} sottomappe non hanno ancora giocatori: aggiungi quelli che devono giocarci.',
        many: '{count} sottomappe non hanno ancora giocatori: aggiungi quelli che devono giocarci.',
      },
      computerWithoutUnit: {
        one: '{count} giocatore guidato dal computer non ha nessuna unità e nessuna regola lo indica: non fa nulla nella partita.',
        few: '{count} giocatori guidati dal computer non hanno nessuna unità e nessuna regola li indica: non fanno nulla nella partita.',
        many: '{count} giocatori guidati dal computer non hanno nessuna unità e nessuna regola li indica: non fanno nulla nella partita.',
      },
      noHeadquarters: {
        one: '{count} giocatore che una persona può prendere ha unità nella schermaglia ma nessun quartier generale, da cui di solito parte la partita.',
        few: '{count} giocatori che una persona può prendere hanno unità nella schermaglia ma nessun quartier generale, da cui di solito parte la partita.',
        many: '{count} giocatori che una persona può prendere hanno unità nella schermaglia ma nessun quartier generale, da cui di solito parte la partita.',
      },
      closedWithUnits:
        'Il giocatore {seat} ({seatName}) è chiuso, ma ha unità sulla mappa ({units}). Nulla di tutto ciò compare nella partita.',
      closedNamedByRules:
        'Il giocatore {seat} ({seatName}) è chiuso, ma delle regole lo usano ({rules}). Quelle regole non trovano né la sua gente né i suoi edifici.',
      offerAtNoComputer:
        'Il giocatore {seat} ({seatName}) ha offerte commerciali, ma il gioco commercia solo negli edifici dei giocatori guidati dal computer: queste offerte non funzionano.',
      foreignBuildings:
        "Il giocatore {seat} ({seatName}) possiede edifici di un'altra tribù ({buildings}). Il gioco li posa e la sua gente ci lavora, ma con lo «Sviluppo delle professioni» attivo, come di norma, il giocatore non può ampliarli.",
      keptLobbyRows: {
        one: "{count} riga delle impostazioni della stanza è arrivata dall'originale senza modifiche: l'editor non la mostra né la cambia.",
        few: "{count} righe delle impostazioni della stanza sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
        many: "{count} righe delle impostazioni della stanza sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
      },
      keptPlanRows: {
        one: "Nel piano del giocatore {seat} ({seatName}) {count} riga è arrivata dall'originale senza modifiche: l'editor non la mostra né la cambia.",
        few: "Nel piano del giocatore {seat} ({seatName}) {count} righe sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
        many: "Nel piano del giocatore {seat} ({seatName}) {count} righe sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
      },
      startApart: {
        one: '{count} partenza è su una terra diversa da quella della maggior parte delle partenze: la sua gente non raggiunge le altre a piedi.',
        few: '{count} partenze sono su una terra diversa da quella della maggior parte delle partenze: la loro gente non raggiunge le altre a piedi.',
        many: '{count} partenze sono su una terra diversa da quella della maggior parte delle partenze: la loro gente non raggiunge le altre a piedi.',
      },
      startOnScrap: {
        one: '{count} partenza sta su un lembo di terra da cui non si va da nessuna parte.',
        few: '{count} partenze stanno su lembi di terra da cui non si va da nessuna parte.',
        many: '{count} partenze stanno su lembi di terra da cui non si va da nessuna parte.',
      },
    },
    rules: {
      rawCondition: {
        one: '{count} condizione di regola è scritta in un modo che il gioco non capisce. Il gioco la considera sempre vera.',
        few: '{count} condizioni di regole sono scritte in un modo che il gioco non capisce. Il gioco le considera sempre vere.',
        many: '{count} condizioni di regole sono scritte in un modo che il gioco non capisce. Il gioco le considera sempre vere.',
      },
      rawAction: {
        one: '{count} azione di regola è scritta in un modo che il gioco non capisce. Il gioco non ne fa nulla.',
        few: '{count} azioni di regole sono scritte in un modo che il gioco non capisce. Il gioco non ne fa nulla.',
        many: '{count} azioni di regole sono scritte in un modo che il gioco non capisce. Il gioco non ne fa nulla.',
      },
      repeatWithoutPause: {
        one: '{count} regola si ripete senza una pausa propria, quindi scatta ogni pochi secondi finché le sue condizioni valgono.',
        few: '{count} regole si ripetono senza una pausa propria, quindi scattano ogni pochi secondi finché le loro condizioni valgono.',
        many: '{count} regole si ripetono senza una pausa propria, quindi scattano ogni pochi secondi finché le loro condizioni valgono.',
      },
      wildSeatUnread: {
        one: "In {count} riga di regola c'è «selvatici» dove il gioco legge solo i giocatori della mappa: quella riga non fa nulla.",
        few: "In {count} righe di regole c'è «selvatici» dove il gioco legge solo i giocatori della mappa: quelle righe non fanno nulla.",
        many: "In {count} righe di regole c'è «selvatici» dove il gioco legge solo i giocatori della mappa: quelle righe non fanno nulla.",
      },
      animalsReadBuildings: {
        one: "In {count} riga di regola c'è un gruppo di edifici dove il gioco cerca animali: non ne trova nessuno.",
        few: "In {count} righe di regole c'è un gruppo di edifici dove il gioco cerca animali: non ne trova nessuno.",
        many: "In {count} righe di regole c'è un gruppo di edifici dove il gioco cerca animali: non ne trova nessuno.",
      },
      placeOffMap: {
        one: '{count} luogo è fuori dalla mappa: le regole che lo usano non vi trovano nulla.',
        few: '{count} luoghi sono fuori dalla mappa: le regole che li usano non vi trovano nulla.',
        many: '{count} luoghi sono fuori dalla mappa: le regole che li usano non vi trovano nulla.',
      },
      endingFolderGone:
        "La cartella di regole che l'editor ha scritto per la fine della partita non c'è più: la scelta in «Come finisce la partita» non ha più regole sue.",
      noWayToWin:
        'Nessuna regola che il gioco esegue dà la vittoria: il gioco carica la mappa, ma nessuno può vincerla.',
      endingWaiting:
        'La fine della partita aspetta i giocatori: la sua regola nasce quando la mappa ha un giocatore umano e qualcuno con cui giocare.',
      endingOutdated:
        'Le regole della fine della partita sono state scritte per un altro tipo di mappa o per altri giocatori di quelli che la mappa ha ora: scegli di nuovo la fine.',
      goalsWithoutLobby:
        'This map is no skirmish yet has goal table rows: the game reads them only in a skirmish, so here the rules alone decide how the match ends.',
      neverSwitchedOn: {
        one: "{count} regola è spenta all'inizio e nessun'altra regola la attiva: non scatta mai.",
        few: "{count} regole sono spente all'inizio e nessun'altra regola le attiva: non scattano mai.",
        many: "{count} regole sono spente all'inizio e nessun'altra regola le attiva: non scattano mai.",
      },
      anyWithoutConditions: {
        one: '{count} regola aspetta «una qualsiasi delle condizioni» e non ne ha: non scatta mai.',
        few: '{count} regole aspettano «una qualsiasi delle condizioni» e non ne hanno: non scattano mai.',
        many: '{count} regole aspettano «una qualsiasi delle condizioni» e non ne hanno: non scattano mai.',
      },
      pauseUnpaced: {
        one: '{count} regola si ripete, e la sua ultima condizione di tempo frena le ripetizioni solo quando devono valere tutte le condizioni: qui no.',
        few: '{count} regole si ripetono, e la loro ultima condizione di tempo frena le ripetizioni solo quando devono valere tutte le condizioni: qui no.',
        many: '{count} regole si ripetono, e la loro ultima condizione di tempo frena le ripetizioni solo quando devono valere tutte le condizioni: qui no.',
      },
      untaggedGroup: {
        one: 'In {count} riga di regola è scelto «tutti senza gruppo»: sono quasi tutte le persone e gli edifici di tutti i giocatori, e il campo del giocatore non li restringe.',
        few: 'In {count} righe di regole è scelto «tutti senza gruppo»: sono quasi tutte le persone e gli edifici di tutti i giocatori, e il campo del giocatore non li restringe.',
        many: 'In {count} righe di regole è scelto «tutti senza gruppo»: sono quasi tutte le persone e gli edifici di tutti i giocatori, e il campo del giocatore non li restringe.',
      },
      emptyGroupDied: {
        one: "{count} condizione «non c'è nessuno in vita» guarda un gruppo in cui non entra nulla: vale dall'inizio della partita.",
        few: "{count} condizioni «non c'è nessuno in vita» guardano gruppi in cui non entra nulla: valgono dall'inizio della partita.",
        many: "{count} condizioni «non c'è nessuno in vita» guardano gruppi in cui non entra nulla: valgono dall'inizio della partita.",
      },
      unusedPlace: {
        one: '{count} luogo non è usato da nessuna regola né da nessun piano del computer: forse è rimasto da una regola cancellata.',
        few: '{count} luoghi non sono usati da nessuna regola né da nessun piano del computer: forse sono rimasti da regole cancellate.',
        many: '{count} luoghi non sono usati da nessuna regola né da nessun piano del computer: forse sono rimasti da regole cancellate.',
      },
      unusedGroup: {
        one: '{count} gruppo non è usato da nessuna regola né da nessun piano del computer: farne parte non cambia nulla nella partita.',
        few: '{count} gruppi non sono usati da nessuna regola né da nessun piano del computer: farne parte non cambia nulla nella partita.',
        many: '{count} gruppi non sono usati da nessuna regola né da nessun piano del computer: farne parte non cambia nulla nella partita.',
      },
      keptRuleRows: {
        one: "{count} regola ha righe arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
        few: "{count} regole hanno righe arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
        many: "{count} regole hanno righe arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
      },
      keptMapRows: {
        one: "{count} riga dei dati della mappa è arrivata dall'originale senza modifiche: l'editor non la mostra né la cambia.",
        few: "{count} righe dei dati della mappa sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
        many: "{count} righe dei dati della mappa sono arrivate dall'originale senza modifiche: l'editor non le mostra né le cambia.",
      },
    },
    texts: {
      missingMainLanguage: {
        one: "{count} testo non ha una versione nella lingua della mappa: il giocatore lo vede in un'altra lingua o non lo vede affatto.",
        few: "{count} testi non hanno una versione nella lingua della mappa: il giocatore li vede in un'altra lingua o non li vede affatto.",
        many: "{count} testi non hanno una versione nella lingua della mappa: il giocatore li vede in un'altra lingua o non li vede affatto.",
      },
      unusedFile: {
        one: '{count} file della mappa non è usato da nessuna parte, ma conta nel limite dei file.',
        few: '{count} file della mappa non sono usati da nessuna parte, ma contano nel limite dei file.',
        many: '{count} file della mappa non sono usati da nessuna parte, ma contano nel limite dei file.',
      },
      writeDescription: "Aggiungi una breve descrizione della mappa per l'elenco delle mappe.",
      missingTranslations: {
        one: 'Manca {count} testo {language}: il giocatore lo vede {fallback}.',
        few: 'Mancano {count} testi {language}: il giocatore li vede {fallback}.',
        many: 'Mancano {count} testi {language}: il giocatore li vede {fallback}.',
      },
    },
    terrain: {
      unknownMaterial:
        "La mappa nomina il suolo «{name}», che questa versione del gioco non conosce: l'editor non sceglie per esso motivi né raccordi.",
      unknownPattern:
        'La mappa usa il motivo di suolo «{name}», che questa versione del gioco non conosce: il gioco mostra quelle caselle diversamente, e vi si cammina come su terra normale.',
      unknownTransition:
        'La mappa usa il raccordo tra suoli «{name}», che questa versione del gioco non conosce: il gioco non lo disegna.',
    },
    objects: {
      unknownObjectType:
        "La mappa colloca l'oggetto «{name}», che questa versione del gioco non conosce: il gioco non lo colloca.",
      fishOffWater: {
        one: "{count} banco di pesci è fuori dall'acqua: nessun pescatore lo pesca.",
        few: "{count} banchi di pesci sono fuori dall'acqua: nessun pescatore li pesca.",
        many: "{count} banchi di pesci sono fuori dall'acqua: nessun pescatore li pesca.",
      },
      unitOffLand: {
        one: "{count} unità sta sull'acqua o su un terreno dove non si cammina: nella partita resta bloccata.",
        few: "{count} unità stanno sull'acqua o su un terreno dove non si cammina: nella partita restano bloccate.",
        many: "{count} unità stanno sull'acqua o su un terreno dove non si cammina: nella partita restano bloccate.",
      },
      ignoredLink: {
        one: '{count} persona ha una casa o un lavoro che il gioco ignora: altra professione, altro giocatore, edificio pieno o sconosciuto.',
        few: '{count} persone hanno una casa o un lavoro che il gioco ignora: altra professione, altro giocatore, edificio pieno o sconosciuto.',
        many: '{count} persone hanno una casa o un lavoro che il gioco ignora: altra professione, altro giocatore, edificio pieno o sconosciuto.',
      },
      houseInWater: {
        one: "{count} edificio sta nell'acqua o vi ha la porta: il gioco non lo posa.",
        few: "{count} edifici stanno nell'acqua o vi hanno la porta: il gioco non li posa.",
        many: "{count} edifici stanno nell'acqua o vi hanno la porta: il gioco non li posa.",
      },
    },
    check: {
      staleMark: {
        one: '{count} segno «Va bene così» riguarda qualcosa che la mappa non ha più: non segna nulla.',
        few: '{count} segni «Va bene così» riguardano qualcosa che la mappa non ha più: non segnano nulla.',
        many: '{count} segni «Va bene così» riguardano qualcosa che la mappa non ha più: non segnano nulla.',
      },
    },
    blocks: {
      emptyField: {
        one: "Nelle regole c'è {count} campo «{field}» vuoto (regole con tali campi: {subjects}). Il gioco non carica la mappa finché non lo compili.",
        few: 'Nelle regole ci sono {count} campi «{field}» vuoti (regole con tali campi: {subjects}). Il gioco non carica la mappa finché non li compili.',
        many: 'Nelle regole ci sono {count} campi «{field}» vuoti (regole con tali campi: {subjects}). Il gioco non carica la mappa finché non li compili.',
      },
      emptyPlanField: {
        one: 'Il piano del computer del giocatore {seat} ({seatName}) ha {count} campo vuoto. Il gioco non carica la mappa finché non lo compili.',
        few: 'Il piano del computer del giocatore {seat} ({seatName}) ha {count} campi vuoti. Il gioco non carica la mappa finché non li compili.',
        many: 'Il piano del computer del giocatore {seat} ({seatName}) ha {count} campi vuoti. Il gioco non carica la mappa finché non li compili.',
      },
    },
  },
  conversion: {
    noScript: 'La mappa non ha uno script: nessun giocatore, edificio, persona o regola.',
    noTexts: 'La mappa non ha testi: nessuna descrizione, testo delle regole o pagina del briefing.',
    keptAsText:
      "Righe di regola salvate come testo perché l'editor non le capisce (il gioco le legge come prima): {count}.",
    unreadRows: 'Righe di regola tralasciate perché il gioco non le legge mai: {count}.',
    skippedUnits:
      'Edifici, persone e animali tralasciati come li tralascia il gioco, perché i dati del gioco non hanno il loro nome o stanno fuori dalla mappa o in un posto occupato: {count}.',
    droppedDetails:
      'Dettagli di edifici e persone tralasciati come li tralascia il gioco (una merce che il gioco non conosce, o un legame con qualcosa che non è sulla mappa): {count}.',
    missingTexts:
      'Testi che le regole nominano e che mancano nella cartella della mappa, lasciati vuoti: {count}.',
    missingPages:
      'Pagine del briefing che le regole aprono e che mancano nella cartella della mappa, lasciate vuote: {count}.',
  },
} as const satisfies EditorMessages['check'];
