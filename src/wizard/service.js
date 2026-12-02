'use strict';
const { BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { buildPet, writePet, ImportError } = require('../lib/importer');

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

function slugify(name) {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40);
}

function imageInfo(file) {
  const stat = fs.statSync(file);
  if (stat.size > MAX_IMAGE_BYTES) throw new ImportError(`${path.basename(file)} is too large (max 30 MB)`);
  const buf = fs.readFileSync(file);
  let png;
  try { png = PNG.sync.read(buf); } catch { throw new ImportError(`${path.basename(file)} is not a PNG image`); }
  return {
    path: file,
    name: path.basename(file),
    width: png.width,
    height: png.height,
    dataUrl: 'data:image/png;base64,' + buf.toString('base64'),
  };
}

function toImporterJob(job) {
  const name = String(job.name || '').trim();
  if (!name) throw new ImportError('Give your pet a name');
  const id = slugify(name);
  if (!id) throw new ImportError('The name needs at least one letter or number');
  const sheets = (job.sheets || []).map((s) => ({
    file: s.path,
    label: path.basename(s.path || ''),
    grid: s.grid,
    cells: s.cells,
    sizeAdjust: Number(s.sizeAdjust) || 1,
    output: slugify(s.output) || undefined,
    animations: s.animations,
  }));
  const names = sheets.flatMap((s) => Object.keys(s.animations || {}));
  if (!names.includes('idle') || !names.includes('walk')) throw new ImportError('Your pet needs at least an idle and a walk animation');
  return {
    id, name,
    size: Math.max(32, Math.min(512, Number(job.size) || 128)),
    facing: job.facing === 'left' ? 'left' : 'right',
    sheets,
  };
}

const errorResult = (err) => {
  if (!(err instanceof ImportError)) console.error(err);
  return { ok: false, error: err instanceof ImportError ? err.message : `Something went wrong: ${err.message}` };
};

/**
 * Registers the wizard IPC handlers.
 * @param {{ userPetsDir: string, petExists: (id:string)=>boolean, existingIds: ()=>string[], onSaved: (id:string)=>void }} host
 */
function setupWizard(host) {
  let win = null;

  ipcMain.handle('wizard:pick-image', async (event) => {
    const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Choose a sprite sheet',
      filters: [{ name: 'PNG images', extensions: ['png'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    try { return imageInfo(res.filePaths[0]); } catch (err) { return errorResult(err); }
  });

  ipcMain.handle('wizard:load-image', (_e, file) => {
    try { return imageInfo(file); } catch (err) { return errorResult(err); }
  });

  ipcMain.handle('wizard:build', (_e, job) => {
    try {
      const ij = toImporterJob(job);
      const built = buildPet(ij);
      const strips = {};
      for (const [f, buf] of Object.entries(built.strips)) strips[f] = 'data:image/png;base64,' + buf.toString('base64');
      return { ok: true, id: ij.id, manifest: built.manifest, strips, warnings: built.warnings };
    } catch (err) { return errorResult(err); }
  });

  ipcMain.handle('wizard:save', (_e, job) => {
    try {
      const ij = toImporterJob(job);
      if (host.petExists(ij.id) && !job.overwrite) {
        return { ok: false, exists: true, error: `A pet called "${ij.id}" already exists. Replace it?` };
      }
      const built = buildPet(ij);
      const dir = path.join(host.userPetsDir, ij.id);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      writePet(dir, built);
      host.onSaved(ij.id);
      return { ok: true, id: ij.id, dir };
    } catch (err) { return errorResult(err); }
  });

  ipcMain.handle('wizard:existing-ids', () => host.existingIds());
  ipcMain.on('wizard:close', () => win && !win.isDestroyed() && win.close());

  return function openWizard() {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
    win = new BrowserWindow({
      width: 1080,
      height: 800,
      minWidth: 760,
      minHeight: 560,
      title: 'Add a pet',
      autoHideMenuBar: true,
      backgroundColor: '#1e1f24',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.loadFile(path.join(__dirname, 'index.html'));
    win.on('closed', () => { win = null; });
  };
}

module.exports = { setupWizard, slugify };
