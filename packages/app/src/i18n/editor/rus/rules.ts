import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

const hexes = (before: string, after: string) =>
  forms(
    `${before} {range} гекса ${after}`,
    `${before} {range} гексов ${after}`,
    `${before} {range} гексов ${after}`,
  );

/** «не менее 1 дикого животного, 2 диких животных вида …»: после «не менее» глагол стоит в единственном числе. */
const wildAnimals = (where: string) =>
  forms(
    `${where} живёт не менее {amount} дикого животного вида {tribe}`,
    `${where} живёт не менее {amount} диких животных вида {tribe}`,
    `${where} живёт не менее {amount} диких животных вида {tribe}`,
  );

const counts = (before: string, words: readonly [string, string, string], after: string) =>
  forms(`${before} ${words[0]} ${after}`, `${before} ${words[1]} ${after}`, `${before} ${words[2]} ${after}`);

const SECOND = '[, неизменное второе число в тексте: {second}]';

export const rules = {
  name: 'Правила',
  summary: 'Что происходит во время партии и чем она заканчивается.',
  vocabulary: {
    goals: {
      True: 'сразу (без условия)',
      BuildVehicles: counts(
        'у игрока {player} не менее',
        ['{amount} машины', '{amount} машин', '{amount} машин'],
        'типа {vehicleType}[, а учтённые машины попадают в группу {vehicles}]',
      ),
      BuildHumans: counts(
        'у игрока {player} не менее',
        ['{amount} человека', '{amount} человек', '{amount} человек'],
        'с профессией {job}[, а учтённые люди попадают в группу {people}]',
      ),
      BuildHouses:
        'у игрока {player} не менее {amount} × {houseType} (не считая строек)[, а учтённые здания попадают в группу {buildings}]',
      GoodsInVehicles: 'машины из группы {vehicles} везут в сумме не менее {amount} × {good}',
      GoodsInHouses: 'здания из группы {buildings} хранят в сумме не менее {amount} × {good}',
      GoodsGlobal: 'у игрока {player} в запасах не менее {amount} × {good}',
      FindPos: 'игрок {player} уже разведал точку {point}',
      FindHumans: 'кто-нибудь из группы {people} стоит на местности, разведанной игроком {player}',
      FindVehicles: 'машина из группы {vehicles} стоит на местности, разведанной игроком {player}',
      FindHouses: 'здание из группы {buildings} стоит на местности, разведанной игроком {player}',
      FindPosByHumans: 'кто-нибудь из группы {people} находится в области {area}',
      FindPosByVehicles: 'машина из группы {vehicles} находится в области {area}',
      FindHumansByHumans: hexes(
        'кто-нибудь из группы {people} находится не дальше',
        'от кого-нибудь из группы {otherPeople}',
      ),
      FindHumansByVehicles: hexes(
        'машина из группы {vehicles} находится не дальше',
        'от кого-нибудь из группы {people}',
      ),
      FindVehiclesByVehicles: hexes(
        'машина из группы {vehicles} находится не дальше',
        'от машины из группы {otherVehicles}',
      ),
      FindHousesByHumans: hexes(
        'кто-нибудь из группы {people} находится не дальше',
        'от здания из группы {buildings}',
      ),
      FindHousesByVehicles: hexes(
        'машина из группы {vehicles} находится не дальше',
        'от здания из группы {buildings}',
      ),
      HumansDied: 'в группе {people} никого не осталось в живых',
      VehiclesDied: 'не осталось ни одной машины из группы {vehicles}',
      HousesDied: 'не осталось ни одного здания из группы {buildings}',
      PlayerDied: 'игрок {player} выбыл из игры',
      FindPosByPlayersMapMoveable: 'у игрока {player} есть кто-то в области {area} (человек либо машина)',
      BuildHouseOnContinent:
        'у игрока {player} есть здание {houseType} на одном участке суши с точкой {point} (не считая строек)',
      DiplomacyState: 'у игрока {player} к игроку {otherPlayer} настрой {stance}',
      HumansWithHome: forms(
        'у игрока {player} не менее {amount} взрослого, живущего в доме',
        'у игрока {player} не менее {amount} взрослых, живущих в доме',
        'у игрока {player} не менее {amount} взрослых, живущих в доме',
      ),
      NumberOfSoldiers: forms(
        'у игрока {player} не менее {amount} солдата',
        'у игрока {player} не менее {amount} солдат',
        'у игрока {player} не менее {amount} солдат',
      ),
      DetectGuide: 'у игрока {player} есть указатель в области {area}',
      TimeGone: 'прошло {seconds} с тех пор, как это правило включили',
      CheckMission: 'условия правила {rule} выполняются прямо сейчас',
      PayTribute: 'дань {tribute} уплачена',
      Population: forms(
        'у игрока {player} не менее {amount} жителя',
        'у игрока {player} не менее {amount} жителей',
        'у игрока {player} не менее {amount} жителей',
      ),
      PlayerSeen: 'игрок {player} уже встретил игрока {otherPlayer}',
      IsHumanInVehicle: 'все из группы {people} находятся на борту машины из группы {vehicles}',
      FindHumansByPlayersMM: hexes(
        'человек либо машина игрока {player} находится не дальше',
        'от кого-нибудь из группы {people}',
      ),
      SoldiersDied: forms(
        'у игрока {player} уже погибло не менее {amount} солдата',
        'у игрока {player} уже погибло не менее {amount} солдат',
        'у игрока {player} уже погибло не менее {amount} солдат',
      ),
      AnimalsDied: 'в группе животных {animals} никого не осталось в живых',
      PlayerAttackedByPlayer: 'игрок {player} уже ранил кого-то из людей игрока {otherPlayer}',
      JobEnabled: 'у игрока {player} открыта профессия {job}[ (племя: {tribe})]',
      GoodProduceable: 'игрок {player} может производить товар {good}[ (племя: {tribe})]',
      NumberOfHumansDied: forms(
        'у игрока {player} уже погибло не менее {amount} человека',
        'у игрока {player} уже погибло не менее {amount} человек',
        'у игрока {player} уже погибло не менее {amount} человек',
      ),
      FindAnimals: 'животное из группы {animals} стоит на местности, разведанной игроком {player}',
      NumberOfGoodsTraded: forms(
        'купцы игрока {player} уже получили от игрока {otherPlayer} не менее {amount} единицы товара',
        'купцы игрока {player} уже получили от игрока {otherPlayer} не менее {amount} единиц товара',
        'купцы игрока {player} уже получили от игрока {otherPlayer} не менее {amount} единиц товара',
      ),
      HumanAttachedToWorkHouse: forms(
        'у игрока {player} не менее {amount} человека с профессией {job}, у которого есть рабочее место',
        'у игрока {player} не менее {amount} человек с профессией {job}, у которых есть рабочее место',
        'у игрока {player} не менее {amount} человек с профессией {job}, у которых есть рабочее место',
      ),
      CheckNumberOfWildAnimals: wildAnimals('на карте'),
      RandomTimeGone:
        'прошло случайное время (от {half} до чуть менее {seconds}) с тех пор, как это правило включили',
      IfMissionIsActive: 'правило {rule} включено (ждёт своих условий)',
      NumberOfAnimals: {
        seat: counts(
          'у игрока {player} не менее',
          ['{amount} животного', '{amount} животных', '{amount} животных'],
          'вида {tribe}',
        ),
        wild: wildAnimals('на карте'),
      },
      NumberOfHumansKilled: forms(
        'игрок {player} уже убил не менее {amount} человека',
        'игрок {player} уже убил не менее {amount} человек',
        'игрок {player} уже убил не менее {amount} человек',
      ),
      HumanIsOnContinent: 'кто-нибудь из группы {people} находится на одном участке суши с точкой {point}',
      IsMissionDone: 'правило {rule} уже сработало',
      NumberOfSoldiersNearPos: forms(
        'у игрока {player} в области {area} не менее {amount} солдата (не считая героев)',
        'у игрока {player} в области {area} не менее {amount} солдат (не считая героев)',
        'у игрока {player} в области {area} не менее {amount} солдат (не считая героев)',
      ),
      NumberOfCivilainsNearPos: forms(
        'у игрока {player} в области {area} не менее {amount} гражданского (не считая героев)',
        'у игрока {player} в области {area} не менее {amount} гражданских (не считая героев)',
        'у игрока {player} в области {area} не менее {amount} гражданских (не считая героев)',
      ),
      ChestNearPos: 'в области {area} лежит неоткрытый сундук',
      NumberOfGoodsInArea:
        'в области {area} не менее {amount} × {good} (считая землю, а также запасы зданий игрока {player})',
      NumberOfHousesInArea:
        'у игрока {player} в области {area} не менее {amount} × {houseType} (не считая строек)',
      NumberOfGoodsInHousesInArea:
        'здания игрока {player} в области {area} хранят в сумме не менее {amount} × {good}',
      NumberOfVehiclesInArea: counts(
        'у игрока {player} в области {area} не менее',
        ['{amount} машины', '{amount} машин', '{amount} машин'],
        'типа {vehicleType}',
      ),
      NumberOfAnimalsInArea: {
        seat: counts(
          'у игрока {player} в области {area} не менее',
          ['{amount} животного', '{amount} животных', '{amount} животных'],
          'вида {tribe}',
        ),
        wild: wildAnimals('в области {area}'),
      },
      CheckHumanJob: 'у кого-нибудь из группы {people} профессия {job}',
      NumberOfGoodsInVehiclesInArea:
        'машины типа {vehicleType} игрока {player} в области {area} везут в сумме не менее {amount} × {good}',
      IsAnyLandscapeOnPoint: 'в точке {point} стоит какой-то объект',
      IsLandscapePlayer10ConstructionSignOnPoint:
        'в точке {point} стоит знак стройки игрока 10 (игра это не проверяет)',
    },
    results: {
      None: 'ничего не делай',
      SetHuman:
        'игрок {player} получает: {job} в точке {point}[, племя: {tribe}][, группа: {people}][, поведение: {behaviour}]',
      SetVehicle: {
        on: 'игрок {player} получает: {vehicleType} с начальником в точке {point}[, племя: {tribe}][, группа: {vehicles}]',
        off: 'игрок {player} получает: {vehicleType} в точке {point}[, племя: {tribe}][, группа: {vehicles}]',
      },
      SetHouse: {
        on: 'игрок {player} получает: {house} рядом с точкой {point}[, группа: {buildings}]',
        off: 'игрок {player} получает: {house} рядом с точкой {point}, в виде стройки[, группа: {buildings}]',
      },
      SetLandscape: {
        place: 'поставь объект {landscape} в точке {point}[, размер {level}]',
        force: 'поставь объект {landscape} в точке {point}[, размер {level}], даже на занятом месте',
        clear: 'убери объект из точки {point} (размер 0)',
      },
      RemoveHumans: 'люди из группы {people} исчезают с карты (не считаются убитыми)',
      RemoveVehicles: 'машины из группы {vehicles} исчезают с карты',
      RemoveHouses: 'здания из группы {buildings} исчезают с карты',
      RemoveLandscape: 'убери объект из точки {point}',
      PlayCutscene: {
        on: 'покажи брифинг {page} (книга миссии будет открываться на нём)',
        off: 'покажи брифинг {page}',
      },
      ActivateMission: 'включи правило {rule}',
      DeactivateMission: 'выключи правило {rule}',
      MissionWon: 'игрок {player} побеждает',
      MissionFailed: 'игрок {player} проигрывает',
      AllowMap: 'разблокируй карту {map}',
      CloseMap: 'заблокируй карту {map} (игра это не выполняет)',
      ExploreArea: {
        area: 'раскрой игроку {player} область {area}',
        wholeMap: 'раскрой игроку {player} всю карту',
      },
      Exit: 'заверши карту',
      SetExternalFlag: {
        on: 'подай сигнал {signal} компьютеру игрока {player}',
        off: 'сними сигнал {signal} у компьютера игрока {player}',
      },
      SetDiplomacy: 'задай настрой игрока {player} к игроку {otherPlayer}: {stance}',
      SetVisible: {
        on: 'покажи правило {rule} в целях миссии',
        off: 'скрой правило {rule} из целей миссии',
      },
      ChangeHumanPlayerId: 'игрок {player} забирает себе группу {people}',
      ChangePlayerPlayerId: 'игрок {otherPlayer} забирает себе всё, что есть у игрока {player}',
      SendHuman: 'отправь группу {people} в точку {point}',
      SendVehicle: 'отправь машины из группы {vehicles} в точку {point}',
      DockVehicle: 'корабли из группы {vehicles} причаливают к берегу в точке {point}',
      PlaySound: 'воспроизведи звук {sound} в точке {point}',
      CreateTribute: 'потребуй с игрока {player} дань {tribute} для игрока {otherPlayer}, описание: {text}',
      AddTributeGoods: 'добавь в дань {tribute}: {amount} × {good}',
      AllowJob: 'сними для игрока {player} запрет карты, профессия: {job}[, племя: {tribe}]',
      AllowHouse: 'сними для игрока {player} запрет карты, здание: {houseType}[, племя: {tribe}]',
      AddGoodsToHouses: 'положи в здания из группы {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'перейди на дополнительную карту {map}',
        separate: 'перейди на карту {map}',
      },
      EndSubMission: 'вернись на главную карту',
      ChangeVehiclesPlayerId:
        'игрок {player} забирает себе машины из группы {vehicles}, а экипажи остаются у прежнего владельца',
      ChangeHousesPlayerId: 'игрок {player} забирает себе здания из группы {buildings}',
      SetImportHumanFlag: {
        on: 'покажи метку над головами людей из группы {people}',
        off: 'скрой метку над головами людей из группы {people}',
      },
      EnableJob: 'игрок {player} получает открытие профессии: {job}[, племя: {tribe}]',
      EnableHouse: 'игрок {player} получает открытие здания: {houseType}[, племя: {tribe}]',
      DisableAll: 'выключи все правила',
      AddGoodsToVehicle: 'загрузи в машины из группы {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'положи на склады игрока {player}: {amount} × {good}',
      AllowGood: 'сними для игрока {player} запрет карты, изделие: {good}[, племя: {tribe}]',
      EnableGood: 'игрок {player} получает открытие изделия: {good}[, племя: {tribe}]',
      ChangePlayerIdInArea:
        'игрок {otherPlayer} забирает себе всё, что есть у игрока {player} в области {area}',
      SetDiplomacyNotChangeableFlag: {
        on: 'запрети менять настрой между игроками {player} и {otherPlayer}',
        off: 'разреши менять настрой между игроками {player} и {otherPlayer}',
      },
      RemoveFXWaveLandscapeInArea: 'убери волны из области {area}',
      '1 Open/0 CloseWallGate': {
        on: 'открой ворота игрока {player} в точке {point}',
        off: 'закрой ворота игрока {player} в точке {point}',
      },
      'Mission quit and play video': 'заверши карту и покажи видеоролик {film}',
      SetPlayerBehaviourFlag: {
        on: 'люди игрока {player}, которые сейчас есть на карте, получают поведение: {behaviour}',
        off: 'люди игрока {player}, которые сейчас есть на карте, теряют поведение: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'группа {people} получает поведение: {behaviour}',
        off: 'группа {people} теряет поведение: {behaviour}',
      },
      SetRandomChestOnRandomPos: 'положи сундук в случайное место карты, содержимое, одно из: {chestKinds}',
      RemoveHumansNearPos: 'убери всех людей из области {area}',
      StopHumanByPlayerId: 'останови всех идущих людей игрока {player}',
      SetAnimal:
        'в точке {point} появляется животное: {tribe}[, владелец: игрок {player}][, группа: {animals}][, возраст: {job}][, поведение: {behaviour}]',
      RemoveAnimals: 'группа животных {animals} исчезает с карты',
      ChangeHumanObjectIdInArea: 'люди игрока {player} в области {area} попадают в группу {people}',
      HealHumansInArea: 'вылечи всех в области {area}',
      ClearTribute: 'отмени дань {tribute}',
      SetGuiMarker: 'поставь метку {marker} в точке {point}',
      SetHumanName: 'первый человек из группы {people} получает имя {text}',
      SetWeather: {
        rain: 'задай погоду в квадрате {square}: дождь, интенсивность {density}',
        snow: 'задай погоду в квадрате {square}: снег, интенсивность {density}',
        clear: 'задай погоду в квадрате {square}: без осадков',
      },
      StartEarthQuake: 'вызови землетрясение на {seconds}',
      SelectHuman: {
        on: 'следи камерой за первым человеком из группы {people}, не выбирая его',
        off: 'выбери первого человека из группы {people} и следи за ним камерой',
      },
      AddGoodsToMapArea: {
        on: 'разложи в области {area}: {amount} × {good}, сначала в здания игрока {player}',
        off: 'разложи в области {area}: {amount} × {good}',
      },
      RemoveGoodsFromMapArea: {
        on: 'забери из области {area}: {amount} × {good}, сначала из запасов зданий игрока {player}',
        off: 'забери из области {area}: {amount} × {good}',
      },
      ChangeMissionIdOfHumanInRange: 'люди игрока {player} в области {area} попадают в группу {people}',
      ChangeMissionIdOfPlayer: 'все люди игрока {player} попадают в группу {people}',
      SetVertexColor: 'окрась землю в области {area}, оттенок: {tint}',
      RemoveLandscapesInArea: 'убери все объекты из области {area}',
      MoveUnitsInArea:
        'мгновенно перенеси (без ходьбы) людей и машины игрока {player} из области {area} в точку {destination}, не более: людей {mostPeople}, машин {mostVehicles}',
      SetHouseExtensionLevel:
        'перестрой здания из группы {buildings} на уровень {level} (работники, жители и запасы пропадают)',
      InfoClear: {
        seat: 'очисти информационную строку {line} у игрока {player}',
        every: 'очисти информационную строку {line} у всех игроков',
      },
      InfoShowString: {
        seat: 'игрок {player} видит в информационной строке {line}: {text}',
        every: 'каждый игрок видит в информационной строке {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: `игрок {player} видит в информационной строке {line}: {text} с текущим количеством товара {good} в области {area}${SECOND}`,
        every: `каждый игрок видит в информационной строке {line}: {text} с текущим количеством товара {good} в области {area}${SECOND}`,
      },
      InfoCountHousesInArea: {
        seat: `игрок {player} видит в информационной строке {line}: {text} с текущим числом зданий типа {houseType} в области {area}${SECOND}`,
        every: `каждый игрок видит в информационной строке {line}: {text} с текущим числом зданий типа {houseType} в области {area}${SECOND}`,
      },
      InfoCountHumenInArea: {
        seat: `игрок {player} видит в информационной строке {line}: {text} с текущим числом людей в области {area}${SECOND}`,
        every: `каждый игрок видит в информационной строке {line}: {text} с текущим числом людей в области {area}${SECOND}`,
      },
      InfoCountSoldiersInArea: {
        seat: `игрок {player} видит в информационной строке {line}: {text} с текущим числом солдат в области {area}${SECOND}`,
        every: `каждый игрок видит в информационной строке {line}: {text} с текущим числом солдат в области {area}${SECOND}`,
      },
      InfoCountAnimalsInArea: {
        seat: `игрок {player} видит в информационной строке {line}: {text} с текущим числом животных вида {tribe} в области {area}${SECOND}`,
        every: `каждый игрок видит в информационной строке {line}: {text} с текущим числом животных вида {tribe} в области {area}${SECOND}`,
      },
      RemoveFXSmokeLandscapeInArea: 'убери дым из области {area}',
      ChangeAnimalPlayerIdInArea: {
        seats:
          'игрок {otherPlayer} забирает себе животных игрока {player} из области {area}: не более {amount} × {tribe}',
        fromWild:
          'игрок {otherPlayer} приручает диких животных в области {area}: не более {amount} × {tribe}',
        toWild: 'животные игрока {player} в области {area} дичают: не более {amount} × {tribe}',
      },
      RemoveHPsOfHousesInArea: forms(
        'отними {amount} очко здоровья у зданий игрока {player} в области {area}',
        'отними {amount} очка здоровья у зданий игрока {player} в области {area}',
        'отними {amount} очков здоровья у зданий игрока {player} в области {area}',
      ),
      RemoveBlockerLandscapeInArea: 'убери невидимые преграды из области {area}',
      RemoveFX1LandscapeInArea: 'убери туман и водопады из области {area}',
      RemoveFX2LandscapeInArea: 'убери огонь и дым из области {area}',
      SetCameraPosition: 'наведи камеру на точку {point}',
      SetHumanX:
        'игрок {player} получает: {amount} × {job} в точке {point}[, племя: {tribe}][, группа: {people}][, поведение: {behaviour}]',
      RemoveHPsOfHousesInAreaX: forms(
        'отними {amount} очко здоровья у зданий игрока {player} в области {area}, кроме зданий из группы {buildings}',
        'отними {amount} очка здоровья у зданий игрока {player} в области {area}, кроме зданий из группы {buildings}',
        'отними {amount} очков здоровья у зданий игрока {player} в области {area}, кроме зданий из группы {buildings}',
      ),
      SetHouseOverlayState: {
        on: 'покажи наложение {slot} на зданиях из группы {buildings}',
        off: 'скрой наложение {slot} на зданиях из группы {buildings}',
      },
      AttachHumanToVehicle: 'посади группу {people} в машину из группы {vehicles}',
      DetachHumanFromVehicle: 'группа {people} высаживается из своей машины',
      SetHouseBuildForbiddenArea: {
        on: 'запрети строить в области {area}',
        off: 'разреши строить в области {area}',
      },
      MoveHuman: forms(
        'мгновенно перенеси (без ходьбы) не более {most} человека из группы {people} в точку {point}',
        'мгновенно перенеси (без ходьбы) не более {most} человек из группы {people} в точку {point}',
        'мгновенно перенеси (без ходьбы) не более {most} человек из группы {people} в точку {point}',
      ),
      SetHouseBehaviourFlag: {
        shielded: 'здания из группы {buildings} нельзя разрушить',
        exposed: 'здания из группы {buildings} можно разрушить',
        otherOn: 'здания из группы {buildings} получают неизвестное свойство №{bit}',
        otherOff: 'здания из группы {buildings} теряют неизвестное свойство №{bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        'машины игрока {player} в области {area} попадают в группу {vehicles}',
      RemoveVehiclesWithMissionId: {
        on: forms(
          'убери не более {most} машины из группы {vehicles} вместе с экипажем',
          'убери не более {most} машин из группы {vehicles} вместе с экипажами',
          'убери не более {most} машин из группы {vehicles} вместе с экипажами',
        ),
        off: forms(
          'убери не более {most} машины из группы {vehicles}',
          'убери не более {most} машин из группы {vehicles}',
          'убери не более {most} машин из группы {vehicles}',
        ),
      },
      SetImportLandscapeMarker: {
        on: 'поставь сюжетный знак в точке {point}',
        off: 'убери сюжетные знаки из точки {point}',
      },
      SetVertexColorOnLand: 'окрась только сушу (без воды) в области {area}, оттенок: {tint}',
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'машины игрока {player} на одном участке суши с точкой {point} попадают в группу {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'машины из группы {vehicles} переходят в группу {toVehicles}',
        leave: 'машины из группы {vehicles} выходят из своей группы',
      },
      SetRandomChestOnPosition: 'положи сундук рядом с точкой {point}, содержимое, одно из: {chestKinds}',
      SetMapAreaMarker: {
        on: 'окружи область {area} кольцом меток[, каждая {step}-я метка]',
        off: 'убери кольцо меток вокруг области {area}[, каждая {step}-я метка]',
      },
      SetMapAreaMarkerMagic: {
        on: 'окружи область {area} магическим кольцом[, каждая {step}-я метка]',
        off: 'убери магическое кольцо вокруг области {area}[, каждая {step}-я метка]',
      },
    },
    shortcuts: {
      bothWays: 'задай настрой игрока {player} к игроку {otherPlayer}: {stance}, в обе стороны',
      unlockHouse: 'разблокируй для игрока {player} здание: {houseType}[, племя: {tribe}]',
      unlockJob: 'разблокируй для игрока {player} профессию: {job}[, племя: {tribe}]',
      unlockGood: 'разблокируй для игрока {player} изделие: {good}[, племя: {tribe}]',
    },
    time: {
      afterStart: 'с начала игры прошло {seconds}',
      every: 'раз в {seconds}',
      pause: 'не чаще чем раз в {seconds}',
    },
    rule: {
      all: 'Если {conditions}: {actions}. {ending}',
      any: 'Если {conditions}: {actions}. {ending}',
      half: 'Если выполнена хотя бы половина этих условий: {conditions}; тогда {actions}. {ending}',
      none: 'Если не выполнено ни одно из этих условий: {conditions}; тогда {actions}. {ending}',
      atStart: 'В начале игры: {actions}. {ending}',
      onSwitch: 'Сразу после включения: {actions}. {ending}',
      afterTime: 'Через {time} после начала игры: {actions}. {ending}',
      afterTimeWhen: 'Через {time} после начала игры, если {conditions}: {actions}. {ending}',
      every: 'Раз в {time}: {actions}. {ending}',
      everyWhen: 'Раз в {time}, если {conditions}: {actions}. {ending}',
      pause: '{conditions}, не чаще чем раз в {time}',
      never: 'Никогда, так как условия этого правила невыполнимы: {actions}. {ending}',
      empty: 'Это правило пока ничего не делает.',
    },
    joiners: { and: ' и ', or: ' или ', list: '; ', next: '; затем ' },
    endings: {
      once: 'Один раз.',
      repeat: 'Повторяй.',
      repeatUnpaced: 'Повторяй раз в {time}, пока условия выполняются.',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'дикие',
      every: 'все игроки',
      quoted: '«{text}»',
      untagged: '{number} (все без группы, у всех игроков)',
      point: '{x}, {y}',
      area: '{x}, {y} (радиус {range})',
      square: '{x}, {y} (половина стороны {half})',
      hexes: forms('{count} гекс', '{count} гекса', '{count} гексов'),
      minutes: '{minutes} мин',
      seconds: '{seconds} с',
      minutesSeconds: '{minutes} мин {seconds} с',
      largest: 'наибольший',
      rule: '№{number}',
      campaignMap: '{mission} из кампании {campaign}',
      noText: '(без текста)',
      list: ', ',
      otherTraits: 'неизвестное ({mask})',
      none: 'нет',
    },
    traits: {
      NEEDS_FROZEN: 'без потребностей',
      DOES_NOT_WORK: 'не работает и стоит там, где его оставили',
      PASSIVE: 'сам не нападает и никогда не убегает',
      INVULNERABLE: 'бессмертный',
      NO_MESSAGES: 'без сообщений о нём',
      NOT_CONTROLLABLE: 'не слушается приказов игрока',
      JOB_LOCKED: 'не может сменить профессию',
      IMPORTED: 'с меткой над головой',
      UNLIMITED_WALK_RANGE: 'ходит за пределами зоны указателей',
      WALKS_SLOWLY: 'ходит вдвое медленнее',
      NO_JOB_EXPERIENCE: 'не получает опыта',
      SHOES_DO_NOT_WEAR: 'обувь не изнашивается',
      HIDDEN_FROM_ANIMALS: 'животные на него не нападают',
      GHOST: 'призрак (полупрозрачный, не оставляет тела)',
      BLOW_RAISES_NO_ALARM: 'удар по нему не поднимает тревоги у его товарищей',
      SPAWNS_DEFENDING: 'оборотень или змея-оборотень начинает в режиме обороны',
      WALKS_FAST: 'ходит быстрее',
      AGELESS: 'не взрослеет',
      GLOWS: 'сияние героя',
      guard: 'охраняет своё место',
      storyCharacter: 'сюжетный персонаж',
    },
    animalTraits: {
      FIXED_WORK_CENTER: 'его участок не смещается',
      NEVER_BREEDS: 'не размножается',
      NARROW_STAY_RANGE: 'держится рядом со своим местом',
      TAKES_NO_DAMAGE: 'удары не отнимают у него здоровья',
    },
    chests: {
      SOLDIERS: 'солдаты',
      TOWER: 'башня',
      CATAPULT: 'катапульта',
      GOODS: 'товары',
      BUILDINGS_AND_PAPERS: 'здания и бумаги',
      EMPTY: 'пустой',
      POTIONS: 'зелья',
      AMULETS: 'амулеты',
      WOLVES: 'волки',
      ARMOUR: 'доспехи',
      LIONS: 'львы',
    },
    categories: {
      flow: 'Время и ход правил',
      ending: 'Победа, поражение и кампания',
      players: 'Игроки и дипломатия',
      people: 'Люди и животные',
      places: 'Места и перемещение',
      vehicles: 'Машины и корабли',
      buildings: 'Здания',
      goods: 'Товары, дань и открытия',
      map: 'Карта и местность',
      messages: 'Сообщения, камера и брифинги',
    },
    search: {
      kindWords: 'условие условия условий действие действия действий цель цели результат результаты',
      goals: {
        True: 'всегда сразу немедленно',
        TimeGone: 'минута минуты минут время таймер отсчёт позже',
        PlayerDied: 'побеждён уничтожен выбыл',
        DiplomacyState: 'союз союзник враг война мир дипломатия',
        PlayerSeen: 'контакт встретил увидел',
        Population: 'население поселенцы',
        NumberOfSoldiers: 'армия войско воины',
        HumansDied: 'погиб смерть убит герой',
        NumberOfHumansDied: 'потери павшие',
        FindPosByPlayersMapMoveable: 'дойти дошёл достиг войти вошёл',
        FindPosByHumans: 'дойти дошёл достиг войти сопровождение эскорт',
        BuildHouses: 'построил построить стройка',
        PayTribute: 'оплата плата цена',
        NumberOfGoodsInArea: 'доставить принести собрать',
        GoodProduceable: 'технология',
        IsMissionDone: 'выполнено завершено закончено',
      },
      results: {
        SetHumanX: 'создать воины войско армия подкрепление',
        SendHuman: 'марш атака идти',
        MoveHuman: 'телепорт переместить',
        MoveUnitsInArea: 'телепорт переместить',
        ExploreArea: 'открыть разведать туман',
        MissionWon: 'победа выигрыш',
        MissionFailed: 'поражение проигрыш',
        CreateTribute: 'оплата плата цена магазин',
        AddGoodsToHouses: 'награда дать',
        AddGoodsToAnyStock: 'награда дать',
        EnableHouse: 'разблокировать технология',
        PlayCutscene: 'вступление задание сюжет текст ролик',
        SetDiplomacy: 'союз война мир дипломатия',
        RemoveLandscape: 'открыть проход валун камень',
        StartEarthQuake: 'тряска толчки',
        InfoShowString: 'сообщение надпись на экране',
      },
    },
  },
} as const satisfies EditorMessages['rules'];
