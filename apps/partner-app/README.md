# Partner workbench (static)

Zero-build workbench for third-party health-management organizations.

```text
https://partner.jlin10254.ccwu.cc/
```

The page is plain HTML/CSS/JS because the Synology J4125 cannot reliably run
Vite/Rollup. It is copied into the Nginx image as `/usr/share/nginx/html/partner`.

## Flow

```text
Phone + OTP member login (or organization API Key)
→ assigned patients
→ consent / scope check
→ lifestyle summary (read-only)
→ record call / message / education
→ next follow-up
→ escalate to clinician
→ see resolution status
→ monthly service report (personal for health managers)
→ CSV export
→ organization admin can assign patients to members
→ organization admin accepts or rejects clinician service requests
→ in-app notifications with unread badge and 30s polling
```

Member tokens and the optional organization API Key are kept in
`sessionStorage` only. Member calls use `Authorization: Bearer` against
`/v1/partner/me/*`; organization calls use `x-partner-key` against
`/v1/partner/*`. The workbench never calls clinician or admin endpoints, and
it never writes clinical measurements, medications or alerts.

If the platform rotates the key, the current session becomes invalid on the
next request and the workbench returns to the login screen. If the partner
organization is disabled, or the service assignment is paused/terminated, the
same access boundary applies.
## 医护服务申请

合作方全部在职成员都会收到“新的合作方服务申请”通知。

健康管理师登录后可在“医护服务申请”面板：

```text
查看本机构待接单申请
→ 接单并分配给我
→ 患者进入“我的服务对象”
```

机构管理员仍可在“机构人员与患者分配”中指定其他成员接单。
## 接单幂等

重复点击“接单并分配给我”时，接口返回已存在的服务分配，不会再次报错；其他成员已接单时提示“该服务申请已被其他成员接单”。
## 手机端 PWA

```text
https://partner.jlin10254.ccwu.cc/m/
```

与 PC 合作方端共用同一套 API、账号和服务数据。

手机端新增：

```text
底部导航：待办 / 申请 / 服务对象 / 月报 / 我的
PWA 安装到主屏幕
手机安全区适配
```

构建/部署不需要单独构建；`mobile/` 目录直接部署为 `/m/`。
## 患者消息

合作方在服务对象详情中可直接发送生活方式建议和关怀提醒：

```text
服务对象 → 给患者的建议与关怀 → 发送建议
```

患者可在患者端“消息”页回复。仅对已分配且已授权 `partner_service` 的患者开放。
## 患者已读回执

患者阅读健康管理师消息或点击“全部已读”后，合作方消息线程会出现“患者已读回执”，用于确认消息已送达并被查看。
## 患者基础信息

合作方只有在患者授权 `profile` 和 `contact` 后才能看到：

```text
姓名
性别
年龄
联系方式
疾病/管理分类
```

未授权时显示“待授权患者”，且不能发送沟通消息。患者可在“我的 → 第三方健康管理服务”中补充授权。
## 接单后医护回应

合作方接单后，医护端会收到接单通知和健康管理师姓名；医护确认合作后，合作方健康管理师会收到“医护已确认合作方接单”通知。
## 基础档案同步

患者授权后，合作方“患者基本情况”卡片同步：

```text
姓名 / 性别 / 年龄 / 联系方式
身高 / 体重 / BMI / 腰围
吸烟 / 饮酒
过敏史 / 家族史
疾病 / 管理分类
```

未授权时不展示，且不能进行消息沟通。