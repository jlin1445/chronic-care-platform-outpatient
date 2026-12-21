# 架构与代码地图

## 1. 运行拓扑

```text
Browser / PWA
  ├─ http://host:8080  → patient   (Nginx → /usr/share/nginx/html/patient)
  ├─ http://host:8081  → clinician (Nginx → /usr/share/nginx/html/clinician)
  ├─ http://host:8082  → admin     (Nginx → /usr/share/nginx/html/admin)
  └─ http://host:8083  → partner   (Nginx → /usr/share/nginx/html/partner)
        │  /v1/* same-origin reverse proxy
        ▼
    api (NestJS / Node 22, port 3000)
        │
        ▼
    db (PostgreSQL 16, internal 5432)
```

- `docker-compose.portable.yml`：`db`、`api`、`web` 三项服务；
- `web` 是一个 Nginx 镜像，4 个 server 监听 8080–8083，共用 `/v1` 代理到 `api`；
- `api` 启动命令先执行 Prisma 迁移，再启动 `dist/main.js`；
- 数据库只有 Docker volume，不在默认端口暴露；
- 对外 HTTPS 由部署方自己的反向代理/Ingress 负责，不在本包内提供 TLS 终止。

## 2. API 代码（`apps/api/src`）

| 模块 | 职责 |
|---|---|
| `patient/` | 患者档案、测量、趋势、任务、转诊、家庭、授权、导出 |
| `clinician/` | 医护工作台、患者 360、预警、管理计划、随访、交接、转诊、导入 |
| `admin/` | 机构、人员、患者、统计、大屏接口、共享协议、Break-glass、集成、导出审批 |
| `auth/` | 登录、OTP、MFA/TOTP、会话、账号 |
| `family/` | 家庭申请、成员、共享、家庭健康时间线、任务、鼓励 |
| `knowledge/` | 知识检索/适配、营养/膳食草案、PDF 生成 |
| `knowledge-admin/` | 知识运营（API 模块保留；本包不含 KB 服务/运营台） |
| `audit/`、`care-gap/`、`data-import/`、`monitoring/`、`notifications/` | 审计、指南缺口、数据导入、监控、通知 |
| `partner/`、`partner-suggestion/` | 合作方机构/成员/服务/建议 |
| `rule/`、`store/`、`common/` | 规则、双后端存储、守卫/权限/审计/组织范围 |

- 持久化：`PERSISTENCE=prisma` → PostgreSQL；本地可切 memory。
- 数据模型：`prisma/schema.prisma`；迁移 `prisma/migrations`。
- `apps/api/assets/NotoSansSC-Regular.otf` 是 PDF 中文字体，不依赖系统字体。

## 3. 前端代码

### 患者端 `apps/patient-app/src`

```text
App.tsx                       路由
pages/HomePage.tsx            首页（含糖尿病防控 12 期卡片）
pages/RecordPage.tsx          测量/症状/用药等记录
pages/TrendsPage.tsx          趋势（血压双柱、血糖柱状图）
pages/FamilyPage.tsx          家庭健康
pages/DietPlanPage.tsx        我的膳食处方
pages/LifestylePage.tsx       生活方式
pages/LifestylePrescriptionPage.tsx
pages/TasksPage.tsx / HealthActionsPage.tsx
pages/MessagesPage.tsx / ReferralsPage.tsx / DocumentsPage.tsx / ProfilePage.tsx
components/FamilyTrendChart.tsx / FamilyHomeCard.tsx / CareTeamCard.tsx
core/trend.ts                 buildBars / glucoseTimingClass
core/diabetesScience.ts       学习入口 URL/进度
public/diabetes-science/      12 期互动学习静态微站
styles.css                    PWA 响应式与图表样式
```

### 医护端 `apps/clinician-app/src`

```text
pages/WorklistPage.tsx / AlertDetailPage.tsx
pages/PatientsPage.tsx / PatientDetailPage.tsx
components/CarePlanPanel.tsx / NutritionPanel.tsx
components/HealthTrendPanel.tsx / CareGapPanel.tsx / ReferralPanel.tsx
pages/TaskCenterPage.tsx / HandoversPage.tsx / LabReviewPage.tsx / DataImportPage.tsx
pages/EducationFeedbackPage.tsx / NotificationsPage.tsx / AccountPage.tsx
vite.config.ts / vite.mobile.config.ts / index.mobile.html
```

### 静态端

- `apps/admin-app/{index.html,app.js,styles.css}`：管理后台，直接由 Nginx 提供；
- `apps/partner-app/{index.html,app.js,styles.css,mobile/,wechat-login*}`：合作方 Web/手机 PWA；
- `apps/admin-app`、`apps/partner-app` 都调用同源 `/v1`，不硬编码 API 域名。

## 4. 最近版本关键点（2026-12-18～21）

- **血糖柱状图**：`TrendsPage.tsx` 的 `.bar-wrap`/`.bar-label`；`styles.css` 固定 32px 标签高度、值/日期两行，柱基线一致；
- **家庭血糖柱状图**：`family.service.ts` 时间线返回 `context/evaluation`；`FamilyTrendChart.tsx` 支持 `glucose-bars` 最近 7 次、时点色、异常边框；
- **糖尿病互动学习**：`HomePage.tsx` 卡片 + `public/diabetes-science/` + `vite.config.ts` PWA denylist/precache；
- **膳食 PDF**：`knowledge.service.ts` 当前患者数据重新生成 + `diet-prescription-pdf.ts` 单页 PDF；
- **PWA Service Worker**：`deploy/portable/nginx.portable.conf` 对 `/sw.js` no-store；`vite.config.ts` 排除 `/diabetes-science/` fallback。

## 5. 数据与权限

- 患者基础档案/测量/检验/生活方式/用药 → 管理计划/任务/随访/预警 → 转诊/交接/家庭/合作方；
- 管理后台默认聚合/脱敏，不因机构层级自动获得 PHI；医护端 `PatientScopeGuard` 要求责任关系/有效共管/break-glass；
- 所有访问/导出/签名/状态变更写审计；
- 识别信息/健康信息不应写普通日志或提交到 Git；
- 本安装包只提供源码结构与合成种子；真实生产数据不得进入安装包。
