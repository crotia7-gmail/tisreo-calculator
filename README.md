# Tisreo Contract Placement Calculator

A placement optimizer for the four contract circles of the Floating Realm in Langrisser Mobile (the Composite circle and the Wood, Stone and Iron workshop circles). Optimize all four circles together or work through them one at a time. Each hero can occupy only one slot across all four circles. Adjacent heroes form one contract line for each faction they share.

The application is a four-file frontend (markup, stylesheet, game-model constants, application logic) served by a small Node server that also persists a shared save. A packaged build embeds the Node runtime, so end users run one executable without installing anything.

## Screenshots

| Two-column layout and direct swap | Board preview and placement changes |
| --- | --- |
| ![Two-column layout with direct swap candidates](docs/shots/board-130.jpg) | ![Board preview highlighting changed slots and new contract lines](docs/shots/preview-130.jpg) |
| **Untrained multi-class evaluation** | **Magic Stone analysis and quick enable** |
| ![Forced-deployment comparison across class lines](docs/shots/classeval-130.jpg) | ![Per-row class enable, joint selection, and one-click apply](docs/shots/stones-130.jpg) |
| **Hero pool sorting and filters** | **Saved layouts, JSON export/import and backups** |
| ![Hero pool with sort modes, deployed filter, and game-ordered unit chips](docs/shots/pool-130.jpg) | ![Saved placements, JSON import/export, and automatic backups](docs/shots/backups-130.jpg) |

## Running

On Windows, download `release.zip` from [GitHub Releases](https://github.com/crotia7-gmail/tisreo-calculator/releases/latest) or [Gitee Releases](https://gitee.com/crotia/tisreo-calculator/releases). Extract the ZIP and double-click `tisreo.exe`. The browser opens at http://localhost:8642.

To upgrade, close the calculator tabs, stop the old `tisreo.exe` processes, and back up `data/heroes_data.json`. Extract the new ZIP into a fresh directory, copy the save and any `data/backups/` history into the corresponding locations, and run the new executable. Version 1.2.0 changes how the browser and server synchronize saves, so replace the executable and frontend together.

From source (Node 18 or later, no other dependencies):

    npm start

This starts the server if needed and opens the browser. `npm run autostart` installs a hidden watchdog at logon so the server survives reboots and crashes. Opening `index.html` directly works in a degraded file:// mode with a browser-local save and without the asset pack.

On Windows PowerShell with a restrictive execution policy, invoke `npm.cmd` instead of `npm`.

New saves start with an empty hero pool. Open **英雄池** and select **添加英雄** to add your heroes. Upgrading preserves the heroes in your existing save.

Without a local catalogue, **添加英雄** opens a manual entry form. For the searchable catalogue, copy only `data/shaiyou_archive.json` from the Windows release into the local `data/` directory and reopen the dialog. Undo removes a whole batch in one step.

## Optimizing placements

- **Optimize current circle (`优化本阵`)**: select a circle and click the button beside its tab. Heroes assigned to the other three circles stay in place and are unavailable to this search. The preview shows only the selected circle and its bonus change.
- **Optimize all four (`优化四阵`)**: search all circles together. This can move heroes between circles to improve the overall layout.

Click **Board preview (`棋盘预览`)** to inspect suggested placements directly on the board with changed slots and added contract lines highlighted (press `Esc` or click **退出预览** to return). Click **Apply (`应用`)** to use the suggestion, or **Close (`关闭`)** to discard it. Use **Undo (`撤销`, `Ctrl+Z`)** and **Redo (`重做`, `Ctrl+Y` / `Ctrl+Shift+Z`)** after any edit. For a one-slot change, click the slot to compare unplaced candidates or click a compatible occupied hero (`⇄ 互换` / `→ 调自`) to swap directly with combined three-workshop bonus deltas.

Select an occupied slot and click **Lock slot (`锁定阵位`)** to keep that hero in place during either search and when clearing the board. Unlock the slot before removing the hero or disabling the required class.

In the pool, sort by default release order, star rating, or deployed status, filter by **Show deployed only (`只看已上阵`)** or **Show disabled only (`只看已禁用`)**, and filter factions and classes in the in-game filter order. **Disable (`禁用`)** temporarily removes a hero from recommendations and manual placement without losing stars or class settings. Both locks and exclusions persist across restarts.

The results table compares current and suggested heroes side by side. **Show changes only (`只看变动`)** hides unchanged slots. The numbers in parentheses show the bonus change in percentage points.

Search runs in a background worker using incremental delta scoring, dual-temperature annealing in Composite-priority mode, and full-board pull-and-backfill moves. **Cancel (`取消计算`)** stops it without applying changes. Editing a placement, hero or optimization objective also cancels the active search. Evaluation counts include repeated layouts.

**Magic Stone analysis (`魔导石收益分析`)** appears below an optimization result only when it uses unchecked classes. **当前练度** uses enabled classes only. **普通职业全开** simulates all ordinary classes and keeps enabled SP classes. **全职业含 SP** also simulates unchecked SP-exclusive classes. Use **Enable required classes and apply (`启用所需兵种并应用`)** to unlock and apply in one undoable step, or click **启用** on a single row without discarding the suggestion. Select several rows and choose **联合替换** to search for distinct substitutes from the actual pool while keeping other slots fixed. The three-workshop total counts Composite changes three times. Unfilled slots count as empty.

**Untrained multi-class evaluation (`转职评估`)** finds enabled heroes with at least two classes and zero classes checked. It forces each hero onto every compatible unlocked slot per class line, re-optimizes the remaining slots, and compares the resulting gain or minimum loss against the current-training optimal baseline. Each line can be previewed on the board or enabled directly.

**My layouts (`我的方案`)** saves named four-circle layouts and slot requirements. Save the current placement or an unapplied suggestion, then compare bonuses and changed slots before switching. Layouts share the current hero pool, class settings and locks. Resolve any conflicts shown in the table before switching.

**JSON export / import (`导出 JSON` / `导入 JSON`)** lets both `file://` and server users back up or transfer complete saves as dated JSON files, with structure validation and single-step undo on import.

**Automatic backups**: The local server keeps the last 20 replaced saves in `data/backups/`. Open **我的方案 → 自动存档备份** to restore a complete save, including heroes, class selections, placements, locks and layouts. Restoring also backs up the current save. Refresh other open tabs before editing. Direct `file://` mode has no server history.

The server rejects edits based on an older save. If a conflict is reported, refresh the page to load the latest shared state. The browser tries to keep the rejected edit under `tlc-save-v1-conflict` in local storage. If the main save is unreadable, normal writes pause. Restoring a valid history entry preserves the damaged file as `data/damaged-<timestamp>.json`.

Newly available classes from catalogue updates are added to existing heroes without enabling them or changing existing class selections.

## Behavior

- 28 slots across four circles; a hero occupies at most one slot in total.
- Bonuses: +0.1% per star, +0.5% per contract line; the Composite circle's bonus also applies to the three workshops.
- The optimizer combines multi-start hill climbing with simulated annealing under a 1.2, 4, or 12 second search budget. Single-circle search targets that circle's own bonus. Four-circle search prioritizes the Composite circle by default; turning that preference off scores `3 × Composite + Wood + Stone + Iron`. Ties favor fewer changed slots.
- Edit stars (1–6) and classes in the hero pool. Catalogue imports start with SP-exclusive classes off. Clearing all classes keeps the hero in the pool for simulations. Use Ctrl+Z to undo changes.
- Heroes are added from a bundled catalogue of 277 entries with faction/class filters and batch selection; a refresh button pulls catalogue updates from the source API when a credential file is present.
- Saves are shared: every browser on the same address reads and writes the same save, with reconnect and backup handling.

## Layout

    index.html      markup only
    style.css       stylesheet
    model.js        game constants, icon fallbacks
    app.js          state, optimizer, rendering, dialogs, persistence
    server.js       local server, watchdog, pack codec, catalogue refresh
    build-exe.js    client package build (Node SEA)
    package.json    npm scripts; no dependencies
    test/           zero-dependency regression tests (node:test)
    assets.pack     packed portraits, icons, fonts (TLP1 container)
    data/           save, credential, catalogue (not committed)
    docs/shots/     README screenshots
    release/        build output (not committed)

The server listens on IPv4 loopback. Open `http://localhost:8642/` or `http://127.0.0.1:8642/`. Each address has its own browser backup and shares the same server save. The API rejects cross-origin browser requests and requires a matching Origin for writes. This protects against other websites; programs running on the same computer are still trusted. Opening `index.html` directly uses browser storage only.

Only the frontend files, supported assets and the catalogue route are served as static content. Direct requests to `data/` are forbidden. The interface cannot be embedded in another page.

## Scripts

    npm start            start or open (idempotent)
    npm run status       server / save / pack status as JSON
    npm run update       refresh the hero catalogue (safe while running)
    npm run pack         rebuild assets.pack (stop the server first)
    npm run unpack       extract assets.pack (stop the server first)
    npm run build:exe    build the client package
    npm test             run regression tests (node:test)
    npm run lint         style check (ESLint)
    npm run lint:fix     same, applying autofixes
    npm run serve        foreground server (debug)
    npm run supervise    watchdog (debug)

## Client package

`npm run build:exe` produces `release/` and, after compression, `release.zip` (about 58 MB): `tisreo.exe` (Node runtime embedded via Single Executable Applications), the four frontend files, `assets.pack`, a catalogue snapshot, and a short client README. Building requires Node 20 or later (SEA); running from source needs only Node 18. The executable is unsigned, so SmartScreen warnings are expected. The refresh feature requires a credential file that is not distributed. Run only one instance per port: a second instance on 8642 will exchange saves with open tabs of the first.

## Data and licensing

Personal data lives in `data/` and is excluded from the repository. Builds stage and verify a clean set of package files. Only the catalogue snapshot is included from `data/`. A previous release containing extra files such as saves or backups is preserved under `data/previous-release-<timestamp>/`. Package only the new `release/` directory before running it. The asset pack contains game imagery and Apple fonts for personal use only and must not be redistributed; keeping the repository private is recommended. Source code is MIT licensed (see `LICENSE`); assets, fonts and data are excluded from that grant.

## Development

There is no build step. Page changes go in `app.js`, `style.css` or `model.js`; server changes in `server.js`. Regression tests live in `test/` using Node's built-in `node:test` runner (`npm test`), and style is enforced by ESLint (a dev dependency; the runtime and the client package remain dependency-free): `npm run lint` and `npm run lint:fix`. Domain rules and historical pitfalls are recorded in a local `AGENTS.md` that is intentionally not committed. After server changes, restart both the watchdog and the server process (killing only the server child triggers a respawn); after page changes, reload every open tab, since old pages share the same save.
