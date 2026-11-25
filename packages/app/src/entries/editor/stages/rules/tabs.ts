/** The tabs of the stage's left column (UI.md "Reguły"), in their order. */
export const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'] as const;
export type RulesTab = (typeof RULES_TABS)[number];
