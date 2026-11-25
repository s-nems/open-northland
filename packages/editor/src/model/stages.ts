/** The editor's stages in working order. */
export const STAGES = ['terrain', 'objects', 'players', 'rules', 'texts', 'check'] as const;

export type StageId = (typeof STAGES)[number];
