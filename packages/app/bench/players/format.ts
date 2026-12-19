import { type Column, table } from '../report/table.js';
import type {
  PlayerStatsReport,
  SeatBuildings,
  SeatCheckpoint,
  SeatExchange,
  SeatWar,
} from '../report/types.js';

/** Goods per seat the end section names; the JSON holds every good. */
const TOP_GOODS = 6;

const CHECKPOINT_COLUMNS: readonly Column[] = [
  { header: 'seat', width: 5 },
  { header: 'adults', width: 8 },
  { header: 'women', width: 7 },
  { header: 'kids', width: 6 },
  { header: 'idle', width: 6 },
  { header: 'soldiers', width: 10 },
  { header: 'families', width: 10 },
  { header: 'bldgs', width: 7 },
  { header: 'techs', width: 7 },
  { header: 'score', width: 8 },
  { header: 'mil', width: 7 },
  { header: 'eco', width: 7 },
  { header: 'set', width: 7 },
  { header: 'killed', width: 8 },
  { header: 'razed', width: 7 },
  { header: 'lost', width: 6 },
  { header: 'died', width: 6 },
];

function total(seat: SeatCheckpoint, name: string): string {
  return `${seat.totals[name] ?? 0}`;
}

function checkpointRow(seat: SeatCheckpoint): readonly string[] {
  return [
    `${seat.seat}`,
    total(seat, 'adults'),
    total(seat, 'adultWomen'),
    total(seat, 'children'),
    total(seat, 'idleAdults'),
    total(seat, 'soldiers'),
    `${total(seat, 'housedFamilies')}/${total(seat, 'housingFamilies')}`,
    total(seat, 'buildings'),
    total(seat, 'technologies'),
    `${seat.score.total}`,
    `${seat.score.military}`,
    `${seat.score.economy}`,
    `${seat.score.settlement}`,
    total(seat, 'enemySoldiersKilled'),
    total(seat, 'enemyBuildingsRazed'),
    total(seat, 'buildingsLost'),
    total(seat, 'humansDied'),
  ];
}

function perMinute(value: number): string {
  return value.toFixed(1);
}

function counts(record: Readonly<Record<string, number>>): string {
  const parts = Object.entries(record)
    .filter(([, n]) => n > 0)
    .map(([name, n]) => `${name} ${n}`);
  return parts.length === 0 ? '-' : parts.join(', ');
}

function buildingOutput(buildings: SeatBuildings): string {
  const parts = buildings.types.map((type) => {
    const rate =
      type.perMinute === null
        ? 'unrated'
        : [type.perMinute.min, type.perMinute.mean, type.perMinute.max].map(perMinute).join('/');
    const flags = [
      type.unstaffed > 0 ? `${type.unstaffed} unstaffed` : '',
      type.outputFull > 0 ? `${type.outputFull} full` : '',
    ].filter((flag) => flag !== '');
    return `${type.type} ${type.standing} (${[rate, ...flags].join(', ')})`;
  });
  return `seat ${buildings.seat} output per building per min since standing, min/mean/max: ${
    parts.length === 0 ? '-' : parts.join(', ')
  }`;
}

function seatDetail(
  seat: SeatCheckpoint,
  war: SeatWar | undefined,
  exchange: SeatExchange | undefined,
  buildings: SeatBuildings | undefined,
  windowMinutes: number,
): string[] {
  const army = seat.soldiers.map(
    (kit) => `${kit.soldiers} ${kit.weapon}/${kit.armor} (xp ${kit.meanFightPoints})`,
  );
  const goods = seat.goods
    .slice(0, TOP_GOODS)
    .map(
      (good) =>
        `${good.good} +${perMinute(good.producedPerMinute)}/-${perMinute(good.consumedPerMinute)} (stock ${good.stock})`,
    );
  const lines = [
    `seat ${seat.seat} army: ${army.length === 0 ? '-' : army.join(', ')}`,
    `seat ${seat.seat} goods per min over ${windowMinutes} min: ${goods.length === 0 ? '-' : goods.join(', ')}`,
  ];
  if (buildings !== undefined) lines.push(buildingOutput(buildings));
  if (exchange !== undefined) {
    lines.push(
      `seat ${seat.seat} goods: traded in ${counts(exchange.tradedIn)}; traded out ${counts(exchange.tradedOut)}; ` +
        `shared in ${counts(exchange.sharedIn)}; shared out ${counts(exchange.sharedOut)}`,
    );
  }
  if (war !== undefined) {
    lines.push(
      `seat ${seat.seat} war: died ${counts(war.deaths)}; killed ${counts(war.killed)}; ` +
        `razed ${counts(war.razed)}; lost ${counts(war.lost)}`,
    );
  }
  return lines;
}

/** One table per checkpoint, a row per seat, then each seat's army, top goods, building output, goods
 *  traded and shared, and war at the end. */
export function formatPlayerStats(report: PlayerStatsReport): string[] {
  const lines: string[] = [];
  for (const checkpoint of report.checkpoints) {
    const tick = checkpoint.seats[0]?.tick;
    lines.push(
      '',
      `player statistics at ${checkpoint.label}${tick === undefined ? ', no sample yet' : ` (sample tick ${tick})`}` +
        `; score = mil + eco (last ${report.rateWindowMinutes} min) + set`,
      ...table(CHECKPOINT_COLUMNS, checkpoint.seats.map(checkpointRow)),
    );
  }
  const end = report.checkpoints.at(-1);
  if (end !== undefined && end.seats.length > 0) {
    lines.push('');
    for (const seat of end.seats) {
      lines.push(
        ...seatDetail(
          seat,
          report.war.find((war) => war.seat === seat.seat),
          report.exchange.find((exchange) => exchange.seat === seat.seat),
          report.buildings.find((buildings) => buildings.seat === seat.seat),
          report.rateWindowMinutes,
        ),
      );
    }
  }
  return lines;
}
