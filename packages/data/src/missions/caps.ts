/** The most humans one teleport line moves, whatever it addresses: a whole army goes through, while one
 *  line's work stays bounded. */
export const MISSION_TELEPORT_HUMANS = 1000;
/** The most vehicles one `MoveUnitsInArea` teleports beside its humans, bounded the same way. */
export const MISSION_TELEPORT_VEHICLES = 1000;
/** The most vehicles one `RemoveVehiclesWithMissionId` takes, whatever carries the id (reading: a
 *  50-entry buffer). */
export const MISSION_REMOVED_VEHICLES = 50;
/** The most humans one `SetHuman` or `SetHumanX`, or one run of a computer seat's `CreateCreatures`
 *  task, places. The corpus's widest line places 200; the bound stops a corrupted count, which the
 *  original would place in full. */
export const MISSION_SPAWN_HUMANS = 500;
