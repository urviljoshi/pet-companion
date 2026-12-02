# Making a pet from photos of your own animal

The workflow:

1. Use an AI image tool to turn photos of your pet into **pixel-art sprite sheets**, one sheet per action.
2. Run the importer. It cleans up the sheets and builds a pet pack.
3. Drop the pack into your pets folder.

Keep your raw sheets in `raw/<pet-id>/`. Both `raw/` and `pets/*` are git-ignored, so your pet's pictures never end up in a commit.

## 1. Generate sprite sheets

Any image model that can follow a reference image works (ChatGPT, Gemini, etc.). Upload 2–4 clear photos of your pet from different angles, then ask for one sheet per action.

Start with a **reference prompt** so every later sheet stays consistent:

> Turn this pet into a cute pixel-art game character, full body, side view facing right, clean dark outline, limited colour palette, transparent background. Keep its real markings and colours.

Then for each action:

> Using the same pixel-art character, make a sprite sheet on a **transparent background**: a grid of **4 columns × 2 rows**, 8 frames of a **\<ACTION\>** animation, the character facing **right**, the same size in every frame, evenly spaced, nothing overlapping, no text, no ground line.

Good `<ACTION>` values, matching the [animation names](PET_FORMAT.md#animation-names):

| Animation | Ask for |
|---|---|
| `idle` | standing still, breathing, blinking once (seamless loop) |
| `walk` | walk cycle (seamless loop) |
| `run` | run cycle (seamless loop) |
| `sleep` | curled up sleeping, small "z" floating up (loop) |
| `lieDown` / `lie` / `getUp` | standing → sitting → lying down, rest, then standing back up (all on one sheet) |
| `alert` | looking around curiously / barking (loop) |
| `play` | playful bow, jump, wagging tail (loop) |
| `drag` | being lifted up, paws dangling (1–2 frames are enough) |

Only `idle` and `walk` are required. Start with those two and add more later.

> **Tip:** AI sheets are rarely perfect. Frames drift, sizes vary a little, and there's often faint coloured noise around the character. That's fine: the importer fixes all of it. What you can't fix afterwards: make sure the character **faces the same way** and **is the same size** in every sheet.

## 2. Import

**Easiest way: tray → Add a pet…** Drop each sheet onto its slot, check the live preview, and click Save pet. No terminal needed.

The rest of this section covers the command-line importer, which is handy for batch work or scripting. Create `raw/<pet-id>/import.json` next to your sheets:

```json
{
  "id": "rex",
  "name": "Rex",
  "frameSize": 128,
  "facing": "right",
  "out": "../../pets",
  "sheets": [
    { "file": "idle.png",  "grid": "4x2", "anim": "idle",  "fps": 4 },
    { "file": "walk.png",  "grid": "4x2", "anim": "walk",  "fps": 9 },
    { "file": "run.png",   "grid": "4x2", "anim": "run",   "fps": 14 },
    { "file": "sleep.png", "grid": "4x2", "anim": "sleep", "fps": 2 },
    {
      "file": "sit-lie.png", "grid": "4x2", "output": "rest",
      "animations": {
        "lieDown": { "frames": [0, 2, 3], "fps": 4, "loop": false },
        "lie":     { "frames": [3, 4],    "fps": 1 },
        "getUp":   { "frames": [5, 6, 7], "fps": 4, "loop": false }
      }
    }
  ]
}
```

Then run:

```bash
npm run import -- --config raw/rex/import.json
npm run validate
```

### Config reference

Top level:

| Field | Default | Meaning |
|---|---|---|
| `id` | *(required)* | Folder name of the generated pack. |
| `name` | `id` | Display name. |
| `frameSize` | `128` | Output frame size (square). 96–160 suits most pets. |
| `scale` | `1` | Default on-screen scale written to `pet.json`. |
| `facing` | `"right"` | Which way the character faces on the sheets. |
| `speed` | — | `{ "walk": 60, "run": 160 }` in px/s. |
| `out` | `./pets` | Where to write the pack, relative to the config file. |
| `alpha` | `128` | Pixels less opaque than this are treated as noise. |
| `minArea` | `60` | Blobs smaller than this (source pixels) are removed. Raise it if specks survive. Lower it if small details, like "z"s, disappear. |
| `margin` | `0.04` | Empty border kept around the largest frame. |

Per sheet:

| Field | Meaning |
|---|---|
| `file` | The sheet image, relative to the config. |
| `grid` | `"<columns>x<rows>"`, e.g. `"4x2"`, `"6x1"`. |
| `cells` | Optional: which grid cells to use, in order, e.g. `[0, 1, 2, 3]`. Cells are counted left→right, top→bottom from 0. |
| `anim` + `fps` (+ `loop`) | Simple case: the whole sheet is one animation. |
| `output` + `animations` | Several animations sharing one strip (`output.png`). Each animation's `frames` lists the frames to play, as positions within that strip. |
| `sizeAdjust` | Optional size correction for this sheet only, for when the AI drew the pet bigger or smaller than on the other sheets. `1.2` = 20% bigger. Compare head sizes in the output to judge. |

### What the importer does

- **Removes noise**: drops faint pixels below `alpha` and makes the rest fully opaque, which keeps edges crisp.
- **Finds the frames**: finds separate blobs of pixels and throws away specks smaller than `minArea`. Each blob is assigned to the grid cell its centre falls in, so a frame that spills over a cell border still works.
- **Aligns the frames**: centres each one on the body's centre of mass and puts the lowest pixel (the feet) on the bottom edge, so the animation doesn't wobble.
- **Keeps sizes consistent**: picks **one scale for the whole pet**, so it's the same size in every animation.

### Adding one sheet later

```bash
npm run import -- raw/rex/bark.png --pet rex --anim alert --grid 4x2 --fps 5
```

This reuses the pet's existing frame size and scale. If the new sheet is drawn larger it may be clipped. In that case, add it to `import.json` and re-run the whole config.

## 3. Install the pack

- **Running from source:** packs in `./pets` are picked up automatically.
- **Installed app:** copy the pack folder into your pets folder (tray → **Open pets folder**).

Then choose tray → **Reload pets**, and tick your pet in the tray menu.
