import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

export const groups = {
  intro: {
    title: 'Группы',
    text: 'Группа объединяет под одним названием людей, здания, машины или животных, о которых говорят правила. Правило отправляет группу дальше, считает её или проверяет, жив ли кто-то из неё. Выберите группу из списка или добавьте новую.',
  },
  sections: {
    people: { title: 'Люди', none: 'На карте ещё нет групп людей.' },
    buildings: { title: 'Здания', none: 'На карте ещё нет групп зданий.' },
    vehicles: { title: 'Машины', none: 'На карте ещё нет групп машин.' },
    animals: { title: 'Животные', none: 'На карте ещё нет групп животных.' },
  },
  addMenu: {
    people: {
      name: 'Group of people',
      hint: 'Rules send them on, count them or check that they live.',
    },
    buildings: {
      name: 'Group of buildings',
      hint: 'Rules count them, add goods to them or check that they stand.',
    },
    vehicles: {
      name: 'Group of vehicles',
      hint: 'Rules send them on or check that they are there.',
    },
    animals: {
      name: 'Group of animals',
      hint: 'Rules count them or check that they live.',
    },
  },
  name: 'Название группы',
  unnamed: 'Группа без названия',
  emptyAtStart: 'пуста в начале, её заполняют правила',
  empty: 'пуста в начале',
  about: 'Название видит только автор: так эту группу называют предложения правил.',
  leads: {
    people:
      'В группу входят люди, поставленные на карте, которых вы укажете здесь, и те, кого создаст правило с полем «группа». Правило отправляет их дальше, считает их или проверяет, живы ли они.',
    buildings:
      'В группу входят здания, поставленные на карте, которые вы укажете здесь, и те, что построит правило с полем «группа». Правило считает их, добавляет в них товары или проверяет, стоят ли они.',
    vehicles:
      'В группу входят машины, поставленные на карте, которые вы укажете здесь, и те, что создаст правило с полем «группа». Правило отправляет их дальше или проверяет, есть ли они.',
    animals:
      'В группу входят животные, поставленные на карте, которых вы укажете здесь, и те, кого создаст правило с полем «группа». Правило считает их или проверяет, живы ли они.',
  },
  members: {
    people: forms('На карте: {count} человек.', 'На карте: {count} человека.', 'На карте: {count} человек.'),
    buildings: forms('На карте: {count} здание.', 'На карте: {count} здания.', 'На карте: {count} зданий.'),
    vehicles: forms('На карте: {count} машина.', 'На карте: {count} машины.', 'На карте: {count} машин.'),
    animals: forms(
      'На карте: {count} животное.',
      'На карте: {count} животных.',
      'На карте: {count} животных.',
    ),
  },
  nobody: {
    people: 'На карте никто не входит в эту группу.',
    buildings: 'На карте ничто не входит в эту группу.',
    vehicles: 'На карте ничто не входит в эту группу.',
    animals: 'На карте ничто не входит в эту группу.',
  },
  filled: 'Её заполнят правила.',
  pickNote: {
    people:
      'Щёлкайте на карте по тем, кто должен входить в группу; щелчок по кому-то из группы убирает его из неё. Esc завершает.',
    buildings:
      'Щёлкайте на карте по тому, что должно входить в группу; щелчок по чему-то из группы убирает это из неё. Esc завершает.',
    vehicles:
      'Щёлкайте на карте по тому, что должно входить в группу; щелчок по чему-то из группы убирает это из неё. Esc завершает.',
    animals:
      'Щёлкайте на карте по тому, что должно входить в группу; щелчок по чему-то из группы убирает это из неё. Esc завершает.',
  },
  emptyGroup: 'Убрать всех из группы',
  emptied: 'В группе {group} на карте больше никого нет.',
  sharedNumber: 'Номер {number} носит и группа {other}: игра их не различит.',
  usedBy: 'Используется в правилах',
  unused: 'Ни одно правило не использует эту группу.',
  computer: 'Её использует и план компьютера: {seats}.',
  deleting: {
    title: 'Удалить группу {name}?',
    confirm: 'Удалить группу',
    deleted: 'Группа {name} удалена.',
    lines: forms(
      'Её использует {count} строка правил.',
      'Её используют {count} строки правил.',
      'Её используют {count} строк правил.',
    ),
    members: forms(
      'На карте {count} член группы останется без группы.',
      'На карте {count} члена группы останутся без группы.',
      'На карте {count} членов группы останутся без группы.',
    ),
    views: forms(
      '{count} map view in the briefings shows this group: it goes with it.',
      '{count} map views in the briefings show this group: they go with it.',
      '{count} map views in the briefings show this group: they go with it.',
    ),
    computer: 'План компьютера ({seats}) потеряет эту группу.',
  },
} as const satisfies EditorMessages['rules']['groups'];
