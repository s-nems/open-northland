/** Whether the server has told of the season's start, so that one that began while it was down is told once. */
export const SEASON_ANNOUNCED = `
ALTER TABLE seasons ADD COLUMN announced INTEGER NOT NULL DEFAULT 0 CHECK (announced IN (0, 1));
`;
