import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Проверка',
  summary: 'Загрузит ли игра карту и что стоит исправить.',
  previous: 'Предыдущая',
  next: 'Следующая',
  previousTip: 'Предыдущая проблема (Shift + F8)',
  nextTip: 'Следующая проблема (F8)',
  at: '{at} из {count}',
  listed: 'в списке: {count}',
  withEach: '{position} · {each}',
  each: '{at} из {count}',
  none: 'проблем нет',
  sections: {
    blocks: { title: 'Мешает игре', note: 'Игра не загрузит карту, пока вы это не исправите.' },
    warning: {
      title: 'Стоит проверить',
      note: 'Игра загрузит карту. Если так и задумано, отметьте замечание как намеренное.',
    },
    todo: {
      title: 'Сделать до первой игры',
      note: 'Это не ошибки, а следующие шаги новой карты.',
    },
    intended: { title: 'Намеренные', note: 'Они не считаются замечаниями. Отметка сохраняется в карте.' },
  },
  sectionLabel: '{title}: {count}',
  stage: 'этап {stage}',
  intended: 'Так задумано',
  intendedAll: 'Так задумано (все)',
  intendedTip: 'Остаётся в списке приглушённым и больше не считается замечанием',
  intendedAllTip:
    'Отмечает все эти замечания сразу. Они остаются в списке приглушёнными и больше не считаются замечаниями',
  unmark: 'Снять отметку',
  unmarkAll: 'Снять отметки (все)',
  showEach: 'Показать каждое ({count})',
  foldEach: 'Свернуть список',
  clear: 'Нечего исправлять. Карта готова к игре.',
  notRunning:
    'Проверка карты ещё в разработке. Здесь будет список того, из-за чего игра не загрузит карту, и того, что стоит проверить, и каждая строка приведёт к исправлению.',
  trail: 'Проверка {at} из {count}',
  trailFixed: 'Проверка: исправлено, в списке: {count}',
  trailIntended: 'Проверка: намеренное, в списке: {count}',
  jumped: '{at} из {count}: {problem}',
  jumpedNoPlace: '{at} из {count}: {problem} (без места на карте)',
  backToList: 'Назад к списку',
  nothingToFix: 'Исправлять нечего.',
  gameRefusals: {
    title: 'Игра не загрузит эту карту:',
    openUnfilled: 'Показать пустые поля',
    openSeat: 'Показать игрока',
  },
  notRunningWalk: 'Проверка карты ещё в разработке. Списка проблем пока нет.',
} as const satisfies EditorMessages['check'];
