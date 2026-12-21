# 可移植部署手册

本文件对应 `docker-compose.portable.yml` + `install.sh`。  
适用：Linux 服务器、云主机、macOS、Windows Docker Desktop。安装包是**源码构建包**，不是离线预构建镜像包。

## 1. 包内容

```text
apps/api                  NestJS API + Prisma + 种子/管理员引导
apps/patient-app          患者端 PWA（含 public/diabetes-science 微站）
apps/clinician-app        医护端 Web + 手机端构建
apps/admin-app            系统管理后台静态源码
apps/partner-app          第三方合作方端 Web + 手机 PWA
prisma                    schema、迁移
config                    平台/租户配置
packages                  规则引擎包
seed                      合成演示数据
deploy/portable           api/web Dockerfile 与 Nginx 配置
docker-compose.portable.yml
install.sh
.env.portable.example
```

**不包含**：

- `services/kb-service`、`kb-admin` 及任何慢病/生活方式/运动/膳食知识库内容或数据；
- 生产数据库、患者/账号数据、上传文件、审计数据、备份；
- 生产 `.env`、JWT/数据库/管理员/API/Cloudflare/NAS 密钥；
- `node_modules`、`dist`、Android 工程、日志、`test-results`；
- `.git` 历史。

> 没有知识库时，核心管理、记录、趋势、预警、随访、家庭、转诊、管理后台、合作方协作可用。医护端知识检索、患者教育推荐、膳食/营养处方生成等依赖 `KB_SERVICE_URL` 的能力需自行接入外部知识服务；静态 12 期学习微站包含在本包中，不依赖 API。
>
> 安装包中仅有 `seed/` 的**合成演示数据**，没有任何真实/生产系统数据。

## 2. 环境要求

```text
Docker Engine 24+ 或 Docker Desktop
Docker Compose v2（docker compose）
bash/sh + curl
至少 4 GB 可用内存
至少 8 GB 可用磁盘（含镜像与数据库）
首次构建需访问 Docker Hub 与 npm registry
```

端口（默认，均可通过 `.env` 或 Compose 调整）：

| 服务 | 宿主端口 | 说明 |
|---|---:|---|
| 患者端 | 8080 | PWA / 患者 H5 |
| 医护端 | 8081 | Web（`/m/` 手机端） |
| 管理后台 | 8082 | 静态管理端 |
| 合作方端 | 8083 | Web（`/m/` 手机端） |
| API | 127.0.0.1:3000 | 仅本机监听默认 |
| PostgreSQL | 不映射 | 仅 Compose 内部 `db:5432` |

## 3. 首次安装

```bash
tar -xzf chronic-care-platform-portable-20261222.tar.gz
cd chronic-care-platform-portable-20261222
sh install.sh
```

脚本行为：

1. 没有 `.env` 时生成随机 `POSTGRES_PASSWORD`、`JWT_ACCESS_SECRET`、`JWT_REFRESH_SECRET`、`ADMIN_SETUP_TOKEN` 和随机演示管理员密码，并设为 `chmod 600`；
2. `docker compose -f docker-compose.portable.yml --env-file .env build`；
3. 启动 PostgreSQL，执行 `prisma migrate deploy`；
4. `INSTALL_DEMO_DATA=1` 时写入合成演示数据；
5. `BOOTSTRAP_ADMIN=1` 时调用 `dist/bootstrap-admin.js` 创建首个机构管理员；
6. 启动全部容器，等待 `http://127.0.0.1:${API_PORT}/v1/health`。

首次默认是演示模式。安装结束打印管理员的手机号和随机密码；请立即保存，不要提交 `.env` 到 Git。

### 演示模式

```env
INSTALL_DEMO_DATA=1
OTP_MODE=dev
DEV_OTP=123456
OTP_DEV_ALLOWLIST=13800000001,13800000002,13900000001,13900000002
ADMIN_PHONE=13900000002
```

演示患者验证码为 `123456`。**只能用于本地验收，不得用于真实患者。**  
默认 `.env` 中 `ADMIN_INITIAL_PASSWORD` 是安装脚本随机生成的；安装结束会打印。

## 4. 生产模式

首次安装前：

```bash
cp .env.portable.example .env
# 编辑 .env：至少替换所有密钥占位符
```

建议设置：

```env
POSTGRES_PASSWORD=<长随机值>
JWT_ACCESS_SECRET=<长随机值>
JWT_REFRESH_SECRET=<长随机值>
ADMIN_SETUP_TOKEN=<长随机值>
INSTALL_DEMO_DATA=0
BOOTSTRAP_ADMIN=1
ADMIN_PHONE=<机构管理员手机号>
ADMIN_INITIAL_PASSWORD=<至少 8 位初始密码，安装后立即更换>
ADMIN_NAME=机构管理员
OTP_MODE=webhook
S0_NOTIFICATION_MODE=webhook
S0_WEBHOOK_URL=<你的 S0 网关>
```

然后执行 `sh install.sh`。管理员创建成功后立即把 `BOOTSTRAP_ADMIN=0`，并轮换初始密码。

生产环境还必须：

1. 在反向代理层配置 HTTPS 与访问控制；不要将 API、管理后台或合作方端口直接暴露公网；
2. 用真实短信/OTP 网关，删除或停用 DEV_OTP；
3. 配置数据库和文件备份、监控、告警、审计留存；
4. 按适用法规与机构制度完成等保、临床、药事、法务、隐私审查；
5. 如需知识/膳食处方，配置外部 `KB_SERVICE_URL` 和相应知识服务；本包不携带知识库；
6. 不要把 `.env`、数据库 dump、上传文件提交到 GitHub。

可选开发者诊断模式（默认留空/禁用）：

```env
DEVELOPER_ACCESS_KEY=<openssl rand -hex 32 生成的值>
DEVELOPER_TOKEN_SECRET=<长随机值>
DEVELOPER_TOKEN_TTL_SECONDS=900
```

不要在生产环境随意开启。

## 5. 数据持久化与备份

数据库水位在 Docker volume：

```text
chronic-care-portable_chronic_pgdata
```

停止（保留数据）：

```bash
docker compose -f docker-compose.portable.yml down
```

删除数据（不可恢复）：

```bash
docker compose -f docker-compose.portable.yml down -v
```

备份数据库：

```bash
docker compose -f docker-compose.portable.yml exec -T db \
  pg_dump -U chronic -d chronic -Fc > chronic-$(date +%Y%m%d-%H%M%S).dump
```

恢复前先停 API/Web，确认目标库和备份文件；恢复后核对迁移版本与数据完整性再启动。生产环境请建立定时备份和恢复演练。

## 6. 更新源码

保留 `.env` 和 Docker volume，替换源码目录后执行：

```bash
docker compose -f docker-compose.portable.yml build
docker compose -f docker-compose.portable.yml up -d
```

API 容器启动命令会自动执行 `prisma migrate deploy`。更新前请备份数据库。  
如果本次更新涉及前端，请确认新的静态资源确实在容器中：患者端 `/diabetes-science/`、`/assets/*`；医护端 `/m/`；管理后台 `/`；合作方 `/m/`。旧 Service Worker/浏览器缓存可能导致暂时看到旧静态资源。

### 6.1 本地源码构建（可选择）

```bash
npm run api:install && npm run api:build && npm run api:test
npm run patient:install && npm run patient:build && npm run patient:test
npm run clinician:install && npm run clinician:build && npm run clinician:build:mobile && npm run clinician:test
```

各 app 是独立 npm 项目，`package-lock.json` 已随包提供。

## 7. 离线环境说明

Dockerfile 需从 Docker Hub 拉取 `node`、`nginx`、`postgres` 基础镜像，构建时还需 npm registry。完全离线环境请在有网机器提前拉取基础镜像并构建应用镜像，使用 `docker save` / `docker load` 传输；不要将含密钥的镜像推送到公共仓库。

## 8. 安全边界与已知事项

- 本安装包不含生产密钥；`.env.portable.example` 是占位模板；`install.sh` 会随机生成密钥；
- 默认 API 绑定 `127.0.0.1`；数据库不映射到宿主。生产部署建议再加一层 Nginx/Ingress/Cloudflare 等安全入口；
- 管理后台/演示 OTP 默认仅适合本地；
- 本包只做健康管理、协同、教育与流程支持，**不诊断、不自动开处方、不自动调药**；
- 知识库不包含，依赖外部 KB 的营养/知识相关功能需另行配置；
- Android 工程、数据大屏、知识运营台不在此便携包范围内；
- Docker 构建与 Compose 运行需要在目标服务器执行；发布前若没有 Docker 环境，可在目标机用 `docker compose config`/`docker compose build` 验证（本包的构建源文件与配置见发布说明）。

## 9. 故障排查

```bash
docker compose -f docker-compose.portable.yml ps
docker compose -f docker-compose.portable.yml logs -f api
docker compose -f docker-compose.portable.yml logs -f web
docker compose -f docker-compose.portable.yml logs -f db
```

- `api` 启动失败：查看日志是否为数据库连接/密码不匹配、迁移失败、JWT/数据库 env 缺失；
- 前端 404：确认 web 容器构建成功，端口为 8080–8083，且请求资源 hash 与构建产物一致；
- 管理后台登录：先用安装输出管理员手机号/密码；如需重置，按现有运维流程重新设置 `BOOTSTRAP_ADMIN`，仅首次/明确重置时使用；
- 学习入口消失：确认患者端构建时包含 `dist/diabetes-science/` 及 `src/pages/HomePage.tsx` 中的 `#diabetes-series-title` 卡片；
- `docker compose` 不可用：安装 Docker Desktop/Engine 与 Compose v2。
