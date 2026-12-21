# P4 医护端工作台（React/PWA 版）

当前没有 Flutter/Android 工具链，先用 React + Vite + TypeScript 做**可运行的医护工作台**，把 S0/S1 处理闭环跑通；Flutter 原生医护端后续再做。

## 已实现

```text
医护 OTP 登录
  → 工作台（S0/S1/待处理/在管患者）
  → S0/S1 预警列表（按级别 + 时间排序）
  → 预警详情（规则/触发值/SLA/患者）
  → S0 升级值班（策略 + 事件）
  → 认领并记录处置
  → 关闭预警（结果 + 说明）
  → 患者 360（疾病/基础档案/BMI/健康生活方式/测量/预警/用药/同意，只读）
  → 新增随访（方式/结果/评估/计划/下次随访）
```

## 运行

先启动 API：

```powershell
Set-Location -LiteralPath 'D:\AI Harness\慢病协同管理平台'
npm.cmd run api:build
npm.cmd run api:start
```

再启动医护端：

```powershell
Set-Location -LiteralPath 'D:\AI Harness\慢病协同管理平台\apps\clinician-app'
npm.cmd install
npm.cmd run dev
```

打开 `http://127.0.0.1:5174`。

稳定 UAT 地址：

**https://clinician.jlin10254.ccwu.cc**

该地址已加 Cloudflare Access，先输入邮箱收验证码；当前策略只允许 `Jlin10254@gmail.com`。

默认 API 同源 `/v1`，Vite 代理到 `http://127.0.0.1:3000`。

## 演示账号

- 李医生：`13900000001`
- OTP：`123456`

患者端产生 S0/S1 后，医护工作台会出现预警。也可以直接用 API 造一条测试数据。

## 测试

```powershell
npm.cmd run build
npm.cmd run test
npm.cmd run test:e2e
```

当前：

- 8 个 Vitest：SLA/排序/触发值/疾病标签；
- 5 个 Playwright E2E：密码登录、管理维护页、管理计划创建/签名、发起转诊、真实 API 种子 S0 → 登录 → 升级值班 → 认领 → 关闭 → 患者 360 → 新增随访。
- API 侧同一测试集：55 个 e2e（内存 + Prisma 各 55）。

截图：

- [01-worklist.png](screenshots/01-worklist.png)
- [02-s0-alert.png](screenshots/02-s0-alert.png)
- [03-patient-360.png](screenshots/03-patient-360.png)
- [04-followup.png](screenshots/04-followup.png)
- [05-escalation.png](screenshots/05-escalation.png)

## 当前边界

- 这是 **Web/PWA 工作台**，不是 Flutter 原生 App。
- S0 的升级策略/事件、常驻 worker 和事件型通知 outbox 已实现；**原生推送/短信/电话供应商尚未接**，当前是 console/webhook 适配器，真实上线不能只依赖网页。
- 随访记录已接入；计划编辑、转诊、批量认领、审计查询还未接入。
- 页面是合成数据演示；不要录入真实患者信息。
- 跨机构/团队数据范围仍依赖 API 当前的单租户实现，生产需补 ABAC/RLS。
- 临床文案与阈值仍需本地临床委员会签批。

## 后续

1. 接管理计划/转诊 API；
2. 接 S0 原生推送/短信/电话供应商与值班表；
3. Flutter 原生医护端；
4. 与患者端联调真实预警 SLA 演练。



## 医护手机端（/m/）

同一套 React 页面和 API 同时提供：

```text
PC 医护端：/clinician/
手机医护端：/clinician/m/
```

手机端构建：

```powershell
npm.cmd run build:mobile
# 输出 apps/clinician-app/dist-mobile
```

部署：

```text
dist/        → /usr/share/nginx/html/clinician/
dist-mobile/ → /usr/share/nginx/html/clinician/m/
```

手机端特性：

```text
PWA 安装到主屏幕
底部导航
紧急调阅入口
通知未读数
与 PC 共用登录会话和 API 数据
```

nginx 需要：

```nginx
location = /m { return 301 /m/; }
location /m/ {
    try_files $uri $uri/ /m/index.html;
    add_header Cache-Control "no-cache" always;
}
```

## 患者移交

医护因岗位调整、休假、分工变化不再负责某患者时，可在患者 360 发起移交：

```text
患者 360
  → 移交患者
  → 选择同机构接收医护
  → 填写移交原因和交接说明
  → 接收医护在“移交”页确认接收
  → 责任医护变更为接收方
```

接口：

```text
GET  /v1/clinician/handovers
GET  /v1/clinician/handovers/candidates?patientId=
POST /v1/clinician/patients/:id/handovers
POST /v1/clinician/handovers/:id/accept
POST /v1/clinician/handovers/:id/reject
POST /v1/clinician/handovers/:id/cancel
```

规则：

```text
仅同机构全科/专科医护可作为接收人
同一患者同时只能有一条待接收移交
已有责任医护时，只有责任医护可以发起新的移交
接收后原医护移出患者列表、工作台和患者 360，仅保留移交记录；紧急情况可走 break-glass
接收时自动改派未关闭预警和原责任医护待随访
患者收到责任医护变更通知
```

PC 端和手机端共用同一接口和 `patient_handovers` 表，进入页面即可看到最新状态。
## 合作方接单回应

合作方接单后，患者 360 的合作方服务表显示健康管理师和“已接单”；医护可点击“确认合作”，合作方会收到“医护已确认合作方接单”通知。