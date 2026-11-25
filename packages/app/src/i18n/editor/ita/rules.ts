import type { EditorMessages } from '../eng/index.js';

/** `one` for the count 1, `many` for every other; Italian has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

const hexes = (before: string, after: string) =>
  counted(`${before} {range} esagono ${after}`, `${before} {range} esagoni ${after}`);

const SECOND = '[, secondo numero fisso nel testo: {second}]';

export const rules = {
  name: 'Regole',
  summary: 'Che cosa accade durante la partita e come finisce.',
  steps: {
    newRule: 'nuova regola',
    deleteRules: 'eliminazione di regole ({count})',
    moveRule: 'spostamento di una regola',
    label: 'nome della regola',
    active: "attiva all'inizio",
    visible: 'mostra negli obiettivi della missione',
    goalText: 'testo negli obiettivi della missione',
    require: 'condizioni richieste',
    skip: 'escludi dalla partita',
    repeat: 'una volta / ripeti',
    newCondition: 'nuova condizione',
    newAction: 'nuova azione',
    changeCondition: 'modifica di una condizione',
    changeAction: "modifica di un'azione",
    deleteCondition: 'eliminazione di una condizione',
    deleteAction: "eliminazione di un'azione",
    moveAction: 'ordine delle azioni',
    newFolder: 'nuova cartella',
    folderLabel: 'nome della cartella',
    deletePlace: 'eliminazione di un luogo',
    deleteGroup: 'eliminazione di un gruppo',
    deleteTribute: 'eliminazione di un tributo',
    deleteSignal: 'eliminazione di un segnale',
    duplicateRule: 'duplicazione di una regola',
    duplicateFolder: 'duplicazione di una cartella',
    moveRules: 'spostamento di regole in una cartella ({count})',
    activeRules: "attive all'inizio ({count})",
    skipRules: 'escludi dalla partita ({count})',
    replaceSeat: 'cambio del giocatore nei campi ({count})',
    replacePlace: "sostituzione di un punto, un'area o un gruppo ({count})",
    shiftTimes: 'spostamento dei tempi ({count})',
    bothWays: 'in entrambi i sensi',
    unlock: 'sblocca',
    ending: 'come finisce la partita',
  },
  vocabulary: {
    goals: {
      True: 'subito (nessuna condizione)',
      BuildVehicles: counted(
        'il giocatore {player} possiede almeno {amount} veicolo del tipo {vehicleType}[ (i veicoli contati entrano nel gruppo {vehicles})]',
        'il giocatore {player} possiede almeno {amount} veicoli del tipo {vehicleType}[ (i veicoli contati entrano nel gruppo {vehicles})]',
      ),
      BuildHumans: counted(
        'il giocatore {player} ha almeno {amount} persona con la professione {job}[ (le persone contate entrano nel gruppo {people})]',
        'il giocatore {player} ha almeno {amount} persone con la professione {job}[ (le persone contate entrano nel gruppo {people})]',
      ),
      BuildHouses:
        'il giocatore {player} ha almeno {amount} × {houseType} (cantieri esclusi[, gli edifici contati entrano nel gruppo {buildings}])',
      GoodsInVehicles: 'i veicoli del gruppo {vehicles} trasportano in tutto almeno {amount} × {good}',
      GoodsInHouses:
        'gli edifici del gruppo {buildings} hanno nelle scorte in tutto almeno {amount} × {good}',
      GoodsGlobal: 'il giocatore {player} ha nelle scorte almeno {amount} × {good}',
      FindPos: 'il giocatore {player} ha già scoperto il punto {point}',
      FindHumans: 'qualcuno del gruppo {people} si trova su terreno scoperto dal giocatore {player}',
      FindVehicles: 'un veicolo del gruppo {vehicles} si trova su terreno scoperto dal giocatore {player}',
      FindHouses: 'un edificio del gruppo {buildings} si trova su terreno scoperto dal giocatore {player}',
      FindPosByHumans: "qualcuno del gruppo {people} è nell'area {area}",
      FindPosByVehicles: "un veicolo del gruppo {vehicles} è nell'area {area}",
      FindHumansByHumans: hexes(
        'qualcuno del gruppo {people} è a non più di',
        'da qualcuno del gruppo {otherPeople}',
      ),
      FindHumansByVehicles: hexes(
        'un veicolo del gruppo {vehicles} è a non più di',
        'da qualcuno del gruppo {people}',
      ),
      FindVehiclesByVehicles: hexes(
        'un veicolo del gruppo {vehicles} è a non più di',
        'da un veicolo del gruppo {otherVehicles}',
      ),
      FindHousesByHumans: hexes(
        'qualcuno del gruppo {people} è a non più di',
        'da un edificio del gruppo {buildings}',
      ),
      FindHousesByVehicles: hexes(
        'un veicolo del gruppo {vehicles} è a non più di',
        'da un edificio del gruppo {buildings}',
      ),
      HumansDied: 'nessuno del gruppo {people} è ancora vivo',
      VehiclesDied: 'non resta nessun veicolo del gruppo {vehicles}',
      HousesDied: 'non resta in piedi nessun edificio del gruppo {buildings}',
      PlayerDied: 'il giocatore {player} è stato eliminato',
      FindPosByPlayersMapMoveable:
        "il giocatore {player} ha qualcuno nell'area {area} (una persona oppure un veicolo)",
      BuildHouseOnContinent:
        'il giocatore {player} ha un edificio {houseType} sulla stessa terraferma del punto {point} (cantieri esclusi)',
      DiplomacyState: 'il giocatore {player} ha un atteggiamento {stance} verso il giocatore {otherPlayer}',
      HumansWithHome: counted(
        "il giocatore {player} ha almeno {amount} adulto che vive in un'abitazione",
        "il giocatore {player} ha almeno {amount} adulti che vivono in un'abitazione",
      ),
      NumberOfSoldiers: counted(
        'il giocatore {player} ha almeno {amount} soldato',
        'il giocatore {player} ha almeno {amount} soldati',
      ),
      DetectGuide: "il giocatore {player} ha un cartello indicatore nell'area {area}",
      TimeGone: 'sono trascorsi {seconds} da quando questa regola è stata attivata',
      CheckMission: 'le condizioni della regola {rule} sono soddisfatte in questo momento',
      PayTribute: 'il tributo {tribute} è stato pagato',
      Population: counted(
        'il giocatore {player} ha almeno {amount} abitante',
        'il giocatore {player} ha almeno {amount} abitanti',
      ),
      PlayerSeen: 'il giocatore {player} ha già incontrato il giocatore {otherPlayer}',
      IsHumanInVehicle: 'tutto il gruppo {people} è a bordo di un veicolo del gruppo {vehicles}',
      FindHumansByPlayersMM: hexes(
        'una persona oppure un veicolo del giocatore {player} è a non più di',
        'da qualcuno del gruppo {people}',
      ),
      SoldiersDied: counted(
        'è già morto almeno {amount} soldato del giocatore {player}',
        'sono già morti almeno {amount} soldati del giocatore {player}',
      ),
      AnimalsDied: 'nessun animale del gruppo {animals} è ancora vivo',
      PlayerAttackedByPlayer: 'il giocatore {player} ha già ferito qualcuno del giocatore {otherPlayer}',
      JobEnabled: 'il giocatore {player} ha scoperto la professione {job}[ (tribù: {tribe})]',
      GoodProduceable: 'il giocatore {player} può produrre la merce {good}[ (tribù: {tribe})]',
      NumberOfHumansDied: counted(
        'è già morta almeno {amount} persona del giocatore {player}',
        'sono già morte almeno {amount} persone del giocatore {player}',
      ),
      FindAnimals: 'un animale del gruppo {animals} si trova su terreno scoperto dal giocatore {player}',
      NumberOfGoodsTraded: counted(
        'i mercanti del giocatore {player} hanno già preso almeno {amount} unità di merce dal giocatore {otherPlayer}',
        'i mercanti del giocatore {player} hanno già preso almeno {amount} unità di merci dal giocatore {otherPlayer}',
      ),
      HumanAttachedToWorkHouse: counted(
        'il giocatore {player} ha almeno {amount} persona con la professione {job} che ha un luogo di lavoro',
        'il giocatore {player} ha almeno {amount} persone con la professione {job} che hanno un luogo di lavoro',
      ),
      CheckNumberOfWildAnimals: counted(
        'sulla mappa vive allo stato selvatico almeno {amount} animale della specie {tribe}',
        'sulla mappa vivono allo stato selvatico almeno {amount} animali della specie {tribe}',
      ),
      RandomTimeGone:
        'è trascorso un tempo casuale (da {half} a poco meno di {seconds}) da quando questa regola è stata attivata',
      IfMissionIsActive: 'la regola {rule} è attiva (attende le sue condizioni)',
      NumberOfAnimals: {
        seat: counted(
          'il giocatore {player} possiede almeno {amount} animale della specie {tribe}',
          'il giocatore {player} possiede almeno {amount} animali della specie {tribe}',
        ),
        wild: counted(
          'sulla mappa vive allo stato selvatico almeno {amount} animale della specie {tribe}',
          'sulla mappa vivono allo stato selvatico almeno {amount} animali della specie {tribe}',
        ),
      },
      NumberOfHumansKilled: counted(
        'il giocatore {player} ha già ucciso almeno {amount} persona',
        'il giocatore {player} ha già ucciso almeno {amount} persone',
      ),
      HumanIsOnContinent: 'qualcuno del gruppo {people} è sulla stessa terraferma del punto {point}',
      IsMissionDone: 'la regola {rule} è già scattata',
      NumberOfSoldiersNearPos: counted(
        "il giocatore {player} ha almeno {amount} soldato nell'area {area} (eroi esclusi)",
        "il giocatore {player} ha almeno {amount} soldati nell'area {area} (eroi esclusi)",
      ),
      NumberOfCivilainsNearPos: counted(
        "il giocatore {player} ha almeno {amount} civile nell'area {area} (eroi esclusi)",
        "il giocatore {player} ha almeno {amount} civili nell'area {area} (eroi esclusi)",
      ),
      ChestNearPos: "nell'area {area} c'è una cassa ancora chiusa",
      NumberOfGoodsInArea:
        "l'area {area} contiene almeno {amount} × {good} (contano sia la merce a terra sia le scorte degli edifici del giocatore {player})",
      NumberOfHousesInArea:
        "il giocatore {player} ha almeno {amount} × {houseType} nell'area {area} (cantieri esclusi)",
      NumberOfGoodsInHousesInArea:
        "gli edifici del giocatore {player} nell'area {area} hanno nelle scorte in tutto almeno {amount} × {good}",
      NumberOfVehiclesInArea: counted(
        "il giocatore {player} ha almeno {amount} veicolo del tipo {vehicleType} nell'area {area}",
        "il giocatore {player} ha almeno {amount} veicoli del tipo {vehicleType} nell'area {area}",
      ),
      NumberOfAnimalsInArea: {
        seat: counted(
          "il giocatore {player} ha almeno {amount} animale della specie {tribe} nell'area {area}",
          "il giocatore {player} ha almeno {amount} animali della specie {tribe} nell'area {area}",
        ),
        wild: counted(
          "nell'area {area} vive allo stato selvatico almeno {amount} animale della specie {tribe}",
          "nell'area {area} vivono allo stato selvatico almeno {amount} animali della specie {tribe}",
        ),
      },
      CheckHumanJob: 'qualcuno del gruppo {people} ha la professione {job}',
      NumberOfGoodsInVehiclesInArea:
        "i veicoli del tipo {vehicleType} del giocatore {player} nell'area {area} trasportano in tutto almeno {amount} × {good}",
      IsAnyLandscapeOnPoint: "nel punto {point} c'è un oggetto",
      IsLandscapePlayer10ConstructionSignOnPoint:
        "nel punto {point} c'è un cartello di cantiere del giocatore 10 (il gioco non lo controlla)",
    },
    results: {
      None: 'non fare nulla',
      SetHuman:
        'il giocatore {player} riceve: {job} nel punto {point}[, tribù: {tribe}][, gruppo: {people}][, comportamento: {behaviour}]',
      SetVehicle: {
        on: 'il giocatore {player} riceve: {vehicleType} con il suo comandante nel punto {point}[, tribù: {tribe}][, gruppo: {vehicles}]',
        off: 'il giocatore {player} riceve: {vehicleType} nel punto {point}[, tribù: {tribe}][, gruppo: {vehicles}]',
      },
      SetHouse: {
        on: 'il giocatore {player} riceve: {house} vicino al punto {point}[, gruppo: {buildings}]',
        off: 'il giocatore {player} riceve: {house} vicino al punto {point}, come cantiere[, gruppo: {buildings}]',
      },
      SetLandscape: {
        place: "piazza l'oggetto {landscape} nel punto {point}[, dimensione {level}]",
        force:
          "piazza l'oggetto {landscape} nel punto {point}[, dimensione {level}], anche su terreno occupato",
        clear: "togli l'oggetto dal punto {point} (dimensione 0)",
      },
      RemoveHumans: 'le persone del gruppo {people} spariscono dalla mappa (non contano come uccise)',
      RemoveVehicles: 'i veicoli del gruppo {vehicles} spariscono dalla mappa',
      RemoveHouses: 'gli edifici del gruppo {buildings} spariscono dalla mappa',
      RemoveLandscape: "togli l'oggetto dal punto {point}",
      PlayCutscene: {
        on: 'mostra il briefing {page} (il libro delle missioni si aprirà su di esso)',
        off: 'mostra il briefing {page}',
      },
      ActivateMission: 'attiva la regola {rule}',
      DeactivateMission: 'disattiva la regola {rule}',
      MissionWon: 'il giocatore {player} vince',
      MissionFailed: 'il giocatore {player} perde',
      AllowMap: 'sblocca la mappa {map}',
      CloseMap: 'blocca la mappa {map} (il gioco non lo esegue)',
      ExploreArea: {
        area: "rivela al giocatore {player} l'area {area}",
        wholeMap: 'rivela al giocatore {player} tutta la mappa',
      },
      Exit: 'termina la mappa',
      SetExternalFlag: {
        on: 'invia il segnale {signal} al computer del giocatore {player}',
        off: 'ritira il segnale {signal} dal computer del giocatore {player}',
      },
      SetDiplomacy:
        "imposta l'atteggiamento del giocatore {player} verso il giocatore {otherPlayer}: {stance}",
      SetVisible: {
        on: 'mostra la regola {rule} negli obiettivi della missione',
        off: 'nascondi la regola {rule} dagli obiettivi della missione',
      },
      ChangeHumanPlayerId: 'il giocatore {player} prende il controllo del gruppo {people}',
      ChangePlayerPlayerId:
        'il giocatore {otherPlayer} prende il controllo di tutto ciò che ha il giocatore {player}',
      SendHuman: 'manda il gruppo {people} al punto {point}',
      SendVehicle: 'manda i veicoli del gruppo {vehicles} al punto {point}',
      DockVehicle: 'le navi del gruppo {vehicles} attraccano alla riva nel punto {point}',
      PlaySound: 'riproduci il suono {sound} nel punto {point}',
      CreateTribute:
        'apri il tributo {tribute} dal giocatore {player} al giocatore {otherPlayer}, descrizione: {text}',
      AddTributeGoods: 'aggiungi al tributo {tribute}: {amount} × {good}',
      AllowJob: 'togli al giocatore {player} il divieto della mappa, professione: {job}[, tribù: {tribe}]',
      AllowHouse:
        'togli al giocatore {player} il divieto della mappa, edificio: {houseType}[, tribù: {tribe}]',
      AddGoodsToHouses: 'metti negli edifici del gruppo {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'passa alla mappa secondaria {map}',
        separate: 'passa alla mappa {map}',
      },
      EndSubMission: 'torna alla mappa principale',
      ChangeVehiclesPlayerId:
        'il giocatore {player} prende il controllo dei veicoli del gruppo {vehicles}, mentre gli equipaggi restano al proprietario di prima',
      ChangeHousesPlayerId: 'il giocatore {player} prende il controllo degli edifici del gruppo {buildings}',
      SetImportHumanFlag: {
        on: 'mostra il segno sopra le teste delle persone del gruppo {people}',
        off: 'nascondi il segno sopra le teste delle persone del gruppo {people}',
      },
      EnableJob: 'il giocatore {player} riceve la scoperta della professione: {job}[, tribù: {tribe}]',
      EnableHouse: "il giocatore {player} riceve la scoperta dell'edificio: {houseType}[, tribù: {tribe}]",
      DisableAll: 'disattiva tutte le regole',
      AddGoodsToVehicle: 'carica sui veicoli del gruppo {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'metti nei magazzini del giocatore {player}: {amount} × {good}',
      AllowGood: 'togli al giocatore {player} il divieto della mappa, prodotto: {good}[, tribù: {tribe}]',
      EnableGood: 'il giocatore {player} riceve la scoperta del prodotto: {good}[, tribù: {tribe}]',
      ChangePlayerIdInArea:
        "il giocatore {otherPlayer} prende il controllo di tutto ciò che il giocatore {player} ha nell'area {area}",
      SetDiplomacyNotChangeableFlag: {
        on: "blocca le modifiche all'atteggiamento tra i giocatori {player} e {otherPlayer}",
        off: "sblocca le modifiche all'atteggiamento tra i giocatori {player} e {otherPlayer}",
      },
      RemoveFXWaveLandscapeInArea: "togli le onde dall'area {area}",
      '1 Open/0 CloseWallGate': {
        on: 'apri il cancello del giocatore {player} nel punto {point}',
        off: 'chiudi il cancello del giocatore {player} nel punto {point}',
      },
      'Mission quit and play video': 'termina la mappa e riproduci il filmato {film}',
      SetPlayerBehaviourFlag: {
        on: 'le persone che il giocatore {player} ha ora sulla mappa ricevono il comportamento: {behaviour}',
        off: 'le persone che il giocatore {player} ha ora sulla mappa perdono il comportamento: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'il gruppo {people} riceve il comportamento: {behaviour}',
        off: 'il gruppo {people} perde il comportamento: {behaviour}',
      },
      SetRandomChestOnRandomPos:
        'metti una cassa in un luogo a caso della mappa, contenuto, uno tra: {chestKinds}',
      RemoveHumansNearPos: "togli tutte le persone dall'area {area}",
      StopHumanByPlayerId: 'ferma tutte le persone in cammino del giocatore {player}',
      SetAnimal:
        'nel punto {point} compare un animale: {tribe}[, proprietario: giocatore {player}][, gruppo: {animals}][, età: {job}][, comportamento: {behaviour}]',
      RemoveAnimals: 'il gruppo di animali {animals} sparisce dalla mappa',
      ChangeHumanObjectIdInArea:
        "le persone del giocatore {player} nell'area {area} entrano nel gruppo {people}",
      HealHumansInArea: "cura tutti nell'area {area}",
      ClearTribute: 'ritira il tributo {tribute}',
      SetGuiMarker: 'metti il segnalino {marker} nel punto {point}',
      SetHumanName: 'dai alla prima persona del gruppo {people} il nome {text}',
      SetWeather: {
        rain: 'imposta il meteo nel quadrato {square}: pioggia, intensità {density}',
        snow: 'imposta il meteo nel quadrato {square}: neve, intensità {density}',
        clear: 'imposta il meteo nel quadrato {square}: niente pioggia né neve',
      },
      StartEarthQuake: 'avvia un terremoto per {seconds}',
      SelectHuman: {
        on: 'segui con la visuale la prima persona del gruppo {people}, senza selezionarla',
        off: 'seleziona la prima persona del gruppo {people} e seguila con la visuale',
      },
      AddGoodsToMapArea: {
        on: "distribuisci nell'area {area}: {amount} × {good}, prima negli edifici del giocatore {player}",
        off: "distribuisci nell'area {area}: {amount} × {good}",
      },
      RemoveGoodsFromMapArea: {
        on: "togli dall'area {area}: {amount} × {good}, prima dalle scorte degli edifici del giocatore {player}",
        off: "togli dall'area {area}: {amount} × {good}",
      },
      ChangeMissionIdOfHumanInRange:
        "le persone del giocatore {player} nell'area {area} entrano nel gruppo {people}",
      ChangeMissionIdOfPlayer: 'tutte le persone del giocatore {player} entrano nel gruppo {people}',
      SetVertexColor: "colora il terreno nell'area {area}, tinta: {tint}",
      RemoveLandscapesInArea: "togli tutti gli oggetti dall'area {area}",
      MoveUnitsInArea:
        "sposta subito, senza farli camminare, le persone e i veicoli del giocatore {player} dall'area {area} al punto {destination}, al massimo: persone {mostPeople}, veicoli {mostVehicles}",
      SetHouseExtensionLevel:
        'ricostruisci gli edifici del gruppo {buildings} al livello {level} (lavoratori, residenti e scorte vanno persi)',
      InfoClear: {
        seat: 'cancella la riga informativa {line} del giocatore {player}',
        every: 'cancella la riga informativa {line} di tutti i giocatori',
      },
      InfoShowString: {
        seat: 'il giocatore {player} vede nella riga informativa {line}: {text}',
        every: 'ogni giocatore vede nella riga informativa {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: `il giocatore {player} vede nella riga informativa {line}: {text} con il conteggio aggiornato della merce {good} nell'area {area}${SECOND}`,
        every: `ogni giocatore vede nella riga informativa {line}: {text} con il conteggio aggiornato della merce {good} nell'area {area}${SECOND}`,
      },
      InfoCountHousesInArea: {
        seat: `il giocatore {player} vede nella riga informativa {line}: {text} con il conteggio aggiornato degli edifici del tipo {houseType} nell'area {area}${SECOND}`,
        every: `ogni giocatore vede nella riga informativa {line}: {text} con il conteggio aggiornato degli edifici del tipo {houseType} nell'area {area}${SECOND}`,
      },
      InfoCountHumenInArea: {
        seat: `il giocatore {player} vede nella riga informativa {line}: {text} con il conteggio aggiornato delle persone nell'area {area}${SECOND}`,
        every: `ogni giocatore vede nella riga informativa {line}: {text} con il conteggio aggiornato delle persone nell'area {area}${SECOND}`,
      },
      InfoCountSoldiersInArea: {
        seat: `il giocatore {player} vede nella riga informativa {line}: {text} con il conteggio aggiornato dei soldati nell'area {area}${SECOND}`,
        every: `ogni giocatore vede nella riga informativa {line}: {text} con il conteggio aggiornato dei soldati nell'area {area}${SECOND}`,
      },
      InfoCountAnimalsInArea: {
        seat: `il giocatore {player} vede nella riga informativa {line}: {text} con il conteggio aggiornato degli animali della specie {tribe} nell'area {area}${SECOND}`,
        every: `ogni giocatore vede nella riga informativa {line}: {text} con il conteggio aggiornato degli animali della specie {tribe} nell'area {area}${SECOND}`,
      },
      RemoveFXSmokeLandscapeInArea: "togli il fumo dall'area {area}",
      ChangeAnimalPlayerIdInArea: {
        seats:
          "il giocatore {otherPlayer} prende il controllo degli animali del giocatore {player} nell'area {area}: al massimo {amount} × {tribe}",
        fromWild:
          "il giocatore {otherPlayer} addomestica gli animali selvatici nell'area {area}: al massimo {amount} × {tribe}",
        toWild:
          "gli animali del giocatore {player} nell'area {area} tornano selvatici: al massimo {amount} × {tribe}",
      },
      RemoveHPsOfHousesInArea: counted(
        "togli {amount} punto di salute agli edifici del giocatore {player} nell'area {area}",
        "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}",
      ),
      RemoveBlockerLandscapeInArea: "togli i blocchi invisibili dall'area {area}",
      RemoveFX1LandscapeInArea: "togli nebbia e cascate dall'area {area}",
      RemoveFX2LandscapeInArea: "togli fuoco e fumo dall'area {area}",
      SetCameraPosition: 'sposta la visuale sul punto {point}',
      SetHumanX:
        'il giocatore {player} riceve: {amount} × {job} nel punto {point}[, tribù: {tribe}][, gruppo: {people}][, comportamento: {behaviour}]',
      RemoveHPsOfHousesInAreaX: counted(
        "togli {amount} punto di salute agli edifici del giocatore {player} nell'area {area}, tranne il gruppo {buildings}",
        "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}, tranne il gruppo {buildings}",
      ),
      SetHouseOverlayState: {
        on: 'mostra la sovrapposizione {slot} sugli edifici del gruppo {buildings}',
        off: 'nascondi la sovrapposizione {slot} sugli edifici del gruppo {buildings}',
      },
      AttachHumanToVehicle: 'fai salire il gruppo {people} a bordo di un veicolo del gruppo {vehicles}',
      DetachHumanFromVehicle: 'il gruppo {people} scende dal suo veicolo',
      SetHouseBuildForbiddenArea: {
        on: "vieta di costruire nell'area {area}",
        off: "consenti di costruire nell'area {area}",
      },
      MoveHuman: counted(
        'sposta subito, senza farla camminare, fino a {most} persona del gruppo {people} al punto {point}',
        'sposta subito, senza farle camminare, fino a {most} persone del gruppo {people} al punto {point}',
      ),
      SetHouseBehaviourFlag: {
        shielded: 'gli edifici del gruppo {buildings} non possono essere distrutti',
        exposed: 'gli edifici del gruppo {buildings} possono essere distrutti',
        otherOn: 'gli edifici del gruppo {buildings} ricevono la caratteristica sconosciuta n. {bit}',
        otherOff: 'gli edifici del gruppo {buildings} perdono la caratteristica sconosciuta n. {bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        "i veicoli del giocatore {player} nell'area {area} entrano nel gruppo {vehicles}",
      RemoveVehiclesWithMissionId: {
        on: counted(
          'togli fino a {most} veicolo del gruppo {vehicles} con il suo equipaggio',
          'togli fino a {most} veicoli del gruppo {vehicles} con i loro equipaggi',
        ),
        off: counted(
          'togli fino a {most} veicolo del gruppo {vehicles}',
          'togli fino a {most} veicoli del gruppo {vehicles}',
        ),
      },
      SetImportLandscapeMarker: {
        on: 'metti un segno narrativo nel punto {point}',
        off: 'togli i segni narrativi dal punto {point}',
      },
      SetVertexColorOnLand: "colora solo la terraferma (acqua esclusa) nell'area {area}, tinta: {tint}",
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'i veicoli del giocatore {player} sulla stessa terraferma del punto {point} entrano nel gruppo {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'i veicoli del gruppo {vehicles} passano al gruppo {toVehicles}',
        leave: 'i veicoli del gruppo {vehicles} lasciano il loro gruppo',
      },
      SetRandomChestOnPosition: 'metti una cassa vicino al punto {point}, contenuto, uno tra: {chestKinds}',
      SetMapAreaMarker: {
        on: "metti un anello di segnalini intorno all'area {area}[, un segnalino su {step}]",
        off: "togli l'anello di segnalini intorno all'area {area}[, un segnalino su {step}]",
      },
      SetMapAreaMarkerMagic: {
        on: "metti un anello magico intorno all'area {area}[, un segnalino su {step}]",
        off: "togli l'anello magico intorno all'area {area}[, un segnalino su {step}]",
      },
    },
    shortcuts: {
      bothWays:
        "imposta l'atteggiamento del giocatore {player} verso il giocatore {otherPlayer}: {stance}, in entrambi i sensi",
      unlockHouse: "sblocca per il giocatore {player} l'edificio: {houseType}[, tribù: {tribe}]",
      unlockJob: 'sblocca per il giocatore {player} la professione: {job}[, tribù: {tribe}]',
      unlockGood: 'sblocca per il giocatore {player} il prodotto: {good}[, tribù: {tribe}]',
    },
    time: {
      afterStart: 'dopo {seconds} di gioco',
      every: 'ogni {seconds}',
      pause: 'non più spesso di una volta ogni {seconds}',
    },
    rule: {
      all: 'Quando {conditions}: {actions}. {ending}',
      any: 'Quando {conditions}: {actions}. {ending}',
      half: 'Quando almeno la metà di queste condizioni è soddisfatta: {conditions}; allora {actions}. {ending}',
      none: 'Quando nessuna di queste condizioni è soddisfatta: {conditions}; allora {actions}. {ending}',
      atStart: "All'inizio della partita: {actions}. {ending}",
      onSwitch: 'Appena la regola viene attivata: {actions}. {ending}',
      afterTime: 'Dopo {time} di gioco: {actions}. {ending}',
      afterTimeWhen: 'Dopo {time} di gioco, quando {conditions}: {actions}. {ending}',
      every: 'Ogni {time}: {actions}. {ending}',
      everyWhen: 'Ogni {time}, quando {conditions}: {actions}. {ending}',
      pause: '{conditions}, non più spesso di una volta ogni {time}',
      never: 'Mai, perché le sue condizioni non possono essere soddisfatte: {actions}.',
      empty: 'Questa regola non fa ancora nulla.',
    },
    joiners: { and: ' e ', or: ' o ', list: '; ', next: '; poi ' },
    endings: {
      once: 'Una sola volta.',
      repeat: 'Ripeti.',
      repeatUnpaced: 'Ripeti ogni {time} finché le condizioni sono soddisfatte.',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'selvatici',
      every: 'tutti i giocatori',
      quoted: '«{text}»',
      untagged: '{number} (tutti quelli senza gruppo, di ogni giocatore)',
      point: '{x}, {y}',
      area: '{x}, {y} (raggio {range})',
      square: '{x}, {y} (semilato {half})',
      hexes: counted('{count} esagono', '{count} esagoni'),
      minutes: '{minutes} min',
      seconds: '{seconds} s',
      minutesSeconds: '{minutes} min {seconds} s',
      largest: 'massima',
      rule: 'n. {number}',
      campaignMap: '{mission} della campagna {campaign}',
      noText: '(nessun testo)',
      list: ', ',
      otherTraits: 'sconosciuto ({mask})',
      none: 'nessuno',
    },
    traits: {
      NEEDS_FROZEN: 'senza bisogni',
      DOES_NOT_WORK: 'non lavora e resta dove viene lasciato',
      PASSIVE: 'non attacca di sua iniziativa e non fugge mai',
      INVULNERABLE: 'immortale',
      NO_MESSAGES: 'nessun messaggio su di lui',
      NOT_CONTROLLABLE: 'non accetta gli ordini del giocatore',
      JOB_LOCKED: 'non può cambiare professione',
      IMPORTED: 'un segno sopra la testa',
      UNLIMITED_WALK_RANGE: 'cammina oltre la portata dei cartelli indicatori',
      WALKS_SLOWLY: 'cammina a passo dimezzato',
      NO_JOB_EXPERIENCE: 'non guadagna esperienza',
      SHOES_DO_NOT_WEAR: 'le scarpe non si consumano mai',
      HIDDEN_FROM_ANIMALS: 'gli animali non lo attaccano',
      GHOST: 'fantasma (semitrasparente, non lascia cadavere)',
      BLOW_RAISES_NO_ALARM: 'un colpo contro di lui non mette in allarme nessuno della sua parte',
      SPAWNS_DEFENDING: 'un lupo mannaro o un serpente mannaro parte in difesa',
      WALKS_FAST: 'cammina più veloce',
      AGELESS: 'non cresce',
      GLOWS: 'un alone da eroe',
      guard: 'fa la guardia al suo posto',
      storyCharacter: 'personaggio della storia',
    },
    animalTraits: {
      FIXED_WORK_CENTER: 'il centro della sua zona resta fisso',
      NEVER_BREEDS: 'non si riproduce mai',
      NARROW_STAY_RANGE: 'resta vicino al suo posto',
      TAKES_NO_DAMAGE: 'i colpi non gli tolgono salute',
    },
    chests: {
      SOLDIERS: 'soldati',
      TOWER: 'torre',
      CATAPULT: 'catapulta',
      GOODS: 'merci',
      BUILDINGS_AND_PAPERS: 'edifici e documenti',
      EMPTY: 'vuota',
      POTIONS: 'pozioni',
      AMULETS: 'amuleti',
      WOLVES: 'lupi',
      ARMOUR: 'armature',
      LIONS: 'leoni',
    },
    categories: {
      flow: 'Tempo e svolgimento delle regole',
      ending: 'Vittoria, sconfitta e campagna',
      players: 'Giocatori e diplomazia',
      people: 'Persone e animali',
      places: 'Luoghi e movimento',
      vehicles: 'Veicoli e navi',
      buildings: 'Edifici',
      goods: 'Merci, tributi e scoperte',
      map: 'Mappa e terreno',
      messages: 'Messaggi, visuale e briefing',
    },
    search: {
      kindWords:
        'condizione condizioni azione azioni effetto effetti obiettivo obiettivi risultato risultati',
      goals: {
        True: 'sempre subito immediatamente',
        TimeGone: 'minuti timer conto alla rovescia tempo dopo',
        PlayerDied: 'sconfitto eliminato distrutto',
        DiplomacyState: 'alleanza alleato nemico guerra pace diplomazia',
        PlayerSeen: 'contatto trovato incontrato',
        Population: 'popolazione coloni',
        NumberOfSoldiers: 'esercito guerrieri truppe',
        HumansDied: 'morto ucciso muore eroe',
        NumberOfHumansDied: 'perdite caduti',
        FindPosByPlayersMapMoveable: 'arriva entra raggiunge',
        FindPosByHumans: 'arriva entra raggiunge scorta',
        BuildHouses: 'costruito costruire',
        PayTribute: 'pagamento prezzo',
        NumberOfGoodsInArea: 'consegna porta raccogli',
        GoodProduceable: 'tecnologia',
        IsMissionDone: 'finita completata conclusa',
      },
      results: {
        SetHumanX: 'crea guerrieri esercito rinforzi',
        SendHuman: 'marcia attacco vai',
        MoveHuman: 'teletrasporto',
        MoveUnitsInArea: 'teletrasporto',
        ExploreArea: 'scopri svela esplora nebbia',
        MissionWon: 'vittoria',
        MissionFailed: 'sconfitta',
        CreateTribute: 'pagamento prezzo negozio',
        AddGoodsToHouses: 'ricompensa premio dai',
        AddGoodsToAnyStock: 'ricompensa premio dai',
        EnableHouse: 'sblocca tecnologia',
        PlayCutscene: 'filmato storia testo intermezzo',
        SetDiplomacy: 'alleanza guerra pace diplomazia',
        RemoveLandscape: 'apri passaggio masso',
        StartEarthQuake: 'terremoto scossa',
        InfoShowString: 'messaggio scritta testo sullo schermo',
      },
    },
  },
} as const satisfies EditorMessages['rules'];
