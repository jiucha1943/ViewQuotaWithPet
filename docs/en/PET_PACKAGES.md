# Animation package specification: generic nine-row and custom v3

[简体中文](../PET_PACKAGES.md) | **English**

In 0.6.0, import through **Settings → Pets & animations → Import pet ZIP**. Resources contain only data and images; package scripts are never executed. Other documentation may remain in the source ZIP, but the app copies only the base atlas, declared extension atlases, and normalized metadata, not arbitrary files. See [Creating and organizing pet packages](CREATING_PET_PACKAGES.md) for the complete authoring guide.

Animation names use PascalCase, such as `UseUp`; clip names use lowercase hyphens, such as `use-up`. Animation definitions own target clips and playback properties such as looping. Clip resources keep images, frames, and timing together. Compliant generic ZIPs import directly without custom metadata. Custom v1/v2 are unsupported; old coordinate descriptions are not converted.

## Generic nine-row package

Put `pet.json` and its referenced PNG/WebP at the ZIP root or in the single character's subdirectory:

```json
{
  "id": "my-pet",
  "displayName": "My Pet",
  "description": "Optional description",
  "spritesheetPath": "spritesheet.webp"
}
```

`id` contains 1–64 lowercase letters, digits, or hyphens, starting with a letter or digit. Display name is required and limited to 100 characters. Image references must be relative paths within the package. `builtin` is reserved for the built-in pet; `qingya` is reserved for old-configuration migration. Neither can be imported. An existing character is not overwritten by the same ID.

The transparent atlas is exactly 1536×1872, with eight columns and nine rows of 192×208 cells. From top to bottom: `idle`, `running-right`, `running-left`, `waving`, `jumping`, `failed`, `waiting`, `running`, `review`. Each action starts at column zero with 1–8 consecutive nonempty frames. Trailing cells must be fully transparent; gaps and missing whole actions are forbidden. Frame counts are detected from alpha. Qingya has 6/8/8/4/5/8/6/6/6 frames; the tested Nappy Owl idle has eight and is also compatible.

All actions use full cells, anchored at bottom center. The app does not crop each frame to the character silhouette or reposition it. Keep foot baselines and action margins consistent when authoring.

Default timing in milliseconds:

| Base action | Typical frame count | Frame durations |
| --- | --- | --- |
| idle | 6 | 280,110,110,140,140,320 |
| running-right / running-left | 8 | 120×7,220 |
| waving | 4 | 140×3,280 |
| jumping | 5 | 140×4,280 |
| failed | 8 | 140×7,240 |
| waiting | 6 | 150×5,260 |
| running | 6 | 120×5,220 |
| review | 6 | 150×5,280 |

With a different frame count, preserve the final-frame pause. Earlier frames use that row's timing sequence; extra intermediate frames repeat the last intermediate duration. Eight-frame `idle`, for example, is 280,110,110,140,140,140,140,320. Generic `pet.json` does not infer extra actions from field names or image filenames.

## Custom package v3

Keep all nine base actions and add `viewquota.json`. Omitted optional clips resolve to the nearest existing ancestor in the registered fallback chain. An existing but invalid manifest rejects the entire import; corrupt clips are not treated as absent for fallback.

```json
{
  "format": "viewquotawithpet",
  "version": 3,
  "atlases": ["extras_0.png", "extras_1.png"],
  "clips": {
    "use-up": {
      "atlas": 1,
      "row": 0,
      "frameDurationsMs": [150, 280]
    }
  }
}
```

`atlases` is an array of PNG/WebP paths relative to `pet.json`, with at most 128 entries and a separate image budget. Array order determines zero-based atlas indices; the base atlas does not automatically occupy an extension index. `row` is an integer from 0 to 8. Every extension atlas is also 1536×1872, eight columns by nine rows, with 192×208 cells and 1–8 consecutive valid frames from the left. Unreferenced rows may be empty. Referencing an empty row rejects import. Every nonempty row in every declared atlas is checked for continuity. Multiple clips may use the same row with independent timing.

`frameDurationsMs` may be absent or empty. Extension frames default to 155 ms. Longer arrays are truncated; missing trailing values use the default. Only used entries must be integers from 16 to 5000 ms. No final-frame pause is added automatically. Neither atlas row nor fallback target determines timing. Base rows keep their original timing above. Clip objects allow only `atlas`, `row`, and `frameDurationsMs`, not old `sheet`/`frames` fields.

Current `clips` names are `drag-right`, `drag-left`, `use-up`, `long-break`, `end-break`, `greeting`, `clicked`, `double-clicked`, `query`, `random1`, and `random2`. Names must match registered clip IDs, not PascalCase, unknown, or unregistered names. The nine base clips come from the base atlas and cannot be redeclared in `clips`; edit their rows to change base artwork. Metadata cannot override fallback, change playback priority, or trigger network requests.

v3 was introduced in app 0.5.0; this document is aligned with current 0.6.0. Resolved clips retain all their own frames and durations. Fallback replaces a complete clip. Old behavior names `Waving`, `Jumping`, and `Running` have no aliases, while base clips `waving`, `jumping`, and `running` retain their names.

## Fallback registration and animation definitions

`src/pets/contract.js` owns only the nine-row atlas contract and default timing. `ClipRegistry` in `src/pets/clip-resources.js` first registers the nine fixed roots with `null` parents. Extensions can only point to an already registered clip. Duplicates, self-reference, unknown parents, and additional parentless roots are forbidden. Current extension paths:

```text
drag-right → running-right
drag-left  → running-left
use-up     → failed
long-break → waiting
end-break  → jumping
greeting   → waving
clicked    → waving
double-clicked → jumping
query      → review
random1    → clicked → waving
random2    → double-clicked → jumping
```

`ClipResources.findExit(target)` first checks the requested clip, then its unique ancestor chain. Unknown targets return `null`; children and siblings are not searched. The result contains `sheet`, `frames`, `durationMs`, and `requested`/`resolved`/`path` diagnostics, without loop policy. It only reads the loaded index, without disk or network access. If A falls back to B, images, frame count, per-frame durations, and total duration all come from B, never a mixture of A or the root. Internal frame arrays and objects are frozen.

`definitions` in `src/pets/animations.js` independently declares animation names, target clips, looping, defaults, and drag properties. The player resolves targets through the resource manager while retaining the requested behavior. For example, `UseUp` using `failed` remains one-shot, while `LongBreak` using `waiting` still loops. Settings preview shows the complete actual resolution path.

To add a clip, append it to the shared initialization list in `clip-resources.js`, for example `["use-up-critical","use-up"]`. Main process and preview use the same registry. A package can supply the newly registered clip, but it will not automatically play; an animation definition must target it. Requesting only `use-up` does not search backward into `use-up-critical`. A new behavior also needs an animation definition, Simplified Chinese/English/Korean labels, and event requests. See [Animation behavior](ANIMATION_PLAN.md).

## Import and managed copies

The ZIP and total uncompressed data are each limited to 32 MiB, with at most 128 entries. Each JSON file is limited to 64 KiB. Distinct declared base/extension images total at most 16 million pixels, normally one base plus four extension atlases at this grid size. Encrypted archives, traversal/absolute paths, symlinks, duplicate names, invalid CRCs, and Windows case-insensitive name collisions are rejected.

Images are validated locally. WebP is decoded in a temporary hidden browser window and saved as an app-named PNG. Managed metadata retains v3 atlas arrays and row mappings, rewrites image paths, and saves complete effective duration arrays after padding/truncation. Reloading preserves mappings. After validation, a temporary directory is committed as an independent copy; failure does not change the current pet. Selecting pets, scaling, and mouse interactions do not use the network.

Built-in “星月猫 · Moonstar” ships with the app, with base/extension atlases parsed by these rules. Sources and hashes are in `src/assets/pets/builtin/provenance.json`. Imported artwork retains the user's applicable rights and is not automatically relicensed under MIT. Preserve sources/licenses when redistributing. Nappy Owl is not preinstalled; its ZIP is used only for local acceptance checks.
