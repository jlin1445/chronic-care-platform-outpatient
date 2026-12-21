(function () {
  const DATA = window.SERIES_DATA;
  // The patient portal passes ?uid=<patient user id> so two patients on the
  // same phone/browser do not share reading progress or mini-tool check-ins.
  const QUERY = new URLSearchParams(window.location.search);
  const PATIENT_UID = (QUERY.get("uid") || "").trim().slice(0, 120);
  const STORAGE_SCOPE = PATIENT_UID ? `:${PATIENT_UID}` : "";
  const LS_READ_KEY = `diabetes_series_read_ids_v1${STORAGE_SCOPE}`;
  const LS_AUD_KEY = `diabetes_series_audience_v1${STORAGE_SCOPE}`;
  const LS_MINI_PREFIX = `diabetes_series_mini_v1${STORAGE_SCOPE}:`;
  const LS_EP3_KEY = `${LS_MINI_PREFIX}ep3_actions`;
  const LS_EP8_KEY = `${LS_MINI_PREFIX}ep8_week`;
  const LS_EP11_KEY = `${LS_MINI_PREFIX}ep11_review`;
  const MINI_TOOL_META = {
    3: { tab: "前期自评", title: "糖尿病前期行动自评卡" },
    5: { tab: "外卖红绿灯", title: "外卖 / 聚餐红绿灯" },
    6: { tab: "BMI/腰围", title: "BMI 与腰围自查尺" },
    7: { tab: "运动计划", title: "场景化运动时长生成器" },
    8: { tab: "作息打卡", title: "一周控糖作息打卡表" },
    9: { tab: "监测小测", title: "监测时间点选择小测验" },
    10: { tab: "用药翻卡", title: "常见用药误区翻翻卡" },
    11: { tab: "复查年历", title: "年度复查年历" }
  };

  const state = {
    audience: loadAudience(),
    moduleFilter: "all",
    search: "",
    readIds: loadReadIds(),
    activeEpisodeId: null,
    drawerTab: "content",
    plate: { veg: "broccoli", pro: "fish", carb: "mixed", order: "smart" },
    hypo: { step: 1, emergency: false, bgLevel: null, acarbose: false, chosenFood: null, round: 1, secondsLeft: 900, timerId: null, timerRunning: false, retest: null },
    quiz: { index: 0, score: 0, answered: false },
    mini9: { index: 0, score: 0, answered: false, selected: null, finished: false }
  };

  function loadReadIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_READ_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  function saveReadIds() {
    try {
      localStorage.setItem(LS_READ_KEY, JSON.stringify(state.readIds));
    } catch {
      /* ignore private mode errors */
    }
  }

  function loadAudience() {
    try {
      const val = localStorage.getItem(LS_AUD_KEY);
      return ["all", "prevention", "management"].includes(val) ? val : "all";
    } catch {
      return "all";
    }
  }

  function saveAudience() {
    try {
      localStorage.setItem(LS_AUD_KEY, state.audience);
    } catch {
      /* ignore */
    }
  }

  function hasMiniTool(epId) {
    return Object.prototype.hasOwnProperty.call(MINI_TOOL_META, epId);
  }

  function loadMiniState(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveMiniState(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore private mode errors */
    }
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------------- 1. Audience Switch & Hero Insulin Demo ---------------- */
  const AUDIENCE_TIPS = {
    all: "当前显示全部 12 期内容：既覆盖普通人群早筛预防，也包含前期干预、监测技术、用药误区与低血糖急救。",
    prevention: "已切换到「预防 / 查风险」视角：高亮全人群与前期期数，建议优先体验【风险自测器】与【第 1–3 期】。",
    management: "已切换到「已偏高 / 规范控糖」视角：高亮饮食管理、监测技术、用药误区与急救复查内容，详情抽屉将优先突出糖友重点。"
  };

  function applyAudienceUI() {
    document.querySelectorAll(".aud-btn").forEach((btn) => {
      const active = btn.dataset.audience === state.audience;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    const tip = document.getElementById("audienceTip");
    if (tip) tip.textContent = AUDIENCE_TIPS[state.audience];
    renderEpisodes();
  }

  function initHero() {
    document.querySelectorAll(".aud-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.audience = btn.dataset.audience;
        saveAudience();
        applyAudienceUI();
      });
    });

    const scene = document.getElementById("insulinScene");
    const gateText = document.getElementById("cellGateText");
    const statusTag = document.getElementById("statusTag");
    const note = document.getElementById("insulinNote");
    const INSULIN_MODES = {
      normal: {
        gate: "通道开启",
        status: "血糖平稳",
        note: "饭后碳水转化为葡萄糖，胰岛素像“钥匙”打开细胞大门，糖分顺畅进入供能，血管里不堵车。"
      },
      lack: {
        gate: "钥匙不足",
        status: "糖堵血管",
        note: "钥匙（胰岛素）分泌明显变少，常见于 1 型糖尿病或病程较长胰岛功能衰退者，葡萄糖进不去细胞。"
      },
      resist: {
        gate: "锁孔生锈",
        status: "效率变差",
        note: "钥匙并不少甚至一度更多，但腰腹内脏脂肪增多、久坐熬夜让“锁孔”变钝（胰岛素抵抗，常见于 2 型早期）。"
      }
    };

    document.querySelectorAll("[data-insulin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.insulin;
        document.querySelectorAll("[data-insulin]").forEach((b) => b.classList.toggle("active", b === btn));
        scene.setAttribute("data-mode", mode);
        gateText.textContent = INSULIN_MODES[mode].gate;
        statusTag.textContent = INSULIN_MODES[mode].status;
        note.textContent = INSULIN_MODES[mode].note;
      });
    });
  }

  /* ---------------- 2. 12 Episodes Directory & Drawer ---------------- */
  function updateReadProgress() {
    document.getElementById("readCount").textContent = String(state.readIds.length);
  }

  function renderEpisodes() {
    const grid = document.getElementById("episodesGrid");
    const kw = state.search.trim().toLowerCase();

    const filtered = DATA.episodes.filter((ep) => {
      const matchMod = state.moduleFilter === "all" || ep.module === state.moduleFilter;
      const hay = `${ep.num} ${ep.title} ${ep.subtitle} ${ep.module} ${ep.takeaway}`.toLowerCase();
      const matchKw = !kw || hay.includes(kw);
      return matchMod && matchKw;
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">没有找到匹配“${esc(state.search)}”的期数，试试搜“CGM”、“腰围”、“低血糖”或重置筛选。</div>`;
      return;
    }

    grid.innerHTML = filtered.map((ep) => {
      const isRead = state.readIds.includes(ep.id);
      const matchesAud = state.audience === "all" || ep.audiences.includes(state.audience);
      const badges = ep.audienceLabels.map((lbl) => `<span class="badge badge-slate">${esc(lbl)}</span>`).join("");
      const readyTag = ep.status === "ready"
        ? `<span class="badge badge-teal">样板已就绪</span>`
        : `<span class="badge badge-amber">大纲就绪</span>`;
      const readTag = isRead ? `<span class="badge badge-blue">已读</span>` : "";
      return `
        <button type="button" class="ep-card ${matchesAud ? "" : "dimmed"} ${isRead ? "read" : ""}" data-open-ep="${ep.id}">
          <div class="ep-top">
            <span class="ep-num">EP ${ep.num} · ${esc(ep.module)}</span>
            <div class="ep-badges">${readyTag}${readTag}</div>
          </div>
          <h3 class="ep-title">${esc(ep.title)}</h3>
          <p class="ep-sub">${esc(ep.subtitle)}</p>
          <div class="ep-badges">${badges}</div>
          <div class="ep-footer">
            <span>${esc(ep.readTime)}</span>
            <span class="ep-cta">${ep.status === "ready" ? "打开全文与脚本 →" : "查看核查清单 →"}</span>
          </div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll("[data-open-ep]").forEach((card) => {
      card.addEventListener("click", () => openDrawer(Number(card.dataset.openEp)));
    });
  }

  function initDirectory() {
    document.querySelectorAll("#moduleFilters .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.moduleFilter = pill.dataset.module;
        document.querySelectorAll("#moduleFilters .filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderEpisodes();
      });
    });

    document.getElementById("episodeSearch").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderEpisodes();
    });
  }

  function openDrawer(epId) {
    state.activeEpisodeId = epId;
    state.drawerTab = "content";
    const ep = DATA.episodes.find((item) => item.id === epId);
    if (!ep) return;

    document.getElementById("drawerMeta").innerHTML = `
      <span class="badge badge-teal">第 ${ep.num} 期 · ${esc(ep.module)}</span>
      ${ep.status === "ready" ? `<span class="badge badge-blue">含 8 张图文卡 + 90 秒视频提要</span>` : `<span class="badge badge-amber">规划大纲与医学核查</span>`}
      ${hasMiniTool(ep.id) ? `<span class="badge badge-teal">含本期小工具</span>` : ""}
    `;
    document.getElementById("drawerTitle").textContent = ep.title;

    const toolLink = document.getElementById("drawerToolLink");
    toolLink.href = ep.toolHref || "#risk-tool";
    toolLink.textContent = ep.toolLabel || "前往交互工具";

    renderDrawerTabs(ep);
    renderDrawerBody(ep);
    syncReadBtn();

    document.getElementById("drawerBackdrop").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeDrawer() {
    document.getElementById("drawerBackdrop").classList.add("hidden");
    document.body.style.overflow = "";
    state.activeEpisodeId = null;
  }

  function syncReadBtn() {
    const btn = document.getElementById("toggleReadBtn");
    const isRead = state.readIds.includes(state.activeEpisodeId);
    btn.textContent = isRead ? "取消已读标记" : "标记为已阅读";
  }

  function renderDrawerTabs(ep) {
    const wrap = document.getElementById("drawerTabs");
    const tabs = ep.detail
      ? [
          { key: "content", label: "精编正文与分层" },
          { key: "cards", label: "图文卡片 (8张)" },
          { key: "video", label: "90秒视频提要" },
          { key: "check", label: "医学核查清单" }
        ]
      : [{ key: "content", label: "核心规划与核查清单" }];

    if (hasMiniTool(ep.id)) {
      tabs.splice(1, 0, { key: "tool", label: MINI_TOOL_META[ep.id].tab });
    }

    wrap.innerHTML = tabs.map((t) =>
      `<button type="button" class="drawer-tab ${state.drawerTab === t.key ? "active" : ""}" data-dtab="${t.key}">${t.label}</button>`
    ).join("");

    wrap.querySelectorAll("[data-dtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.drawerTab = btn.dataset.dtab;
        renderDrawerTabs(ep);
        renderDrawerBody(ep);
      });
    });
  }

  function renderDrawerBody(ep) {
    const body = document.getElementById("drawerBody");
    const prevFocus = state.audience === "prevention" ? "focus" : "";
    const mgmtFocus = state.audience === "management" ? "focus" : "";

    const layersHtml = `
      <div class="layer-grid">
        <div class="layer-box ${prevFocus}">
          <strong>给健康 / 高危预防人群</strong>
          <div>${esc(ep.preventionAction)}</div>
        </div>
        <div class="layer-box ${mgmtFocus}">
          <strong>给前期 / 已确诊糖友</strong>
          <div>${esc(ep.managementAction)}</div>
        </div>
      </div>
    `;

    const checklistHtml = `
      <h3>医护双人核查清单</h3>
      <ul class="check-list">
        ${ep.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}
      </ul>
      <h3>素材与拍摄准备</h3>
      <p>${esc(ep.assets)}</p>
      <p class="tiny-note">参考依据：${esc(ep.guideRef)}。科普内容仅作健康教育参考，不替代医生诊疗。</p>
    `;

    if (state.drawerTab === "tool" && hasMiniTool(ep.id)) {
      body.innerHTML = renderMiniTool(ep);
      initMiniTool(ep);
      return;
    }

    if (state.drawerTab === "cards" && ep.detail) {
      body.innerHTML = `
        <p class="tiny-note" style="margin-bottom:12px;">建议画幅 3:4（1080×1440 px），每页留白充足，完整排版见 <code>02_样板内容包/</code> 目录。</p>
        <div class="card-preview-grid">
          ${ep.detail.cards.map((c) => `
            <div class="slide-card ${c.cover ? "cover" : ""}">
              <div class="slide-idx">${esc(c.idx)}</div>
              <div class="slide-title">${esc(c.title)}</div>
              <div class="slide-body">${esc(c.body).replace(/\n/g, "<br>")}</div>
            </div>
          `).join("")}
        </div>
      `;
      return;
    }

    if (state.drawerTab === "video" && ep.detail) {
      body.innerHTML = `
        <p class="tiny-note" style="margin-bottom:12px;">竖屏 9:16（60–90 秒），以下为提要结构，完整分镜与字幕提示见 <code>02_样板内容包/</code>。</p>
        <table class="script-table">
          <thead><tr><th style="width:70px;">时段</th><th style="width:165px;">画面 / 道具</th><th>口播核心台词</th></tr></thead>
          <tbody>
            ${ep.detail.videoOutline.map((row) => `
              <tr>
                <td><strong>${esc(row.time)}</strong></td>
                <td>${esc(row.shot)}</td>
                <td>${esc(row.line)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
      return;
    }

    if (state.drawerTab === "check") {
      body.innerHTML = checklistHtml;
      return;
    }

    if (ep.detail) {
      body.innerHTML = `
        <div class="callout"><strong>一句话带走：</strong>${esc(ep.takeaway)}</div>
        ${ep.detail.sections.map((s) => `<h3>${esc(s.heading)}</h3><p>${esc(s.body).replace(/\n/g, "<br>")}</p>`).join("")}
        <h3>双人群行动建议</h3>
        ${layersHtml}
        <p class="tiny-note">参考依据：${esc(ep.guideRef)}｜完整样板稿（母稿+8卡+分镜）位于项目目录 <code>02_样板内容包/</code>。</p>
      `;
    } else {
      body.innerHTML = `
        <div class="callout amber"><strong>本期待撰写完整样板</strong>（已完成选题大纲、核查要点与素材清单）。</div>
        <div class="callout"><strong>核心一句话：</strong>${esc(ep.takeaway)}</div>
        <h3>双人群分层设计</h3>
        ${layersHtml}
        ${checklistHtml}
      `;
    }
  }

  function initDrawer() {
    document.getElementById("closeDrawerBtn").addEventListener("click", closeDrawer);
    document.getElementById("drawerBackdrop").addEventListener("click", (e) => {
      if (e.target.id === "drawerBackdrop") closeDrawer();
    });
    document.getElementById("drawerToolLink").addEventListener("click", (e) => {
      const link = e.currentTarget;
      if (link.getAttribute("href") === "#drawer-tool") {
        e.preventDefault();
        if (state.activeEpisodeId === null) return;
        const ep = DATA.episodes.find((item) => item.id === state.activeEpisodeId);
        if (!ep || !hasMiniTool(ep.id)) return;
        state.drawerTab = "tool";
        renderDrawerTabs(ep);
        renderDrawerBody(ep);
        const body = document.getElementById("drawerBody");
        if (body) body.scrollTop = 0;
        return;
      }
      closeDrawer();
    });
    document.getElementById("toggleReadBtn").addEventListener("click", () => {
      if (!state.activeEpisodeId) return;
      const idx = state.readIds.indexOf(state.activeEpisodeId);
      if (idx >= 0) state.readIds.splice(idx, 1);
      else state.readIds.push(state.activeEpisodeId);
      saveReadIds();
      updateReadProgress();
      syncReadBtn();
      renderEpisodes();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.activeEpisodeId !== null) closeDrawer();
    });
  }

  /* ---------------- 3. CDRS Risk Calculator ---------------- */
  function scoreAge(age) {
    if (age < 25) return 0;
    if (age < 35) return 4;
    if (age < 40) return 8;
    if (age < 45) return 11;
    if (age < 50) return 12;
    if (age < 55) return 13;
    if (age < 60) return 15;
    if (age < 65) return 16;
    return 18;
  }

  function scoreBMI(bmi) {
    if (bmi < 22) return 0;
    if (bmi < 24) return 1;
    if (bmi < 30) return 3;
    return 5;
  }

  function scoreWaist(waist, sex) {
    if (sex === "male") {
      if (waist < 75) return 0;
      if (waist < 80) return 3;
      if (waist < 85) return 5;
      if (waist < 90) return 7;
      if (waist < 95) return 8;
      return 10;
    }
    if (waist < 70) return 0;
    if (waist < 75) return 3;
    if (waist < 80) return 5;
    if (waist < 85) return 7;
    if (waist < 90) return 8;
    return 10;
  }

  function updateCDRS() {
    const sex = document.querySelector('input[name="sex"]:checked').value;
    const rawAge = Number(document.getElementById("cdrsAge").value) || 20;
    const age = Math.min(74, Math.max(20, rawAge));
    const heightCm = Math.min(220, Math.max(120, Number(document.getElementById("cdrsHeight").value) || 165));
    const weightKg = Math.min(200, Math.max(30, Number(document.getElementById("cdrsWeight").value) || 60));
    const waist = Math.min(150, Math.max(50, Number(document.getElementById("cdrsWaist").value) || 78));
    const sbpPts = Number(document.getElementById("cdrsSbp").value) || 0;
    const famPts = Number(document.querySelector('input[name="family"]:checked').value) || 0;

    const hM = heightCm / 100;
    const bmi = weightKg / (hM * hM);

    const agePts = scoreAge(age);
    const sexPts = sex === "male" ? 2 : 0;
    const bmiPts = scoreBMI(bmi);
    const waistPts = scoreWaist(waist, sex);
    const total = agePts + sexPts + bmiPts + waistPts + sbpPts + famPts;

    document.getElementById("cdrsScore").textContent = String(total);
    const pct = Math.min(100, Math.max(2, (total / 51) * 100));
    const fill = document.getElementById("cdrsMeterFill");
    fill.style.width = `${pct}%`;

    const pill = document.getElementById("cdrsPill");
    const advice = document.getElementById("cdrsAdvice");
    fill.classList.remove("mid", "high");
    pill.classList.remove("mid", "high");
    advice.classList.remove("high");

    if (total >= 25) {
      fill.classList.add("high");
      pill.classList.add("high");
      pill.textContent = "高风险 · 建议医学筛查";
      advice.classList.add("high");
      advice.innerHTML = `<strong>总分 ≥ 25 分（高风险提示）：</strong>建议近期到医院内分泌科/全科做一次糖代谢筛查，指南推荐优先<strong>“两点法”：空腹静脉血糖 + 75g OGTT 餐后 2 小时血糖</strong>（必要时结合 HbA1c）。若结果正常建议每 3 年复查；若属前期则每年复查 1 次。`;
    } else if (total >= 18) {
      fill.classList.add("mid");
      pill.classList.add("mid");
      pill.textContent = "中低风险 · 留意趋势";
      advice.innerHTML = `<strong>总分处于 18–24 分：</strong>尚未跨过 25 分筛查线，但已有部分可改善风险因素（留意腰围、血压或体重变化）。保持规律运动、控精制碳水，体检时别漏查空腹血糖和 HbA1c。`;
    } else {
      pill.textContent = "当前风险相对不高";
      advice.innerHTML = `<strong>总分 &lt; 25 分：</strong>目前患病风险相对较低，继续保持均衡饮食、控制腰围、每周运动 ≥150 分钟和规律作息即可。如随年龄增长或体重上升，记得重新自测。`;
    }

    const bmiTag = bmi >= 28 ? "肥胖" : bmi >= 24 ? "超重" : bmi >= 18.5 ? "正常" : "偏轻";
    document.getElementById("cdrsBreakdown").innerHTML = `
      <span class="bd-chip">年龄 ${agePts}分</span>
      <span class="bd-chip">性别 ${sexPts}分</span>
      <span class="bd-chip">BMI ${bmi.toFixed(1)}（${bmiTag}）${bmiPts}分</span>
      <span class="bd-chip">腰围 ${waistPts}分</span>
      <span class="bd-chip">收缩压 ${sbpPts}分</span>
      <span class="bd-chip">家族史 ${famPts}分</span>
    `;
  }

  function initCDRS() {
    const form = document.getElementById("cdrsForm");
    form.addEventListener("input", updateCDRS);
    form.addEventListener("change", updateCDRS);
    form.addEventListener("submit", (e) => e.preventDefault());
    document.getElementById("cdrsReset").addEventListener("click", () => {
      document.querySelector('input[name="sex"][value="female"]').checked = true;
      document.getElementById("cdrsAge").value = "36";
      document.getElementById("cdrsHeight").value = "165";
      document.getElementById("cdrsWeight").value = "62";
      document.getElementById("cdrsWaist").value = "78";
      document.getElementById("cdrsSbp").value = "3";
      document.querySelector('input[name="family"][value="0"]').checked = true;
      updateCDRS();
    });
    updateCDRS();
  }

  /* ---------------- 4. Lab Reference Quick Lookup ---------------- */
  function updateLabs() {
    const fpg = Number(document.getElementById("fpgSlider").value);
    const ogtt = Number(document.getElementById("ogttSlider").value);
    const hba1c = Number(document.getElementById("hba1cSlider").value);

    document.getElementById("fpgVal").textContent = fpg.toFixed(1);
    document.getElementById("ogttVal").textContent = ogtt.toFixed(1);
    document.getElementById("hba1cVal").textContent = hba1c.toFixed(1);

    const setStatus = (id, level, html) => {
      const el = document.getElementById(id);
      el.className = "lab-status" + (level === "ok" ? "" : ` ${level}`);
      el.innerHTML = html;
    };

    if (fpg < 6.1) {
      setStatus("fpgStatus", "ok", "<strong>正常范围（&lt; 6.1）</strong>：仅单看空腹正常，高危人群仍建议结合餐后 2h 血糖/HbA1c 评估。");
    } else if (fpg < 7.0) {
      setStatus("fpgStatus", "warn", "<strong>糖尿病前期区间（6.1–6.9）</strong>：空腹血糖受损信号，抓紧调整饮食运动并每年复查。");
    } else {
      setStatus("fpgStatus", "high", "<strong>达到诊断切点（≥ 7.0）</strong>：请携报告到医院评估，无典型症状需改日复查确认。");
    }

    if (ogtt < 7.8) {
      setStatus("ogttStatus", "ok", "<strong>正常范围（&lt; 7.8）</strong>：目前糖耐量良好，继续保持健康餐盘和运动习惯。");
    } else if (ogtt < 11.1) {
      setStatus("ogttStatus", "warn", "<strong>糖尿病前期区间（7.8–11.0）</strong>：属于糖耐量减低（IGT），正是黄金干预撤退期。");
    } else {
      setStatus("ogttStatus", "high", "<strong>达到诊断切点（≥ 11.1）</strong>：请尽快就诊内分泌科，无典型症状需复查确认。");
    }

    if (hba1c < 5.7) {
      setStatus("hba1cStatus", "ok", "<strong>通常正常区间（&lt; 5.7%）</strong>：反映近 2–3 个月平均血糖较稳（以所在实验室参考值为准）。");
    } else if (hba1c < 6.5) {
      setStatus("hba1cStatus", "warn", "<strong>糖尿病前期区间（5.7%–6.4%）</strong>：2024 版指南明确纳入的前期提示线，建议进一步筛查并干预。");
    } else {
      setStatus("hba1cStatus", "high", "<strong>达到诊断参考切点（≥ 6.5%）</strong>：标准化质控检测达此值需结合症状/复查由医生确诊。");
    }
  }

  function initLabs() {
    ["fpgSlider", "ogttSlider", "hba1cSlider"].forEach((id) => {
      document.getElementById(id).addEventListener("input", updateLabs);
    });
    updateLabs();
  }

  /* ---------------- 5. Plate & Order Simulator ---------------- */
  function renderPlateControls() {
    const bindGroup = (elId, items, key) => {
      const container = document.getElementById(elId);
      container.innerHTML = items.map((item) => `
        <button type="button" class="food-chip ${item.caution ? "caution" : ""} ${state.plate[key] === item.id ? "active" : ""}" data-pkey="${key}" data-pid="${item.id}">
          ${esc(item.label)}
        </button>
      `).join("");
      container.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.plate[btn.dataset.pkey] = btn.dataset.pid;
          renderPlateControls();
          updatePlateSummary();
        });
      });
    };

    bindGroup("vegChoices", DATA.plate.veg, "veg");
    bindGroup("proChoices", DATA.plate.pro, "pro");
    bindGroup("carbChoices", DATA.plate.carb, "carb");

    document.getElementById("swapList").innerHTML = DATA.plate.swaps.map((s) => `
      <div class="swap-item">
        <div class="swap-pair"><span class="swap-old">${esc(s.old)}</span><span>→</span><span class="swap-new">${esc(s.next)}</span></div>
        <div class="swap-desc">${esc(s.desc)}</div>
      </div>
    `).join("");
  }

  function updatePlateSummary() {
    const veg = DATA.plate.veg.find((i) => i.id === state.plate.veg);
    const pro = DATA.plate.pro.find((i) => i.id === state.plate.pro);
    const carb = DATA.plate.carb.find((i) => i.id === state.plate.carb);

    document.getElementById("plateVegLabel").textContent = veg.label;
    document.getElementById("plateProLabel").textContent = pro.label;
    document.getElementById("plateCarbLabel").textContent = carb.label;

    const fb = document.getElementById("plateFeedback");
    fb.classList.toggle("warn", Boolean(carb.caution));
    fb.innerHTML = `
      <strong>当前组合点评：</strong>
      蔬菜（${esc(veg.note)}）｜ 蛋白（${esc(pro.note)}）｜ 主食（${esc(carb.note)}）
    `;
  }

  function initPlate() {
    renderPlateControls();
    updatePlateSummary();

    const activeCurve = document.getElementById("curveActive");
    const refCurve = document.getElementById("curveRef");
    const orderNote = document.getElementById("orderNote");

    document.querySelectorAll("[data-order]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const order = btn.dataset.order;
        state.plate.order = order;
        document.querySelectorAll("[data-order]").forEach((b) => b.classList.toggle("active", b === btn));
        if (order === "smart") {
          activeCurve.setAttribute("d", "M28,84 C70,84 95,52 135,50 C175,48 210,74 260,80 C282,82 292,83 304,84");
          activeCurve.setAttribute("stroke", "#0F766E");
          refCurve.setAttribute("d", "M28,84 C70,84 88,16 125,20 C168,24 195,98 245,86 C272,80 288,82 304,84");
          orderNote.textContent = "先吃高纤维蔬菜垫底，再吃优质蛋白，最后吃主食，可减缓碳水吸收速度、帮助压平餐后血糖高峰。";
        } else {
          activeCurve.setAttribute("d", "M28,84 C70,84 88,16 125,20 C168,24 195,98 245,86 C272,80 288,82 304,84");
          activeCurve.setAttribute("stroke", "#DC2626");
          refCurve.setAttribute("d", "M28,84 C70,84 95,52 135,50 C175,48 210,74 260,80 C282,82 292,83 304,84");
          orderNote.textContent = "空腹先扒精白米饭或喝熬烂白粥，糖分快速冲进血液形成尖峰，随后还可能跌得较快让人更易犯困饿得快。（使用餐时药者调整进餐顺序需防低血糖）";
        }
      });
    });
  }

  /* ---------------- 6. Hypoglycemia 15-15 Trainer ---------------- */
  function clearHypoTimer() {
    if (state.hypo.timerId) {
      clearInterval(state.hypo.timerId);
      state.hypo.timerId = null;
    }
    state.hypo.timerRunning = false;
  }

  function formatMMSS(sec) {
    const s = Math.max(0, sec);
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function syncHypoBar() {
    document.querySelectorAll("#hypoStepsBar .hstep").forEach((el) => {
      const n = Number(el.dataset.hstep);
      el.classList.remove("active", "done", "emergency");
      if (state.hypo.emergency && n === 1) {
        el.classList.add("emergency");
      } else if (n < state.hypo.step) {
        el.classList.add("done");
      } else if (n === state.hypo.step) {
        el.classList.add("active");
      }
    });
  }

  function renderHypo() {
    syncHypoBar();
    const stage = document.getElementById("hypoStage");
    const h = state.hypo;

    if (h.step === 1 && !h.emergency) {
      stage.innerHTML = `
        <h3>第 1 步：先判断对方（或自己）的意识状态</h3>
        <p>遇到头晕、心慌、手抖、冒冷汗、饥饿感或行为异常时，第一时间看人是否清醒、能否安全吞咽：</p>
        <div class="hypo-grid-2">
          <button type="button" class="hypo-choice" data-conscious="yes">
            <strong>清醒、能正常说话与吞咽 ✓</strong>
            <span>进入口服“15-15 原则”评估与补糖流程</span>
          </button>
          <button type="button" class="hypo-choice danger" data-conscious="no">
            <strong>意识模糊 / 昏迷 / 抽搐 / 不能吞咽 ✗</strong>
            <span>属于 3 级严重低血糖紧急情形</span>
          </button>
        </div>
      `;
      stage.querySelector('[data-conscious="yes"]').addEventListener("click", () => {
        h.step = 2;
        h.emergency = false;
        renderHypo();
      });
      stage.querySelector('[data-conscious="no"]').addEventListener("click", () => {
        h.emergency = true;
        renderHypo();
      });
      return;
    }

    if (h.emergency) {
      stage.innerHTML = `
        <div class="hypo-alert">
          <h3>🚨 紧急处置：严禁经口喂水、喂糖或喂食物！</h3>
          <p>患者已意识不清或吞咽困难，经口喂食极易引发呛咳窒息。请立即按以下顺序处理：</p>
          <ul class="check-list">
            <li><strong>立刻拨打 120</strong>，清晰说明“糖尿病低血糖、意识不清”及具体地址。</li>
            <li>将患者轻扶至<strong>侧卧位</strong>，解开衣领保持气道通畅，防止呕吐物误吸。</li>
            <li>若身旁有受过培训的家属且备有医生处方急救用胰高血糖素，按医嘱/说明处置。</li>
            <li>全程陪伴观察呼吸脉搏，等待急救人员到来。</li>
          </ul>
        </div>
        <div class="hypo-stage-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="hypoBack1">返回重选</button>
        </div>
      `;
      document.getElementById("hypoBack1").addEventListener("click", () => {
        h.emergency = false;
        h.step = 1;
        renderHypo();
      });
      return;
    }

    if (h.step === 2) {
      stage.innerHTML = `
        <h3>第 2 步：确认当前血糖档位 & 核对用药</h3>
        <p>选择演练情景（用胰岛素或促泌剂者，血糖 <strong>&lt; 3.9 mmol/L</strong> 即为低血糖）：</p>
        <div class="hypo-grid-2">
          <button type="button" class="hypo-choice ${h.bgLevel === "g1" ? "selected" : ""}" data-bg="g1">
            <strong>3.0 ~ 3.8 mmol/L（1 级警戒值）</strong>
            <span>典型轻中度低血糖，需立即口服补糖</span>
          </button>
          <button type="button" class="hypo-choice ${h.bgLevel === "g2" ? "selected" : ""}" data-bg="g2">
            <strong>&lt; 3.0 mmol/L（2 级显著偏低）</strong>
            <span>风险更高，立刻补糖并密切关注意识变化</span>
          </button>
          <button type="button" class="hypo-choice ${h.bgLevel === "noscan" ? "selected" : ""}" data-bg="noscan">
            <strong>手边无血糖仪，但出现明显冷汗/手抖</strong>
            <span>高度怀疑低血糖时宁可先按低血糖处理防恶化</span>
          </button>
          <button type="button" class="hypo-choice ${h.bgLevel === "ok" ? "selected" : ""}" data-bg="ok">
            <strong>≥ 3.9 mmol/L</strong>
            <span>未达低血糖标准（警惕降得太快引起的相对低血糖或其它原因）</span>
          </button>
        </div>
        <label class="med-toggle">
          <input type="checkbox" id="acarboseChk" ${h.acarbose ? "checked" : ""}>
          <span><strong>特殊用药核查：</strong>演练情景中患者同时在服用 <strong>α-糖苷酶抑制剂</strong>（如阿卡波糖、伏格列波糖、米格列醇）吗？<br><small style="color:var(--ink-soft);">勾选后，第 3 步将强制切换为“必须使用单糖（葡萄糖）”</small></span>
        </label>
        <div class="hypo-stage-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="hypoPrev2">← 上一步</button>
          <button type="button" class="btn btn-primary btn-sm" id="hypoNext2" ${h.bgLevel ? "" : "disabled"}>继续下一步 →</button>
        </div>
      `;
      stage.querySelectorAll("[data-bg]").forEach((btn) => {
        btn.addEventListener("click", () => {
          h.bgLevel = btn.dataset.bg;
          renderHypo();
        });
      });
      document.getElementById("acarboseChk").addEventListener("change", (e) => {
        h.acarbose = e.target.checked;
        h.chosenFood = null;
      });
      document.getElementById("hypoPrev2").addEventListener("click", () => {
        h.step = 1;
        renderHypo();
      });
      document.getElementById("hypoNext2").addEventListener("click", () => {
        if (!h.bgLevel) return;
        h.step = h.bgLevel === "ok" ? 5 : 3;
        h.retest = h.bgLevel === "ok" ? "safe_skip" : null;
        renderHypo();
      });
      return;
    }

    if (h.step === 3) {
      const foods = [
        { id: "glucose", name: "葡萄糖片 / 葡萄糖口服液（15–20g）", desc: "纯单糖，无需肠道再分解，吸收最快最稳", ok: true, mono: true },
        { id: "sucrose", name: "白糖水 / 蜂蜜 / 普通方糖（约 15g）", desc: h.acarbose ? "⚠ 正在服用 α-糖苷酶抑制剂，蔗糖分解被阻断，纠正过慢！" : "双糖/单糖混合，无 α-糖苷酶抑制剂时可作应急替代", ok: !h.acarbose, mono: false },
        { id: "juice", name: "普通含糖饮料 / 果汁（约 150ml）", desc: h.acarbose ? "⚠ 含蔗糖等成分，服阿卡波糖类时首选纯葡萄糖！" : "液体吸收较快（确认不是无糖/代糖版本！）", ok: !h.acarbose, mono: false },
        { id: "choc", name: "巧克力 / 奶油蛋糕 / 饼干", desc: "✗ 高脂/淀粉延缓吸收，不建议作为低血糖急救首选", ok: false, mono: false }
      ];

      stage.innerHTML = `
        <h3>第 3 步（第 ${h.round} 轮）：立即口服 15–20g 速效碳水</h3>
        ${h.acarbose ? `<div class="hypo-warn-strip"><strong>⚠ 用药特殊提示：</strong>已勾选服用 <strong>α-糖苷酶抑制剂</strong>！这类药会阻断淀粉和蔗糖分解，<strong>必须直接吃单糖（葡萄糖片/葡萄糖液）</strong>，吃饼干、白糖或馒头升糖太慢！</div>` : `<p>请选出 1 种正确的急救食物（记住排除高脂巧克力与“无糖”饮料）：</p>`}
        <div class="hypo-grid-2">
          ${foods.map((f) => `
            <button type="button" class="hypo-choice ${f.ok ? "" : "danger"} ${h.chosenFood === f.id ? "selected" : ""}" data-hfood="${f.id}" data-ok="${f.ok}">
              <strong>${f.ok ? "✅ " : "❌ "}${esc(f.name)}</strong>
              <span>${esc(f.desc)}</span>
            </button>
          `).join("")}
        </div>
        <div id="foodPickFeedback" style="margin-top:12px;"></div>
        <div class="hypo-stage-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="hypoPrev3">← 上一步</button>
          <button type="button" class="btn btn-primary btn-sm" id="hypoNext3" ${h.chosenFood && foods.find((x) => x.id === h.chosenFood && x.ok) ? "" : "disabled"}>已补糖，开始等 15 分钟 →</button>
        </div>
      `;

      const fb = document.getElementById("foodPickFeedback");
      const updateFoodFb = () => {
        const picked = foods.find((x) => x.id === h.chosenFood);
        if (!picked) { fb.innerHTML = ""; return; }
        if (picked.ok) {
          fb.innerHTML = `<div class="callout" style="margin:0;"><strong>选对了！</strong>口服后立即原地坐下休息，不要继续走路或开车，准备计时 15 分钟。</div>`;
        } else {
          fb.innerHTML = `<div class="callout amber" style="margin:0;"><strong>不推荐首选！</strong>${esc(picked.desc)} 请重新选择标有 ✅ 的速效碳水。</div>`;
        }
      };
      updateFoodFb();

      stage.querySelectorAll("[data-hfood]").forEach((btn) => {
        btn.addEventListener("click", () => {
          h.chosenFood = btn.dataset.hfood;
          renderHypo();
        });
      });
      document.getElementById("hypoPrev3").addEventListener("click", () => {
        h.step = 2;
        renderHypo();
      });
      document.getElementById("hypoNext3").addEventListener("click", () => {
        const picked = foods.find((x) => x.id === h.chosenFood);
        if (!picked || !picked.ok) return;
        clearHypoTimer();
        h.secondsLeft = 900;
        h.step = 4;
        renderHypo();
      });
      return;
    }

    if (h.step === 4) {
      stage.innerHTML = `
        <h3>第 4 步：原地静坐，等待 15 分钟后再复测</h3>
        <p>吃下速效糖后不要立刻狂吃第二顿（容易过量升糖反弹），先休息 15 分钟让糖分吸收：</p>
        <div class="timer-box">
          <div>
            <div class="score-label">剩余等待时间</div>
            <div class="timer-display" id="hypoClock">${formatMMSS(h.secondsLeft)}</div>
          </div>
          <div class="timer-actions">
            <button type="button" class="btn btn-primary btn-sm" id="hypoStartTimer">${h.timerRunning ? "暂停计时" : "开始 15 分钟倒计时"}</button>
            <button type="button" class="btn btn-secondary btn-sm" id="hypoFastForward">演练快进（跳至 00:00）</button>
          </div>
        </div>
        <div class="hypo-stage-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="hypoPrev4">← 上一步</button>
          <button type="button" class="btn btn-primary btn-sm" id="hypoNext4">时间到，去复测血糖 →</button>
        </div>
      `;

      document.getElementById("hypoStartTimer").addEventListener("click", () => {
        if (h.timerRunning) {
          clearHypoTimer();
          renderHypo();
          return;
        }
        if (h.secondsLeft <= 0) h.secondsLeft = 900;
        h.timerRunning = true;
        h.timerId = setInterval(() => {
          h.secondsLeft -= 1;
          const clock = document.getElementById("hypoClock");
          if (clock) clock.textContent = formatMMSS(h.secondsLeft);
          if (h.secondsLeft <= 0) {
            clearHypoTimer();
            const btn = document.getElementById("hypoStartTimer");
            if (btn) btn.textContent = "计时完成！请复测";
          }
        }, 1000);
        document.getElementById("hypoStartTimer").textContent = "暂停计时";
      });

      document.getElementById("hypoFastForward").addEventListener("click", () => {
        clearHypoTimer();
        h.secondsLeft = 0;
        renderHypo();
      });

      document.getElementById("hypoPrev4").addEventListener("click", () => {
        clearHypoTimer();
        h.step = 3;
        renderHypo();
      });
      document.getElementById("hypoNext4").addEventListener("click", () => {
        clearHypoTimer();
        h.step = 5;
        h.retest = null;
        renderHypo();
      });
      return;
    }

    if (h.step === 5) {
      if (h.retest === "safe_skip") {
        stage.innerHTML = `
          <div class="hypo-ok">
            <h3>当前未达低血糖标准（≥ 3.9 mmol/L）</h3>
            <p>若无明显不适通常无需执行 15-15 补糖。若仍有心慌、手抖、出冷汗等症状，需警惕<strong>血糖下降过快引发的低血糖反应</strong>，或排查血压、心脏等问题，必要时及时就医评估。</p>
          </div>
          <div class="hypo-stage-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="hypoRedoBtn">再练一次</button>
          </div>
        `;
        document.getElementById("hypoRedoBtn").addEventListener("click", resetHypo);
        return;
      }

      if (h.retest === "ok") {
        stage.innerHTML = `
          <div class="hypo-ok">
            <h3>演练完成：复测已回到安全线（≥ 3.9 mmol/L）</h3>
            <ul class="check-list">
              <li><strong>防二次下跌：</strong>若距离下一正餐超过 1 小时，可适量补充一份慢吸收碳水/加餐（如一小片全麦面包或一杯牛奶）。</li>
              <li><strong>复盘原因：</strong>记录本次时间、饮食、运动和用药情况（如是否漏餐、运动过猛、误加剂量），下次复诊拿给医生评估是否调药。</li>
              <li><strong>安全提醒：</strong>确认完全平稳前暂勿开车或高空作业。</li>
            </ul>
          </div>
          <div class="hypo-stage-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="hypoRedoBtn">再演练一遍</button>
          </div>
        `;
        document.getElementById("hypoRedoBtn").addEventListener("click", resetHypo);
        return;
      }

      if (h.retest === "low") {
        stage.innerHTML = `
          <div class="hypo-alert">
            <h3>复测仍 &lt; 3.9 mmol/L（第 ${h.round} 轮后）</h3>
            <p>${h.round >= 2
              ? "<strong>已连续 2 轮仍偏低！</strong>请再次补充 15g 速效糖的同时<strong>立即联系家属/就医急诊（或拨打 120）</strong>，警惕长效胰岛素或促泌剂导致的持续低血糖。"
              : "需要<strong>立即再重复一次“15-15 原则”</strong>：再吃 15–20g 速效碳水，再等 15 分钟复测。若症状加重立即呼救 120。"}</p>
          </div>
          <div class="hypo-stage-actions">
            <button type="button" class="btn btn-primary btn-sm" id="hypoRepeatBtn">进入第 ${h.round + 1} 轮补糖 →</button>
            <button type="button" class="btn btn-secondary btn-sm" id="hypoRedoBtn">重新开始演练</button>
          </div>
        `;
        document.getElementById("hypoRepeatBtn").addEventListener("click", () => {
          h.round += 1;
          h.chosenFood = null;
          h.step = 3;
          renderHypo();
        });
        document.getElementById("hypoRedoBtn").addEventListener("click", resetHypo);
        return;
      }

      stage.innerHTML = `
        <h3>第 5 步：复测血糖结果分流</h3>
        <p>15 分钟已到！请模拟你刚复测得到的指尖血糖数值：</p>
        <div class="hypo-grid-2">
          <button type="button" class="hypo-choice" data-retest="ok">
            <strong>复测 ≥ 3.9 mmol/L，症状缓解 ✓</strong>
            <span>进入恢复后加餐与复盘提示</span>
          </button>
          <button type="button" class="hypo-choice danger" data-retest="low">
            <strong>复测仍 &lt; 3.9 mmol/L（或无好转）</strong>
            <span>查看重复补糖或就医红线提示</span>
          </button>
        </div>
      `;
      stage.querySelectorAll("[data-retest]").forEach((btn) => {
        btn.addEventListener("click", () => {
          h.retest = btn.dataset.retest;
          renderHypo();
        });
      });
    }
  }

  function resetHypo() {
    clearHypoTimer();
    state.hypo = { step: 1, emergency: false, bgLevel: null, acarbose: false, chosenFood: null, round: 1, secondsLeft: 900, timerId: null, timerRunning: false, retest: null };
    renderHypo();
  }

  function initHypo() {
    document.getElementById("hypoRestartBtn").addEventListener("click", resetHypo);
    renderHypo();
  }

  /* ---------------- 7. Rumor Buster Quiz ---------------- */
  function renderQuizQuestion() {
    const qList = DATA.quiz;
    const item = qList[state.quiz.index];
    state.quiz.answered = false;

    document.getElementById("quizPlayArea").classList.remove("hidden");
    document.getElementById("quizSummary").classList.add("hidden");

    document.getElementById("quizCounter").textContent = `第 ${state.quiz.index + 1} / ${qList.length} 题`;
    document.getElementById("quizScoreText").textContent = `当前答对：${state.quiz.score} 题`;
    document.getElementById("quizBarFill").style.width = `${((state.quiz.index + 1) / qList.length) * 100}%`;
    document.getElementById("quizTopic").textContent = item.topic;
    document.getElementById("quizQuestion").textContent = item.q;

    const fb = document.getElementById("quizFeedback");
    fb.classList.add("hidden");
    fb.classList.remove("bad");
    document.getElementById("quizNextBtn").classList.add("hidden");

    document.querySelectorAll(".btn-choice").forEach((btn) => {
      btn.disabled = false;
      btn.classList.remove("correct", "wrong");
    });
  }

  function showQuizSummary() {
    const score = state.quiz.score;
    document.getElementById("quizPlayArea").classList.add("hidden");
    document.getElementById("quizSummary").classList.remove("hidden");
    document.getElementById("finalScore").textContent = String(score);

    let medal = "科学控糖入门中";
    let desc = "已经拆穿了一半误区！建议回头点开第 1–3 期卡片，把容易踩坑的说法再顺一遍。";
    if (score >= 9) {
      medal = "谣言粉碎大师";
      desc = "太稳了！你对糖尿病筛查、饮食、用药和护足的科学常识非常扎实，欢迎把结果分享给家人朋友避坑。";
    } else if (score >= 7) {
      medal = "控糖小能手";
      desc = "大部分常见误区都拦不住你了！再复盘一下刚刚答错的那几题，基本就能避开九成日常谣言。";
    }
    document.getElementById("summaryMedal").textContent = medal;
    document.getElementById("summaryDesc").textContent = desc;
    document.getElementById("copyTip").textContent = "";
  }

  function initQuiz() {
    document.querySelectorAll(".btn-choice").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.quiz.answered) return;
        state.quiz.answered = true;
        const pick = btn.dataset.answer === "true";
        const item = DATA.quiz[state.quiz.index];
        const ok = pick === item.answer;
        if (ok) state.quiz.score += 1;

        document.querySelectorAll(".btn-choice").forEach((b) => {
          b.disabled = true;
          const bVal = b.dataset.answer === "true";
          if (bVal === item.answer) b.classList.add("correct");
          else if (b === btn && !ok) b.classList.add("wrong");
        });

        const fb = document.getElementById("quizFeedback");
        fb.classList.remove("hidden");
        fb.classList.toggle("bad", !ok);
        fb.innerHTML = `<strong>${ok ? "答对了！" : "再记牢一点："}</strong>${esc(item.explain)}`;

        document.getElementById("quizScoreText").textContent = `当前答对：${state.quiz.score} 题`;
        const nextBtn = document.getElementById("quizNextBtn");
        nextBtn.textContent = state.quiz.index === DATA.quiz.length - 1 ? "查看我的战绩" : "下一题";
        nextBtn.classList.remove("hidden");
      });
    });

    document.getElementById("quizNextBtn").addEventListener("click", () => {
      if (state.quiz.index < DATA.quiz.length - 1) {
        state.quiz.index += 1;
        renderQuizQuestion();
      } else {
        showQuizSummary();
      }
    });

    document.getElementById("restartQuizBtn").addEventListener("click", () => {
      state.quiz = { index: 0, score: 0, answered: false };
      renderQuizQuestion();
    });

    document.getElementById("copyResultBtn").addEventListener("click", () => {
      const medal = document.getElementById("summaryMedal").textContent;
      const text = `我在「控糖有方」糖尿病真假辨别闯关中答对了 ${state.quiz.score}/10 题，获得【${medal}】称号！依据《中国糖尿病防治指南（2024版）》整理，一起科学控糖不踩坑。`;
      const tip = document.getElementById("copyTip");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          tip.textContent = "战绩文案已复制，可以直接发到家庭群或朋友圈。";
        }).catch(() => {
          tip.textContent = `可手动复制：${text}`;
        });
      } else {
        tip.textContent = `可手动复制：${text}`;
      }
    });

    renderQuizQuestion();
  }

  /* ---------------- 6. Episode Mini-tools (inside the drawer) ---------------- */
  function miniHead(title, desc) {
    return `
      <div class="mini-head">
        <span class="badge badge-teal">本期小工具</span>
        <h3>${esc(title)}</h3>
        <p>${esc(desc)}</p>
      </div>
    `;
  }

  const E3_ACTIONS = [
    { id: "meal", text: "主食：白米饭里掺 1/3 以上粗杂粮/杂豆，并少喝含糖饮料。" },
    { id: "aerobic", text: "有氧：每周累计 ≥150 分钟中等强度有氧，连续不运动不超过 2 天。" },
    { id: "strength", text: "抗阻：每周 2–3 次力量练习（弹力带 / 深蹲 / 靠墙静蹲等）。" },
    { id: "weight", text: "腰围：若超重/肥胖，正以 3–6 个月稳减约 5% 为目标。" },
    { id: "review", text: "复查：每年至少复查 1 次血糖/HbA1c、血压、血脂；没有自行买降糖药“预防”。" }
  ];

  function renderMini3() {
    const raw = loadMiniState(LS_EP3_KEY, []);
    const checked = new Set(Array.isArray(raw) ? raw : []);
    return `
      ${miniHead("糖尿病前期行动自评卡", "把“四件套”拆成 5 个能勾选的小项，看看最近 1 周做到几项。")}
      <div class="mini-check-list">
        ${E3_ACTIONS.map((a) => `
          <label class="mini-check-item">
            <input type="checkbox" data-e3-action="${a.id}" ${checked.has(a.id) ? "checked" : ""}>
            <span>${esc(a.text)}</span>
          </label>
        `).join("")}
      </div>
      <div class="mini-result" id="mini3Result" aria-live="polite"></div>
      <p class="tiny-note">只作自我提醒，不是诊断或疗效评分。若已确诊糖尿病前期或指标持续升高，请按医生建议复查；不要自行购买降糖药“预防”。</p>
    `;
  }

  function initMini3() {
    const update = () => {
      const checked = [...document.querySelectorAll("[data-e3-action]:checked")].map((el) => el.dataset.e3Action);
      saveMiniState(LS_EP3_KEY, checked);
      const n = checked.length;
      const message = n <= 1
        ? "先从一项最容易的开始，例如把含糖饮料换成白水或淡茶。"
        : n <= 3
          ? "方向已经对了，下周再补一项；连续小步比突击更稳。"
          : n === 4
            ? "已经接近完整四件套，把剩下那一项补上。"
            : "四件套全部拆解都做到位，继续保持，3–6 个月复查时和医生一起看变化。";
      document.getElementById("mini3Result").innerHTML = `<strong>已做到 ${n} / ${E3_ACTIONS.length} 项</strong><p>${esc(message)}</p>`;
    };
    document.querySelectorAll("[data-e3-action]").forEach((el) => el.addEventListener("change", update));
    update();
  }

  const E5_LIGHTS = [
    { key: "green", title: "🟢 绿灯 · 优先", items: ["分格套餐 / 轻食", "清汤自选麻辣烫", "白灼菜 + 卤蛋 + 杂粮饭"] },
    { key: "yellow", title: "🟡 黄灯 · 改造", items: ["盖浇饭选“菜饭分装”", "备注少饭、少汁、少油", "准备温水涮去浮油", "加一份白灼青菜或去皮卤蛋"] },
    { key: "red", title: "🔴 红灯 · 慎选", items: ["纯汤粉面配油条", "熬烂白粥配咸菜", "重芡煲仔饭 / 锅巴", "糖醋里脊、鱼香肉丝、红烧肉、拔丝菜、勾芡羹汤"] }
  ];
  const E5_NOTES = [
    { id: "split", label: "菜饭分装" },
    { id: "rice", label: "少饭" },
    { id: "sauce", label: "少汁、少油" },
    { id: "veg", label: "加一份白灼青菜 / 去皮卤蛋" }
  ];

  function renderMini5() {
    return `
      ${miniHead("外卖 / 聚餐红绿灯", "点外卖或聚餐前，先按红黄绿灯扫一眼；下面还能拼出一句可复制的备注。")}
      <div class="mini-lights">
        ${E5_LIGHTS.map((g) => `
          <div class="mini-light ${g.key}">
            <strong>${esc(g.title)}</strong>
            <ul>${g.items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
          </div>
        `).join("")}
      </div>
      <div class="mini-note-box">
        <strong>我的外卖备注（点一下勾选）</strong>
        <div class="mini-check-list">
          ${E5_NOTES.map((n) => `
            <label class="mini-check-item">
              <input type="checkbox" data-e5-note="${n.id}" ${n.id === "split" ? "" : "checked"}>
              <span>${esc(n.label)}</span>
            </label>
          `).join("")}
        </div>
        <div class="mini-preview" id="mini5Note" aria-live="polite"></div>
      </div>
      <div class="callout amber"><strong>用药提醒：</strong>正在使用餐时胰岛素、促泌剂或 α-糖苷酶抑制剂者，大幅改变进餐顺序或延后主食前先咨询医生，避免药食不同步或低血糖。</div>
      <p class="tiny-note">红黄绿灯是生活化分类，不是“绝对不能吃”的医学清单；总量、做法和个体情况请结合医生或营养师建议。</p>
    `;
  }

  function initMini5() {
    const update = () => {
      const selected = [...document.querySelectorAll("[data-e5-note]:checked")];
      const labels = selected.map((el) => E5_NOTES.find((n) => n.id === el.dataset.e5Note)?.label).filter(Boolean);
      const note = document.getElementById("mini5Note");
      note.textContent = labels.length ? `下单备注：${labels.join("；")}。` : "勾选上面的选项，生成一句可以直接复制的外卖备注。";
    };
    document.querySelectorAll("[data-e5-note]").forEach((el) => el.addEventListener("change", update));
    update();
  }

  function renderMini6() {
    return `
      ${miniHead("BMI 与腰围自查尺", "输入身高、体重和腰围，算一下 BMI 与中心型肥胖风险；这是筛查线索，不是诊断。")}
      <form class="form-grid mini-form" id="mini6Form" novalidate>
        <div class="field field-full">
          <label>性别</label>
          <div class="segmented">
            <label class="seg-opt"><input type="radio" name="mini6Sex" value="female" checked><span>女性</span></label>
            <label class="seg-opt"><input type="radio" name="mini6Sex" value="male"><span>男性</span></label>
          </div>
        </div>
        <div class="field">
          <label for="mini6Height">身高（cm）</label>
          <input type="number" id="mini6Height" min="120" max="220" value="165" inputmode="decimal">
        </div>
        <div class="field">
          <label for="mini6Weight">体重（kg）</label>
          <input type="number" id="mini6Weight" min="30" max="200" step="0.5" value="62" inputmode="decimal">
        </div>
        <div class="field field-full">
          <label for="mini6Waist">腰围（cm）<span class="hint">平静呼气末，肋骨下缘与髂嵴连线中点水平测量</span></label>
          <input type="number" id="mini6Waist" min="50" max="150" step="0.5" value="78" inputmode="decimal">
        </div>
      </form>
      <div class="mini-result" id="mini6Result" aria-live="polite"></div>
      <p class="tiny-note">中国成人参考：BMI 18.5–23.9 正常、24.0–27.9 超重、≥28.0 肥胖；腰围男性 ≥90 cm、女性 ≥85 cm 为中心型肥胖切点。老年人/消瘦型糖友不宜盲目减重，重点保肌肉。</p>
    `;
  }

  function initMini6() {
    const form = document.getElementById("mini6Form");
    const update = () => {
      const sex = form.querySelector('input[name="mini6Sex"]:checked').value;
      const h = Math.min(220, Math.max(120, Number(form.querySelector("#mini6Height").value) || 165));
      const w = Math.min(200, Math.max(30, Number(form.querySelector("#mini6Weight").value) || 62));
      const waist = Math.min(150, Math.max(50, Number(form.querySelector("#mini6Waist").value) || 78));
      const bmi = w / Math.pow(h / 100, 2);
      const bmiTag = bmi < 18.5 ? "偏轻" : bmi < 24 ? "正常" : bmi < 28 ? "超重" : "肥胖";
      const waistCut = sex === "male" ? 90 : 85;
      const waistHigh = waist >= waistCut;
      const waistLine = waistHigh ? "<strong>达到中心型肥胖腰围切点</strong>" : "未达中心型肥胖腰围切点";
      let advice;
      if (bmi < 18.5) {
        advice = "BMI 偏轻，不建议盲目减重；重点保证优质蛋白和适量抗阻，尤其老年/消瘦型糖友要防肌少症。";
      } else if (bmi >= 24 || waistHigh) {
        advice = "建议从餐盘减少精白主食、规律运动开始；超重/肥胖者可先以 3–6 个月稳减约 5% 为目标，具体可到内分泌/体重管理门诊评估。";
      } else {
        advice = "目前 BMI 与腰围未达到超重/中心型肥胖切点，继续保持规律饮食运动和腰围监测。";
      }
      document.getElementById("mini6Result").innerHTML = `
        <strong>BMI ${bmi.toFixed(1)}（${bmiTag}）</strong>
        <p>腰围 ${waist.toFixed(1)} cm（女性切点 85 / 男性切点 90）：${waistLine}。</p>
        <p>${esc(advice)}</p>
      `;
    };
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", (e) => e.preventDefault());
    update();
  }

  function renderMini7() {
    const dayOpts = Array.from({ length: 8 }, (_, i) => `<option value="${i}"${i === 5 ? " selected" : ""}>${i} 天</option>`).join("");
    const minOpts = [10, 15, 20, 25, 30, 40, 45, 60, 90, 120].map((v) => `<option value="${v}"${v === 30 ? " selected" : ""}>${v} 分钟</option>`).join("");
    const strOpts = Array.from({ length: 8 }, (_, i) => `<option value="${i}"${i === 2 ? " selected" : ""}>${i} 次</option>`).join("");
    return `
      ${miniHead("场景化运动时长生成器", "选一周里能安排的有氧天数、每次分钟数和抗阻次数，看看离“150 分钟 + 2–3 次抗阻”还有多远。")}
      <div class="form-grid mini-form" id="mini7Form">
        <div class="field"><label for="mini7Days">每周有氧天数</label><select id="mini7Days">${dayOpts}</select></div>
        <div class="field"><label for="mini7Minutes">每次有氧时长</label><select id="mini7Minutes">${minOpts}</select></div>
        <div class="field"><label for="mini7Strength">每周抗阻次数</label><select id="mini7Strength">${strOpts}</select></div>
        <div class="field"><label for="mini7Meds">正在用胰岛素或促泌剂？</label><select id="mini7Meds"><option value="no" selected>否 / 不确定</option><option value="yes">是</option></select></div>
        <label class="mini-check-item field-full">
          <input type="checkbox" id="mini7Limit">
          <span>有心脑眼肾并发症，或医生曾要求限制运动</span>
        </label>
      </div>
      <div class="mini-result" id="mini7Result" aria-live="polite"></div>
      <div class="mini-progress" aria-hidden="true"><span id="mini7Bar" class="mini-progress-fill"></span></div>
      <div class="callout amber" id="mini7Safety"></div>
      <p class="tiny-note">目标为一般成人科普参考，不是个体化运动处方。运动前血糖一般安全范围 5.0–13.9 mmol/L；&gt;13.9 先查酮体；≥16.7 或 &lt;3.9 暂缓中等及以上强度运动。出现胸闷胸痛、头晕冷汗立即停止并就医。</p>
    `;
  }

  function initMini7() {
    const form = document.getElementById("mini7Form");
    const update = () => {
      const days = Number(form.querySelector("#mini7Days").value);
      const minutes = Number(form.querySelector("#mini7Minutes").value);
      const strength = Number(form.querySelector("#mini7Strength").value);
      const meds = form.querySelector("#mini7Meds").value === "yes";
      const limit = form.querySelector("#mini7Limit").checked;
      const total = days * minutes;
      const gap = Math.max(0, 150 - total);
      const aerobicText = total >= 150 ? `有氧已达标：共 ${total} 分钟/周` : `有氧还差 ${gap} 分钟/周（当前 ${total} 分钟）`;
      const strengthText = strength < 2
        ? "抗阻还不足，建议每周 2–3 次"
        : strength <= 3
          ? "抗阻次数在建议范围（2–3 次/周）"
          : "抗阻已超过 3 次；目标建议 2–3 次/周，两次间隔 ≥48 小时";
      document.getElementById("mini7Result").innerHTML = `
        <strong>${esc(aerobicText)}</strong>
        <p>${esc(strengthText)}</p>
        <p>尽量把运动分散到一周里，连续不运动别超过 2 天。</p>
      `;
      document.getElementById("mini7Bar").style.width = `${Math.min(100, (total / 150) * 100)}%`;
      document.getElementById("mini7Safety").innerHTML = `
        <strong>运动安全红线</strong><br>
        运动前一般安全范围 5.0–13.9 mmol/L；&gt;13.9 先查酮体；≥16.7 或 &lt;3.9 暂缓中等及以上强度运动。
        ${meds ? "<br>使用胰岛素或促泌剂：随身备速效糖，运动前中后留意低血糖。" : ""}
        ${limit ? "<br>你勾选了并发症/医生限制：请先由医生或康复师评估运动方案。" : ""}
      `;
    };
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
  }

  const E8_HABITS = [
    { id: "sleep", label: "不熬夜（尽量 23 点前睡）" },
    { id: "stress", label: "压力大时用散步/深呼吸代替甜食夜宵" },
    { id: "water", label: "白水/淡茶替代含糖饮料（限液者遵医嘱）" },
    { id: "smoke", label: "不吸烟、远离二手烟" },
    { id: "alcohol", label: "不空腹饮酒" }
  ];
  const E8_DAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  function renderMini8() {
    const savedRaw = loadMiniState(LS_EP8_KEY, {});
    const saved = savedRaw && typeof savedRaw === "object" ? savedRaw : {};
    const rows = E8_HABITS.map((h) => {
      const cells = E8_DAYS.map((day, di) => {
        const on = Array.isArray(saved[h.id]) && Boolean(saved[h.id][di]);
        return `<button type="button" class="tracker-cell ${on ? "on" : ""}" data-e8-habit="${h.id}" data-e8-day="${di}" aria-pressed="${on ? "true" : "false"}" aria-label="${esc(h.label)} ${day}">${on ? "✓" : ""}</button>`;
      }).join("");
      return `<div class="tracker-row"><span class="tracker-habit">${esc(h.label)}</span>${cells}</div>`;
    }).join("");
    return `
      ${miniHead("一周控糖作息打卡表", "把 5 个隐形刺客变成每天可勾选的小习惯。点一下即打勾，记录只保存在本机浏览器。")}
      <div class="mini-scroll">
        <div class="tracker-grid" id="mini8Grid">
          <div class="tracker-row tracker-head"><span class="tracker-habit">习惯</span>${E8_DAYS.map((d) => `<span class="tracker-day">${d}</span>`).join("")}</div>
          ${rows}
        </div>
      </div>
      <div class="mini-result" id="mini8Result" aria-live="polite"></div>
      <button type="button" class="btn btn-secondary btn-sm" id="mini8Reset">清空本周打卡</button>
      <p class="tiny-note">打鼾憋气明显、白天嗜睡者建议到耳鼻喉/睡眠门诊评估；合并心衰或肾病需限液者，饮水量严格遵医嘱。</p>
    `;
  }

  function initMini8() {
    const grid = document.getElementById("mini8Grid");
    const update = () => {
      const saved = {};
      E8_HABITS.forEach((h) => { saved[h.id] = Array(7).fill(false); });
      let count = 0;
      grid.querySelectorAll(".tracker-cell").forEach((btn) => {
        if (!btn.classList.contains("on")) return;
        saved[btn.dataset.e8Habit][Number(btn.dataset.e8Day)] = true;
        count += 1;
      });
      saveMiniState(LS_EP8_KEY, saved);
      const message = count === 0
        ? "从今晚“放下手机、提前半小时睡”或“桌上换成白水”开始，先选一格。"
        : count < 10
          ? "已经有开头了，不求满格，先把最容易的一项连续做到 3 天。"
          : "节奏不错，继续按自己的实际情况保持。";
      document.getElementById("mini8Result").innerHTML = `<strong>本周已打勾 ${count} / ${E8_HABITS.length * 7} 格</strong><p>${esc(message)}</p>`;
    };
    grid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-e8-habit]");
      if (!btn) return;
      const on = btn.classList.toggle("on");
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "✓" : "";
      update();
    });
    document.getElementById("mini8Reset").addEventListener("click", () => {
      grid.querySelectorAll(".tracker-cell").forEach((btn) => {
        btn.classList.remove("on");
        btn.setAttribute("aria-pressed", "false");
        btn.textContent = "";
      });
      update();
    });
    update();
  }

  const MINI9_QUESTIONS = [
    {
      q: "餐后 2 小时血糖应该从什么时候开始计时？",
      options: ["从吃第一口饭开始", "从吃完最后一口饭开始", "从喝第一口水开始", "从测血糖那一刻开始"],
      answer: 0,
      explain: "餐后 2 小时从吃第一口饭开始计时，不是从吃完饭开始。"
    },
    {
      q: "戴着 CGM 却出现心慌、手抖、冒冷汗，而 CGM 显示正常，应该怎么做？",
      options: ["相信 CGM，继续观察", "立刻用指尖血核对", "马上自行加胰岛素", "等到第二天再看看"],
      answer: 1,
      explain: "CGM 测的是组织间液，存在数分钟生理滞后；症状与读数不符时，立刻用指尖血糖核对，必要时按低血糖处理。"
    },
    {
      q: "下面哪种情况最需要用指尖血核对 CGM？",
      options: ["CGM 平稳且没有任何不适", "只想看全天趋势", "数值急升急降，或症状与读数不符", "健康人想跟风长期戴 CGM"],
      answer: 2,
      explain: "数值急升急降、怀疑低血糖或读数与体感不符时，须用指尖血核对 CGM；健康人无需跟风长期佩戴。"
    },
    {
      q: "指尖采血时，下面哪项做法正确？",
      options: ["剥完水果不洗手就扎", "酒精没干透就采血", "不猛挤手指，第一滴血按试纸说明书处理", "试纸受潮或过期仍继续用"],
      answer: 2,
      explain: "采血前洗净擦干、酒精干透、不猛挤手指；第一滴血是否擦去按试纸说明书执行，并注意试纸有效期与防潮。"
    },
    {
      q: "家用指尖血糖仪或 CGM 可以单独用来诊断糖尿病吗？",
      options: ["可以，数值高就是糖尿病", "只要连续测 7 天就可以", "不能，诊断依赖医疗机构静脉血检查", "戴了 CGM 就可以确诊"],
      answer: 2,
      explain: "家用指尖仪与 CGM 均不可单独用于诊断糖尿病；诊断依赖医疗机构静脉血检查。"
    }
  ];

  function renderMini9() {
    return `
      ${miniHead("监测时间点选择小测验", "5 道题，测测指尖血与 CGM 的时机、核对和采血细节。")}
      <div class="mini-quiz" id="mini9Root"></div>
      <p class="tiny-note">家用指尖仪与 CGM 均不可单独用于诊断糖尿病；调药必须由医生评估。</p>
    `;
  }

  function renderMini9State() {
    const root = document.getElementById("mini9Root");
    if (!root) return;
    const st = state.mini9;
    if (st.finished) {
      const message = st.score === MINI9_QUESTIONS.length
        ? "全部答对。把“第一口饭计时、症状不符先指尖核对、不猛挤手指、家用仪器不单独确诊”记牢。"
        : st.score >= 3
          ? "已经掌握大部分关键点，回看错题解析会更稳。"
          : "建议回看第 09 期正文和“指尖采血 5 个坑”，再来一次。";
      root.innerHTML = `
        <div class="mini-result">
          <strong>答对 ${st.score} / ${MINI9_QUESTIONS.length} 题</strong>
          <p>${esc(message)}</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="mini9Restart">再测一次</button>
      `;
      root.querySelector("#mini9Restart").addEventListener("click", () => {
        state.mini9 = { index: 0, score: 0, answered: false, selected: null, finished: false };
        renderMini9State();
      });
      return;
    }
    const item = MINI9_QUESTIONS[st.index];
    const optionsHtml = item.options.map((opt, idx) => {
      const classes = ["mini-quiz-opt"];
      if (st.answered && idx === item.answer) classes.push("correct");
      if (st.answered && idx === st.selected && idx !== item.answer) classes.push("wrong");
      return `<button type="button" class="${classes.join(" ")}" data-mini9-answer="${idx}" ${st.answered ? "disabled" : ""}>${esc(opt)}</button>`;
    }).join("");
    root.innerHTML = `
      <div class="mini-quiz-meta"><span>第 ${st.index + 1} / ${MINI9_QUESTIONS.length} 题</span><span>已答对 ${st.score} 题</span></div>
      <h4 class="mini-quiz-q">${esc(item.q)}</h4>
      <div class="mini-quiz-opts">${optionsHtml}</div>
      <div class="mini-quiz-feedback ${st.answered ? "" : "hidden"}">${st.answered ? `<strong>${st.selected === item.answer ? "答对了" : "再记牢一点"}：</strong>${esc(item.explain)}` : ""}</div>
      <button type="button" class="btn btn-primary btn-sm ${st.answered ? "" : "hidden"}" id="mini9Next">${st.index === MINI9_QUESTIONS.length - 1 ? "查看结果" : "下一题"}</button>
    `;
    root.querySelectorAll("[data-mini9-answer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (st.answered) return;
        const chosen = Number(btn.dataset.mini9Answer);
        st.selected = chosen;
        st.answered = true;
        if (chosen === item.answer) st.score += 1;
        renderMini9State();
      });
    });
    const nextBtn = root.querySelector("#mini9Next");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (st.index < MINI9_QUESTIONS.length - 1) {
          st.index += 1;
          st.answered = false;
          st.selected = null;
          renderMini9State();
        } else {
          st.finished = true;
          renderMini9State();
        }
      });
    }
  }

  function initMini9() {
    renderMini9State();
  }

  const MED_MYTHS = [
    { myth: "血糖正常了，就可以自己停药。", truth: "不对", detail: "血糖正常可能是药物在帮你稳住；没有不舒服不代表没有损伤。擅自停药容易反弹，是否减量/停药必须由医生评估。" },
    { myth: "打胰岛素会上瘾，一旦打上就停不下来。", truth: "不对", detail: "胰岛素是人体自身激素，没有成瘾性。它像腿伤时的拐杖，帮胰腺暂时减负；部分患者经医生评估后可以调整方案。" },
    { myth: "降糖药吃得越少越好。", truth: "不对", detail: "药物数量不是唯一指标。合理联合、稳定达标、少低血糖，通常比硬扛高血糖安全；具体方案由医生决定。" },
    { myth: "纯植物偏方可以代替西药，甚至断根。", truth: "危险误区", detail: "宣称“根治、替西药”的偏方可能非法添加，带来低血糖或肝肾损伤风险。不要自行停用处方药或替换偏方，复诊时和医生讨论方案。" }
  ];

  function renderMini10() {
    return `
      ${miniHead("常见用药误区翻翻卡", "先看正面的误区说法，点一下翻到背面看解释。")}
      <div class="flip-grid">
        ${MED_MYTHS.map((m, i) => `
          <button type="button" class="flip-card" data-flip="${i}" aria-expanded="false">
            <span class="flip-front">
              <span class="flip-tag">误区</span>
              <strong>${esc(m.myth)}</strong>
              <span class="flip-hint">点击翻看 ↑</span>
            </span>
            <span class="flip-back">
              <span class="flip-tag correct">真相</span>
              <em>${esc(m.truth)}</em>
              <span class="flip-detail">${esc(m.detail)}</span>
            </span>
          </button>
        `).join("")}
      </div>
      <p class="tiny-note">本卡片仅科普用药理念，不构成任何处方建议；不要自行停药、减量、换药或买偏方。具体调整请到内分泌科或药学门诊评估。</p>
    `;
  }

  function initMini10() {
    document.querySelectorAll("[data-flip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const open = btn.classList.toggle("open");
        btn.setAttribute("aria-expanded", open ? "true" : "false");
      });
    });
  }

  const E11_REVIEW = [
    { id: "eye", label: "眼底筛查：2 型确诊即查；1 型一般从诊断后 5 年开始。此后每年至少 1 次。" },
    { id: "kidney", label: "肾脏：尿白蛋白/肌酐比值（UACR）+ eGFR/肾功能，每年至少 1 次。" },
    { id: "foot", label: "神经与足部检查：每年至少 1 次；每天睡前看看脚底有无破皮、水泡。" },
    { id: "abc", label: "血压、血脂、体重等综合指标：复诊时一起看。" },
    { id: "med", label: "和医生核对当前用药、低血糖风险与复查结果；不自行停药或换药。" }
  ];

  function renderMini11() {
    const raw = loadMiniState(LS_EP11_KEY, []);
    const checked = new Set(Array.isArray(raw) ? raw : []);
    return `
      ${miniHead("年度复查年历", "把所有糖友每年要盯的项目收成一张可勾选的清单；具体项目和频次由医生按个体情况安排。")}
      <div class="mini-check-list">
        ${E11_REVIEW.map((item) => `
          <label class="mini-check-item">
            <input type="checkbox" data-e11-review="${item.id}" ${checked.has(item.id) ? "checked" : ""}>
            <span>${esc(item.label)}</span>
          </label>
        `).join("")}
      </div>
      <div class="mini-result" id="mini11Result" aria-live="polite"></div>
      <div class="callout amber">若出现持续高血糖伴恶心、呕吐、腹痛、呼吸深快或明显嗜睡，请立即急诊。</div>
      <p class="tiny-note">洗脚先用手肘或温度计试水温，别用烫水泡脚；这只是复查沟通清单，不替代医生诊疗。</p>
    `;
  }

  function initMini11() {
    const update = () => {
      const checked = [...document.querySelectorAll("[data-e11-review]:checked")].map((el) => el.dataset.e11Review);
      saveMiniState(LS_EP11_KEY, checked);
      const n = checked.length;
      const message = n === 0
        ? "先和医生确认下一次复查时间，再把项目一项项补进日历。"
        : n < E11_REVIEW.length
          ? "已勾选部分项目；下次复诊时把没勾的项带给医生确认。"
          : "年历上的项目都已勾选，记得按医生建议的时间点真正去做检查。";
      document.getElementById("mini11Result").innerHTML = `<strong>已勾选 ${n} / ${E11_REVIEW.length} 项</strong><p>${esc(message)}</p>`;
    };
    document.querySelectorAll("[data-e11-review]").forEach((el) => el.addEventListener("change", update));
    update();
  }

  function renderMiniTool(ep) {
    switch (ep.id) {
      case 3: return renderMini3();
      case 5: return renderMini5();
      case 6: return renderMini6();
      case 7: return renderMini7();
      case 8: return renderMini8();
      case 9: return renderMini9();
      case 10: return renderMini10();
      case 11: return renderMini11();
      default: return "";
    }
  }

  function initMiniTool(ep) {
    switch (ep.id) {
      case 3: initMini3(); break;
      case 5: initMini5(); break;
      case 6: initMini6(); break;
      case 7: initMini7(); break;
      case 8: initMini8(); break;
      case 9: initMini9(); break;
      case 10: initMini10(); break;
      case 11: initMini11(); break;
      default: break;
    }
  }

  function initPatientBackLink() {
    if (QUERY.get("from") !== "app") return;
    const target = document.querySelector(".hero-copy");
    if (!target || document.getElementById("backToPatient")) return;
    const row = document.createElement("div");
    row.style.marginBottom = "12px";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "backToPatient";
    btn.className = "btn btn-secondary btn-sm";
    btn.textContent = "← 返回顺心健康";
    btn.addEventListener("click", () => {
      if (window.history.length > 1) window.history.back();
      else window.location.assign("/");
    });
    row.appendChild(btn);
    target.insertBefore(row, target.firstChild);
  }

  /* ---------------- Boot ---------------- */
  initPatientBackLink();
  initHero();
  initDirectory();
  initDrawer();
  updateReadProgress();
  applyAudienceUI();
  initCDRS();
  initLabs();
  initPlate();
  initHypo();
  initQuiz();
})();
