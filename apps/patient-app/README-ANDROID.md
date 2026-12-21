# 顺心健康患者端 Android APP

这是基于现有患者端 React/Vite 应用生成的独立 Android 安装包。APP 不自带后端、数据库或患者数据，所有业务数据仍通过生产 API 与医护端、管理后台、合作方端实时联动。

## 1. 基本信息

```text
应用名称：顺心健康
包名：com.chroniccare.patient
版本：4.4.2（versionCode 33）
最低 Android：6.0（API 23）
目标 Android：15（API 35）
Web 层：现有患者端 React/Vite + Capacitor 7
API：https://care.jlin10254.ccwu.cc/v1
```

APK：

```text
D:\AI Harness\backups\patient-app\顺心健康-患者端-V4.4.0-20261121.apk

SHA256：

```text
BB7BCC6169E4A2B84FF0FAA9400C36807E1F613AE87A01601B52E3559A91654A
```
```

## 2. 数据联动方式

```text
Android APP
  → HTTPS /v1
  → 生产 API（care.jlin10254.ccwu.cc）
  → PostgreSQL

医护端 / 管理后台 / 合作方端
  → 同一生产 API、同一数据库
```

APP 没有本地业务数据库，也不复制患者数据到独立后端。患者提交的血压、血糖、体重、症状、报告、授权、消息等记录；消息页支持查看医护消息并回复医护；基础档案新增现住址；登录支持手机号或身份证号；首页新增健康知识卡；教育卡支持有帮助/没看懂反馈；支持应用内检查更新、下载签名 APK 并调起系统安装器（需允许安装未知应用），进入现有 API 后，医护端患者 360、预警、随访和管理后台审计可以立即看到。

## 3. 安装

1. 将 APK 发送到 Android 手机。
2. 在系统设置中允许“安装未知来源应用”。
3. 点击 APK 安装。
4. 打开“顺心健康”，使用现有患者账号/手机号登录。

首次启动需要联网。APP 使用 HTTPS 访问生产 API；不要求用户安装浏览器插件或 PWA。

## 4. 已做的原生适配

- Android 独立启动图标和启动页。
- 原生返回键：页面内返回；首页再次按返回退出 APP。
- 状态栏品牌色和浅色文字。
- 原生文件保存/分享：健康报告、授权凭证、趋势 CSV、交接资料包通过 Android 分享面板保存或发送。
- 原生环境不注册 PWA Service Worker，避免 APK 内页面被旧缓存锁定。
- 页面路由在原生环境使用 Hash 路由，避免 WebView 刷新或返回时路径丢失。
- 竖屏、软键盘自适应、禁止明文 HTTP、关闭 Android 自动备份。
- 隐藏开发者诊断入口：登录页连续点击品牌图标 7 次；后端验证访问密钥后签发 15 分钟诊断令牌。

## 4.1 开发者身份验证

开发者模式不是固定密码，也不在 APK 中保存访问密钥。

```text
入口：登录页连续点击品牌图标 7 次
验证：POST /v1/developer/verify
凭据：DEVELOPER_ACCESS_KEY，由后端环境变量配置
令牌：HMAC-SHA256 签名的短期令牌，默认 15 分钟
范围：developer:diagnostics
```

验证成功后只显示：APP 版本、运行平台、API 地址、患者会话状态、API 版本、Node、租户、机构/中心数量、持久化方式、运行时长。不会调用患者数据、管理后台或合作方接口，也不会绕过患者权限。

生产 API 需要配置以下变量并重启 API：

```text
DEVELOPER_ACCESS_KEY=<openssl rand -hex 32 生成>
DEVELOPER_TOKEN_SECRET=<openssl rand -hex 32 生成>
DEVELOPER_TOKEN_TTL_SECONDS=900
```

`DEVELOPER_ACCESS_KEY` 为空时接口返回 `DEVELOPER_MODE_DISABLED`。连续失败受现有认证限流约束；密钥不会写入 APK、日志或源码。

## 5. 本地构建

### 5.1 前置

```text
Node.js 20+
JDK 21
Android SDK：platform 35、build-tools 35.0.0、platform-tools
```

设置环境变量（Windows PowerShell 示例）：

```powershell
$env:JAVA_HOME = "D:\AI Harness\toolchains\jdk21"
$env:ANDROID_HOME = "D:\AI Harness\toolchains\android-sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
```

### 5.2 构建

```powershell
cd apps\patient-app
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

如果项目位于含中文的 Windows 路径，`android/gradle.properties` 已设置：

```properties
android.overridePathCheck=true
```

### 5.3 API 地址

Android 构建使用 `.env.android`：

```text
VITE_API_BASE_URL=https://care.jlin10254.ccwu.cc/v1
```

切换到测试环境时，修改该文件后重新执行 `npm run build:android && npx cap sync android`。API 必须允许 `https://localhost` 的跨域请求；生产 API 已通过 CORS 预检验证。

## 6. 签名与升级

当前 APK 使用本地 release keystore 签名：

```text
D:\AI Harness\backups\android-signing\shunxin-patient-release.jks
D:\AI Harness\backups\android-signing\签名证书信息.txt
```

签名信息：

```text
alias: shunxin
证书 SHA-256:
e8ca9ca7b0509c7c8628d7e153e0f810b58a9668ab3e76e9091b5f76b7e73028
```

后续版本必须使用同一证书签名，否则 Android 会拒绝覆盖安装。每次发布新 APK 前：

```text
1. 增加 android/app/build.gradle 的 versionCode
2. 修改 versionName
3. 用同一 keystore 执行 assembleRelease
4. 备份 APK、versionCode、versionName 和签名证书
```

`keystore.properties`、`.jks`、`.keystore` 已被 `.gitignore` 排除，不会进入源码包。请将签名目录离线加密备份；丢失后无法对已安装用户做覆盖升级。

## 7. 验证情况

已完成：

```text
Gradle release 构建成功
APK v1 + v2 签名校验通过
package=com.chroniccare.patient
versionName=4.1.0
minSdk=23，targetSdk=35
应用标签=顺心健康
API 基址已打入 APK
生产 /v1/health 可访问
CORS 预检返回 204，允许 https://localhost
患者端 31 个单元测试通过
开发者服务 4 个单元测试通过
本地 /v1/developer/verify + diagnostics 联调通过
```

当前环境没有连接 Android 真机或模拟器，因此没有执行实际安装、登录和页面点击测试。首次交付建议在一台 Android 手机上完成：安装、登录、记录一次血压、查看趋势、导出 CSV、接收医护端反馈。

## 8. 边界

```text
不含推送通知；消息需打开 APP 后刷新/进入页面获取
开发者模式只做诊断，不提供患者数据或管理操作
不含应用商店上架；当前为直接安装 APK
不含独立后端或本地患者数据库
离线能力沿用现有患者端离线队列，不承诺完整离线使用
Token 当前仍保存在 WebView localStorage；高安全场景建议后续接入 Android Keystore/EncryptedSharedPreferences
```

生产使用前应完成机构对移动端的安全评审，包括设备锁屏、MDM/应用白名单、越狱/Root 检测策略、日志脱敏和患者知情同意。
