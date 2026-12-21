# 顺心健康合作方 Android APP

基于现有合作方手机工作台生成的独立 Android 安装包。合作方人员使用网页端同一手机号和密码登录，与医护端、患者端、管理后台共用同一生产 API 和数据库。

## 1. 基本信息

```text
应用名称：顺心健康合作方
包名：com.chroniccare.partner
版本：4.3.0（versionCode 20）
最低 Android：6.0（API 23）
目标 Android：15（API 35）
API：https://care.jlin10254.ccwu.cc/v1
APK：
D:\AI Harness\backups\partner-app\顺心健康-合作方-V4.1.0-20261115.apk
```

SHA256：

```text
B1DFF355571618F52845550C98C431F3E3EB9EC200F67920E0ECE51F89BC819B
```

## 2. 登录与数据联动

```text
登录接口：POST /v1/auth/password/login
账号：网页端合作方工作台同一手机号
密码：网页端合作方工作台同一密码
```

登录后可读取：

```text
医护分配的服务对象
合作方服务申请/接单
生活方式摘要
患者授权范围内的基础档案
合作方-患者消息
月度报告
组织成员、分配、申请（组织管理员）
```

合作方 APP 不访问临床病历、用药、预警等医护数据，权限仍由 API 角色和组织范围控制。

## 3. 原生适配

合作方端原为零构建静态页，Android 版增加了：

```text
Capacitor 原生桥接
/v1 请求自动改写为生产 API
Android 原生状态栏、启动页、图标
原生返回键
登录状态持久化（原生使用 localStorage，网页仍使用 sessionStorage）
月报 CSV 通过 Android 分享面板保存
隐藏开发者诊断入口
```

## 4. 开发者身份验证

```text
入口：登录页/工作台顶栏“顺心健康”品牌图标连续点击 7 次
验证：POST /v1/developer/verify
令牌：HMAC-SHA256，默认 15 分钟，仅保存在 sessionStorage
范围：developer:diagnostics
```

访问密钥与患者端、医护端共用：

```text
D:\AI Harness\backups\patient-app\开发者访问凭据.txt
```

不会展示患者数据、管理后台或合作方业务数据，也不会绕过合作方权限。

## 5. 构建

```powershell
cd apps\partner-app
npm install
npm run build:android
npx cap sync android
cd android
.\gradlew.bat assembleRelease
```

构建脚本会把 `mobile/index.html` 转成 WebView 根页面，并把：

```text
capacitor.js
native.js
app.js
styles.css
brand-logo.png
```

放入 `dist-android/`，再同步到 Android assets。

## 6. 签名

使用与患者端、医护端相同的 release 证书：

```text
证书 SHA-256:
e8ca9ca7b0509c7c8628d7e153e0f810b58a9668ab3e76e9091b5f76b7e73028
```

本机构建使用：

```text
apps/partner-app/android/keystore.properties
apps/partner-app/android/keystore/shunxin-partner-release.jks
```

已被 `.gitignore` 排除。后续升级必须使用同一证书并递增 `versionCode`。

## 7. 验证情况

```text
Gradle release 构建成功
APK v1 + v2 签名校验通过
package=com.chroniccare.partner
versionName=4.1.0
应用标签=顺心健康合作方
API 基址已打入 APK
隐藏开发者入口 + 生产诊断接口通过
合作方登录请求到达生产 API（错误密码返回 401，无 CORS 失败）
```

当前未连接 Android 真机或模拟器，因此未执行实际安装、合作方账号登录、接单、患者消息和月报分享测试。

## 8. 边界

```text
不含推送通知；新申请/消息需打开 APP 后刷新
不含应用商店上架
不含独立后端或本地业务数据库
原生登录状态持久化使用 localStorage；高安全场景建议后续接入 Android Keystore
合作方仍只能查看患者明确授权且医护已分配的数据
```
