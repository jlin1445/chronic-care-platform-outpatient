# 贡献指南

感谢你愿意更新和维护这个慢病协同管理平台。请先读 `README.md`、`README-PORTABLE.md`、`docs/FEATURES.md` 和 `SECURITY.md`。

## 开发环境

- Node.js 22（Dockerfile 使用 `node:22-bookworm-slim`）
- Docker Engine 24+ / Docker Desktop + Docker Compose v2（便携部署验证）
- 可选 PostgreSQL 16（本包 Compose 已提供）

## 本地构建与测试

在仓库根目录：

```bash
npm run api:install && npm run api:build && npm run api:test
npm run patient:install && npm run patient:build && npm run patient:test
npm run clinician:install && npm run clinician:build && npm run clinician:build:mobile && npm run clinician:test
```

也可以分别在 `apps/api`、`apps/patient-app`、`apps/clinician-app` 中运行 `npm ci`、`npm run build`、`npm test`。

便携部署（需要 Docker）：

```bash
cp .env.portable.example .env
# 修改密钥；演示环境可保留 INSTALL_DEMO_DATA=1/OTP_MODE=dev
sh install.sh
docker compose -f docker-compose.portable.yml ps
```

## 提交前必须做的回归

1. **患者端构建必须包含** `dist/diabetes-science/{index.html,app.js,data.js,styles.css}`；首页有 `#diabetes-series-title` 卡片，链接 `/diabetes-science/?from=app&uid=...`；
2. **患者端趋势**：血糖柱最近 7 次，值/日期两行，标签固定高度，柱基线一致；
3. **家庭健康**：血糖为最近 7 次柱状图；血压/体重仍折线；
4. **膳食 PDF**：当前患者数据重新生成，不出现旧快照患者；单页五段结构；CKD 缺 eGFR 安全提示；签名计划不覆盖；
5. **权限**：医护仅在责任/共管/break-glass 下可见；管理端默认不获得 PHI；未同意/未授权 403/401；
6. **构建与测试**：上述三套 build/test 全部通过；
7. **安全**：不提交 `.env`、密钥、真实患者信息、数据库转储、上传文件、生产日志。

> 历史事故：某次只带新学习模块的构建覆盖生产，家庭血糖柱状图丢失；反之只带家庭柱状图的构建又覆盖了学习入口。**请从当前完整源码构建并回归清单全部验证，不要用单功能补丁替换整个 patient-app。**

## 代码约定

- 不做“AI 自动诊断/自动处方/自动调药”；
- 任何临床阈值/提示都要可解释、可版本化、可审计；S0 急症提示先于普通流程；
- API/数据库/权限/审计是同一个垂直切片，UI 隐藏不等于授权；
- 所有新查询考虑多租户/机构范围；敏感数据默认最小必要；
- 所有新页面有 loading/empty/error/offline/permission 状态；
- 时间统一存储 UTC，展示使用租户时区（默认 `Asia/Shanghai`）；
- 不将真实患者数据用于测试、示例、截图、模型提示词。

## Issue / PR 建议

- Bug 报告请写：复现步骤、期望、实际、环境、相关日志（已脱敏）、是否含截图；
- PR 描述请写：改动范围、影响端、数据库迁移、测试证据、回滚方法；
- 涉及临床规则/提醒/权限的改动应由临床/药学/安全负责人复核；
- 不要上传生产 `.env`、备份、数据库或患者数据；如发现泄露，按 `SECURITY.md` 私密报告。

## 许可证

当前仓库尚未附带开源许可证。提交贡献前请与项目权利人确认许可与贡献者协议；若权利人添加 `LICENSE`，按该文件执行。
