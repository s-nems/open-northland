import type { EditorMessages } from '../eng/index.js';

const hexes = (before: string, after: string) => ({
  one: `${before} {range} esagono ${after}`,
  few: `${before} {range} esagoni ${after}`,
  many: `${before} {range} esagoni ${after}`,
});

export const rules = {
  name: 'Regole',
  summary: 'Che cosa accade durante la partita e come finisce.',
  vocabulary: {
    goals: {
      True: 'subito (nessuna condizione)',
      BuildVehicles:
        'il giocatore {player} possiede almeno {amount} × {vehicleType}[, ognuno dei quali entra nel gruppo {vehicles}]',
      BuildHumans:
        'il giocatore {player} ha almeno {amount} × {job}[, ognuno dei quali entra nel gruppo {people}]',
      BuildHouses:
        'il giocatore {player} ha almeno {amount} × {houseType}, cantieri esclusi[, ognuno dei quali entra nel gruppo {buildings}]',
      GoodsInVehicles: 'i veicoli del gruppo {vehicles} trasportano in tutto almeno {amount} × {good}',
      GoodsInHouses: 'gli edifici del gruppo {buildings} contengono in tutto almeno {amount} × {good}',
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
      FindPosByPlayersMapMoveable: "il giocatore {player} ha una persona o un veicolo nell'area {area}",
      BuildHouseOnContinent:
        'il giocatore {player} ha sulla terraferma del punto {point}: {houseType}, cantieri esclusi',
      DiplomacyState: 'il giocatore {player} ha un atteggiamento {stance} verso il giocatore {otherPlayer}',
      HumansWithHome: {
        one: "il giocatore {player} ha almeno {amount} adulto che vive in un'abitazione",
        few: "il giocatore {player} ha almeno {amount} adulti che vivono in un'abitazione",
        many: "il giocatore {player} ha almeno {amount} adulti che vivono in un'abitazione",
      },
      NumberOfSoldiers: {
        one: 'il giocatore {player} ha almeno {amount} soldato',
        few: 'il giocatore {player} ha almeno {amount} soldati',
        many: 'il giocatore {player} ha almeno {amount} soldati',
      },
      DetectGuide: "il giocatore {player} ha un cartello indicatore nell'area {area}",
      TimeGone: 'sono trascorsi {seconds} da quando questa regola è stata attivata',
      CheckMission: 'le condizioni della regola {rule} sono soddisfatte in questo momento',
      PayTribute: 'il tributo {tribute} è stato pagato',
      Population: {
        one: 'il giocatore {player} ha almeno {amount} abitante',
        few: 'il giocatore {player} ha almeno {amount} abitanti',
        many: 'il giocatore {player} ha almeno {amount} abitanti',
      },
      PlayerSeen: 'il giocatore {player} ha già incontrato il giocatore {otherPlayer}',
      IsHumanInVehicle: 'tutto il gruppo {people} è a bordo di un veicolo del gruppo {vehicles}',
      FindHumansByPlayersMM: hexes(
        'una persona o un veicolo del giocatore {player} è a non più di',
        'da qualcuno del gruppo {people}',
      ),
      SoldiersDied: {
        one: 'è già morto almeno {amount} soldato del giocatore {player}',
        few: 'sono già morti almeno {amount} soldati del giocatore {player}',
        many: 'sono già morti almeno {amount} soldati del giocatore {player}',
      },
      AnimalsDied: 'nessun animale del gruppo {animals} è ancora vivo',
      PlayerAttackedByPlayer:
        'il giocatore {player} ha già ferito qualcuno della gente del giocatore {otherPlayer}',
      JobEnabled: 'il giocatore {player} ha scoperto la professione: {job}[, tribù: {tribe}]',
      GoodProduceable: 'il giocatore {player} può produrre: {good}[, tribù: {tribe}]',
      NumberOfHumansDied: {
        one: 'è già morta almeno {amount} persona del giocatore {player}',
        few: 'sono già morte almeno {amount} persone del giocatore {player}',
        many: 'sono già morte almeno {amount} persone del giocatore {player}',
      },
      FindAnimals: 'un animale del gruppo {animals} si trova su terreno scoperto dal giocatore {player}',
      NumberOfGoodsTraded: {
        one: 'i mercanti del giocatore {player} hanno già preso almeno {amount} unità di merce dal giocatore {otherPlayer}',
        few: 'i mercanti del giocatore {player} hanno già preso almeno {amount} unità di merci dal giocatore {otherPlayer}',
        many: 'i mercanti del giocatore {player} hanno già preso almeno {amount} unità di merci dal giocatore {otherPlayer}',
      },
      HumanAttachedToWorkHouse: 'il giocatore {player} ha almeno {amount} × {job} con un luogo di lavoro',
      CheckNumberOfWildAnimals: 'sulla mappa vivono allo stato selvatico almeno {amount} × {tribe}',
      RandomTimeGone:
        'è trascorso un tempo casuale tra {half} e {seconds} da quando questa regola è stata attivata',
      IfMissionIsActive: 'la regola {rule} è attiva e attende le sue condizioni',
      NumberOfAnimals: {
        seat: 'il giocatore {player} possiede almeno {amount} × {tribe}',
        wild: 'sulla mappa vivono allo stato selvatico almeno {amount} × {tribe}',
      },
      NumberOfHumansKilled: {
        one: 'il giocatore {player} ha già ucciso almeno {amount} persona',
        few: 'il giocatore {player} ha già ucciso almeno {amount} persone',
        many: 'il giocatore {player} ha già ucciso almeno {amount} persone',
      },
      HumanIsOnContinent: 'qualcuno del gruppo {people} è sulla stessa terraferma del punto {point}',
      IsMissionDone: 'la regola {rule} è già scattata',
      NumberOfSoldiersNearPos: {
        one: "il giocatore {player} ha almeno {amount} soldato nell'area {area}, eroi esclusi",
        few: "il giocatore {player} ha almeno {amount} soldati nell'area {area}, eroi esclusi",
        many: "il giocatore {player} ha almeno {amount} soldati nell'area {area}, eroi esclusi",
      },
      NumberOfCivilainsNearPos: {
        one: "il giocatore {player} ha almeno {amount} civile nell'area {area}, eroi esclusi",
        few: "il giocatore {player} ha almeno {amount} civili nell'area {area}, eroi esclusi",
        many: "il giocatore {player} ha almeno {amount} civili nell'area {area}, eroi esclusi",
      },
      ChestNearPos: "nell'area {area} c'è una cassa ancora chiusa",
      NumberOfGoodsInArea:
        "nell'area {area} ci sono almeno {amount} × {good}, a terra e nelle scorte degli edifici del giocatore {player}",
      NumberOfHousesInArea:
        "il giocatore {player} ha almeno {amount} × {houseType} nell'area {area}, cantieri esclusi",
      NumberOfGoodsInHousesInArea:
        "gli edifici del giocatore {player} nell'area {area} hanno nelle scorte almeno {amount} × {good}",
      NumberOfVehiclesInArea: "il giocatore {player} ha almeno {amount} × {vehicleType} nell'area {area}",
      NumberOfAnimalsInArea: {
        seat: "il giocatore {player} ha almeno {amount} × {tribe} nell'area {area}",
        wild: "nell'area {area} vivono allo stato selvatico almeno {amount} × {tribe}",
      },
      CheckHumanJob: 'qualcuno del gruppo {people} ha la professione: {job}',
      NumberOfGoodsInVehiclesInArea:
        "i veicoli del giocatore {player} nell'area {area} (tipo: {vehicleType}) trasportano in tutto almeno {amount} × {good}",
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
      RemoveHumans: 'il gruppo {people} sparisce dalla mappa e non conta tra i morti',
      RemoveVehicles: 'i veicoli del gruppo {vehicles} spariscono dalla mappa',
      RemoveHouses: 'gli edifici del gruppo {buildings} spariscono dalla mappa',
      RemoveLandscape: "togli l'oggetto dal punto {point}",
      PlayCutscene: {
        on: 'mostra il briefing {page} e fai sì che il libro delle missioni si apra su di esso',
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
      DockVehicle: 'fai attraccare le navi del gruppo {vehicles} alla riva nel punto {point}',
      PlaySound: 'riproduci il suono {sound} nel punto {point}',
      CreateTribute:
        'apri il tributo {tribute} dal giocatore {player} al giocatore {otherPlayer}, descrizione: {text}',
      AddTributeGoods: 'aggiungi al tributo {tribute}: {amount} × {good}',
      AllowJob:
        'togli il divieto della mappa per il giocatore {player} sulla professione: {job}[, tribù: {tribe}]',
      AllowHouse: 'togli il divieto della mappa per il giocatore {player}: {houseType}[, tribù: {tribe}]',
      AddGoodsToHouses: 'metti negli edifici del gruppo {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'passa alla mappa secondaria {map}',
        separate: 'passa alla mappa {map}',
      },
      EndSubMission: 'torna alla mappa principale',
      ChangeVehiclesPlayerId:
        'il giocatore {player} prende il controllo dei veicoli del gruppo {vehicles}; gli equipaggi restano al proprietario di prima',
      ChangeHousesPlayerId: 'il giocatore {player} prende il controllo degli edifici del gruppo {buildings}',
      SetImportHumanFlag: {
        on: 'mostra il segno sopra le teste del gruppo {people}',
        off: 'nascondi il segno sopra le teste del gruppo {people}',
      },
      EnableJob: 'il giocatore {player} riceve la scoperta della professione: {job}[, tribù: {tribe}]',
      EnableHouse: 'il giocatore {player} riceve la scoperta: {houseType}[, tribù: {tribe}]',
      DisableAll: 'disattiva tutte le regole',
      AddGoodsToVehicle: 'carica sui veicoli del gruppo {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'metti nei magazzini del giocatore {player}: {amount} × {good}',
      AllowGood:
        'togli il divieto della mappa per il giocatore {player} sul prodotto: {good}[, tribù: {tribe}]',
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
      'Mission quit and play video': 'riproduci il filmato {film}',
      SetPlayerBehaviourFlag: {
        on: 'dai alle persone che il giocatore {player} ha ora il comportamento: {behaviour}',
        off: 'togli alle persone che il giocatore {player} ha ora il comportamento: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'dai al gruppo {people} il comportamento: {behaviour}',
        off: 'togli al gruppo {people} il comportamento: {behaviour}',
      },
      SetRandomChestOnRandomPos: 'metti una cassa in un luogo a caso della mappa, contenuto: {chestKinds}',
      RemoveHumansNearPos: "togli tutte le persone dall'area {area}",
      StopHumanByPlayerId: 'ferma tutte le persone in cammino del giocatore {player}',
      SetAnimal:
        'nel punto {point} compare: {tribe}[, proprietario: giocatore {player}][, gruppo: {animals}][, età: {job}][, comportamento: {behaviour}]',
      RemoveAnimals: 'il gruppo di animali {animals} sparisce dalla mappa',
      ChangeHumanObjectIdInArea:
        "le persone del giocatore {player} nell'area {area} entrano nel gruppo {people}",
      HealHumansInArea: "cura tutti nell'area {area}",
      ClearTribute: 'ritira il tributo {tribute}',
      SetGuiMarker: 'metti il segnalino {marker} nel punto {point}',
      SetHumanName: 'dai alla prima persona del gruppo {people} il nome {text}',
      SetWeather: {
        rain: "meteo nell'area {square}: pioggia, intensità {density}",
        snow: "meteo nell'area {square}: neve, intensità {density}",
        clear: "meteo nell'area {square}: niente pioggia né neve",
      },
      StartEarthQuake: 'fai tremare la terra per {seconds}',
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
      SetVertexColor: "colora il terreno nell'area {area} con la tinta {tint}",
      RemoveLandscapesInArea: "togli tutti gli oggetti dall'area {area}",
      MoveUnitsInArea:
        "sposta subito, senza farli camminare, fino a {mostPeople} persone e {mostVehicles} veicoli del giocatore {player} dall'area {area} al punto {destination}",
      SetHouseExtensionLevel:
        'ricostruisci gli edifici del gruppo {buildings} al livello {level}; lavoratori, residenti e scorte vanno persi',
      InfoClear: {
        seat: 'cancella la riga informativa {line} del giocatore {player}',
        every: 'cancella la riga informativa {line} di tutti i giocatori',
      },
      InfoShowString: {
        seat: 'il giocatore {player} vede nella riga informativa {line}: {text}',
        every: 'ogni giocatore vede nella riga informativa {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: "il giocatore {player} vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {good}[, secondo numero: {second}]",
        every:
          "ogni giocatore vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {good}[, secondo numero: {second}]",
      },
      InfoCountHousesInArea: {
        seat: "il giocatore {player} vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {houseType}[, secondo numero: {second}]",
        every:
          "ogni giocatore vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {houseType}[, secondo numero: {second}]",
      },
      InfoCountHumenInArea: {
        seat: "il giocatore {player} vede nella riga informativa {line}: {text} e il conteggio aggiornato delle persone nell'area {area}[, secondo numero: {second}]",
        every:
          "ogni giocatore vede nella riga informativa {line}: {text} e il conteggio aggiornato delle persone nell'area {area}[, secondo numero: {second}]",
      },
      InfoCountSoldiersInArea: {
        seat: "il giocatore {player} vede nella riga informativa {line}: {text} e il conteggio aggiornato dei soldati nell'area {area}[, secondo numero: {second}]",
        every:
          "ogni giocatore vede nella riga informativa {line}: {text} e il conteggio aggiornato dei soldati nell'area {area}[, secondo numero: {second}]",
      },
      InfoCountAnimalsInArea: {
        seat: "il giocatore {player} vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {tribe}[, secondo numero: {second}]",
        every:
          "ogni giocatore vede nella riga informativa {line}: {text} e il conteggio aggiornato nell'area {area}: {tribe}[, secondo numero: {second}]",
      },
      RemoveFXSmokeLandscapeInArea: "togli il fumo dall'area {area}",
      ChangeAnimalPlayerIdInArea: {
        seats:
          "il giocatore {otherPlayer} prende fino a {amount} × {tribe} del giocatore {player} nell'area {area}",
        fromWild:
          "il giocatore {otherPlayer} addomestica fino a {amount} × {tribe} tra gli animali selvatici nell'area {area}",
        toWild: "fino a {amount} × {tribe} del giocatore {player} nell'area {area} tornano selvatici",
      },
      RemoveHPsOfHousesInArea: {
        one: "togli {amount} punto di salute agli edifici del giocatore {player} nell'area {area}",
        few: "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}",
        many: "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}",
      },
      RemoveBlockerLandscapeInArea: "togli i blocchi invisibili dall'area {area}",
      RemoveFX1LandscapeInArea: "togli nebbia e cascate dall'area {area}",
      RemoveFX2LandscapeInArea: "togli fuoco e fumo dall'area {area}",
      SetCameraPosition: 'sposta la visuale sul punto {point}',
      SetHumanX:
        'il giocatore {player} riceve: {amount} × {job} nel punto {point}[, tribù: {tribe}][, gruppo: {people}][, comportamento: {behaviour}]',
      RemoveHPsOfHousesInAreaX: {
        one: "togli {amount} punto di salute agli edifici del giocatore {player} nell'area {area}, tranne il gruppo {buildings}",
        few: "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}, tranne il gruppo {buildings}",
        many: "togli {amount} punti di salute agli edifici del giocatore {player} nell'area {area}, tranne il gruppo {buildings}",
      },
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
      MoveHuman:
        'sposta subito, senza farle camminare, fino a {most} persone del gruppo {people} al punto {point}',
      SetHouseBehaviourFlag: {
        shielded: 'gli edifici del gruppo {buildings} non possono essere distrutti',
        exposed: 'gli edifici del gruppo {buildings} possono essere distrutti',
        otherOn: 'gli edifici del gruppo {buildings} ricevono la caratteristica sconosciuta {bit}',
        otherOff: 'gli edifici del gruppo {buildings} perdono la caratteristica sconosciuta {bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        "i veicoli del giocatore {player} nell'area {area} entrano nel gruppo {vehicles}",
      RemoveVehiclesWithMissionId: {
        on: 'togli fino a {most} veicoli del gruppo {vehicles} con i loro equipaggi',
        off: 'togli fino a {most} veicoli del gruppo {vehicles}',
      },
      SetImportLandscapeMarker: {
        on: 'metti un segno narrativo nel punto {point}',
        off: 'togli i segni narrativi dal punto {point}',
      },
      SetVertexColorOnLand: "colora il terreno nell'area {area} con la tinta {tint}, acqua esclusa",
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'i veicoli del giocatore {player} sulla terraferma del punto {point} entrano nel gruppo {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'i veicoli del gruppo {vehicles} passano al gruppo {toVehicles}',
        leave: 'i veicoli del gruppo {vehicles} lasciano il loro gruppo',
      },
      SetRandomChestOnPosition: 'metti una cassa vicino al punto {point}, contenuto: {chestKinds}',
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
      unlockHouse: 'sblocca per il giocatore {player}: {houseType}[, tribù: {tribe}]',
      unlockJob: 'sblocca per il giocatore {player} la professione: {job}[, tribù: {tribe}]',
      unlockGood: 'sblocca per il giocatore {player} il prodotto: {good}[, tribù: {tribe}]',
    },
    time: {
      afterStart: 'dopo {seconds} di gioco',
      every: 'ogni {seconds}',
      pause: 'e non più spesso di una volta ogni {seconds}',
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
      empty: 'Questa regola non fa ancora nulla.',
    },
    joiners: { and: ' e ', or: ' o ', list: '; ', next: ', poi ' },
    endings: {
      once: 'Una sola volta.',
      repeat: 'Ripeti.',
      repeatUnpaced: 'Ripeti (controllata ogni {seconds} s finché le condizioni sono soddisfatte).',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'selvatici',
      every: 'tutti i giocatori',
      quoted: '«{text}»',
      untagged: 'tutti senza gruppo (tutti i giocatori)',
      point: '{x}, {y}',
      area: '{x}, {y} (raggio {range})',
      square: '{x}, {y} (semilato {half})',
      hexes: { one: '{count} esagono', few: '{count} esagoni', many: '{count} esagoni' },
      rule: 'n. {number}',
      campaignMap: '{mission} della campagna {campaign}',
      noText: '(nessun testo)',
      list: ', ',
      otherTraits: 'caratteristiche sconosciute ({mask})',
      none: 'nessuno',
    },
    traits: {
      noNeeds: 'senza bisogni',
      idle: 'non lavora',
      passive: 'passivo',
      invulnerable: 'immortale',
      quiet: 'senza messaggi',
      noOrders: 'non accetta ordini',
      fixedJob: 'mantiene la professione',
      marked: 'marcato',
      roams: 'va ovunque',
      slow: 'lento',
      noExperience: 'non accumula esperienza',
      lastingShoes: 'le scarpe non si consumano',
      aggressive: 'aggressivo',
      ghost: 'fantasma',
      contained: 'i colpi non si propagano',
      defensiveMonster: 'il mostro parte in difesa',
      fast: 'veloce',
      ageless: 'non invecchia',
      heroGlow: "alone dell'eroe",
      guard: 'guardia sul posto',
      storyCharacter: 'personaggio della storia',
    },
    chests: {
      soldiers: 'soldati',
      tower: 'torre',
      catapult: 'catapulta',
      goods: 'merci',
      buildings: 'edifici e documenti',
      empty: 'vuota',
      potions: 'pozioni',
      amulets: 'amuleti',
      wolves: 'lupi',
      armour: 'armature',
      lions: 'leoni',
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
