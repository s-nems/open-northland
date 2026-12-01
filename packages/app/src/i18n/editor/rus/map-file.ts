import type { EditorMessages } from '../eng/index.js';

export const mapFile = {
  name: '{name}.zip',
  draftName: '{name} (черновик).zip',
  unnamed: 'Карта',
  saving: 'Сохраняю файл…',
  saved: 'Файл «{file}» сохранён.',
  savedAsOpen:
    'Файл «{file}» сохранён с картой в том виде, в каком она открыта сейчас. В «Моих картах» осталось последнее сохранение.',
  savedCopy: 'Файл «{file}» сохранён. Этой копии ещё нет в «Моих картах».',
  saveFailed: 'Не удалось сохранить файл с картой.',
  editorDropped: {
    newer:
      'The editor notes of this map come from a newer release, so they are left out: its "Intended" marks and how the match ends are read from the map anew. Saving the map replaces them with the ones the editor has now.',
    unreadable:
      'The editor notes of this map could not be read, so they are left out: its "Intended" marks and how the match ends are read from the map anew. Saving the map replaces them with the ones the editor has now.',
  },
  missing: {
    mapPicture: 'Файл не сохранён: нет изображения карты.',
    picture: 'Файл не сохранён: нет изображения со страницы брифинга «{page}».',
    recording: 'Файл не сохранён: нет записи ({language}) со страницы брифинга «{page}».',
    unusedPicture: 'Файл не сохранён: нет изображения, которое указано в карте.',
    unusedRecording: 'Файл не сохранён: нет записи, которая указана в карте.',
    fix: 'Добавьте файл заново или удалите его на этапе «{stage}», на вкладке «{tab}».',
  },
  loadTip:
    'Карта, сохранённая через «Сохранить в файл», или карта старой игры: ZIP, RAR, C2M, setup-EXE или один файл map.dat.',
  folderTip: 'Папка карты старой игры, в которой лежит файл map.dat.',
  loading: 'Загружаю «{file}»…',
  progress: '«{file}»: {step}',
  cancel: 'Отмена',
  cancelled: 'Загрузка «{file}» прервана. В «Моих картах» ничего не изменилось.',
  loaded: 'Карта «{name}» загружена.',
  loadedRenamed: 'Карта загружена как «{name}»: в списке уже есть карта с таким названием.',
  draft: 'Это черновик. {reason}',
  refused: 'Файл «{file}» не загружен. {reason}',
  refusedFolder: 'Папка «{file}» не загружена. {reason}',
  refusal: {
    tooLarge: 'Файл больше самой большой карты ({size} МиБ).',
    noMap: 'В этом файле нет карты, сохранённой в редакторе.',
    damaged: 'Файл повреждён или неполон.',
    locked: 'Файл зашифрован или упакован так, что игра не может его прочитать.',
    overfull: 'В файле больше, чем помещается в одну карту.',
    badName: 'В файле есть запись с недопустимым именем или ярлык вместо файла.',
    sameName: 'В файле две записи с одинаковым именем.',
    severalMaps: 'В файле две карты или больше. Загрузите каждую из отдельного файла.',
    assets: 'В нём не хватает изображения или записи карты, или одно из них повреждено.',
    language: 'Its texts are written for a language this version of the editor does not know: {language}.',
    full: 'Не хватает места для этой карты ({needs} МиБ).',
    failed: 'Не удалось загрузить карту.',
    noDataPack: 'Эта версия игры не знает своего пакета данных, поэтому не загрузит карту из файла.',
    noOriginalMap:
      'В нём нет карты. Карта старой игры хранится в папке с файлом map.dat: выберите архив, в котором есть такая папка.',
    noMapDat: 'В ней нет файла map.dat, то есть местности карты. Выберите папку, в которой лежит map.dat.',
    emptyFolder: 'В этой папке нет файлов. Выберите папку, в которой лежит map.dat.',
    brokenMapDat: 'Не получается прочитать местность карты: файл map.dat повреждён или взят из другой игры.',
  },
  choose: {
    title: 'Какие карты загрузить?',
    subtitle: {
      one: 'В «{name}» {count} карта',
      few: 'В «{name}» {count} карты',
      many: 'В «{name}» {count} карт',
    },
    note: 'Каждая отмеченная карта попадёт в «Мои карты» отдельной копией. Файл на диске остаётся без изменений.',
    unconverted: 'Эту карту нельзя загрузить. {reason}',
    load: 'Загрузить отмеченные',
    cancel: 'Отмена',
  },
  several: {
    title: {
      one: 'Загружено {done} из {count} карты',
      few: 'Загружено {done} из {count} карт',
      many: 'Загружено {done} из {count} карт',
    },
    note: 'Каждая загруженная карта является копией в новом формате и уже сохранена в «Моих картах». Файл на диске остаётся без изменений.',
    notes: 'Не перенесено: {lost}, изменено: {changed}. Подробности вы увидите, когда откроете эту карту.',
    whole: 'Перенесено всё.',
    draft: 'Черновик: {reason}',
    ok: 'OK',
  },
  converted: {
    title: 'Карта загружена',
    intro:
      'Это копия в новом формате, она уже сохранена в «Моих картах». Файл на диске остаётся без изменений, а редактор не сохраняет карты в старом формате.',
    terrainOnly:
      'Загружена только местность. Чтобы загрузить всю карту, выберите её папку, а не один файл map.dat.',
    draft: 'Копия является черновиком. Игра не загрузит её, пока вы не исправите это: {reason}',
    lost: 'Не перенесено',
    resolved: 'Rule lines left out or replaced',
    resolvedLine: {
      dropped: 'Rule {rule}, action {line}: left out, because the game cannot act on it.',
      always: 'Rule {rule}, condition {line}: saved as "at once", because the game always meets it.',
      never: 'Rule {rule}, condition {line}: saved as "never", because the game never meets it.',
    },
    changed: 'Изменено при конвертации',
    recordings: 'Записи диктора сохранены в формате Ogg Opus: {count}, всего {size} МиБ.',
    roads: 'Нарисованные дороги теперь стали дорогами, по которым ходят поселенцы.',
    neverHolds:
      'Правила, условие которых в игре никогда не выполняется, сохранены как правила, которые никогда не срабатывают: {count}.',
    roundedTimes: 'Computer plan times between two whole seconds, rounded to the nearest second: {count}.',
    ok: 'OK',
    whole: 'Карта «{name}» загружена как копия в новом формате. Перенесено всё.',
  },
} as const satisfies EditorMessages['mapFile'];
