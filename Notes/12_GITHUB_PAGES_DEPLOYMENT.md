# CosyUI GitHub Pages Deployment Audit & Fixes

**Date:** 2026-12-18  
**Live URL:** `https://someonenameguy.github.io/CosyUI/`  
**Branch Directory:** `https://someonenameguy.github.io/CosyUI/branches.html`

## 1. Current State Discovered
- GitHub Pages is already enabled for `someonenameguy/CosyUI` with `build_type: "workflow"` and `https_enforced: true`.
- Deployment infrastructure already exists in:
  - `.github/workflows/deploy-pages.yml`
  - `scripts/build-pages.js`
  - `branch-switcher/branch-switcher.js`
  - `branch-switcher/branch-switcher.css`
- The previously deployed live site (`last-modified: Mon, 09 Nov 2026 14:12:41 GMT`) was still serving **CosyUI v1**.
- The workflow run triggered after merging PR #1 (`f505e37`, run `50406142355`) failed on the `Fetch all branches` step with:
  ```
  fatal: unable to access 'https://github.com/someonenameguy/CosyUI/': Connection timed out after 300033 milliseconds
  ```

## 2. Fixes Applied
1. **Resilient Branch Fetch (`.github/workflows/deploy-pages.yml`)**:
   - Replaced bare `git fetch --all` with a 3-attempt retry loop using `GIT_HTTP_LOW_SPEED_LIMIT=1000` and `GIT_HTTP_LOW_SPEED_TIME=20`, then lists branches via `git branch -a`.
   - Prevents transient network stalls from hanging for 5 minutes and failing the entire Pages deployment.
2. **Sub-Page Banner Clipping & Responsive Switcher (`branch-switcher/branch-switcher.css`)**:
   - Added `body:has(> .cosy-subpage-banner)` flex-column layout so `#app` fills the remaining viewport height instead of getting clipped by ~34px on branch sub-pages.
   - Added `@media (max-width: 960px)` and `@media (max-width: 640px)` rules so the injected branch switcher fits cleanly in CosyUI v2's responsive header without crowding or overflowing.

## 3. Verification
- `node tests/run-tests.js`: **19 Passed, 0 Failed**
- `node scripts/build-pages.js`: built `_site/index.html`, `_site/branches.html`, `_site/branches/index.html`, `_site/branches.json`, and `_site/branch-switcher/`.
