'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, powerMonitor, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { setupWizard } = require('./wizard/service');

// ---------- paths ----------
// Same data folder in dev and in the installed app (which would otherwise use the product name).
app.setPath('userData', path.join(app.getPath('appData'), 'pet-companion'));
const BUNDLED_PETS = app.isPackaged
  ? path.join(process.resourcesPath, 'pets')
  : path.join(__dirname, '..', 'pets');
const USER_PETS = path.join(app.getPath('userData'), 'pets');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const SIZES = [0.5, 0.75, 1, 1.5, 2, 3];

// ---------- settings ----------
let settings = { active: null, size: 1, startAtLogin: false };
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/^﻿/, '')) }; } catch { /* first run */ }
}
function saveSettings() {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

// ---------- pet discovery ----------
/** @type {Map<string, {id:string, dir:string, manifest:any}>} */
let pets = new Map();

function loadPets() {
  pets = new Map();
  fs.mkdirSync(USER_PETS, { recursive: true });
  // User pets override bundled pets with the same id.
  for (const root of [BUNDLED_PETS, USER_PETS]) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(root, entry.name);
      const manifestPath = path.join(dir, 'pet.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const anims = manifest.animations || {};
        if (!anims.idle || !anims.walk || !manifest.frameWidth || !manifest.frameHeight) {
          console.warn(`Skipping ${dir}: pet.json needs frameWidth, frameHeight and idle + walk animations`);
          continue;
        }
        pets.set(entry.name, { id: entry.name, dir, manifest });
      } catch (err) {
        console.warn(`Skipping ${dir}: ${err.message}`);
      }
    }
  }
}

/** Manifest with every animation's PNG inlined as a data URL (keeps the canvas untainted for hit-testing). */
function packForRenderer(pet) {
  const animations = {};
  const cache = new Map();
  for (const [name, a] of Object.entries(pet.manifest.animations)) {
    const file = path.join(pet.dir, a.file);
    if (!fs.existsSync(file)) { console.warn(`${pet.id}: missing ${a.file}`); continue; }
    if (!cache.has(file)) cache.set(file, 'data:image/png;base64,' + fs.readFileSync(file).toString('base64'));
    animations[name] = { ...a, src: cache.get(file) };
  }
  return { ...pet.manifest, id: pet.id, animations };
}

// ---------- pet windows ----------
/** @type {Map<string, BrowserWindow>} */
const windows = new Map();

function petScale(pet) {
  return (pet.manifest.scale || 1) * settings.size;
}

function spawnPet(id) {
  const pet = pets.get(id);
  if (!pet || windows.has(id)) return;
  const scale = petScale(pet);
  const width = Math.round(pet.manifest.frameWidth * scale);
  const height = Math.round(pet.manifest.frameHeight * scale);
  const wa = screen.getPrimaryDisplay().workArea;
  const x = Math.round(wa.x + Math.random() * Math.max(0, wa.width - width));
  const y = wa.y + wa.height - height;

  const win = new BrowserWindow({
    x, y, width, height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver'); // stay above the taskbar
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  win.petId = id;
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => windows.delete(id));
  windows.set(id, win);
}

function despawnPet(id) {
  const win = windows.get(id);
  if (win && !win.isDestroyed()) win.destroy();
  windows.delete(id);
}

function respawnAll() {
  for (const id of [...windows.keys()]) despawnPet(id);
  for (const id of settings.active) if (pets.has(id)) spawnPet(id);
}

function winFor(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

// ---------- IPC ----------
ipcMain.handle('pet:init', (event) => {
  const win = winFor(event);
  const pet = pets.get(win.petId);
  return { pet: packForRenderer(pet), scale: petScale(pet) };
});
ipcMain.on('pet:move', (event, x, y) => {
  const win = winFor(event);
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: b.width, height: b.height });
  }
});
ipcMain.handle('pet:bounds', (event) => winFor(event).getBounds());
ipcMain.handle('pet:work-area', (event, x, y) => screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea);
ipcMain.handle('pet:cursor', () => screen.getCursorScreenPoint());
ipcMain.handle('pet:idle-seconds', () => powerMonitor.getSystemIdleTime());
ipcMain.on('pet:ignore-mouse', (event, ignore) => {
  const win = winFor(event);
  if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(ignore, { forward: true });
});

// ---------- "Add a pet" wizard ----------
let openWizard = () => {};

function onPetSaved(id) {
  loadPets();
  despawnPet(id); // reload it if it was already out
  if (!settings.active.includes(id)) settings.active.push(id);
  settings.active = settings.active.filter((x) => pets.has(x));
  saveSettings();
  spawnPet(id);
  refreshTray();
}

// ---------- tray ----------
let tray = null;

function trayIcon() {
  // Use the first frame of the first active (or any) pet's idle animation.
  const pet = pets.get((settings.active || [])[0]) || pets.values().next().value;
  if (pet) {
    const a = pet.manifest.animations.idle;
    const img = nativeImage.createFromPath(path.join(pet.dir, a.file));
    if (!img.isEmpty()) {
      const { frameWidth: w, frameHeight: h } = pet.manifest;
      return img.crop({ x: 0, y: 0, width: w, height: h }).resize({ width: 32, height: 32, quality: 'best' });
    }
  }
  return nativeImage.createEmpty();
}

function buildMenu() {
  const petItems = [...pets.values()]
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name))
    .map((p) => ({
      label: p.manifest.name,
      type: 'checkbox',
      checked: settings.active.includes(p.id),
      click: (item) => {
        if (item.checked) { settings.active.push(p.id); spawnPet(p.id); }
        else { settings.active = settings.active.filter((x) => x !== p.id); despawnPet(p.id); }
        saveSettings();
        refreshTray();
      },
    }));

  return Menu.buildFromTemplate([
    { label: 'Pet Companion', enabled: false },
    { type: 'separator' },
    ...(petItems.length ? petItems : [{ label: 'No pets found — open the pets folder', enabled: false }]),
    { type: 'separator' },
    { label: 'Add a pet…', click: () => openWizard() },
    {
      label: 'Size',
      submenu: SIZES.map((s) => ({
        label: `${s * 100}%`, type: 'radio', checked: settings.size === s,
        click: () => { settings.size = s; saveSettings(); respawnAll(); },
      })),
    },
    { label: 'Open pets folder', click: () => shell.openPath(USER_PETS) },
    { label: 'Reload pets', click: () => { loadPets(); settings.active = settings.active.filter((id) => pets.has(id)); respawnAll(); refreshTray(); } },
    {
      label: 'Start at login', type: 'checkbox', checked: !!settings.startAtLogin,
      click: (item) => { settings.startAtLogin = item.checked; app.setLoginItemSettings({ openAtLogin: item.checked }); saveSettings(); },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

function refreshTray() {
  if (!tray) tray = new Tray(trayIcon());
  else tray.setImage(trayIcon());
  tray.setToolTip('Pet Companion');
  tray.setContextMenu(buildMenu());
}

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (argv.includes('--add-pet')) openWizard();
    else if (tray) tray.popUpContextMenu();
  });
  app.whenReady().then(() => {
    if (process.platform === 'darwin' && app.dock) app.dock.hide();
    loadSettings();
    loadPets();
    openWizard = setupWizard({
      userPetsDir: USER_PETS,
      petExists: (id) => pets.has(id),
      existingIds: () => [...pets.keys()],
      onSaved: onPetSaved,
    });
    if (!Array.isArray(settings.active)) {
      // First run: show one pet, preferring the user's own over the bundled example.
      const own = [...pets.values()].find((p) => p.dir.startsWith(USER_PETS)) ||
        [...pets.values()].find((p) => p.id !== 'pixel-blob') || pets.values().next().value;
      settings.active = own ? [own.id] : [];
      saveSettings();
    }
    settings.active = settings.active.filter((id) => pets.has(id));
    refreshTray();
    for (const id of settings.active) spawnPet(id);
    if (process.argv.includes('--add-pet') || !pets.size) openWizard();
  });
  // Keep running in the tray even when every pet is hidden.
  app.on('window-all-closed', () => {});
}
