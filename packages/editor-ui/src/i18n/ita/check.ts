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
    mode: "Apri «Modalità di un'altra mappa»",
    file: 'Mostra il file',
    map: 'Mostra sulla mappa',
    ending: 'Imposta come finisce la partita',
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
      defendWithoutCap:
        "Nel piano del giocatore {seat} ({seatName}) il compito {task} difende un'area con almeno {min} soldati e senza limite superiore, e il gioco a una difesa così non assegna nessuno. Imposta il suo massimo di soldati, oppure il minimo a 0.",
      bandLeastPastMost:
        'Nel piano del giocatore {seat} ({seatName}) il compito {task} prende almeno {min} soldati e al massimo {max}, quindi il gioco non gli assegna nessuno. Imposta il minimo non oltre il massimo.',
      offerAtNoComputer:
        'Il giocatore {seat} ({seatName}) ha offerte commerciali, ma il gioco commercia solo negli edifici dei giocatori guidati dal computer: queste offerte non funzionano.',
      foreignBuildings:
        "Il giocatore {seat} ({seatName}) possiede edifici del set di un'altra tribù ({buildings}). Il gioco li posa e la sua gente ci lavora, ma con lo «Sviluppo delle professioni» attivo, come di norma, il giocatore non può ampliarli. I set comuni a tutte le tribù non contano.",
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
      repeatWithoutPause: {
        one: '{count} regola si ripete senza una pausa propria, quindi scatta ogni pochi secondi finché le sue condizioni valgono.',
        few: '{count} regole si ripetono senza una pausa propria, quindi scattano ogni pochi secondi finché le loro condizioni valgono.',
        many: '{count} regole si ripetono senza una pausa propria, quindi scattano ogni pochi secondi finché le loro condizioni valgono.',
      },
      seatRunsAlike: {
        one: '{count} regola si ripete per più giocatori ma non usa né «questo giocatore» né qualcosa che ogni giocatore ha di proprio, quindi fa la stessa cosa una volta per giocatore.',
        few: '{count} regole si ripetono per più giocatori ma non usano né «questo giocatore» né qualcosa che ogni giocatore ha di proprio, quindi fanno la stessa cosa una volta per giocatore.',
        many: '{count} regole si ripetono per più giocatori ma non usano né «questo giocatore» né qualcosa che ogni giocatore ha di proprio, quindi fanno la stessa cosa una volta per giocatore.',
      },
      randomCountPastRules: {
        one: '{count} azione estrae più regole di quante ne elenca: le attiva tutte, senza estrazione.',
        few: '{count} azioni estraggono più regole di quante ne elencano: le attivano tutte, senza estrazione.',
        many: '{count} azioni estraggono più regole di quante ne elencano: le attivano tutte, senza estrazione.',
      },
      placeOffMap: {
        one: '{count} luogo è fuori dalla mappa: le regole che lo usano non vi trovano nulla.',
        few: '{count} luoghi sono fuori dalla mappa: le regole che li usano non vi trovano nulla.',
        many: '{count} luoghi sono fuori dalla mappa: le regole che li usano non vi trovano nulla.',
      },
      chestWithoutContents:
        'Una regola colloca la cassa «{name}» senza un contenuto indicato: aperta, darà ciò che indica il numero della sua dimensione, oppure nulla.',
      endingFolderGone:
        "La cartella di regole che l'editor ha scritto per la fine della partita non c'è più: la scelta in «Come finisce la partita» non ha più regole sue.",
      noWayToWin:
        'Nessuna regola che il gioco esegue dà la vittoria: il gioco carica la mappa, ma nessuno può vincerla.',
      endingWaiting:
        'La fine della partita aspetta i giocatori: la sua regola nasce quando la mappa ha un giocatore umano e qualcuno con cui giocare.',
      endingOutdated:
        'Le regole della fine della partita sono state scritte per un altro tipo di mappa o per altri giocatori di quelli che la mappa ha ora: scegli di nuovo la fine.',
      victoryOffMultiplayer:
        'Questa mappa non è una schermaglia, ma ha righe nella tabella degli obiettivi: il gioco le legge solo in una schermaglia, quindi qui sono solo le regole a decidere come finisce la partita.',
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
        one: 'In {count} riga di regola un’azione agisce sulle unità mai assegnate a un gruppo: le rimuove, cede, manda, sposta, ricostruisce, raggruppa di nuovo, equipaggia o rifornisce di merci, oppure ne cambia il comportamento o la sovrapposizione. Sono quasi tutte quelle del loro tipo, di ogni giocatore, e il campo del giocatore non le restringe.',
        few: 'In {count} righe di regole un’azione agisce sulle unità mai assegnate a un gruppo: le rimuove, cede, manda, sposta, ricostruisce, raggruppa di nuovo, equipaggia o rifornisce di merci, oppure ne cambia il comportamento o la sovrapposizione. Sono quasi tutte quelle del loro tipo, di ogni giocatore, e il campo del giocatore non le restringe.',
        many: 'In {count} righe di regole un’azione agisce sulle unità mai assegnate a un gruppo: le rimuove, cede, manda, sposta, ricostruisce, raggruppa di nuovo, equipaggia o rifornisce di merci, oppure ne cambia il comportamento o la sovrapposizione. Sono quasi tutte quelle del loro tipo, di ogni giocatore, e il campo del giocatore non le restringe.',
      },
      emptyGroupDied: {
        one: "{count} condizione aspetta che sparisca un gruppo in cui non entra mai nulla: vale dall'inizio della partita.",
        few: "{count} condizioni aspettano che spariscano gruppi in cui non entra mai nulla: valgono dall'inizio della partita.",
        many: "{count} condizioni aspettano che spariscano gruppi in cui non entra mai nulla: valgono dall'inizio della partita.",
      },
      tributeWithoutGoods: {
        one: '{count} tributo si apre senza merci: nessuna regola chiede merci per esso dopo che si apre, quindi conta subito come pagato.',
        few: '{count} tributi si aprono senza merci: nessuna regola chiede merci per essi dopo che si aprono, quindi contano subito come pagati.',
        many: '{count} tributi si aprono senza merci: nessuna regola chiede merci per essi dopo che si aprono, quindi contano subito come pagati.',
      },
      signalUnheard: {
        one: '{count} segnale va a un giocatore il cui piano del computer non lo aspetta: il gioco lo scarta.',
        few: '{count} segnali vanno a giocatori i cui piani del computer non li aspettano: il gioco li scarta.',
        many: '{count} segnali vanno a giocatori i cui piani del computer non li aspettano: il gioco li scarta.',
      },
      countUngroups: {
        one: '{count} conteggio toglie ciò che conta da ogni gruppo, mentre il giocatore ha piazzato unità di quel tipo in gruppi: le lasciano quando la condizione viene verificata. «Contali soltanto» mantiene i gruppi.',
        few: '{count} conteggi tolgono ciò che contano da ogni gruppo, mentre i giocatori hanno piazzato unità di quel tipo in gruppi: le lasciano quando le condizioni vengono verificate. «Contali soltanto» mantiene i gruppi.',
        many: '{count} conteggi tolgono ciò che contano da ogni gruppo, mentre i giocatori hanno piazzato unità di quel tipo in gruppi: le lasciano quando le condizioni vengono verificate. «Contali soltanto» mantiene i gruppi.',
      },
      readsItself: {
        one: '{count} regola aspetta di valere essa stessa: il gioco non può giudicarla, quindi non scatta mai.',
        few: '{count} regole aspettano di valere esse stesse: il gioco non può giudicarle, quindi non scattano mai.',
        many: '{count} regole aspettano di valere esse stesse: il gioco non può giudicarle, quindi non scattano mai.',
      },
      runsInLoop: {
        one: "{count} azione esegue le azioni di una regola che riporta alla sua stessa regola: l'esecuzione si interrompe dove torna a una regola le cui azioni sono già in corso.",
        few: "{count} azioni eseguono le azioni di regole che riportano alle loro stesse regole: l'esecuzione si interrompe dove torna a una regola le cui azioni sono già in corso.",
        many: "{count} azioni eseguono le azioni di regole che riportano alle loro stesse regole: l'esecuzione si interrompe dove torna a una regola le cui azioni sono già in corso.",
      },
      counterNeverChanges: {
        one: '{count} condizione confronta un contatore che nessuna regola imposta o cambia: la risposta non cambierà mai.',
        few: '{count} condizioni confrontano un contatore che nessuna regola imposta o cambia: la risposta non cambierà mai.',
        many: '{count} condizioni confrontano un contatore che nessuna regola imposta o cambia: la risposta non cambierà mai.',
      },
      sharedOnlyMain: {
        one: '{count} contatore condiviso è nominato solo dalle regole della mappa principale: nessuna sottomappa lo legge o lo cambia.',
        few: '{count} contatori condivisi sono nominati solo dalle regole della mappa principale: nessuna sottomappa li legge o li cambia.',
        many: '{count} contatori condivisi sono nominati solo dalle regole della mappa principale: nessuna sottomappa li legge o li cambia.',
      },
      movedWithinArea: {
        one: "{count} spostamento da un'area finisce in un punto dentro quell'area: il gioco allora non sposta nessuno. Scegli un punto fuori dall'area.",
        few: "{count} spostamenti da un'area finiscono in un punto dentro quell'area: il gioco allora non sposta nessuno. Scegli punti fuori dalle aree.",
        many: "{count} spostamenti da un'area finiscono in un punto dentro quell'area: il gioco allora non sposta nessuno. Scegli punti fuori dalle aree.",
      },
      travelOnMultiplayer: {
        one: "{count} azione porta su un'altra mappa, e una stanza multigiocatore non può avviare una mappa così. Rimuovila oppure togli la mappa dall'elenco multigiocatore.",
        few: "{count} azioni portano su un'altra mappa, e una stanza multigiocatore non può avviare una mappa così. Rimuovile oppure togli la mappa dall'elenco multigiocatore.",
        many: "{count} azioni portano su un'altra mappa, e una stanza multigiocatore non può avviare una mappa così. Rimuovile oppure togli la mappa dall'elenco multigiocatore.",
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
      filmsStayBehind: {
        one: '{count} video non rientra in ciò che una stanza multigiocatore può inviare: chi riceve la mappa dalla stanza gioca senza quel video.',
        few: '{count} video non rientrano in ciò che una stanza multigiocatore può inviare: chi riceve la mappa dalla stanza gioca senza quei video.',
        many: '{count} video non rientrano in ciò che una stanza multigiocatore può inviare: chi riceve la mappa dalla stanza gioca senza quei video.',
      },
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
      chestWithoutContents:
        'La cassa «{name}» non ha un contenuto indicato: aperta, darà ciò che indica il numero del suo livello, oppure nulla.',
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
        one: '{count} persona ha una casa o un lavoro che il gioco ignora: casa in un edificio che non è una casa, lavoro in una casa, altra professione, altro giocatore, edificio pieno o sconosciuto.',
        few: '{count} persone hanno una casa o un lavoro che il gioco ignora: casa in un edificio che non è una casa, lavoro in una casa, altra professione, altro giocatore, edificio pieno o sconosciuto.',
        many: '{count} persone hanno una casa o un lavoro che il gioco ignora: casa in un edificio che non è una casa, lavoro in una casa, altra professione, altro giocatore, edificio pieno o sconosciuto.',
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
    lostRows:
      "Righe dell'originale che il formato della mappa non può contenere, tralasciate; per questo la mappa può comportarsi diversamente: {count}.",
    resolvedLines:
      "Righe delle regole tralasciate o sostituite nella conversione: un'azione che il gioco non può eseguire è stata tralasciata, e una condizione che il gioco valuta sempre allo stesso modo è stata salvata come «subito» o «mai»: {count}.",
    unreadSeatRows:
      'Righe sui giocatori tralasciate perché il gioco non ne fa nulla (nome o opzione di un giocatore che la mappa non ha, rapporto con qualcuno che non è un giocatore, divieto di qualcosa che il gioco non ha, condizione del computer ripetuta): {count}.',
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
