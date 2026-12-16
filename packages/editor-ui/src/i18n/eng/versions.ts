export const versions = {
  open: 'Versions',
  openTip: 'Kept copies of the whole map that you can return to',
  chipTip: 'Now: {version}. Versions are kept copies of the whole map that you can return to',
  title: 'Versions',
  close: 'Back to the map',
  current: {
    named: 'Now: {version}',
    none: 'Now: no named version yet',
  },
  changed: '{label} + changes',
  name: {
    label: 'Version name',
    action: 'Save version',
    tip: 'Saves the map and keeps it as a version under this name',
    empty: 'Type a name for the version.',
    notLine: 'A version name is one line of plain text.',
    long: {
      one: 'A version name has at most {count} character.',
      few: 'A version name has at most {count} characters.',
      many: 'A version name has at most {count} characters.',
    },
  },
  description: {
    label: 'Description (optional)',
    placeholder: 'For example, what changed in this version',
    long: {
      one: 'A version description has at most {count} character.',
      few: 'A version description has at most {count} characters.',
      many: 'A version description has at most {count} characters.',
    },
    more: 'Show the whole description',
    less: 'Show less',
  },
  named: 'Named versions',
  auto: {
    heading: 'Automatic versions ({count})',
    about:
      'The editor keeps the map on its own at the start of each editing session and before a restore, an import or a format update. It keeps up to the last {count}.',
  },
  reason: {
    session: 'Session start',
    beforeRestore: 'Before restore',
    beforeImport: 'Before import',
    beforeMigration: 'Before format update',
  },
  now: { same: 'now', changed: 'now, with changes' },
  basedOn: 'based on {label}',
  revision: 'Revision {revision}',
  release: 'release {release}',
  format: 'map format {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Restore',
    openAsMap: 'Open as a separate map',
    restoreTip: 'The map goes back to this version. Its current state is kept.',
    openAsMapTip:
      'Saves this version as a new, separate map in "My maps". This map and its versions stay as they are.',
    download: 'Download',
    remove: 'Delete',
  },
  newerTip:
    'Made by a newer release of the game (map format {format}). Update the game to restore or open it.',
  restore: {
    title: 'Restore "{version}"?',
    body: 'The map takes the content of this version. The editor first keeps its current state as the automatic version "{before}", so nothing is lost.',
    others: 'The other versions stay in the list, and you can return to any of them.',
    unsaved: 'Unsaved changes are saved first.',
    confirm: 'Restore',
    cancel: 'Cancel',
    failed: 'The version was not restored.',
  },
  restored: {
    notice:
      'Restored "{version}". The previous state of the map is kept as the automatic version "{before}".',
    undo: 'Undo restore',
    show: 'Show versions',
  },
  replace: {
    title: 'Version {version} already exists',
    question: 'Replace it with the current state?',
    warning:
      'If you have already sent it to someone, there will be two different maps with the same version name.',
    all: {
      one: 'This replaces {count} version with this name.',
      few: 'This replaces all {count} versions with this name.',
      many: 'This replaces all {count} versions with this name.',
    },
    confirm: 'Replace',
  },
  remove: {
    title: 'Delete "{version}"?',
    trash: 'The version goes to the system trash.',
    permanent: 'The version is deleted for good. This cannot be undone.',
    confirm: 'Delete',
  },
  toast: {
    named: 'Saved the version "{version}".',
    replaced: 'Replaced the version "{version}" with the current state.',
    replacedTrash: 'Replaced the version "{version}". The old one went to the system trash.',
    removed: 'Deleted the version "{version}".',
    trashed: 'Moved the version "{version}" to the trash.',
    removeFailed: 'The version could not be deleted.',
  },
  failure: {
    notSaved: 'The map was not saved, so no version was saved.',
    oldKept: 'Saved the version "{version}", but the old one could not be removed. Both are in the list.',
    notKept: 'The map was saved under this version name, but its copy could not be kept.',
    full: 'There is not enough room.',
    missing: 'This version is no longer there. It may have been deleted in another window.',
    removed: 'The map is no longer in "My maps", or it is in the bin.',
    changed: 'The map was saved in another window in the meantime.',
    newer:
      'It was made by a newer release of the game (map format {format}), which this release cannot read.',
    beforeNotKept: 'The current state of the map could not be kept as a version first.',
    failed: 'Writing the map failed.',
    noDataPack: 'This version of the game does not know its data pack, so it cannot open a version as a map.',
    notOpened: 'The version was not opened as a map.',
  },
  total: 'Versions of this map take {size} in total.',
  empty:
    'A version is a kept copy of the whole map that you can return to. The map you work on keeps saving as usual.',
  noNamed: 'No named versions yet.',
  nameInEditor:
    'You save a new version in the editor: open the map and click the version button beside its name.',
  unavailable: 'The versions could not be read.',
} as const;
