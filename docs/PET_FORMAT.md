# Pet pack format

A **pet pack** is a folder containing a `pet.json` manifest and one PNG per animation.

```
pets/
  my-dog/
    pet.json
    idle.png
    walk.png
    sleep.png
    ...
```

Pet Companion loads packs from two places:

1. `pets/` next to the app (the bundled example lives here)
2. Your user pets folder (tray menu → **Open pets folder**):
   - Windows: `%APPDATA%\pet-companion\pets`
   - macOS: `~/Library/Application Support/pet-companion/pets`
   - Linux: `~/.config/pet-companion/pets`

The folder name is the pet's id.

## Animation strips

Each animation PNG is a **horizontal strip** of equally sized frames, left to right:

```
+--------+--------+--------+--------+
| frame0 | frame1 | frame2 | frame3 |   width  = frameWidth * frames
+--------+--------+--------+--------+   height = frameHeight
```

Rules:

- The background must be transparent (RGBA PNG).
- Every frame is exactly `frameWidth × frameHeight`.
- The pet faces the direction given by `facing` (default `"right"`). The app mirrors it when it walks the other way.
- The pet's feet touch the **bottom edge** of the frame. The app places that edge on top of your taskbar.

You don't have to make strips by hand. `npm run import` turns a messy AI-generated grid sheet into a clean strip and adds it to `pet.json`. See [IMPORTING.md](IMPORTING.md).

## pet.json

```json
{
  "name": "Pixel Blob",
  "frameWidth": 64,
  "frameHeight": 64,
  "scale": 1,
  "facing": "right",
  "speed": { "walk": 60, "run": 160 },
  "animations": {
    "idle":  { "file": "idle.png",  "frames": 4, "fps": 4 },
    "walk":  { "file": "walk.png",  "frames": 4, "fps": 8 },
    "sleep": { "file": "sleep.png", "frames": 2, "fps": 1 }
  }
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Display name shown in the tray menu. |
| `frameWidth`, `frameHeight` | yes | Size of one frame in pixels. |
| `scale` | no (1) | Default on-screen scale. Users can change it from the tray. |
| `facing` | no (`"right"`) | Which way the sprites face: `"right"` or `"left"`. |
| `speed.walk`, `speed.run` | no (60 / 160) | Movement speed in screen pixels per second, at scale 1. |
| `animations` | yes | Map of animation name → animation (see below). |

### Animation entry

| Field | Required | Meaning |
|---|---|---|
| `file` | yes | PNG strip, relative to the pack folder. |
| `frames` | yes | Number of frames in the strip, **or** an array of frame indices to play, in order (e.g. `[0, 2, 3]`). Several animations can share one file this way. |
| `fps` | no (8) | Playback speed. |
| `loop` | no (true) | `false` plays once and holds the last frame. |

### Animation names

Only `idle` and `walk` are required. The pet's behaviour uses whichever of the others exist and skips or substitutes the rest.

| Name | When it plays | Fallback |
|---|---|---|
| `idle` | Standing around. | *(required)* |
| `walk` | Wandering along the taskbar. | *(required)* |
| `run` | Occasional zoomies. | `walk`, played faster |
| `sleep` | After a long rest, or when you've been away from your computer. Loops. | `lie` or `idle` |
| `lieDown` | One-shot transition from standing to lying down. | skipped |
| `lie` | Resting while lying down. Loops. | `sleep` or `idle` |
| `getUp` | One-shot transition from lying down to standing. | skipped |
| `alert` | Looking around or barking at random. | skipped |
| `play` | When you click the pet. | `alert`, else a little hop |
| `drag` | While you drag the pet with the mouse. | `idle` |
| `fall` | Dropping back to the taskbar after a drag. | `drag` or `idle` |
