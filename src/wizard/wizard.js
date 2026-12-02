'use strict';

(() => {
  const api = window.wizardApi;
  const $ = (id) => document.getElementById(id);
  const definitions = [
    ['idle', 'Idle', 'Standing around, breathing, blinking', 4, true],
    ['walk', 'Walk', 'A steady stroll across your desktop', 9, true],
    ['run', 'Run', 'A burst of energy for little zoomies', 14, false],
    ['sleep', 'Sleep', 'Curled up and snoozing', 2, false],
    ['alert', 'Alert', 'Looking around / barking', 5, false],
    ['play', 'Play', 'When you click your pet', 7, false],
    ['rest', 'Rest', 'Lie down, rest, get up — all on one sheet', 4, false],
    ['drag', 'Drag', 'Pose while you carry it with the mouse', 1, false],
  ];
  const slots = [];
  let revision = 0;
  let buildTimer;
  let animationRequest = 0;
  let saving = false;
  let finished = false;

  function message(element, text) {
    element.textContent = text || '';
    element.hidden = !text;
  }

  function errorText(error) {
    return error && error.message ? error.message : String(error || 'Something went wrong. Please try again.');
  }

  function showCardError(slot) {
    message(slot.error, [slot.loadError, slot.validationError].filter(Boolean).join(' '));
  }

  function allCells(slot) {
    return Array.from({ length: slot.cols * slot.rows }, (_, i) => i);
  }

  function resetCells(slot) {
    slot.cells = slot.id === 'drag' ? [0] : allCells(slot);
    renderGrid(slot);
  }

  function renderGrid(slot) {
    slot.grid.replaceChildren();
    slot.grid.style.gridTemplateColumns = `repeat(${slot.cols}, minmax(0, 1fr))`;
    slot.grid.style.gridTemplateRows = `repeat(${slot.rows}, minmax(0, 1fr))`;
    for (const index of allCells(slot)) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.index = index;
      const number = document.createElement('span');
      number.className = 'cell-number';
      number.textContent = index;
      cell.append(number);
      if (slot.id === 'rest') {
        const position = document.createElement('span');
        position.className = 'pick-position';
        cell.append(position);
      }
      slot.grid.append(cell);
    }
    updateCells(slot);
  }

  function updateCells(slot) {
    for (const cell of slot.grid.children) {
      const index = Number(cell.dataset.index);
      const position = slot.cells.indexOf(index);
      cell.setAttribute('aria-pressed', String(position !== -1));
      cell.setAttribute('aria-label', `Cell ${index}${position !== -1 ? `, picked frame ${position}` : ', not used'}`);
      const badge = cell.querySelector('.pick-position');
      if (badge) {
        badge.hidden = position === -1;
        badge.textContent = `#${position}`;
      }
    }
    slot.frames.textContent = `Frames: ${slot.cells.length ? slot.cells.join(' ') : 'none — choose at least one cell'}`;
  }

  async function loadSheet(slot, file) {
    if (saving || finished) return;
    const request = ++slot.loadRequest;
    slot.loading = true;
    slot.loadError = '';
    slot.drop.textContent = 'Opening PNG…';
    changed();
    try {
      const result = file ? await api.imageFromFile(file) : await api.pickImage();
      if (request !== slot.loadRequest || finished) return;
      if (!result) return;
      if (result.ok === false) throw new Error(result.error);
      if (!result.path || !result.dataUrl || !(result.width > 0) || !(result.height > 0)) {
        throw new Error('This image could not be read. Please choose a PNG sprite sheet.');
      }
      slot.image = result;
      slot.img.src = result.dataUrl;
      slot.img.alt = `${slot.title} sprite sheet`;
      slot.meta.textContent = `${result.name} · ${result.width} × ${result.height} px`;
      slot.loaded.hidden = false;
      slot.drop.hidden = true;
      resetCells(slot);
    } catch (error) {
      if (request === slot.loadRequest) slot.loadError = errorText(error);
    } finally {
      if (request === slot.loadRequest) {
        slot.loading = false;
        slot.drop.textContent = 'Drop a PNG here or click to choose';
        changed();
      }
    }
  }

  function createSlot([id, title, description, fps, required]) {
    const card = document.createElement('article');
    card.className = 'slot';
    card.setAttribute('aria-labelledby', `${id}-title`);
    // Only fixed application strings are used in this template. File names and errors use textContent.
    card.innerHTML = `
      <div class="slot-heading"><h3 id="${id}-title">${title}</h3><span class="badge ${required ? 'required' : ''}">${required ? 'Required' : 'Optional'}</span></div>
      <p class="slot-description">${description}</p>
      <button type="button" class="drop-zone" aria-label="Choose ${title} PNG sheet">Drop a PNG here or click to choose</button>
      ${id === 'drag' ? '<p class="hint sheet-hint">Any sheet works — e.g. a jumping frame.</p>' : ''}
      <div class="loaded" hidden>
        <p class="sheet-meta"></p>
        <div class="sheet checkerboard"><img draggable="false" alt=""><div class="cell-grid" role="group" aria-label="Choose ${title} cells"></div></div>
        <p class="frames"></p>
        <p class="hint sheet-hint">${id === 'drag' ? 'Choose one cell for both the drag and fall poses.' : 'Click cells to include or skip them. Selected cells play left to right, top to bottom.'}</p>
        <div class="grid-settings"><div class="field"><label for="${id}-cols">Columns</label><input id="${id}-cols" type="number" min="1" max="32" step="1" value="4"></div><div class="field"><label for="${id}-rows">Rows</label><input id="${id}-rows" type="number" min="1" max="32" step="1" value="2"></div></div>
        <div class="field slider-field"><div class="slider-label"><label for="${id}-fps">${id === 'rest' ? 'Transition speed (FPS)' : 'Speed (FPS)'}</label><output for="${id}-fps" id="${id}-fps-value">${fps}</output></div><input id="${id}-fps" type="range" min="1" max="20" step="1" value="${fps}" ${id === 'drag' ? 'disabled' : ''}>${id === 'rest' ? '<small>Lie down and get up use this speed. Resting stays at 1 FPS.</small>' : id === 'drag' ? '<small>A single pose, held at 1 FPS.</small>' : ''}</div>
        <div class="field slider-field"><div class="slider-label"><label for="${id}-size">Size fix</label><output for="${id}-size" id="${id}-size-value">1.00×</output></div><input id="${id}-size" type="range" min="0.5" max="1.5" step="0.05" value="1" aria-describedby="${id}-size-hint"><small id="${id}-size-hint">if the AI drew this one bigger/smaller than the others</small></div>
        ${id === 'rest' ? `<div class="rest-fields"><div class="field"><label for="rest-lieDown">Lie down</label><input id="rest-lieDown" type="text" value="0,2,3" aria-describedby="rest-frame-hint"></div><div class="field"><label for="rest-lie">Lie / rest</label><input id="rest-lie" type="text" value="3,4" aria-describedby="rest-frame-hint"></div><div class="field"><label for="rest-getUp">Get up</label><input id="rest-getUp" type="text" value="5,6,7" aria-describedby="rest-frame-hint"></div></div><p id="rest-frame-hint" class="hint sheet-hint">Numbers are the frame numbers shown on the sheet. Use the small # badges: these are positions within the picked cells list. With all cells picked, frame numbers = cell numbers. Separate numbers with commas.</p>` : ''}
        <div class="slot-actions"><button type="button" class="small-button replace">Replace</button><button type="button" class="small-button remove">Remove</button></div>
      </div><p class="error-text" role="alert" hidden></p>`;
    $('slots').append(card);
    const slot = {
      id, title, fps, card, image: null, cols: 4, rows: 2, cells: [], sizeAdjust: 1,
      loading: false, loadRequest: 0, loadError: '', validationError: '',
      drop: card.querySelector('.drop-zone'), loaded: card.querySelector('.loaded'),
      img: card.querySelector('img'), grid: card.querySelector('.cell-grid'),
      meta: card.querySelector('.sheet-meta'), frames: card.querySelector('.frames'),
      error: card.querySelector('.error-text'),
    };
    slots.push(slot);
    slot.drop.addEventListener('click', () => loadSheet(slot));
    card.querySelector('.replace').addEventListener('click', () => loadSheet(slot));
    card.querySelector('.remove').addEventListener('click', () => {
      ++slot.loadRequest;
      slot.loading = false;
      slot.image = null;
      slot.loadError = '';
      slot.img.removeAttribute('src');
      slot.loaded.hidden = true;
      slot.drop.hidden = false;
      slot.drop.textContent = 'Drop a PNG here or click to choose';
      changed();
    });
    card.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (!saving && !finished) card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', (event) => {
      if (!card.contains(event.relatedTarget)) card.classList.remove('drag-over');
    });
    card.addEventListener('drop', (event) => {
      event.preventDefault();
      card.classList.remove('drag-over');
      const file = event.dataTransfer.files[0];
      if (file) loadSheet(slot, file);
    });
    slot.grid.addEventListener('click', (event) => {
      const cell = event.target.closest('.cell');
      if (!cell || saving || finished) return;
      const index = Number(cell.dataset.index);
      if (id === 'drag') slot.cells = [index];
      else if (slot.cells.includes(index)) slot.cells = slot.cells.filter((value) => value !== index);
      else slot.cells = [...slot.cells, index].sort((a, b) => a - b);
      updateCells(slot);
      changed();
    });
    for (const dimension of ['cols', 'rows']) {
      $(`${id}-${dimension}`).addEventListener('input', () => {
        const input = $(`${id}-${dimension}`);
        if (input.validity.valid && input.value !== '') {
          slot[dimension] = Number(input.value);
          resetCells(slot);
        }
        changed();
      });
    }
    $(`${id}-fps`).addEventListener('input', (event) => {
      slot.fps = Number(event.target.value);
      $(`${id}-fps-value`).textContent = slot.fps;
      changed();
    });
    $(`${id}-size`).addEventListener('input', (event) => {
      slot.sizeAdjust = Number(event.target.value);
      $(`${id}-size-value`).textContent = `${slot.sizeAdjust.toFixed(2)}×`;
      changed();
    });
    if (id === 'rest') {
      for (const name of ['lieDown', 'lie', 'getUp']) $(`rest-${name}`).addEventListener('input', changed);
    }
  }

  function buildJob() {
    let valid = true;
    const sheets = [];
    for (const slot of slots) {
      slot.validationError = '';
      if (slot.image) {
        const errors = [];
        for (const dimension of ['cols', 'rows']) {
          const input = $(`${slot.id}-${dimension}`);
          const invalid = !input.validity.valid || !input.value;
          input.setAttribute('aria-invalid', String(invalid));
          if (invalid) errors.push(`${dimension === 'cols' ? 'Columns' : 'Rows'} must be a whole number from 1 to 32.`);
        }
        if (!slot.cells.length) errors.push('Choose at least one cell.');
        let animations;
        if (slot.id === 'rest') {
          animations = {};
          for (const name of ['lieDown', 'lie', 'getUp']) {
            const input = $(`rest-${name}`);
            const value = input.value.trim();
            const frames = value.split(',').map((part) => Number(part.trim()));
            const invalid = !/^\d+(\s*,\s*\d+)*$/.test(value) || frames.some((frame) => !Number.isSafeInteger(frame) || frame >= slot.cells.length);
            input.setAttribute('aria-invalid', String(invalid));
            if (invalid) errors.push(`${name === 'lieDown' ? 'Lie down' : name === 'getUp' ? 'Get up' : 'Lie / rest'}: enter comma-separated frame positions from 0 to ${Math.max(0, slot.cells.length - 1)}.`);
            animations[name] = { frames, fps: name === 'lie' ? 1 : slot.fps };
            if (name !== 'lie') animations[name].loop = false;
          }
        } else if (slot.id === 'drag') {
          animations = { drag: { fps: 1 }, fall: { fps: 1 } };
        } else {
          animations = { [slot.id]: { fps: slot.fps } };
        }
        slot.validationError = errors.join(' ');
        if (errors.length) valid = false;
        const sheet = { path: slot.image.path, grid: `${slot.cols}x${slot.rows}`, sizeAdjust: slot.sizeAdjust, output: slot.id, animations };
        if (slot.cells.length !== slot.cols * slot.rows || slot.cells.some((cell, i) => cell !== i)) sheet.cells = [...slot.cells];
        sheets.push(sheet);
      }
      showCardError(slot);
    }
    const name = $('pet-name').value.trim();
    if (!valid || !name || !hasRequiredSheets() || slots.some((slot) => slot.loading)) return null;
    return { name, size: Number($('frame-size').value), facing: document.querySelector('input[name="facing"]:checked').value, sheets };
  }

  function hasRequiredSheets() {
    return ['idle', 'walk'].every((id) => slots.some((slot) => slot.id === id && slot.image));
  }

  function clearPreview() {
    cancelAnimationFrame(animationRequest);
    $('preview-content').hidden = true;
    $('animation-tiles').replaceChildren();
    $('empty-preview').hidden = false;
    message($('warnings'), '');
  }

  function changed() {
    if (finished) return;
    const current = ++revision;
    clearTimeout(buildTimer);
    message($('preview-error'), '');
    message($('save-error'), '');
    $('updating').hidden = true;
    const job = buildJob();
    $('save').disabled = !job || saving;
    $('sheet-count').textContent = `${slots.filter((slot) => slot.image).length} of 8 added`;
    $('save-hint').textContent = job ? 'Ready for a new desktop companion.' : !hasRequiredSheets() || !$('pet-name').value.trim() ? 'Add a name, Idle and Walk to get started.' : slots.some((slot) => slot.loading) ? 'Opening your sheet…' : 'Check the highlighted sheet settings.';
    if (!hasRequiredSheets()) clearPreview();
    if (!job || saving) return;
    $('updating').hidden = false;
    buildTimer = setTimeout(() => rebuild(job, current), 500);
  }

  async function rebuild(job, current) {
    try {
      const result = await api.build(job);
      if (current !== revision || finished) return;
      if (!result.ok) throw new Error(result.error);
      await showPreview(result, current);
    } catch (error) {
      if (current === revision && !finished) message($('preview-error'), errorText(error));
    } finally {
      if (current === revision) $('updating').hidden = true;
    }
  }

  function loadStrip(source) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('A preview image could not be loaded. Try replacing the sheet.'));
      image.src = source;
    });
  }

  function frameAt(animation, elapsed) {
    const frames = Array.isArray(animation.frames) ? animation.frames : Array.from({ length: animation.frames }, (_, i) => i);
    if (!frames.length) return 0;
    const fps = animation.fps || 8;
    const duration = frames.length / fps;
    const time = elapsed % (duration + (animation.loop === false ? 1 : 0));
    return frames[Math.min(frames.length - 1, Math.floor(time * fps))];
  }

  async function showPreview(result, current) {
    const { manifest, strips } = result;
    const images = new Map(await Promise.all(Object.entries(strips).map(async ([file, source]) => [file, await loadStrip(source)])));
    if (current !== revision || finished) return;
    for (const animation of Object.values(manifest.animations)) {
      if (!images.has(animation.file)) throw new Error(`Missing preview strip: ${animation.file}`);
    }
    cancelAnimationFrame(animationRequest);
    const tiles = [];
    $('animation-tiles').replaceChildren();
    for (const [name, animation] of Object.entries(manifest.animations)) {
      const figure = document.createElement('figure');
      figure.className = 'animation-tile';
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 120;
      canvas.className = 'checkerboard';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${name} animation preview`);
      const label = document.createElement('figcaption');
      label.textContent = name;
      figure.append(canvas, label);
      $('animation-tiles').append(figure);
      tiles.push({ canvas, animation });
    }
    $('warnings').replaceChildren();
    for (const warning of result.warnings || []) {
      const item = document.createElement('li');
      item.textContent = warning;
      $('warnings').append(item);
    }
    $('warnings').hidden = !$('warnings').children.length;
    $('empty-preview').hidden = true;
    $('preview-content').hidden = false;
    const baselineColor = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    const started = performance.now();
    const { frameWidth, frameHeight } = manifest;

    function draw(canvas, animation, elapsed, walking) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      const baseline = canvas.height - 12;
      ctx.strokeStyle = baselineColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, baseline + .5);
      ctx.lineTo(canvas.width, baseline + .5);
      ctx.stroke();
      const scale = Math.min(1, (canvas.height - 24) / frameHeight, (canvas.width - 16) / frameWidth);
      const width = Math.round(frameWidth * scale);
      const height = Math.round(frameHeight * scale);
      let x = (canvas.width - width) / 2;
      let mirror = false;
      if (walking) {
        const travel = Math.max(1, canvas.width - width - 16);
        const distance = (elapsed * (manifest.speed?.walk || 60)) % (travel * 2);
        const movingLeft = distance >= travel;
        x = 8 + (movingLeft ? travel * 2 - distance : distance);
        mirror = movingLeft !== (manifest.facing === 'left');
      }
      ctx.save();
      ctx.translate(Math.round(x) + (mirror ? width : 0), baseline - height);
      if (mirror) ctx.scale(-1, 1);
      ctx.drawImage(images.get(animation.file), frameAt(animation, elapsed) * frameWidth, 0, frameWidth, frameHeight, 0, 0, width, height);
      ctx.restore();
    }

    function tick(now) {
      if (finished) return;
      const elapsed = (now - started) / 1000;
      for (const tile of tiles) draw(tile.canvas, tile.animation, elapsed, false);
      draw($('stage'), manifest.animations.walk, elapsed, true);
      animationRequest = requestAnimationFrame(tick);
    }
    animationRequest = requestAnimationFrame(tick);
  }

  async function savePet() {
    if (saving || finished) return;
    const job = buildJob();
    if (!job) return;
    saving = true;
    ++revision;
    clearTimeout(buildTimer);
    $('updating').hidden = true;
    $('editor').disabled = true;
    $('save').disabled = true;
    $('cancel').disabled = true;
    $('save').textContent = 'Saving…';
    message($('save-error'), '');
    let saveError = '';
    try {
      let result = await api.save(job);
      if (!result.ok && result.exists) {
        if (!window.confirm(result.error)) return;
        result = await api.save({ ...job, overwrite: true });
      }
      if (!result.ok) throw new Error(result.error);
      finished = true;
      cancelAnimationFrame(animationRequest);
      const success = document.createElement('p');
      success.className = 'success';
      success.setAttribute('role', 'status');
      success.textContent = `✔ ${job.name} was added and is on your desktop now!`;
      $('footer').replaceChildren(success);
      setTimeout(() => api.close(), 2000);
    } catch (error) {
      saveError = errorText(error);
    } finally {
      if (!finished) {
        saving = false;
        $('editor').disabled = false;
        $('cancel').disabled = false;
        $('save').textContent = 'Save pet';
        changed();
        message($('save-error'), saveError);
      }
    }
  }

  definitions.forEach(createSlot);
  $('pet-name').addEventListener('input', changed);
  $('frame-size').addEventListener('change', changed);
  document.querySelectorAll('input[name="facing"]').forEach((input) => input.addEventListener('change', changed));
  document.querySelectorAll('.copy-button').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($(button.dataset.copy).textContent);
        $('copy-status').textContent = 'Prompt copied. Paste it into your AI image tool.';
      } catch {
        $('copy-status').textContent = 'Could not copy automatically. Select the prompt text and copy it manually.';
      }
    });
  });
  $('save').addEventListener('click', savePet);
  $('cancel').addEventListener('click', () => api.close());
  // Prevent a dropped file outside a card from navigating the Electron window.
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => event.preventDefault());
  window.addEventListener('beforeunload', () => {
    finished = true;
    ++revision;
    clearTimeout(buildTimer);
    cancelAnimationFrame(animationRequest);
  });
  changed();
})();
