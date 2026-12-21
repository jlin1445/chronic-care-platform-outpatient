# 顺心健康 · 慢病协同管理平台（可移植安装包）

> 患者端 + 医护端 + 系统管理后台 + 第三方合作方端 + 统一 API  
> 版本：`2026.12.22`  
> 技术栈：NestJS + Prisma/PostgreSQL + React/Vite PWA + Nginx；Docker Compose 一键启动。

本仓库是**可移植源码安装包**：包含目前在用的患者端、医护端、管理后台、第三方合作方端及 API 源码、Prisma 迁移、合成演示种子和 Docker 配置。可在安装 Docker 的 Linux 服务器、云主机、macOS 或 Windows（Docker Desktop + WSL/Git Bash）上启动。

---

## 1. 包含什么

```text
apps/api                 NestJS 统一 API（患者/医护/管理/合作方/知识适配/审计等）
apps/patient-app         患者端 PWA（React + Vite + Capacitor；含糖尿病 12 期互动微站）
apps/clinician-app       医护端（Web + 手机端构建）
apps/admin-app           系统管理后台（静态零构建）
apps/partner-app         第三方合作方端（Web + 手机 PWA）
prisma                   Prisma schema + 全部迁移
config                   默认租户/机构/规则配置
packages/rule-engine     规则目录与规则校验包
seed                     合成演示种子（非真实患者数据）
deploy/portable          Dockerfile / Nginx 配置
docker-compose.portable.yml
install.sh
.env.portable.example
docs/                    部署、功能、安全与维护说明
```

### 明确不包含

```text
知识库服务与知识库数据（services/kb-*、kb-admin、慢病/生活方式/运动/膳食 KB）
生产数据库、患者数据、账号数据、上传文件、审计数据
.backup / 历史发布包 / NAS 备份 / 运维凭据 / Cloudflare 配置
生产 .env、API Key、Token、证书、对象存储密钥
node_modules、dist、Android 原生工程、构建缓存、日志
.git 历史
```

**关于知识库依赖**：本包不携带知识库服务与知识库内容。核心的档案、记录、趋势、预警、随访、计划、转诊、家庭健康、管理后台、合作方协作和互动学习静态微站不依赖它；但依赖 `KB_SERVICE_URL` 的医护端知识检索、患者教育推荐、营养/膳食处方**生成**，需要你自行接入合规的知识服务或关闭相关入口。静态的 12 期糖尿病互动学习微站随患者端包含，属于患者教育静态页面，不是知识库服务。

**关于数据**：包内没有任何生产/系统数据。`seed/` 只有在安装时显式启用 `INSTALL_DEMO_DATA=1` 才会写入新数据库，内容是合成演示数据。正式环境请设为 0。

---

## 2. 已实现功能

### 患者端

- 手机号密码/OTP/微信 H5 登录、知情同意、基础档案；
- 血压（多次读数/测量场景/服药状态/症状）、血糖（时点、单位校验）、体重/BMI、腰围、血氧、症状、用药、生活方式记录；
- 检验/报告上传、医护核对与结构化检验；
- 趋势：血压双柱、血糖最近 7 次柱状图（时点配色、值/日期两行、固定基线）、体重/BMI、全部健康数据表、筛选与 CSV 导出；
- 管理计划、随访任务、复测任务、健康行动打卡、生活方式处方、膳食处方查看与最新个性化 PDF；
- 家庭健康管理与家庭健康时间线（含量血糖柱状图）、家庭提醒/鼓励/家庭任务；
- 转诊、服务预约、消息、医护团队、合作方建议、授权与数据导出；
- “糖尿病防控 12 期”首页卡片及 `/diabetes-science/` 互动微站（已读进度、开始/继续互动学习、PWA 离线预缓存）。

### 医护端

- 工作台、S0–S3 预警认领/暂缓/升级/关闭与规则依据；
- 患者列表（我负责/共管/授权范围）、患者 360；
- 管理计划草稿/签名/版本，指南路径预览，首次随访与自动续排；
- 随访记录、随访缺口、任务中心、检验核对、数据导入；
- 转诊双向闭环、转机构交接小结/资料包/签收；
- 健康趋势、用药/检验、营养/膳食草案、生活方式处方、患者教育反馈；
- 合作方服务申请、建议审核、低评分回访、通知、账号/排班。

### 系统管理后台

- 机构树（行政/业务）、机构目录与资料复核、机构 Logo/名称；
- 人员、资质、角色、账号、机构绑定、患者开户/绑定/转机构/批量分配；
- 管理计划/路径、规则与阈值、内容、服务包、合作方管理；
- 区域/机构驾驶舱、指标口径、小样本抑制、演示模式；
- MFA/TOTP、会话隔离、审计、导出审批、登录风险、Break-glass 安全事件；
- 共享协议/患者主索引、集成 API Key、Outbox/FHIR、数据外发；
- 家庭管理、应用版本、维护/备份/恢复演练。

### 第三方合作方端

- 合作方成员登录/机构 API Key、分配患者（同意/范围校验）；
- 只读生活方式摘要、电话/消息/教育记录、下次随访、升级医护；
- 服务申请接单/分配、机构成员与患者分配、暂停/终止；
- 月度服务报告、CSV、应用内通知；Web、手机 PWA。

### 统一 API 与平台能力

- NestJS API，内存/Prisma 双后端（便携安装使用 Prisma + PostgreSQL）；
- 多租户/机构范围、医护患者范围、共管授权、患者同意、Break-glass；
- TOTP MFA、审计、导出审计/水印、异步导出 worker、限流；
- 数据导入、FHIR CapabilityStatement/Patient/$everything、Outbox、集成 API Key；
- 生活方式/膳食知识适配（外部 KB 可选）、单页可执行膳食 PDF 生成器；
- 应用内更新、离线/弱网、响应式、PWA Service Worker。

详细功能和边界见 [docs/FEATURES.md](docs/FEATURES.md)。近期版本修复见 [CHANGELOG.md](CHANGELOG.md)。

---

## 3. 快速启动

要求：Docker Engine 24+ / Docker Desktop；Docker Compose v2；至少 4 GB 内存；首次构建可访问 Docker Hub 与 npm registry。

```bash
tar -xzf chronic-care-platform-portable-20261222.tar.gz
cd chronic-care-platform-portable-20261222
sh install.sh
```

或 Windows 解压后使用 Git Bash/WSL 执行 `sh install.sh`。

安装脚本会生成随机数据库/ JWT/管理员密钥，构建镜像，启动 PostgreSQL 并执行 Prisma 迁移，按模式写入合成演示数据，创建首个机构管理员并等待 API 健康检查。

入口：

```text
患者端      http://localhost:8080
医护端      http://localhost:8081
医护手机端  http://localhost:8081/m/
管理后台    http://localhost:8082
合作方端    http://localhost:8083
合作方手机  http://localhost:8083/m/
API 健康    http://127.0.0.1:3000/v1/health
```

`install.sh` 为首次演示安装默认生成 `.env`，并随机生成管理员密码（安装结束打印）。**演示模式只能用于本地验收，不能用于真实患者。**

更多配置、生产模式、数据持久化、升级、备份见 [README-PORTABLE.md](README-PORTABLE.md)。

---

## 4. 生产上线最低要求

- 复制 `.env.portable.example` 为 `.env`，修改所有密钥；`INSTALL_DEMO_DATA=0`，真实短信网关或 `OTP_MODE=webhook`，关闭 `DEV_OTP`；
- 首次创建管理员后把 `BOOTSTRAP_ADMIN=0`，并立即修改初始密码；
- 反向代理启用 HTTPS、访问控制；不要直接把 3000/8080–8083 暴露到公网；
- 配置数据库备份、日志/审计留存、密钥轮换、告警；
- 按适用法律与机构制度完成等保、临床/药事/法务与隐私审查；
- 本系统是健康管理/协同工具，**不诊断、不自动处方、不自动调药**；不要将其宣传为互联网医院、医疗器械或替代医生；
- 真实患者数据与演示库物理隔离；本包默认没有真实数据。

---

## 5. 本地开发/维护

无需先起 Docker 即可分别构建与测试：

```bash
npm run api:install && npm run api:build && npm run api:test
npm run patient:install && npm run patient:build && npm run patient:test
npm run clinician:install && npm run clinician:build && npm run clinician:build:mobile && npm run clinician:test
```

首次运行 `npm run ...:install` 会安装依赖，耗时取决于网络。也可以 `docker compose -f docker-compose.portable.yml build` 单独构建镜像。开发时请先看 [CONTRIBUTING.md](CONTRIBUTING.md)。

包内主要目录：

```text
apps/api/src                NestJS 控制器/服务/网关/守卫
apps/api/src/store          内存 + Prisma 双后端
apps/patient-app/src/pages  患者端页面
apps/clinician-app/src/pages 医护端页面
apps/admin-app              /admin 静态源码
apps/partner-app            /partner 静态源码
deploy/portable             便携 Dockerfile/Nginx
prisma/migrations           数据库迁移
```

---

## 6. GitHub 上传/维护提示

- 上传前不要将本地 `.env`、数据库 volume、备份、截图/日志或 secrets 加入 Git；
- `.gitignore` 已忽略 `.env`、依赖、构建产物、日志与本地数据；`.dockerignore` 控制构建上下文；
- **本包尚未附带开源许可证**（LICENSE）。公开上传前，请由项目权利人决定并添加合适的许可证；在此之前默认保留所有权利。品牌、专利架构声明与第三方内容请保留 [NOTICE.md](NOTICE.md)；
- 推荐分支保护 + CI：先运行 `npm run test:apps`（见 package.json），再检查患者端构建产物中 `dist/diabetes-science/` 存在；
- 提交改动请先读 [docs/FEATURES.md](docs/FEATURES.md) 的边界与 [CHANGELOG.md](CHANGELOG.md) 的回归清单。

---

## 7. 相关文档

- [README-PORTABLE.md](README-PORTABLE.md)：服务器/云端部署、生产模式、数据持久化、更新、备份；
- [docs/FEATURES.md](docs/FEATURES.md)：当前系统能力与不包含范围；
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：代码与数据流地图；
- [SECURITY.md](SECURITY.md)：安全策略、部署边界、报告问题；
- [CONTRIBUTING.md](CONTRIBUTING.md)：贡献流程；
- [CHANGELOG.md](CHANGELOG.md)：2026-12-22 安装包说明与最近功能变更；
- [NOTICE.md](NOTICE.md)：品牌、专利架构声明、第三方依赖与内容提示。

---

**顺心健康 · 慢病协同管理平台**  
基于浙江大学 CN112397173A “一种面向多病种的慢病协同管理系统” 架构研发。
