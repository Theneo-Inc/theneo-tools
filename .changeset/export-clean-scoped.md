---
'@theneo/cli': patch
---

Fix `theneo export` deleting files that are not Theneo's. The default `--clean` sweep removed every `index.md`, `section.json` and `theneo.json` in the export folder that the export did not write, including a site's own pages and files under `node_modules`. It now only removes the `index.md` and `section.json` of a section folder (one that holds a `section.json`), plus the root `theneo.json`, skips `node_modules` and hidden folders, and only removes folders the sweep itself emptied. The confirmation prompt now says stale pages are removed.
