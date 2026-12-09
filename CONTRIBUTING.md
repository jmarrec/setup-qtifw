# Contributing / Developer notes

How to build, test, and release this action.

## Prerequisites

- Node.js (22+ works for building; the action itself runs with `node24` on GitHub, see `action.yml`)
- npm

## Layout

| Path                 | What                                                                   |
|----------------------|------------------------------------------------------------------------|
| `src/*.ts`           | TypeScript sources (`main.ts` is the entry point)                      |
| `__tests__/`         | Vitest tests (`main.test.ts` = unit, `integration.test.ts` = real install), `fixtures/` = saved online repository pages for offline tests |
| `lib/`               | `tsc` output (not committed)                                           |
| `dist/`              | **Bundled action that GitHub actually runs. Committed.**               |
| `action.yml`         | Action definition, points at `dist/index.js`                           |
| `.github/workflows/` | CI: `test-build.yml` (build + unit tests), `test.yml` (runs the action on a matrix of OSes/versions) |

## Build and test

```bash
npm ci                    # install exact deps from package-lock.json
npm run build             # tsc: src/*.ts -> lib/*.js (type-check)
npm run typecheck         # type-check src, tests and configs (vitest does not)
npm test                  # unit tests (__tests__/main.test.ts) + coverage
npm run test-integration  # integration tests: real install, and runs dist/index.js end to end (run 'npm run package' first)
npm run format            # prettier --write
npm run format-check      # prettier --check
npm run lint              # eslint (eslint.config.mjs)
npm run package           # ncc bundles everything into dist/index.js
npm run all               # build + typecheck + format + lint + package + test (what CI's test-build.yml runs)
```

Notes:

- Most unit tests hit `download.qt.io` over the network, so they break when Qt reorganizes its download server. The parsing tests run offline against `__tests__/fixtures/`.
- Run a single test with `npx vitest run -t "<test name>"`.

## ⚠️ Always rebuild `dist/` before committing

`action.yml` runs `dist/index.js`, **not** `lib/` or `src/`. If you change anything in `src/`, run:

```bash
npm run all   # or at least: npm run build && npm run package
```

and commit the updated `dist/` together with the source change. Otherwise the action keeps running the old code (and `test.yml`, which uses `uses: ./`, tests the stale bundle).

## Testing the action itself

`test.yml` runs the action from the checked-out repo (`uses: ./`) on Linux x64/arm64, Windows, and macOS, then checks that `binarycreator`, `installerbase`, `archivegen`, `devtool`, and `repogen` are on the PATH and run. This is the real end-to-end test: push a branch or open a PR to trigger it.

## Releasing

Users reference the action as `jmarrec/setup-qtifw@v1`. Releases use a full semver tag (`v1.x.y`) plus a moving major tag `v1` that points to the latest release.

```bash
git checkout main && git pull
git tag v1.3.2
git tag -f v1
git push origin v1.3.2
git push -f origin v1
```

Then optionally create a GitHub release from the `v1.x.y` tag.

## Where QtIFW is downloaded from

Background, so you don't have to rediscover it:

- `https://download.qt.io/official_releases/qt-installer-framework/<ver>/` used to host prebuilt installers (`.run`/`.exe`/`.dmg`). As of Dec 2026 it only hosts **source** tarballs, and old versions get removed.
- The prebuilt binaries live in the **online repository** used by the Qt Online Installer (also what [aqtinstall](https://github.com/miurahr/aqtinstall) uses):

  ```
  https://download.qt.io/online/qtsdkrepository/<os>/ifw/tools_ifw_<MAJMIN>/
      Updates.xml                                   # <Version>, <DownloadableArchives>, <SHA1>
      qt.tools.ifw.<MAJMIN>/<Version><archive>.7z   # contains bin/{binarycreator,installerbase,archivegen,repogen,devtool}
  ```

  `<os>` is one of `linux_x64`, `linux_arm64`, `windows_x86`, `windows_arm64`, `mac_x64`. Only 4.7 and later are available there.
