export const save = {
  label: 'Save state of the map',
  state: {
    copy: 'Copy, not saved',
    copyChanged: 'Copy, unsaved changes',
    unsaved: 'Unsaved changes',
    saving: 'Saving…',
    savingCopy: 'Saving the copy…',
    saved: 'Saved',
    failed: 'Not saved',
  },
  tipSavedAt: '{state}. Last save: {time}',
  copyChanges: {
    one: 'Copy: {count} unsaved change',
    few: 'Copy: {count} unsaved changes',
    many: 'Copy: {count} unsaved changes',
  },
  tipCopy: 'Nothing of this copy is kept until its first save (Ctrl+S).',
  about: {
    copy: 'This is a copy of a game map. Saving adds it to "My maps" as a new map, and the game map stays as it is.',
    mission: 'The copy is a separate map outside the campaign.',
    missionWithSubMaps: "The copy is a separate map outside the campaign, with this map's sub-maps.",
    unsaved: 'The map has changes that are not in "My maps" yet.',
    saving: 'Saving the map…',
    saved: 'The map is saved in "My maps". In the game you will find it in the map list.',
  },
  lastSave: 'Last save: {time}.',
  cause: {
    browser: 'Not enough room in the browser for this map ({needs} MiB).',
    disk: 'Not enough room on the disk for this map ({needs} MiB).',
    changed:
      'This map was saved in another window in the meantime: "My maps" now holds that version. To overwrite nothing, the editor will not save your changes onto it.',
    removed: 'The saved map was removed from "My maps" in the meantime, for example in another window.',
    binned:
      'This map was moved to the bin in the meantime, for example in another window. "Restore and save" takes it out of the bin with your changes.',
    failed: 'The map could not be saved.',
  },
  details: 'Details',
  storedIntact: 'The last save from {time} is intact.',
  notStoredYet: 'This map is not in "My maps" yet.',
  changesKept:
    'Your changes are in the open editor: you keep working and undo works. They are lost only if you close the editor without saving.',
  unsavedSteps: {
    one: 'Unsaved changes: {count}.',
    few: 'Unsaved changes: {count}.',
    many: 'Unsaved changes: {count}.',
  },
  action: {
    save: 'Save',
    saveCopy: 'Save the copy',
    retry: 'Try again',
    saveAsNew: 'Save as a new map',
    openStored: 'Load the saved version',
    openLibrary: 'Open My maps',
    restoreAndSave: 'Restore and save',
  },
  saveKey: 'Ctrl+S',
  toast: {
    saved: 'Map saved.',
    savedCopy: 'Map saved in "My maps" as "{name}". From now on it saves itself.',
    failed: 'The map could not be saved. The reason is under "Not saved" on the top bar.',
  },
  leave: {
    title: 'The map is not saved',
    copy: 'This is a copy of a game map that is not in "My maps" yet.',
    lose: 'If you leave without saving, the unsaved changes are lost.',
    stay: 'Stay in the editor',
    discard: 'Leave without saving',
    saveAndLeave: 'Save and leave',
    saveAsNewAndLeave: 'Save as a new map and leave',
  },
  openStored: {
    title: 'Load the saved version?',
    body: 'The editor will open the map as it is saved in "My maps". The changes in this window are lost.',
    cancel: 'Cancel',
  },
  noDataPack:
    'This build of the game does not know its data pack, so the editor cannot open a game map as a copy.',
} as const;
