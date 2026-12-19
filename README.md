# Tisreo Contract Placement Calculator

A placement optimizer for the four contract circles of the Floating Realm in Langrisser Mobile (the Composite circle and the Wood, Iron and Stone workshop circles). Heroes are exclusive across circles; adjacent heroes share faction tags, and each shared tag forms a contract line. The tool searches for the assignment that maximizes the resulting production bonus.

The application is a four-file frontend (markup, stylesheet, game-model constants, application logic) served by a small Node server that also persists a shared save. A packaged build embeds the Node runtime, so end users run one executable without installing anything.

## Screenshots

| Board and contract lines | Candidate picker (sorted by gain) |
| --- | --- |
| ![Board](docs/shots/board.jpg) | ![Picker](docs/shots/picker.jpg) |
| Optimization result | Hero pool (inline editing) |
| ![Results](docs/shots/results.jpg) | ![Pool](docs/shots/pool.jpg) |
| Adding heroes (search + filters) | Light theme |
| ![Add](docs/shots/add.jpg) | ![Light](docs/shots/light.jpg) |

## Running

End users: unpack `release.zip` and double-click `tisreo.exe`. The browser opens at http://localhost:8642.

From source (Node 18 or later, no other dependencies):

    npm start

This starts the server if needed and opens the browser. `npm run autostart` installs a hidden watchdog at logon so the server survives reboots and crashes. Opening `index.html` directly works in a degraded file:// mode with a browser-local save and without the asset pack.

On Windows PowerShell with a restrictive execution policy, invoke `npm.cmd` instead of `npm`.

## Behavior

- 28 slots across four circles; a hero occupies at most one slot in total.
- Bonuses: +0.1% per star, +0.5% per contract line; the Composite circle's bonus also applies to the three workshops.
- The optimizer combines multi-start hill climbing with simulated annealing under a time budget (1.2 / 4 / 12 s). The default objective is lexicographic (Composite first); an equal-weight sum is available.
- The hero pool supports inline star and class editing (classes limited to each hero's job tree), search, faction and class filters, and an undo stack (Ctrl+Z).
- Heroes are added from a bundled catalogue of 275 entries with faction/class filters and batch selection; a refresh button pulls catalogue updates from the source API when a credential file is present.
- Saves are shared: every browser on the same address reads and writes the same save, with reconnect and backup handling.

## Layout

    index.html      markup only
    style.css       stylesheet
    model.js        game constants, icon fallbacks, seed data
    app.js          state, optimizer, rendering, dialogs, persistence
    server.js       local server, watchdog, pack codec, catalogue refresh
    build-exe.js    client package build (Node SEA)
    package.json    npm scripts; no dependencies
    assets.pack     packed portraits, icons, fonts (TLP1 container)
    data/           save, credential, catalogue (not committed)
    docs/shots/     README screenshots
    release/        build output (not committed)

The server serves `/assets/*` from the pack and keeps `data/` private (403 on direct requests). The catalogue is exposed only through its explicit route.

## Scripts

    npm start            start or open (idempotent)
    npm run status       server / save / pack status as JSON
    npm run update       refresh the hero catalogue (safe while running)
    npm run pack         rebuild assets.pack (stop the server first)
    npm run unpack       extract assets.pack (stop the server first)
    npm run build:exe    build the client package
    npm run lint         style check (ESLint)
    npm run lint:fix     same, applying autofixes
    npm run serve        foreground server (debug)
    npm run supervise    watchdog (debug)

## Client package

`npm run build:exe` produces `release/` and, after compression, `release.zip` (about 58 MB): `tisreo.exe` (Node runtime embedded via Single Executable Applications), the four frontend files, `assets.pack`, a catalogue snapshot, and a short client README. Building requires Node 20 or later (SEA); running from source needs only Node 18. The executable is unsigned, so SmartScreen warnings are expected. The refresh feature requires a credential file that is not distributed. Run only one instance per port: a second instance on 8642 will exchange saves with open tabs of the first.

## Data and licensing

Personal data (save, credential, scraped catalogue) lives in `data/` and is excluded from the repository and from shares. The asset pack contains game imagery and Apple fonts for personal use only and must not be redistributed; keeping the repository private is recommended. Source code is MIT licensed (see `LICENSE`); assets, fonts and data are excluded from that grant.

## Development

There is no build step and no test suite. Page changes go in `app.js`, `style.css` or `model.js`; server changes in `server.js`. Style is enforced by ESLint (a dev dependency; the runtime and the client package remain dependency-free): `npm run lint` and `npm run lint:fix`. Domain rules and historical pitfalls are recorded in a local `AGENTS.md` that is intentionally not committed. After server changes, restart both the watchdog and the server process (killing only the server child triggers a respawn); after page changes, reload every open tab, since old pages share the same save.
