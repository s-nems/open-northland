import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: 'Dodaj',
  noRules: 'bez reguł',
  nameEmpty: 'Nazwa nie może być pusta.',
  delete: 'Usuń',
  showUsers: 'Pokaż te reguły na liście ({count})',
  roles: { conditions: 'W warunkach', actions: 'W skutkach' },
  computerSeat: 'gracz {seat}',
  computerLater: 'Plan komputera zmienisz w etapie Gracze, który jeszcze powstaje.',
  deleting: {
    keep: 'W tych liniach zostanie puste pole: mapa nie ruszy, dopóki go nie uzupełnisz.',
    cancel: 'Anuluj',
  },
} as const satisfies EditorMessages['rules']['things'];
