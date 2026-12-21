# Crossgram Mithka Patcher

向 [`iebb/mithka`](https://github.com/iebb/mithka) 注入按账号槽位隔离的 Crossgram 服务器切换与 `bridge-media:` 直连下载能力。

## 注入特性

- 在登录页与设置页提供按账号槽位隔离的服务器配置。
- 在 `setTdlibParameters` 前下发 `setOption(x_crossgram_server_configuration)`。
- 隔离官方服务器与自定义服务器的 TDLib 数据库目录（`tdlib[/account-N]/crossgram/<namespace>`），切换服务器后自动重建对应 TDLib 实例。
- 保留 Mithka 原有的 TDLib 扩展补丁（会话备份、云端主题、社区信息与传输加速），并在其后叠加 [`crossgram-tdlib`](https://github.com/crossgram-project/crossgram-tdlib) 补丁（支持服务器切换与 HTTP `Range` 媒体直连下载）。

## 使用方法

```bash
git clone --branch master https://github.com/iebb/mithka.git upstream
corepack yarn install --immutable
corepack yarn patch:source --source upstream
```

## 发布与凭据

发布构建默认使用 Crossgram 项目的 Telegram API 凭据；可通过同时设置 `CROSSGRAM_TELEGRAM_API_ID` 与 `CROSSGRAM_TELEGRAM_API_HASH` 覆盖（仅设置其中一项会使构建失败）。

## 原生 TDLib 资产

发布使用 `iebb/mithka-tdjson` 的预编译 tdjson：先应用 Mithka 的原生补丁集，再在其后叠加 `crossgram-tdlib`。

- 上游 helper tag：`tdlib-1.8.71-d18edaa2992e-mithka-93baff483f92-build-fd9a506cd6c4-v2`（TDLib 1.8.71，`d18edaa2992e9caf2968d44b5fb8bec52ebd1e66`）
- `crossgram-tdlib`：`c684aea5c360b936191e697b41e183cf64924c5e`
- 合并后的产物由 `.github/workflows/native-release.yml`（`Build combined TDLib assets`）构建并发布到本仓库的 `tdlib-1.8.71-d18edaa2992e-mithka-93baff483f92-crossgram-c684aea5c360` release：Android 3 ABI、iOS 与 Linux x64 / macOS universal / Windows x64 共 7 个 zip。
- `.github/workflows/release.yml` 的 Android 与桌面端都直接从该 release 安装 tdjson，不再在应用发布流程中编译 TDLib。更新 TDLib、Mithka 补丁或 `crossgram-tdlib` 后，需要先触发 `Build combined TDLib assets`，再触发 `Release Crossgram Mithka`。

`patchMithkaTdjsonHelper` 会修改 `mithka-tdjson` 的 `scripts/build-android-libs.sh`、`scripts/build-ios-xcframework.sh` 与 `scripts/build-desktop-lib.sh`，在每个 `apply_mithka_patches` 之后插入 `apply_crossgram_patch`；实际构建时需要把 `CROSSGRAM_TDLIB_PATCHER` 指向 `crossgram-tdlib` 的检出目录。

## 测试与验证

```bash
corepack yarn check
CROSSGRAM_MITHKA_SOURCE=/path/to/mithka corepack yarn e2e:source
CROSSGRAM_MITHKA_TDJSON_SOURCE=/path/to/mithka-tdjson corepack yarn e2e:native-helper
```
