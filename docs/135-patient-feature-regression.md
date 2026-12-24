# 患者端既有功能回归门禁（2026-12-24）

## 事件

患者端“我的 → 健康档案 → 我的用药”此前提供三类慢病常用药快捷下拉，并允许自定义输入。一次用其他分支构建的旧患者端覆盖线上后：

- “常用药快捷选择”下拉消失；
- “高血压防控 12 期”首页卡片与 `/hypertension-science/` 微站消失；
- 家庭健康血糖柱状图、血糖趋势标签修复等已上线功能也从线上消失；
- 线上重新出现一个缺少当前完整功能的旧 bundle。

结论：这是**发布/构建版本回退**，不是当前源码丢失。恢复后必须从完整当前源码构建，并把既有功能纳入发布门禁。

## 已恢复的用药功能

`apps/patient-app/src/pages/ProfilePage.tsx`：

```text
常用药快捷选择（select）
├─ 糖尿病：二甲双胍片、二甲双胍缓释片、格列美脲、阿卡波糖、西格列汀、达格列净、恩格列净、甘精胰岛素
├─ 高血压：氨氯地平、硝苯地平控释片、缬沙坦、氯沙坦、厄贝沙坦、培哚普利、美托洛尔缓释片、比索洛尔、氢氯噻嗪
├─ 高脂血症：阿托伐他汀、瑞舒伐他汀、辛伐他汀、普伐他汀、匹伐他汀、依折麦布、非诺贝特、依洛尤单抗
└─ 自定义药物（手动填写）
药品名称（可修改）
剂量 / 单位 / 频次（可继续修改）
```

- 选择预设药自动带出示例剂量、单位、频次；
- 药品名称/剂量/单位/频次仍可编辑，不限制患者按医生处方填写；
- 选择“自定义药物（手动填写）”清空名称/剂量并保留默认单位 `mg`、频次 `每日 1 次`；
- 页面明确显示“常见示例剂量仅用于录入快捷选择，不构成处方”。

## 自动回归门禁

新增：

```text
apps/patient-app/scripts/check-feature-regression.mjs
```

校验本地 `dist`（或生产资源）中仍然包含：

```text
用药：
  常用药快捷选择
  糖尿病 / 高血压 / 高脂血症
  二甲双胍片 / 氨氯地平 / 阿托伐他汀
  自定义药物（手动填写）
  药品名称（可修改）

糖尿病防控 12 期：
  糖尿病防控 12 期 / 开始互动学习 / 继续互动学习

家庭健康：
  family-glucose-chart / 显示最近 7 次血糖记录

趋势标签：
  CSS .bar-label flex:0 0 32px

膳食处方：
  下载最新个性化 PDF

静态学习微站：
  dist/diabetes-science/index.html / app.js / data.js / styles.css
  sw.js 包含 diabetes-science
```

已接入：

```json
"build": "tsc --noEmit && vite build && node scripts/check-feature-regression.mjs",
"test:features": "node scripts/check-feature-regression.mjs",
"check:live-features": "node scripts/check-feature-regression.mjs --live"
```

之后运行 `npm run build` 若丢任一既有功能，构建直接失败；发布后用
`npm run check:live-features` 核对生产 bundle（默认 `https://care.jlin10254.ccwu.cc/`，可通过 `PATIENT_LIVE_URL` 或参数覆盖）。

## 发布前必须做的核验（固定清单，不能只看本次改动）

1. **我的用药**：“我的 → 健康档案”展开 → 我的用药 → 添加：
   - 下拉可见糖尿病、高血压、高脂血症三组；
   - 选择“氨氯地平”后名称/剂量/单位/频次为“氨氯地平 / 5 / mg / 每日 1 次”；
   - 选择“阿托伐他汀”后为“阿托伐他汀 / 20 / mg / 每晚 1 次”；
   - 选择“自定义药物（手动填写）”后可手动输入，且仍可保存；
   - 原有“停用”功能仍可用。
2. **糖尿病防控 12 期**：首页卡片显示“继续互动学习/开始互动学习”，`/diabetes-science/` 可打开、已读进度正确。
3. **家庭健康**：血糖为最近 7 次柱状图；血压/体重仍折线。
4. **趋势**：血糖柱数值/日期两行、固定 32px 标签高度、柱基线一致。
5. **膳食处方**：患者端“下载最新个性化 PDF”可用；PDF 为当前患者身份与最新数据；单页五段；CKD 缺 eGFR 安全提示。
6. **其他既有功能**：登录/同意、血压/血糖/体重/腰围/SpO₂记录、任务、转诊、服务预约、消息、家庭、应用内更新、PWA 离线缓存。

## 发布纪律

- 必须从**当前完整患者端源码**构建；禁止用只含新功能/旧分支的 dist 直接覆盖生产；
- 应用改动后先运行 `npm run build`（内含回归门禁）和 `npm test`；
- 发布后再运行 `npm run check:live-features`，并核对生产 HTML 中 JS/CSS hash 与本地 dist 一致；
- 发现旧 bundle 覆盖时，立即恢复完整当前构建并记录到 CHANGELOG/回归记录；
- 后续若新增功能，把“功能标记 + 回归检查”加入本脚本，而不是删除旧检查来让构建变绿。

## 本地交互验证（2026-12-24）

使用当前源码 `npm run build` 后，在 430px 宽度模拟 Chrome 验证：

```text
分组：糖尿病 8、高血压 9、高脂血症 8
选择氨氯地平：5 mg，每日 1 次
选择阿托伐他汀：20 mg，每晚 1 次
选择自定义：名称/剂量清空，单位 mg，频次 每日 1 次
自定义名称输入成功：我的自定义降压药
```

构建内功能回归：26 项通过、0 失败。

## 追加（2026-12-24 晚）：恢复高血压防控 12 期互动学习

线上又出现只含糖尿病学习模块的旧 bundle
（`index-UU88TGZK.js` / `index-DC4t8aR5.css`），高血压卡片与微站被覆盖消失。

已把 `projects/hypertension-science-series` 的完整高血压学习模块合并回当前患者端源码：

```text
apps/patient-app/public/hypertension-science/
  index.html  styles.css  hypertension.css  data.js  app.js  favicon.svg
apps/patient-app/src/core/hypertensionScience.ts
apps/patient-app/src/core/hypertensionScience.test.ts
apps/patient-app/src/pages/HomePage.tsx
  → 糖尿病卡片之后增加“高血压防控 12 期”卡片
  → pageshow / focus / visibilitychange 时刷新本地已读进度
apps/patient-app/vite.config.ts
  → /hypertension-science/ 加入 PWA navigateFallbackDenylist
apps/patient-app/.env.example / .env.android
  → VITE_HYPERTENSION_SERIES_URL
```

恢复后的验证：

```text
患者端构建：PWA 27 条 precache，包含高血压 6 个静态文件与糖尿病 4 个文件
患者端测试：10 个测试文件 / 47 个测试通过（新增 hypertensionScience 3 个）
本地患者端集成 QA：18/18（双卡、双微站、进度 2→3、返回刷新、离线、无脚本错误）
本地功能回归门禁：36 通过，0 失败
生产检查：28 通过，0 失败
```

生产资源已更新为 `index-D-TiTO4j.js` / `index-BZXBqwBM.css`，同时保留用药下拉、
家庭血糖柱状图、血糖标签、最新膳食 PDF 与糖尿病微站。
