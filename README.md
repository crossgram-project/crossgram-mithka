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

## 测试与验证

```bash
corepack yarn check
CROSSGRAM_MITHKA_SOURCE=/path/to/mithka corepack yarn e2e:source
CROSSGRAM_MITHKA_TDJSON_SOURCE=/path/to/mithka-tdjson corepack yarn e2e:native-helper
```
