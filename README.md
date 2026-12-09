# setup-qtifw

[![runtime-test](https://github.com/jmarrec/setup-qtifw/actions/workflows/test.yml/badge.svg)](https://github.com/jmarrec/setup-qtifw/actions/workflows/test.yml)
[![build-test](https://github.com/jmarrec/setup-qtifw/actions/workflows/test-build.yml/badge.svg)](https://github.com/jmarrec/setup-qtifw/actions/workflows/test-build.yml)

This action sets up a version of the [Qt Installer Framework](https://doc.qt.io/qtinstallerframework/) and adds its command-line tools (`binarycreator`, `repogen`, `archivegen`, `installerbase`, `devtool`) to the `PATH`.

> [!IMPORTANT]
> In December 2026, Qt removed the prebuilt QtIFW installers from `official_releases/qt-installer-framework/`, which **broke every release of this action before v1.5.0**.
> Starting with v1.5.0, QtIFW is installed from Qt's online repository instead, and the `v1` tag now points to it, so workflows using `@v1` keep working without changes.
> If you pinned an exact older tag (eg `@v1.3.1`) or a commit SHA, update it to `@v1` or `@v1.5.0`.
>
> Only QtIFW **4.7 and later** are available in the online repository (4.8+ on Windows arm64).


## Usage:

See [action.yml](action.yml)

```yaml
steps:
- uses: actions/checkout@v7
- uses: jmarrec/setup-qtifw@v1
  with:
    qtifw-version: '4.x' # Version range or exact version of a QtIFW version to use, using SemVer's version range syntax
- run: devtool --version
```

### Outputs

- `qtifw-version`: the installed QtIFW version, useful when given a version range as input
- `qtifw-bin-dir`: the bin directory, already added to the `PATH`
- `qtifw-archive-url`: the URL of the QtIFW archive that was downloaded
