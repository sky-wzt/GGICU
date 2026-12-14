---
description: Garmin × Intervals.icu 统一看板项目开发、大版本发布与自动更新验收规范
---

# Garmin × Intervals.icu 统一看板 — 项目护栏与发布规范

## 1. 日常本地微调 vs. 正式版本推送边界
- **日常小修改 / 样式与功能微调（未要求推送发布时）**：
  - 仅修改代码、执行 `npm run build` + `node scripts/prepare-standalone.cjs`，并重启本地预览服务（`0.0.0.0:3000`，`DATA_DIR=E:\garmin-icu-dashboard\data`）供本地/局域网预览。
  - **禁止**在未收到明确推送指令时修改 `package.json` 版本号、修改 `CHANGELOG.md`、打包 `.exe` 安装包、或创建/推送 Git Tag。
- **正式版本推送（大版本、次版本或小补丁版本均可，仅在用户明确要求「推送更新 / 发布版本」时执行）**：
  1. **先问版本号（强制前置）**：收到「推送更新 / 发布版本 / 更新大版本或小版本」指令后，**必须先向用户确认本次发布的目标版本号**——根据当前版本号与本次改动幅度，**主动推荐 2–3 个候选版本号**（如小补丁版 `V1.2.1`、功能次版本 `V1.3.0`、大版本 `V2.0.0`），同时允许用户自行输入任意版本号；在用户明确确认版本号前，禁止自行决定版本号或提前改动 `package.json` / 打 Tag；
  2. 汇总自上一正式版以来的改动至 `CHANGELOG.md`，并将 `package.json` 升级为用户确认的版本号；
  3. 本地构建 Next.js standalone、拷贝 `CHANGELOG.md`、打包 NSIS 安装包并更新纯净分发目录（`E:\Garmin-ICU-统一看板-安装包-V<version>`，0 个人数据/密钥）；
  4. 提交代码、打 `v<version>` Annotated Tag 并推送 `main` 与 Tag 至 `origin`（`sky-wzt/GGICU`）。

## 2. GitHub Releases 在线更新强验收护栏（防漏传）
- **禁止**在 GitHub Actions 中仅依赖 `electron-builder --publish always` 直传大体积 `.exe`；必须先 `--publish never` 生成构建产物并脚本校验 `release/latest.yml` 与 `release/Garmin-ICU-Dashboard-Setup-*.exe` 均存在，再通过 `softprops/action-gh-release@v2`（`fail_on_unmatched_files: true`、`make_latest: true`、`draft: false`）原子发布。
- **发布验收必检（未通过不得汇报发布完成）**：
  - 推送 `v*` Tag 后，必须核验 GitHub Release 实际附件包含：
    1. `Garmin-ICU-Dashboard-Setup-<version>.exe`
    2. `latest.yml`
  - 必须实测 `https://github.com/sky-wzt/GGICU/releases/latest/download/latest.yml` 返回 HTTP `200` 且内容中的 `version` 与刚发布的版本号完全一致。

## 3. 隐私与本地数据维护规范
- 严禁将 `data/`、`*.db`、`*.key`、解密凭据或个人 Token 提交至 Git 或打入对外安装包。
- 对历史数据做一次性修补（如 GPS 轨迹纠偏）时，需同时检查网页预览库（`E:\garmin-icu-dashboard\data\garmin-icu.db`）与桌面安装版数据库（`%APPDATA%\garmin-icu-dashboard\data\garmin-icu.db`），确保双端一致。
