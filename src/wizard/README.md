# "Add a pet" wizard: renderer ↔ main contract

The wizard window loads `src/wizard/index.html` with `src/wizard/preload.js`, which exposes `window.wizardApi`.
The main-process handlers live in `src/wizard/service.js`.

```ts
type ImageInfo = { path: string; name: string; width: number; height: number; dataUrl: string };

type SheetJob = {
  path: string;              // ImageInfo.path
  grid: string;              // "4x2" = 4 columns, 2 rows
  cells?: number[];          // grid cells to use, in order (0 = top-left, left→right, top→bottom); omit = all
  sizeAdjust?: number;       // 1 = as drawn; 1.2 = 20% bigger
  output: string;            // strip file name without .png, e.g. "walk" (unique per job)
  animations: Record<string, { frames?: number[]; fps: number; loop?: boolean }>;
  // frames = indices into THIS sheet's picked cells; omit = all of them
};

type PetJob = {
  name: string;              // display name; the id is derived from it
  size: number;              // frame size in px, e.g. 128
  facing: 'right' | 'left';
  sheets: SheetJob[];
  overwrite?: boolean;       // save: replace an existing pet with the same id
};

type BuildResult =
  | { ok: true; id: string; manifest: PetManifest; strips: Record<string, string /* data URL */>; warnings: string[] }
  | { ok: false; error: string };

type SaveResult =
  | { ok: true; id: string; dir: string }
  | { ok: false; error: string; exists?: boolean };  // exists=true → ask, then resend with overwrite: true
```

`PetManifest` is the `pet.json` format in [docs/PET_FORMAT.md](../../docs/PET_FORMAT.md). A preview can play
`manifest.animations[name]` by drawing frames from `strips[anim.file]`.
Required animations: `idle` and `walk`.
