# AGENTS.md

## 日常验证

- 改动代码后运行 `npm run test:unit` 验证单元测试与 host 半离线检查。
- 除非用户明确要求，不要擅自执行 `git commit`、`git push` 或发版。

## 固定发版流程

当用户明确要求发布新版本（如“发版”“发布新版”“推上去更新插件”）时，必须在 `main` 分支执行：

```sh
npm run release -- -m "<提交说明>"
```

- 默认递增 `patch` 版本；按需传入 `minor`、`major` 或显式版本号（例如 `npm run release -- minor -m "..."`）。
- 发版前如需预览改动与目标版本号，可先运行 `npm run release -- --dry-run`。
- 该命令会自动递增 `package.json` 的 `version`、运行 `npm run test:unit`、提交并推送到 `origin main`，并同步更新独立目录仓库 `melo7up/dsh-plugins` 的 `index.json`。
- **禁止**不升版本号直接推送功能改动（否则 DSH 不会提示更新）。
- **禁止**运行 `npm publish`（本插件为纯 GitHub 分发）。

## 发版后提示

完成后提醒用户在 DSH **「插件 → 发现」** 中（索引源 `https://github.com/melo7up/dsh-plugins`）点击刷新并更新 `dsh-git-change`。
