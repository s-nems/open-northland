import { plural } from '../plural.js';

/** The conditions a rule that requires none of them reads in words of their own, as failing. */
export const negated = {
  timePassed: 'this rule has been switched on for less than {seconds}',
  ruleActive: 'rule {rule} is switched off',
  ruleLastHeld: 'rule {rule} has not fired yet',
  ruleHolds: 'the conditions of rule {rule} do not hold right now',
  seatDefenceless:
    'player {seat} still has a defensive building (one that can be put in defence mode: headquarters, barracks, towers)',
  seatDefeated: 'player {seat} is still in the game',
  peaceHolds: 'the peace time set in the lobby does not hold (it has ended, or the match never had one)',
  inhabitantCount: plural(
    'player {seat} has fewer than {count} inhabitant',
    'player {seat} has fewer than {count} inhabitants',
  ),
  soldierCount: plural(
    'player {seat} has fewer than {count} soldier',
    'player {seat} has fewer than {count} soldiers',
  ),
  personCount: {
    join: plural(
      'player {seat} has fewer than {count} person with the profession {identity}[, the counted people joining group {into}]',
      'player {seat} has fewer than {count} people with the profession {identity}[, the counted people joining group {into}]',
    ),
    leave: plural(
      'player {seat} has fewer than {count} person with the profession {identity}[, the counted people leaving {into}]',
      'player {seat} has fewer than {count} people with the profession {identity}[, the counted people leaving {into}]',
    ),
  },
  housedCount: plural(
    'player {seat} has fewer than {count} adult who lives in a home',
    'player {seat} has fewer than {count} adults who live in a home',
  ),
  workerCount: plural(
    'player {seat} has fewer than {count} person with the profession {identity} who has a workplace',
    'player {seat} has fewer than {count} people with the profession {identity} who have a workplace',
  ),
  groupGone: {
    people: 'someone in group {group} is still alive',
    vehicles: 'a vehicle in group {group} is still left',
    buildings: 'a building in group {group} is still standing',
    animals: 'an animal in group {group} is still alive',
  },
  casualtyCount: {
    peopleLost: plural(
      'player {seat} has lost fewer than {count} person so far',
      'player {seat} has lost fewer than {count} people so far',
    ),
    soldiersLost: plural(
      'player {seat} has lost fewer than {count} soldier so far',
      'player {seat} has lost fewer than {count} soldiers so far',
    ),
    peopleKilled: plural(
      'player {seat} has killed fewer than {count} person so far',
      'player {seat} has killed fewer than {count} people so far',
    ),
    peopleLostSinceOn: plural(
      'player {seat} has lost fewer than {count} person since this rule was switched on',
      'player {seat} has lost fewer than {count} people since this rule was switched on',
    ),
    soldiersLostSinceOn: plural(
      'player {seat} has lost fewer than {count} soldier since this rule was switched on',
      'player {seat} has lost fewer than {count} soldiers since this rule was switched on',
    ),
    peopleKilledSinceOn: plural(
      'player {seat} has killed fewer than {count} person since this rule was switched on',
      'player {seat} has killed fewer than {count} people since this rule was switched on',
    ),
  },
  animalCount: {
    seat: plural(
      'player {seat} owns fewer than {count} animal of the species {species}',
      'player {seat} owns fewer than {count} animals of the species {species}',
    ),
    wild: plural(
      'fewer than {count} animal of the species {species} lives wild on the map',
      'fewer than {count} animals of the species {species} live wild on the map',
    ),
  },
  seatInArea: 'player {seat} has nobody in area {area} (no person and no vehicle)',
  groupInArea: {
    people: 'nobody in group {group} is in area {area}',
    vehicles: 'no vehicle in group {group} is in area {area}',
  },
  soldierCountInArea: plural(
    'player {seat} has fewer than {count} soldier in area {area} (heroes not counted)',
    'player {seat} has fewer than {count} soldiers in area {area} (heroes not counted)',
  ),
  civilianCountInArea: plural(
    'player {seat} has fewer than {count} civilian in area {area} (heroes not counted)',
    'player {seat} has fewer than {count} civilians in area {area} (heroes not counted)',
  ),
  animalCountInArea: {
    seat: plural(
      'player {seat} has fewer than {count} animal of the species {species} in area {area}',
      'player {seat} has fewer than {count} animals of the species {species} in area {area}',
    ),
    wild: plural(
      'fewer than {count} animal of the species {species} lives wild in area {area}',
      'fewer than {count} animals of the species {species} live wild in area {area}',
    ),
  },
  seatBuildingRevealed: 'player {seat} has not discovered any building of player {owner} yet',
  groupRevealed: {
    people: 'nobody in group {group} stands on ground player {seat} has revealed',
    vehicles: 'no vehicle in group {group} stands on ground player {seat} has revealed',
    buildings: 'no building in group {group} stands on ground player {seat} has revealed',
    animals: 'no animal in group {group} stands on ground player {seat} has revealed',
  },
  peopleOnLand: 'nobody in group {people} is on the same land as point {point}',
  vehicleCount: {
    join: plural(
      'player {seat} owns fewer than {count} vehicle of the type {vehicleType}[, the counted vehicles joining group {into}]',
      'player {seat} owns fewer than {count} vehicles of the type {vehicleType}[, the counted vehicles joining group {into}]',
    ),
    leave: plural(
      'player {seat} owns fewer than {count} vehicle of the type {vehicleType}[, the counted vehicles leaving {into}]',
      'player {seat} owns fewer than {count} vehicles of the type {vehicleType}[, the counted vehicles leaving {into}]',
    ),
  },
  vehicleCountInArea: plural(
    'player {seat} has fewer than {count} vehicle of the type {vehicleType} in area {area}',
    'player {seat} has fewer than {count} vehicles of the type {vehicleType} in area {area}',
  ),
  goodsAmountInVehiclesInArea:
    'the vehicles of the type {vehicleType} of player {seat} in area {area} carry less than {amount} × {good} in total',
  peopleAboard: 'not everyone in group {people} is aboard a vehicle of group {vehicles}',
  buildingCount: {
    join: 'player {seat} has fewer than {count} × {houseType} (construction sites not counted)[, the counted buildings joining group {into}]',
    leave:
      'player {seat} has fewer than {count} × {houseType} (construction sites not counted)[, the counted buildings leaving {into}]',
  },
  buildingCountInArea:
    'player {seat} has fewer than {count} × {houseType} in area {area} (construction sites not counted)',
  tributePaid: 'tribute {tribute} is not paid',
  buttonPressed: 'player {seat} does not press button {button}',
  questionAnswered: 'player {seat} does not pick option {answer} of choice {question}',
  goodsAmountInArea:
    'area {area} holds less than {amount} × {good} (the ground and the stock of the buildings of player {seat} count)',
  goodsAmountInBuildingsInArea:
    'the buildings of player {seat} in area {area} hold less than {amount} × {good} in stock in total',
  goodsAmount: 'player {seat} has less than {amount} × {good} in stock',
  goodsAmountInGroup: {
    vehicles: 'the vehicles of group {group} carry less than {amount} × {good} in total',
    buildings: 'the buildings of group {group} hold less than {amount} × {good} in stock in total',
  },
  tradedGoodsAmount: plural(
    'merchants of player {seat} have taken fewer than {amount} unit of goods from player {from}',
    'merchants of player {seat} have taken fewer than {amount} units of goods from player {from}',
  ),
  chestInArea: 'no unopened chest lies in area {area}',
  counterIs: {
    atLeast: 'counter {counter} is below {value}',
    atMost: 'counter {counter} is above {value}',
    equal: 'counter {counter} is not {value}',
  },
};
