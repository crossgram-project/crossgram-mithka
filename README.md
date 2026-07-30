# Crossgram Mithka

`crossgram-mithka` turns the current [`iebb/mithka`](https://github.com/iebb/mithka)
`master` source into a Crossgram client. It is a semantic, idempotent patcher rather
than a stale source fork.

The generated client adds:

- per-account-slot server configuration from the login screen and Settings;
- strict Crossgram JSON validation and the shared stable configuration identifiers;
- `setOption(x_crossgram_server_configuration)` completion before
  `setTdlibParameters`;
- separate official/custom TDLib database directories;
- targeted TDLib client recreation after changing one account's server;
- Mithka's existing native TDLib extensions followed by the shared
  [`crossgram-tdlib`](https://github.com/crossgram-project/crossgram-tdlib) patch;
- Crossgram direct document/photo downloads with exact HTTP Range validation and
  relay fallback, inherited from `crossgram-tdlib`.

## Patch current Mithka

```bash
git clone --branch master https://github.com/iebb/mithka.git upstream
corepack yarn install --immutable
corepack yarn patch:source --source upstream
```

The patch changes the Dart app, desktop and Android source-build scripts, iOS
artifact URLs, and Mithka's release workflows. Official Telegram paths are left
unchanged; custom server databases use
`tdlib[/account-N]/crossgram/<configuration-namespace>`.

## Combined native assets

Mithka needs its own TDLib patches for session backup, installed cloud themes,
community information and transfer boost. They cannot be replaced by a plain
Crossgram TDLib binary. The `Build combined TDLib assets` workflow builds Android
and iOS libraries in this order:

1. pinned upstream TDLib;
2. all required Mithka patches;
3. pinned `crossgram-tdlib`, including direct downloads.

It publishes the three Android ABI archives, the iOS XCFramework and SHA-256
checksums under the immutable release tag used by the app patch.

## Tests

```bash
corepack yarn check
CROSSGRAM_MITHKA_SOURCE=/path/to/mithka corepack yarn e2e:source
CROSSGRAM_MITHKA_TDJSON_SOURCE=/path/to/mithka-tdjson \
  corepack yarn e2e:native-helper
```

CI also patches a fresh upstream checkout, runs Dart formatting and analysis,
executes the generated Flutter unit tests, and parses both native build scripts.

## Credentials

Release builds use the Crossgram Telegram API identity by default, so official
Telegram login does not require local credential setup. Maintainers may override
it by setting both `CROSSGRAM_TELEGRAM_API_ID` and
`CROSSGRAM_TELEGRAM_API_HASH`; a partial override fails the build.

Crossgram custom servers may still provide their own Telegram-compatible API
identity, independently of the release default.

