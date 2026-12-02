# Creating and organizing pet animation packages

[简体中文](../CREATING_PET_PACKAGES.md) | **English**

Applies to ViewQuotaWithPet 0.6.0 and custom manifest v3, introduced in 0.5.0. Import through **Settings → Pets & animations → Import pet ZIP**. This guide is standalone and needs neither the old project nor local reference material.

## 1. Choose a package type

A generic package contains `pet.json` and a complete nine-row base atlas. A compliant generic ZIP imports directly without `viewquota.json`; check downloaded packages against the actual file structure and grid. A custom package adds `viewquota.json` and zero or more extension atlases. Only current custom v3 is accepted; old v1/v2 are not converted.

```text
my-pet.zip
├─ pet.json
├─ spritesheet.png
├─ viewquota.json
├─ extras_0.png
└─ extras_1.png
```

The ZIP root is the simplest location, but all files may also be in one character subdirectory. The entire ZIP must contain exactly one `pet.json`. Image paths are relative to its directory; paths such as `images/extras_0.png` are allowed. Filenames do not define actions or determine indices.

## 2. Prepare the shared grid

Base and extension atlases use the same specification:

| Property | Specification |
| --- | --- |
| Format | Transparent PNG or WebP |
| Atlas size | 1536 × 1872 pixels |
| Arrangement | 8 columns × 9 rows |
| Frame cell | 192 × 208 pixels |
| Rows | 0–8, top to bottom |
| Columns | 0–7, left to right |

Each row holds one visual sequence. Place 1–8 valid frames consecutively from column 0 and leave trailing cells fully transparent. A single pixel with alpha greater than 0 makes a cell valid: black, white, and nearly transparent backgrounds are not empty cells. Remove stray pixels from trailing cells.

Do not use “frame, empty cell, frame.” All declared atlases are checked for continuity, including unreferenced rows. Extension rows or whole extension atlases may be empty, but a referenced row must have at least one frame. Valid unreferenced rows do not automatically become playable clips.

The app draws full cells without cropping character silhouettes per frame. Keep foot baseline, position, and margins consistent to avoid jitter.

## 3. Base nine rows and pet.json

All nine base rows are required in fixed order. JSON does not redefine their slicing:

| Row | Base clip | Built-in reference timing, ms |
| --- | --- | --- |
| 0 | idle | 280, 110, 110, 140, 140, 320 |
| 1 | running-right | 120 × 7, 220 |
| 2 | running-left | 120 × 7, 220 |
| 3 | waving | 140, 140, 140, 280 |
| 4 | jumping | 140, 140, 140, 140, 280 |
| 5 | failed | 140 × 7, 240 |
| 6 | waiting | 150 × 5, 260 |
| 7 | running | 120 × 5, 220 |
| 8 | review | 150 × 5, 280 |

Frame counts are detected automatically and need not match the reference counts. Base clips preserve the final-frame pause; earlier frames use the built-in sequence, with extra intermediate frames repeating the last intermediate duration. For example, eight-frame `idle` uses 280,110,110,140,140,140,140,320. Base timing does not use the 155 ms extension default.

Example `pet.json`:

```json
{
  "id": "my-pet",
  "displayName": "My Pet",
  "description": "A short description of the character.",
  "spritesheetPath": "spritesheet.png"
}
```

`id` uses 1–64 lowercase letters, digits, or hyphens, starting with a letter or digit, and must not duplicate an imported pet. `builtin` is reserved for the built-in pet, and `qingya` for old-configuration migration; neither may be imported. `displayName` is required, up to 100 characters. `description` is optional and retained up to 1000 characters. A generic package can now be zipped and imported.

## 4. Declare extension atlases and clips

Create `viewquota.json` beside `pet.json`:

```json
{
  "format": "viewquotawithpet",
  "version": 3,
  "atlases": [
    "extras_0.png",
    "extras_1.png"
  ],
  "clips": {
    "greeting": {
      "atlas": 0,
      "row": 0,
      "frameDurationsMs": [120, 120, 240]
    },
    "clicked": {
      "atlas": 0,
      "row": 0
    },
    "random1": {
      "atlas": 1,
      "row": 2,
      "frameDurationsMs": [180, 180, 300]
    }
  }
}
```

This example requires consecutive valid frames in row 0 of `extras_0.png` and row 2 of `extras_1.png`. Other rows may be empty.

| Field | Meaning |
| --- | --- |
| format | Exactly `viewquotawithpet` |
| version | Exactly integer `3` |
| atlases | Relative extension-image paths, at most 128 entries; array order defines zero-based indices, subject to the image budget |
| clips | Object keyed by registered lowercase clip names |
| atlas | Zero-based integer index into `atlases` |
| row | Integer row index, 0–8 |
| frameDurationsMs | Optional array of frame durations in ms |

`spritesheetPath` separately specifies the base atlas, which does not occupy an extension index. Renaming `extras_0.png` to `greetings.png` requires only changing the path in `atlases`; `atlas:0` retains its meaning. Multiple clips may share an atlas/row with their own timing. v3 clip objects allow only `atlas`, `row`, and `frameDurationsMs`, rejecting old `sheet`/`frames` or misspelled fields.

Without extension clips, omit `viewquota.json`, or use `atlases:[]` and `clips:{}`. Declared but unused atlases are still validated, copied, and counted toward the image budget.

## 5. Set extension timing

The fixed default is **155 ms per extension frame**, independent of row number, base clips, or fallback targets. The app detects the actual frame count N from alpha and creates exactly N durations:

1. Missing `frameDurationsMs` or an empty array: use 155 ms for every frame.
2. An array shorter than N: pad missing trailing entries with 155 ms, without repeating its last value.
3. An array longer than N: truncate extra entries without looping or adding frames.
4. Used entries must be integers from 16 to 5000 ms. `null`, strings, and fractions are invalid. Truncated entries are not validated as durations.
5. Extension clips do not automatically add a final-frame pause; explicitly set the final duration if needed.

For a five-frame row:

| Configuration | Effective durations |
| --- | --- |
| Omitted or [] | [155,155,155,155,155] |
| [120,120,240] | [120,120,240,155,155] |
| [100,110,120,130,140,150] | [100,110,120,130,140] |

In the manifest above, `greeting` and `clicked` share visuals. With five frames, `greeting` lasts 790 ms and `clicked` 775 ms. They are independent clips, without a shared duration array.

## 6. Available clips and complete fallback

These 11 extension clips may currently be defined. JSON uses clip IDs, not animation names such as `Greeting`:

| Clip name | Path when the clip is absent |
| --- | --- |
| drag-right | running-right |
| drag-left | running-left |
| greeting | waving |
| clicked | waving |
| double-clicked | jumping |
| query | review |
| random1 | clicked → waving |
| random2 | double-clicked → jumping |
| use-up | failed |
| long-break | waiting |
| end-break | jumping |

The nine base clips must come from the base atlas and cannot be overridden in `clips`. Change their base rows to change visuals. Unknown/custom unregistered names reject import; a ZIP alone cannot register new app animations.

A clip is a complete frame sequence plus its durations. If `random1` is absent and `clicked` has five frames and custom timing, use all five `clicked` frames with their timing. Do not impose random-action timing on `clicked`. If `clicked` is also absent, use the complete base `waving` artwork and original timing.

Packages define artwork and timing only. The app owns triggers, loops, priorities, and interruptions. Reusing a clip for different behaviors does not change its timing. For example, `Query` loops the `query` resource, while `Greeting` requests `greeting` once.

## 7. Zip, import, and validate

1. Export base and extension atlases on the shared grid. Ensure the export tool did not automatically crop their dimensions.
2. Fill in `pet.json` and, for custom resources, `viewquota.json`. Check zero-based indices, paths, and clip names.
3. ZIP the character directory contents. Use UTF-8 and standard JSON without comments or trailing commas.
4. Import in Settings → Pets & animations. Preview actions and their clip-resolution paths, then activate.
5. Check independent timing for clips sharing a row, expected fallback for omitted extensions, and behavior after exiting/restarting.

The app validates everything before saving its managed copy. Failure does not replace the current pet. WebP is decoded locally to PNG. Copy images are renamed, for example `sheet-0.png`, while atlas order and clip mappings remain. Duration arrays are saved in fully padded/truncated form. Edit/distribute your source ZIP, not internal copies. The same ID is not overwritten: delete the old app copy before importing an update with that ID. Deleting the managed copy does not delete the original ZIP.

ZIP and total uncompressed data are each limited to 32 MiB; at most 128 entries and 64 KiB per JSON file. Distinct declared images total at most 16 million pixels, normally one base plus four extension atlases. Reusing one file/row does not count the file's pixels twice. Traversal/absolute paths, encryption, symlinks, case-insensitive duplicate names, and invalid CRCs are rejected.

Common failures include empty referenced rows, gaps, stray pixels in trailing cells, cropped/scaled atlases, using `row:1` for the top row (actually 0), out-of-range atlas indices, animation name `Greeting` instead of clip ID `greeting`, and old version/coordinate formats.

Retain artwork authors, sources, and licenses in source packages you distribute. Import does not alter copyright or licensing. The app stores only normalized descriptions and declared atlases, without executing or copying arbitrary scripts.

See the [package specification](PET_PACKAGES.md) for implementation/developer extension details and [Animation behavior](ANIMATION_PLAN.md) for event and playback rules.
