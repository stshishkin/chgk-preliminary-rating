# CHGK Preliminary Rating

**English** | [Русский](README.md)

A cross-browser extension for preliminary estimation of `RG`, `MP`, `BP`, `B`, and `D` directly on tournament pages at `rating.chgk.info`, `rating.pecheny.me`, and `rating.pecheny.kz`.

The original Chrome Extension v0.3.1 is preserved in the `v0.3.1` Git tag. The current version is built from a shared codebase for Chromium-based browsers and Firefox using WXT.

## Development

The recommended workflow requires only Docker and Make. Node.js, pnpm, WXT, and `node_modules` are installed inside the Docker image and do not modify the local development environment.

Initial setup and the complete verification suite:

```bash
make check
```

Main Docker harness commands:

```bash
make test          # fast unit tests
make typecheck     # TypeScript checks
make icons         # generate PNG icons from the SVG source
make build         # production builds for Chrome and Firefox
make package       # ZIP packages in the local .output/ directory
make smoke         # E2E smoke tests in stable Chrome and Firefox
make smoke-chrome  # Chrome-only E2E smoke test
make smoke-firefox # Firefox-only E2E smoke test
make smoke-chromium-family # E2E smoke tests in Chromium, Brave, Edge, and Opera
make smoke-chromium        # individual Chromium test
make smoke-brave           # individual Brave test
make smoke-edge            # individual Edge test
make smoke-opera           # individual Opera test
make check         # typecheck + tests + both builds
make verify        # the same check as a required Docker build stage
make workflow-lint # GitHub Actions workflow validation
make shell         # diagnostic shell inside the container
make clean         # remove local project test images
```

The image uses Node.js `24.22.1` and pnpm `11.25.0`. Dependencies are pinned in `pnpm-lock.yaml`; the build fails if the lockfile is inconsistent. Sources are copied into the image, so tests have no implicit access to files outside the repository. Regular checks return only `.output/`; browser images additionally store downloaded driver caches in a named Docker volume and failure screenshots in `test-results/`. The Chromium-family image is built for `linux/amd64` because stable Edge and Opera Linux packages are not available for ARM. The first run downloads approximately 700 MB of browser packages. `make clean` removes the project's test images and this cache.

### Running without Docker

Docker is the primary workflow, but the tools can also be run directly. Requirements:

- Node.js `24.22.1`;
- pnpm `11.25.0` (pinned in `package.json`).

Setup:

```bash
pnpm install
pnpm check
```

Direct commands:

```bash
pnpm dev:chrome       # Chrome development mode with automatic reload
pnpm dev:firefox      # Firefox development mode
pnpm test             # rating calculation unit tests
pnpm typecheck        # TypeScript checks
pnpm icons            # generate PNG icons from the SVG source
pnpm build:all        # Chrome and Firefox production builds
pnpm package          # publication ZIP packages
pnpm check            # complete local quality gate
```

Generated files are stored in `.output/` and are not committed. PNG icons in `public/icon/` are not stored in Git either: development, build, and packaging commands reproducibly create them from `assets/icon.svg` with a pinned WASM renderer. The Chrome build is also compatible with Microsoft Edge. The source `manifest.json` is not edited manually: WXT generates it from `wxt.config.ts` and the settings in `entrypoints/`.

### Project structure

```text
entrypoints/           WXT browser entrypoints and content-script styles
entrypoints/demo/      bundled demonstration page
assets/                editable sources for static assets
scripts/               reproducible generation of build assets
src/rating/            pure rating calculations
src/content.js         legacy DOM, parsing, and UI code migrated from v0.3.1
src/background.js      allowed network requests and their short-lived cache
tests/unit/            fast unit tests without a browser
tests/e2e/             smoke tests of the built extension in real browsers
```

`src/content.js` intentionally remains JavaScript. It will be split up and migrated to TypeScript incrementally, preserving behavior through small, verifiable changes.

### Data and permissions

The extension does not send telemetry and does not use a developer-operated analytics server. It runs on the Tournament Site and the official `rating.pecheny.me` and `rating.pecheny.kz` mirrors; authentication remains between the user and the selected site. To restore ratings and model parameters, the extension requests public pages and the read-only API at `rating.chgk.gg`. The Firefox build therefore explicitly declares the required `websiteContent` and `websiteActivity` data-transmission permissions; access is restricted to the listed domains. The minimum supported Firefox version is 140, which introduced the built-in data-transmission consent experience.

If `rating.chgk.gg` is unavailable, normal mode continues to work with a technical estimate based on the roster shown on the tournament page. The panel clearly warns about this fallback. Training mode requires the base roster and historical player ratings and is therefore unavailable without `rating.chgk.gg`.

See the [privacy policy](PRIVACY.en.md) for a complete description of data handling.

## v0.3.1 fix

Added support for the new `https://rating.chgk.info/tournaments/...` tournament URL (plural). The old `/tournament/...` path remains supported for compatibility.

## New in v0.3: training outside the standings

The panel now has a second mode, **Тренировка вне зачёта** (“Training outside the standings”). It is intended for cases where a team plays a question set privately and therefore has no row in the official tournament table.

How to use it:

1. Open the required tournament page.
2. Switch to **Тренировка вне зачёта**.
3. Enter the base team ID (the default is `103759` for team 69).
4. Click **Загрузить БС** (“Load base roster”).
5. Select 1 to 6 players from the base roster.
6. Enter the number of questions answered correctly.
7. The extension adds a virtual team to the current field and displays its estimated `place`, `RG`, `MP`, `BP`, `B`, and `D`.

Player ratings are loaded for the release selected in the model settings. The base roster and team `R` are retrieved from `rating.chgk.gg`.

### How RG is calculated for a virtual roster

The selected players' technical sum is calculated using the standard weights:

```text
1, 5/6, 2/3, 1/2, 1/3, 1/6
```

When at least three base-roster players are selected, the roster is considered continuous and the following formula is used:

```text
RT = Q × raw_actual
RB = Q × raw_base
RX = R × RT / RB = R × raw_actual / raw_base
RG = clamp(RX, 0.5 × R, max(R, RT))
```

When only one or two players are selected, there is no roster continuity and the technical value `RG = RT` is used.

If the base team is already present in the tournament table, its actual row is replaced by the virtual one in the training calculation. Otherwise, the same team would be counted twice.

## Actual RG for other teams

As in v0.2.1, the extension can restore the participating teams' `RG` values from:

- the team's `R` in the required release;
- the base roster;
- the actual and base roster player ratings;
- the roster continuity criterion.

The **Реальный RG поля** (“Actual field RG”) section provides:

- **Загрузить RG всех** (“Load all RG values”);
- **RG выбранной** (“Selected team's RG”) in normal mode;
- automatic loading for all visible teams.

## B and D formulas

Position value:

```text
B_m = C × (RG_m + RG_(m+1)/2 + RG_(m+2)/4 + ...)
```

Up to 15 consecutive positions are included. When positions are tied, `B` is averaged across the tied positions.

```text
D1 = B - BP,             when B >= BP
D1 = 0.5 × (B - BP),     when B < BP
D2 = 300 × exp((B - 2300) / 350)
D = U × (D1 + D2)
```

`U` is `1/2` for an ordinary synchronous tournament, `2/3` for a strictly synchronous tournament, and `1` for an in-person tournament.

## Rating releases and model parameters

By default, the extension determines the rating interval from the tournament end date. The previous release becomes the base release, and the next release closes the interval. `Q` is taken from the closing release, while `C` is calculated from the ratings of the top 15 teams in the base release using the same formula as the rating system.

The base release can always be overridden manually under **Настройки модели → Базовый релиз рейтинга** (“Model settings → Base rating release”). This is especially useful in training mode and around boundaries between releases or seasons. Resolved parameters are stored in the local cache; **Обновить Q/C** (“Refresh Q/C”) forces a request for fresh data.

If the API is temporarily unavailable, the extension uses a suitable cached entry. If there is no suitable cached value yet, the calculation continues with fallback values and displays a warning. The settings also provide a manual mode in which `Q` and `C` can be entered directly.

## Fallback model values

```text
Q = 0.36624
C = 0.06010
```

These values are used only when both the API and the local cache are unavailable. Both values can be edited in manual mode.

## Installing a production build manually

1. Run `pnpm install` and `pnpm build:chrome`.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select `.output/chrome-mv3`.
5. Reload the tournament page.

For regular distribution, run `make package` and use the ZIP files from `.output/`.

## Demonstration page

The extension includes an anonymized demonstration page that uses the same production UI and calculation code as the supported Tournament Site pages. It provides a way to verify the primary workflow without registering or sharing account credentials.

After installation, open the browser's extension manager, select **CHGK Preliminary Rating**, and open its options: Firefox exposes the page under **Preferences**, while Chromium-based browsers use **Extension options**. The demo uses fictional teams and fallback Q/C values and does not send network requests automatically. Loading actual RG values or a base roster requests public data from `rating.chgk.gg` only after an explicit user action.

Changes made on the demonstration page are not persisted to the extension's user settings.

## CI and releases

The `Extension packages` workflow can be started manually for any branch from the **Actions** tab. It runs the hermetic `make verify`, builds the archives, and stores the `extension-packages` artifact for 14 days.

In parallel, the workflow installs test builds of the extension in the current stable Chrome and Firefox versions on a GitHub-hosted runner. Both browsers open a local tournament fixture and verify that the panel appears, a team can be selected, a result is calculated, and the counter reacts to the `+1` button. The test build is granted access to `127.0.0.1` only in `e2e` mode; the production manifest is unchanged. On failure, a screenshot is stored as a separate artifact for 7 days.

In addition to manual runs and tags, browser smoke tests run automatically every Monday. This detects incompatibilities with new stable browser versions before the next release.

When a `vX.Y.Z` tag is pushed, the workflow also:

1. verifies that the tag matches `version` in `package.json`;
2. checks that `release-notes/vX.Y.Z.md` exists;
3. verifies the integrity of all ZIP files;
4. creates `SHA256SUMS.txt`;
5. creates or updates the GitHub Release for the tag.

The release contains the Chrome ZIP, Firefox ZIP, Firefox Add-ons source archive, and checksum file.

The `v0.3.1` tag points to the original Chrome-only baseline. The first automated cross-browser release must use a newer version number.

Example release procedure:

```bash
# First update version in package.json and the UI, add
# release-notes/v0.4.0.md, and then verify the changes.
make check
git add package.json src/content.js release-notes/v0.4.0.md
git commit -m "Release v0.4.0"
git tag v0.4.0
git push origin main
git push origin v0.4.0
```

## Limitations

This is a preliminary calculator based on data already available on the rating page. The final result may change after teams and rosters are added, appeals are resolved, and `Q/C` are recalculated.

## License

This project is distributed under the [Mozilla Public License 2.0](LICENSE).
