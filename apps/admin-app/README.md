# Admin console (static)

Zero-build admin console served at:

```text
https://admin.jlin10254.ccwu.cc/
```

Why zero-build: the Synology J4125 cannot execute the Vite/Rollup native
binary reliably; the admin console is plain HTML/CSS/JS and is copied into the
Nginx image as static assets.

Capabilities:

- administrator OTP login (org_admin / region_admin);
- archive preview for test data or aged closed alerts;
- soft archive with explicit confirmation and audit;
- archived alert list, per-row restore, and batch restore;
- audit log server-side pagination/search and filtered CSV export;
- read-only tenant rule overview (weight-change thresholds, S0 policy);
- read-only organization/personnel directory with masked phone numbers;
- create partner organizations, issue/rotate one-time API keys, disable/enable partners,
  assign patients (optionally to a specific member), pause/resume/terminate assignments,
  create/disable partner members.

The browser calls the same-origin `/v1` API through Nginx; the host remains
behind Cloudflare Access. There is no separate secret or server-side session.

Safety:

- archive is a soft archive (`archivedAt`), never a hard delete;
- test matching is limited to closed alerts with `test/UAT/E2E/NAS/demo/synthetic`
  markers;
- restore writes `data.restore` audit;
- CSV export is client-side and includes a UTF-8 BOM.
## 责任医护分配

数据维护 → 患者签约机构与共管授权 → 责任医护分配：

```text
选择患者
→ 查看当前责任医护
→ 选择同机构全科/专科医护
→ 填写调整原因
→ 确认调整
```

直接生效，无需接收确认；原责任医护移出患者列表和患者 360，未关闭预警和待随访自动改派。