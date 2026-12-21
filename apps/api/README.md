# P2 API skeleton

NestJS + TypeScript 的可运行垂直切片：

```text
患者 OTP 登录
  → 查看/签署 care consent
  → 新增血压/血糖记录
  → 规则评估
  → 生成 S0/S1 预警
  → 医护认领/关闭
  → 审计日志
```

## 运行

```powershell
cd apps/api
npm install
npm run build
npm run start
```

健康检查：

```text
GET http://127.0.0.1:3000/v1/health
```

默认端口 `3000`，可通过 `PORT` 覆盖。

> P2 使用 NestJS Express adapter（文件上传用 multer）先跑通链路；Fastify 切换留到性能/插件需求明确后，不影响领域代码。

## 开发登录

当前是 **dev-only OTP stub**。`JWT_ACCESS_SECRET` 未设置时使用代码内默认值，生产必须通过环境变量覆盖：

- OTP：`DEV_OTP`，默认 `123456`
- 患者：`13800000001`（张*，无初始同意）、`13800000002`（李*，已有同意）
- 医生：`13900000001`
- 机构管理员：`13900000002`

> 生产必须替换为真实短信/OTP 服务，并加限流、过期、尝试次数、防枚举；不能把 `123456` 带到生产。

## 测试

```powershell
npm run test:e2e          # 内存后端
npm run test:e2e:prisma   # 真实 PostgreSQL/Prisma 后端
```

两套后端共用同一批 45 个 e2e 测试；当前均已通过。覆盖：

- 登录/OTP/未认证
- 同意前禁止写入
- 正常血压/S1/S0 血压
- 低血糖/严重低血糖
- 参数校验/幂等
- 趋势
- 医护工作台/认领/关闭
- S0 升级策略/事件型通知 outbox/常驻 worker
- 患者用药清单/停用/医护 360
- 患者基础档案（年龄电话/身高体重/BMI/吸烟饮酒/过敏/家族史）
- 独立体重记录/BMI 趋势/药物-过敏提示
- 体重变化 ≥5% 的 S2 随访预警（30 天内去重）
- S2 随访闭环：认领、随访方式/结果、下次随访、关闭
- 体重变化 5%/30 天、去重 30 天、S2 SLA 72 小时由 tenant 配置驱动
- S2 逾期自动分配值班医生，常驻 worker + 手动扫描
- 管理员归档/批量恢复、审计导出、规则配置只读概览
- 患者健康生活方式周打卡（不进入临床预警）
- 第三方健康管理机构 API Key、服务分配、partner_service 授权、生活方式只读、服务记录与升级
- 合作方 API Key 轮换、机构停用/启用、服务分配暂停/恢复
- 合作方服务月报（服务患者、记录、结果、升级处理、打卡触达）
- 合作方人员账号：手机号 OTP 登录、服务记录归属、人员维度月报、停用/启用
- 合作方月报 CSV（汇总/人员/服务明细/升级明细）
- 合作方个人服务名单（服务分配可绑定具体人员）
- 合作方机构管理员自助分配；人员月报个人口径
- 医护发起合作方服务申请，合作方机构管理员接单/拒绝，医护撤回/完成
- 站内待办通知：服务申请状态变化、新分配对象、合作方升级、授权变化
- 未读数、全部已读、30 秒客户端轮询
- 机构人员账号创建/停用；OTP 请求/验证限流与 UAT 白名单
- 短信 OTP Webhook 适配（未配置时仅允许 UAT 白名单）
- 患者预开户邀请码与一次性激活（无需短信）
- 患者手机号+密码登录、首次设置密码、一次性重置码
- Excel/CSV 批量患者预开户（单批 200 行）
- 患者邀请码撤销、邀请列表与状态
- 机构人员邮箱、医护 Access 入驻名单、状态跟踪、Cloudflare Access API 同步
- 管理计划：草稿、医师签名、版本替代、患者只读生效版本
- 管理员设置医护初始密码；医护手机号+密码登录
- 登录后自助修改密码；改密/重置后撤销旧 token
- 退出所有设备（tokenVersion）
- 登录审计：成功/失败/限流、Cloudflare 真实 IP/UA、连续失败告警、CSV 导出
- 管理后台密码登录；运维一次性 setup token 初始化密码
- 合作方人员密码登录；管理员生成一次性重置码；成员重置/自助改密
- 医护处理合作方升级并可转随访
- 随访记录/下次随访
- 审计
- 患者/医护角色隔离
- 跨 tenant 拒绝
- 文件类型/大小/哈希

## 数据层：内存 / Prisma 双后端

`StoreService` 是异步 facade，按 `PERSISTENCE` 选择后端：

| 模式 | 用途 | 命令 |
|---|---|---|
| 默认（内存） | 快速跑 45 个 e2e，不依赖数据库 | `npm run test:e2e` |
| `PERSISTENCE=prisma` | 真实 PostgreSQL/Prisma 仓储 | `npm run test:e2e:prisma` |

Prisma schema：[../../prisma/schema.prisma](../../prisma/schema.prisma)  
初始迁移：[../../prisma/migrations/20261031000000_init/migration.sql](../../prisma/migrations/20261031000000_init/migration.sql)

## PostgreSQL 本地流程

```powershell
# 1) 启动 PostgreSQL（有 Docker 时）
docker compose -f ../../docker-compose.yml up -d postgres

# 2) 设置连接串（按实际环境改）
$env:DATABASE_URL = "postgresql://chronic:change-me@localhost:5432/chronic?schema=public"

# 3) 建表 + 导入演示数据
npm run db:migrate
npm run db:seed

# 4) 用 Prisma 后端启动 API
$env:PERSISTENCE = "prisma"
npm run start

# 5) 真实 DB 上跑同一批 45 个 e2e
npm run test:e2e:prisma
```

> `db:seed` 会清空当前 schema 的演示数据后重建；只用于本地/测试，不要对生产库执行。  
> 当前环境已验证：本地 PostgreSQL 18.4、`chronic_test` schema、迁移已应用、45 个 e2e 在 Prisma 后端全部通过。

## 关键文件

```text
src/auth/          OTP + JWT
src/common/        AuthGuard / RolesGuard / exception filter
src/config/        加载 platform-defaults + tenant config
src/patient/       患者档案、同意、测量、趋势、文档
src/clinician/     工作台、预警、随访入口、患者 360
src/rule/          血压/血糖/SpO2 规则
src/store/         异步 facade + MemoryStore + PrismaStore
src/audit/         审计查询
src/seed.ts        Prisma 演示数据 seed
test/              45 个 e2e 测试（内存 + Prisma 共用）
```

## 明确未完成

- Redis/MinIO 实际接入（目前只有 Compose 配置）；
- 真实短信 OTP、MFA、refresh token；
- 文件对象存储/病毒扫描/签名 URL（当前仅校验 MIME/大小/sha256，解密/存储为 dev stub）；
- 真实字段级加密/KMS（当前 `phoneEnc/nameEnc` 为 UTF-8 bytes，仅演示）；
- 患者端/医护端 UI；
- 临床签批、数据控制者协议、等保正式定级。
