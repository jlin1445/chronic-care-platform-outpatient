# 变更记录

## 2026-12-24 · 高血压防控 12 期互动学习与回归门禁

- 患者端首页在糖尿病卡片之后新增“高血压防控 12 期”卡片（已读进度按账号隔离、返回后刷新）；
- 新增 `/hypertension-science/` 静态微站 6 个文件（12 期、互动小测、小工具、进度）；
- PWA `navigateFallbackDenylist` 同时放行糖尿病/高血压两条微站路径，预缓存两个微站；
- 功能回归门禁新增高血压卡片、`hypertension-science` 标记、6 个静态文件和 SW 预缓存检查；
- 患者端单测增加到 47 个；本地双微站集成 QA 18/18、生产回归 28/28。

## 2026-12-24 · 患者端既有功能回归门禁

- 恢复患者端“我的用药”常用药快捷下拉：糖尿病 8 项、高血压 9 项、高脂血症 8 项，以及“自定义药物（手动填写）”；
- 选择预设药自动带出示例剂量/单位/频次，名称与剂量仍可修改；
- 新增 `apps/patient-app/scripts/check-feature-regression.mjs`：检查用药下拉、互动学习、家庭血糖柱状图、趋势标签、最新膳食 PDF 等既有功能；
- `npm run build` 现在自动运行功能回归门禁；`npm run check:live-features` 检查生产资源；
- 新增 `docs/135-patient-feature-regression.md` 固定发布前核验清单，防止旧分支 bundle 覆盖导致功能丢失。

## 2026.12.22 · 可移植安装包

- 生成独立源码安装包，包含当前患者端、医护端、管理后台、第三方合作方端与 NestJS API；
- 使用 Docker Compose 一键安装：`postgres:16-alpine` + Node 22 API 构建 + Nginx 前端镜像；
- 四个前端入口：患者端 8080、医护端 8081、管理后台 8082、合作方端 8083；
- 包含 Prisma schema/迁移、配置、规则引擎包、合成演示种子、`install.sh`、`.env.portable.example`；
- **不包含**知识库服务/内容/数据、知识运营台、数据大屏、Android 原生工程、生产数据、备份、密钥、`node_modules`、构建产物、Git 历史；
- Nginx 便携配置对 `/sw.js` 设置 `no-store`，患者端 PWA `/diabetes-science/` 回退排除与预缓存保留；
- 新增 GitHub 维护说明：README、README-PORTABLE、SECURITY、CONTRIBUTING、NOTICE、FEATURES、ARCHITECTURE。

### 本包包含的最新系统修复

- 2026-12-21：血糖趋势柱值/日期两行，固定标签高度，柱体基线一致；
- 2026-12-21：恢复“糖尿病防控 12 期 · 继续互动学习”首页卡片与 `/diabetes-science/`；
- 2026-12-20：学习微站 PWA denylist/precache；`sw.js` no-store；
- 2026-12-19：家庭健康血糖改为最近 7 次柱状图（时点配色、异常边框）；
- 2026-12-18：膳食处方按当前患者数据重新生成；身份不一致拒绝保存；单页可执行膳食 PDF；患者端响应式适配。

### 验证范围

- 源码构建/单元测试（API、患者端、医护端）在生成环境中执行；详见交付说明；
- 便携 Docker Compose 构建需在安装 Docker 的目标服务器执行（生成环境无 Docker daemon，未实机起容器）；
- 知识库未包含：依赖 `KB_SERVICE_URL` 的营养/膳食生成与知识检索需外接服务后再验收；
- 真实生产账号、短信网关、HTTPS/域名、外部 HIS/医保/支付未在本包内配置或验证；
- 2026-12-22：GitHub Actions 的 API job 补上 `prisma generate` 步骤，并同步 `apps/api/package-lock.json` 到 npm 10 可用的锁定版本（此前 CI 因未生成 Prisma Client/锁文件不一致失败，不影响已上传源码文件完整性）。

## 历史参考

完整历史功能与验收记录属于内部开发台账，未随本安装包分发。当前能力以 `docs/FEATURES.md` 与源码为准。
