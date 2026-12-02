'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * API for the "Add a pet" wizard window. See src/wizard/README.md for shapes.
 */
contextBridge.exposeInMainWorld('wizardApi', {
  /** Open a file dialog; resolves to an ImageInfo or null if cancelled. */
  pickImage: () => ipcRenderer.invoke('wizard:pick-image'),
  /** ImageInfo for a File dropped onto the page (drag & drop). */
  imageFromFile: (file) => ipcRenderer.invoke('wizard:load-image', webUtils.getPathForFile(file)),
  /** Run the importer without saving; resolves to a BuildResult. */
  build: (job) => ipcRenderer.invoke('wizard:build', job),
  /** Build and save to the user's pets folder; resolves to a SaveResult. */
  save: (job) => ipcRenderer.invoke('wizard:save', job),
  /** Ids of pets that already exist (to warn before overwriting). */
  existingIds: () => ipcRenderer.invoke('wizard:existing-ids'),
  close: () => ipcRenderer.send('wizard:close'),
});
