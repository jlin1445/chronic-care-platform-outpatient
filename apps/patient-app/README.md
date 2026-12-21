# P3 患者端 App（App 优先，H5 同构建）

React 19 + Vite + TypeScript 的患者端 App。当前以 PWA/移动 Web 运行，`capacitor.config.ts` 已就绪，后续可加 Android/iOS 壳；同一份 `dist` 就是 H5。微信小程序不共享 React DOM，后续按同一 API 契约单独适配。

## 已跑通流程

```text
手机号 OTP 登录
  → 知情同意
  → 首页（最近血压、近 30 天趋势）
  → 血压/血糖/体重记录
  → 服务端规则评估 / 离线本地安全网
  → S0 一键 120 / S1 当日关注
  → 趋势
  → 本机消息
  → 健康生活（饮食/运动/烟酒/睡眠/压力/目标）
  → 我的 → 第三方健康管理服务单独授权/撤回
  → 我的（基础档案、BMI 趋势、用药清单、同意、数据权利、离线队列）
  → 退出登录 / 换患者隔离
```

## 运行

先启动 API：

```powershell
cd ../api
npm run api:build
npm run api:start
```

再启动 App：

```powershell
cd apps/patient-app
npm install
npm run dev
```

打开 `http://127.0.0.1:5173`。

默认 API 使用**同源 `/v1`**：

- 开发：Vite 把 `/v1` 代理到 `http://127.0.0.1:3000`；
- preview：同样代理；
- 生产：Nginx/Caddy 把 `/v1` 反代到 API。

只有 API 在不同源（如 Capacitor 壳）时才需要覆盖：

```powershell
$env:VITE_API_BASE_URL = "https://api.example.com/v1"
npm run dev
```

生产必须 HTTPS。

## 手机测试（稳定域名）

稳定站点已部署在 NAS920 上，手机打开：

**https://care.jlin10254.ccwu.cc**

源站：

```text
DS920+ / 192.168.31.243
/volume1/docker/chronic-care
Docker Compose: api + web + db + cloudflared
```

本机只用于开发预览：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File `
  'D:\AI Harness\慢病协同管理平台\scripts\start-local-dev.ps1'
```

注意：

- 患者站点为公开 H5/PWA，不再使用邮箱 Access；医护/管理/合作方站点仍受 Access 邮箱策略保护；
- Access 之后仍使用固定 OTP `123456`，只放合成数据；
- NAS 管理端口 5000/5003 不要暴露公网；
- 本机不要再启动同一个 `chronic-care` tunnel。

完整步骤：[docs/17-phone-test-cloudflare.md](../../docs/17-phone-test-cloudflare.md)。

## 演示账号

- 患者 1：`13800000001`（张*，首次登录需同意）
- 患者 2：`13800000002`（李*，已有同意）
- OTP：`123456`

## 测试

```powershell
npm run test       # Vitest 纯逻辑：31 个
npm run test:e2e   # Playwright + 本机 Chrome + 真实 API：6 个（患者 3 / 管理 1 / 合作方 2）
npm run build      # tsc + vite build
npm run pwa:check  # 检查 manifest/icons/service worker/app-shell precache
```

E2E 覆盖：

- 登录 → 同意 → 首页
- 正常血压 → 结果
- `185/115 + 胸痛` → S0 + `tel:120`
- 血糖 `3.2` → S1
- 趋势 / 消息
- 断网记录 → 离线保存 → 联网同步
- 退出登录 → 换患者 → 本地缓存/消息/队列隔离

截图证据：

- [01-home.png](screenshots/01-home.png)
- [02-record.png](screenshots/02-record.png)
- [03-s0-result.png](screenshots/03-s0-result.png)
- [04-trends.png](screenshots/04-trends.png)
- [05-messages.png](screenshots/05-messages.png)
- [06-profile.png](screenshots/06-profile.png)
- [07-pwa-offline.png](screenshots/07-pwa-offline.png)（断网刷新后的 PWA 壳）
- [08-cloudflare-phone.png](screenshots/08-cloudflare-phone.png)（Cloudflare 公网 HTTPS 下的手机视口）
- [09-stable-domain-profile.png](screenshots/09-stable-domain-profile.png)（稳定域名 `care.jlin10254.ccwu.cc` 下的“我的”页）

## PWA / H5

已接入 `vite-plugin-pwa`：

- 生产构建生成 `dist/manifest.webmanifest`、`dist/sw.js`；
- service worker 只预缓存 App 壳/静态资源，**不缓存 `/v1` API 响应**；
- 浏览器支持 `beforeinstallprompt` 时，“我的”页显示“安装到手机”；
- 已用本机 Chrome 验证：service worker 注册成功，断网后刷新仍能打开登录页。

本地验证 PWA：

```powershell
npm run build
npm run preview
```

打开 `http://127.0.0.1:4173`，在 DevTools → Application 查看 Manifest/Service Worker。

H5 部署要点：

- `dist/` 作为静态站点；
- 配置 SPA fallback，所有前端路由回 `index.html`；
- 生产必须 HTTPS；
- `VITE_API_BASE_URL` 默认 `/v1`，由 Nginx/Caddy 反向代理到 API；
- 如果 API 不同源，再设置完整 HTTPS URL，并处理 CORS。

Capacitor：

- `capacitor.config.ts` 已配置 `appId=com.chroniccare.patient`、`webDir=dist`；
- 当前环境没有 Java/Android SDK/Xcode，**未生成/编译 Android/iOS 工程**；
- 有工具链后：安装 `@capacitor/android`/`@capacitor/ios`，执行 `npx cap add android` / `npx cap add ios`，再 `npm run build && npx cap sync`。

## 微信小程序适配策略

- 保留现有 `apps/patient-miniprogram` 作为可运行参考，不把 React DOM 搬进小程序。
- 小程序只复用：API 契约、字段/单位/规则、页面信息架构、错误码。
- 适配顺序：App 稳定 → H5 验证 → 微信小程序重写壳层；业务规则仍以 API 规则引擎为准。
- 本地安全网（S0/S1）与离线队列逻辑需在小程序侧用等价实现，测试向量保持一致。

## 明确未完成

- 未生成原生 Android/iOS 工程；未做应用商店签名/打包。
- H5 尚未部署到正式域名；当前只做本地/隧道验证。
- 未接微信 `wx.login`；当前是手机号 OTP 演示。
- 基础档案、体重记录和 BMI 趋势已做；年龄为自报，未从出生日期推算，也未做营养处方。
- 未接医护消息 API；消息页是本机演示消息。
- 未做检验单上传/OCR。
- 未做读屏实测、真机性能测试。
- 临床文案仍需本地临床委员会签批。
- 当前字段加密是演示级；生产必须 KMS/字段级加密。
## 健康管理师消息

患者端“消息”页展示合作方健康管理师的建议与关怀，可直接回复。该沟通仅限生活方式和随访，不替代诊疗。
## 已读回执

打开“消息”页或点击“全部已读”后，系统会向对应合作方健康管理师发送“患者已读回执”。
## 第三方健康管理授权

在“我的 → 第三方健康管理服务”中授权后，合作方健康管理师可查看姓名、性别、年龄、联系方式和基本健康情况。未授权时不展示身份信息，也不能进行消息沟通。
## 基础档案共享

授权第三方健康管理后，合作方健康管理师可查看与沟通相关的基础档案；病历、用药、检验、预警仍不共享。