# Repository guide

## Development contract

- Prefer the Docker harness (`make check`) so local Node and pnpm versions do not affect results.
- If running tools directly, use the Node.js and pnpm versions pinned by the repository.
- Run `make check` before considering a code change complete.
- Keep Chrome and Firefox builds working from the same source tree.
- Do not edit generated files in `.wxt/` or `.output/`.

## Architecture

- `entrypoints/` contains WXT browser entrypoints and manifest-facing configuration.
- `src/rating/` contains pure rating calculations. Keep it independent of DOM and extension APIs.
- `src/content.js` currently contains the legacy page parsing and UI code from v0.3.1. Extract it incrementally; avoid behavior-changing rewrites.
- `src/background.js` owns allowed cross-origin fetches and their short-lived cache.
- `tests/unit/` covers pure calculations. Add HTML fixtures before changing site parsers.

## Safety and compatibility

- Restrict remote requests to the hosts declared in `wxt.config.ts` and checked in the background handler.
- Treat page markup and remote responses as untrusted input.
- Prefer the unified `browser` API from `wxt/browser` over direct `chrome.*` calls.
- Keep the extension free of remotely hosted executable code.
