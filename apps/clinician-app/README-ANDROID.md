# 顺心健康医护端 Android APP

基于现有医护端 React/Vite 手机版生成的独立 Android 安装包，与患者端、管理后台、合作方端共用同一生产 API 和数据库。

## 1. 基本信息

```text
应用名称：顺心健康医护端
包名：com.chroniccare.clinician
版本：4.5.1（versionCode 42）
最低 Android：6.0（API 23）
目标 Android：15（API 35）
API：https://care.jlin10254.ccwu.cc/v1
```

APK：

```text
D:\AI Harness\backups\clinician-app\顺心健康-医护端-V4.5.1-20261120.apk
```

SHA256：

```text
81272F2BCF4793E9E11E7AAE6B2C84A5616B716341D0BE0965C98C9DFE9C2BAE
```

## 2. 登录与数据联动

- 使用网页端医护工作台相同的手机号和密码；
- 登录接口：`POST /v1/auth/password/login`；
- APP 只允许 `gp`、`specialist`、`org_admin` 角色登录；
- 登录后直接读取同一生产 API 的工作台、预警、患者 360、随访、转诊、交接和合作方数据；
- 没有独立后端、独立数据库或本地业务数据副本。

APP 通过公开患者 API 域名访问后端，不依赖医护网页子域的 Cloudflare Access 浏览器会话；访问控制由医护 JWT 和 API 角色守卫完成。

## 3. 原生适配

- Android 独立图标、启动页、状态栏品牌色；
- 原生返回键：页面内返回，首页再次返回退出；
- 原生环境使用 Hash 路由；
- 原生文件导出使用 Android 分享面板：预警历史 CSV、审计 CSV、交接资料包 ZIP、患者报告；
- 竖屏、软键盘自适应、禁止明文 HTTP、关闭 Android 自动备份；
- 登录页品牌区域连续点击 7 次打开隐藏开发者诊断入口；
- 患者 360 已包含指南知识卡、管理计划草案和生活方式预填；预警详情已包含指南依据卡，支持引用到处置/随访备注和发送患者消息；登录页支持管理员重置码自助改密。

## 4. 开发者身份验证

入口：

```text
登录页连续点击“顺心健康医护工作台”品牌区域 7 次
```

验证：

```text
POST /v1/developer/verify
```

访问密钥由生产 API 的 `DEVELOPER_ACCESS_KEY` 校验，APK 内不保存密钥；成功后签发 15 分钟诊断令牌，只展示 APP 版本、运行平台、API、医护会话状态、服务端环境、租户、机构/中心数量、持久化方式和运行时长。

访问密钥与患者端共用同一份安全凭据，见：

```text
D:\AI Harness\backups\patient-app\开发者访问凭据.txt
```

## 5. 构建

前置：

```text
Node.js 20+
JDK 21
Android SDK 35 / build-tools 35.0.0
```

```powershell
cd apps\clinician-app
npm ci
npm run build:android
npx cap sync android
cd android
.\gradlew.bat assembleRelease
```

产物：

```text
android\app\build\outputs\apk\release\app-release.apk
```

Android 构建配置：

```text
vite.android.config.ts   base=/，输入 index.android.html，输出 dist-android
capacitor.config.ts      webDir=dist-android
.env.android             VITE_API_BASE_URL=https://care.jlin10254.ccwu.cc/v1
```

`.env.android` 必须通过 `vite build --mode android` 加载；`build:android` 脚本已包含该参数。

## 6. 签名与升级

医护端与患者端使用同一 release 签名证书：

```text
D:\AI Harness\backups\android-signing\shunxin-patient-release.jks
证书 SHA-256:
e8ca9ca7b0509c7c8628d7e153e0f810b58a9668ab3e76e9091b5f76b7e73028
```

本机构建使用：

```text
apps/clinician-app/android/keystore.properties
apps/clinician-app/android/keystore/shunxin-clinician-release.jks
```

两者已被 `.gitignore` 排除，不会进入源码包。后续升级必须使用同一证书，并递增 `versionCode`。

## 7. 验证情况

```text
Gradle release 构建成功
APK v1 + v2 签名校验通过
package=com.chroniccare.clinician
versionName=4.1.0
应用标签=顺心健康医护端
API 基址已打入 APK
生产开发者验证 + 诊断接口通过
登录请求到达生产 API（错误密码返回 401，无 CORS 失败）
医护端 8 个单元测试通过
```

当前没有连接 Android 真机或模拟器，因此未执行实际安装、医护账号登录、预警处置和患者 360 点击测试。首次验收建议在手机上完成：安装、登录、查看工作台、打开患者 360、下载一份交接资料包。

## 8. 边界

```text
不含推送通知；预警/消息需打开 APP 或进入页面刷新
不含应用商店上架；直接安装 APK
不含独立后端或本地数据库
导出文件通过 Android 分享面板保存
Token 仍保存在 WebView localStorage；高安全场景建议后续接入 Android Keystore
```
