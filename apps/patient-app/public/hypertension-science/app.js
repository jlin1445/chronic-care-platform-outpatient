(function () {
  "use strict";

  const DATA = window.HYPERTENSION_SERIES_DATA;
  if (!DATA || !Array.isArray(DATA.episodes)) return;

  const QUERY = new URLSearchParams(window.location.search);
  const PATIENT_UID = (QUERY.get("uid") || "").trim().slice(0, 120);
  const STORAGE_SCOPE = PATIENT_UID ? `:${PATIENT_UID}` : "";
  // The patient-app helper reads this exact key prefix + user id. Keep in sync.
  const LS_READ_KEY = `hypertension_series_read_ids_v1${STORAGE_SCOPE}`;
  const LS_AUD_KEY = `hypertension_series_audience_v1${STORAGE_SCOPE}`;
  const LS_COMMIT_KEY = `hypertension_series_commit_v1${STORAGE_SCOPE}`;
  const TOTAL = DATA.episodes.length;
  const VALID_AUDIENCES = ["all", "prevention", "newly", "management", "family"];

  const AUDIENCE_TIPS = {
    all: "当前显示全部 12 期：先认识血压、学会规范测量，再吃动睡、用药与长期管理，最后辟谣收官。",
    prevention: "你选择了「我想预防」：与预防更相关的期数会保持清晰，其余期数变淡但仍可读。建议从第 1–7 期和第 12 期开始。",
    newly: "你选择了「刚发现偏高」：建议优先看第 1、2、3、6、10、11、12 期，先弄懂一次高算不算、在家怎么测、何时找医生。",
    management: "你选择了「长期管理」：12 期都值得复习，尤其是第 2、6、9、11 期。把记录和小工具用起来，别只记数字。",
    family: "你选择了「帮家人管」：第 2 期教怎么帮家人规范测压，第 9 期聊用药安全，第 11 期整理复诊记录，第 12 期一起辟谣。",
  };

  const state = {
    audience: loadAudience(),
    moduleFilter: "all",
    search: "",
    readIds: loadReadIds(),
    activeEpisodeId: null,
    drawerTab: "content",
    quiz: freshQuiz(),
  };
  let lastFocusedElement = null;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));
  }

  function paragraphs(text) {
    return String(text || "")
      .split(/\n\s*\n/)
      .map((block) => `<p>${esc(block).replace(/\n/g, "<br>")}</p>`)
      .join("");
  }

  /* ---------------- Storage / progress ---------------- */

  function loadReadIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_READ_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return Array.from(new Set(raw.filter((n) => Number.isInteger(n) && n >= 1 && n <= TOTAL))).sort((a, b) => a - b);
    } catch (_) {
      return [];
    }
  }

  function saveReadIds() {
    try {
      localStorage.setItem(LS_READ_KEY, JSON.stringify(state.readIds));
    } catch (_) {
      /* Private mode / storage disabled: learning still works, progress just won't persist. */
    }
  }

  function loadAudience() {
    try {
      const value = localStorage.getItem(LS_AUD_KEY);
      return VALID_AUDIENCES.includes(value) ? value : "all";
    } catch (_) {
      return "all";
    }
  }

  function saveAudience() {
    try {
      localStorage.setItem(LS_AUD_KEY, state.audience);
    } catch (_) {
      /* ignore */
    }
  }

  function loadCommit() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_COMMIT_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }

  function saveCommit(values) {
    try {
      localStorage.setItem(LS_COMMIT_KEY, JSON.stringify(values));
    } catch (_) {
      /* ignore */
    }
  }

  function updateProgressUI() {
    const n = state.readIds.length;
    $("readCount").textContent = String(n);
    $("progressRead").textContent = String(n);
    const fill = $("progressFill");
    if (fill) fill.style.width = `${Math.round((n / TOTAL) * 100)}%`;

    let hint = "从你最想知道的一期开始，每期约 3–5 分钟。";
    if (n === TOTAL) {
      hint = "12 期全部学完！可以回头复习小测，或把行动卡挑一件继续做。";
    } else if (n > 0) {
      const next = DATA.episodes.find((ep) => !state.readIds.includes(ep.id));
      hint = `已学 ${n} 期，继续保持${next ? `；下一期可以看第 ${next.id} 期` : ""}。`;
    }
    $("progressHint").textContent = hint;
  }

  /* ---------------- Audience / directory ---------------- */

  function applyAudienceUI() {
    document.querySelectorAll(".aud-btn").forEach((btn) => {
      const active = btn.dataset.audience === state.audience;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("audienceTip").textContent = AUDIENCE_TIPS[state.audience];
    renderEpisodes();
  }

  function renderEpisodes() {
    const grid = $("episodesGrid");
    const kw = state.search.trim().toLowerCase();
    const filtered = DATA.episodes.filter((ep) => {
      const matchModule = state.moduleFilter === "all" || ep.module === state.moduleFilter;
      if (!matchModule) return false;
      if (!kw) return true;
      const hay = [
        ep.num,
        ep.title,
        ep.subtitle,
        ep.module,
        ep.core,
        ep.suitable,
        ep.keyPoints.join(" "),
        ep.tool.title,
        ep.tool.tabLabel,
      ].join(" ").toLowerCase();
      return hay.includes(kw);
    });

    $("filterCount").textContent = `显示 ${filtered.length} 期${state.audience !== "all" ? " · 与所选视角相关的期数已高亮" : ""}`;

    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">没有找到“${esc(state.search)}”。试试搜索“测压”“盐”“打鼾”“停药”，或者点“全部 12 期”重置筛选。</div>`;
      return;
    }

    grid.innerHTML = filtered.map((ep) => {
      const isRead = state.readIds.includes(ep.id);
      const matchesAudience = state.audience === "all" || ep.audiences.includes(state.audience);
      const readBadge = isRead
        ? '<span class="badge badge-blue">已读</span>'
        : '<span class="badge badge-teal">互动学习</span>';
      const startBadge = ep.id === 1 && !isRead
        ? '<span class="badge badge-amber">建议从这里开始</span>'
        : "";
      return `
        <button type="button" class="ep-card ${matchesAudience ? "" : "dimmed"} ${isRead ? "read" : ""}" data-open-ep="${ep.id}" aria-label="第 ${ep.id} 期：${esc(ep.title)}">
          <div class="ep-top">
            <span class="ep-num">第 ${ep.num} 期 · ${esc(ep.module)}</span>
            <div class="ep-badges">${readBadge}${startBadge}</div>
          </div>
          <h3 class="ep-title">${esc(ep.title)}</h3>
          <p class="ep-sub">${esc(ep.subtitle)}</p>
          <div class="ep-badges">
            <span class="badge badge-slate">小测 ${ep.quiz.length} 题</span>
            <span class="badge badge-slate">${esc(ep.tool.tabLabel)}</span>
          </div>
          <div class="ep-footer">
            <span>${esc(ep.readTime)}</span>
            <span class="ep-cta">打开本期 →</span>
          </div>
        </button>`;
    }).join("");

    grid.querySelectorAll("[data-open-ep]").forEach((card) => {
      card.addEventListener("click", () => openDrawer(Number(card.dataset.openEp)));
    });
  }

  function initDirectory() {
    document.querySelectorAll("#moduleFilters .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.moduleFilter = pill.dataset.module;
        document.querySelectorAll("#moduleFilters .filter-pill").forEach((p) => {
          p.classList.toggle("active", p === pill);
        });
        renderEpisodes();
      });
    });

    $("episodeSearch").addEventListener("input", (event) => {
      state.search = event.target.value;
      renderEpisodes();
    });
  }

  /* ---------------- Hero: audience + BP range demo ---------------- */

  function classifyClinicBp(sbp, dbp) {
    if (sbp < dbp) {
      return {
        key: "invalid",
        kicker: "请检查数字",
        title: "通常是高压高于低压",
        text: "请重新看一遍血压计：收缩压（高压）通常高于舒张压（低压）。这个演示不能用来判断真实血压。",
        tone: "warn",
      };
    }
    if (sbp >= 180 || dbp >= 120) {
      return {
        key: "danger",
        kicker: "读数很高 · 别自行加药",
        title: "先安静休息，尽快联系医生",
        text: "休息后复测仍很高，或越来越不舒服，请尽快联系医生/就诊。若同时出现胸痛、呼吸困难、剧烈头痛、视物模糊、言语不清、一侧肢体无力或意识改变，立即拨打 120。不要自行加服降压药。",
        tone: "danger",
      };
    }
    if (sbp >= 140 || dbp >= 90) {
      return {
        key: "warn",
        kicker: "达到诊室高血压界值",
        title: "一次高，还不能自己下结论",
        text: "按诊室血压标准，这个数值达到了高血压界值。请规范复测，并由医生结合家庭血压或动态血压评估。不要自己按一个读数调药。",
        tone: "warn",
      };
    }
    if (sbp >= 120 || dbp >= 80) {
      return {
        key: "note",
        kicker: "正常高值",
        title: "不是高血压，但值得早点管",
        text: "血压在 120–139/80–89 mmHg 属于正常高值；先从少盐、动起来和规律作息开始，并定期复测。",
        tone: "note",
      };
    }
    if (sbp < 90 || dbp < 60) {
      return {
        key: "low",
        kicker: "血压偏低示意",
        title: "数值偏低，留意有没有不适",
        text: "如果同时有头晕、乏力、眼前发黑等不适，请告诉医生。正在服降压药的人，不要自行停药或调药，先和医生确认。",
        tone: "note",
      };
    }
    return {
      key: "normal",
      kicker: "正常血压范围",
      title: "继续保持好习惯",
      text: "以诊室血压为例，低于 120/80 mmHg。如果家里有人高血压，或你口重、久坐、超重，更值得定期量血压。",
      tone: "normal",
    };
  }

  function updateHeroBp() {
    const sbp = Number($("heroSbp").value);
    const dbp = Number($("heroDbp").value);
    $("heroSbpVal").textContent = String(sbp);
    $("heroDbpVal").textContent = String(dbp);
    const result = classifyClinicBp(sbp, dbp);
    const box = $("heroBpResult");
    box.dataset.tone = result.tone;
    box.innerHTML = `<span class="h-bp-result-kicker">${esc(result.kicker)}</span><strong>${esc(result.title)}</strong><p>${esc(result.text)}</p>`;
  }

  function initHero() {
    document.querySelectorAll(".aud-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.audience = btn.dataset.audience;
        saveAudience();
        applyAudienceUI();
        const episodes = $("episodes");
        if (episodes) episodes.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    $("heroSbp").addEventListener("input", updateHeroBp);
    $("heroDbp").addEventListener("input", updateHeroBp);
    updateHeroBp();

    $("startFirstEpisode").addEventListener("click", () => openDrawer(1));
  }

  /* ---------------- Drawer ---------------- */

  function freshQuiz() {
    return { index: 0, selected: null, score: 0, done: false };
  }

  function currentEpisode() {
    return DATA.episodes.find((ep) => ep.id === state.activeEpisodeId) || null;
  }

  function openDrawer(epId) {
    const ep = DATA.episodes.find((item) => item.id === epId);
    if (!ep) return;
    lastFocusedElement = document.activeElement;
    state.activeEpisodeId = epId;
    state.drawerTab = "content";
    state.quiz = freshQuiz();
    renderDrawer(ep);
    $("drawerBackdrop").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    $("closeDrawerBtn").focus({ preventScroll: true });
  }

  function closeDrawer() {
    const closingId = state.activeEpisodeId;
    $("drawerBackdrop").classList.add("hidden");
    document.body.style.overflow = "";
    state.activeEpisodeId = null;
    if (closingId) {
      const card = document.querySelector(`[data-open-ep="${closingId}"]`);
      if (card) card.focus({ preventScroll: true });
    } else if (lastFocusedElement && document.contains(lastFocusedElement)) {
      lastFocusedElement.focus({ preventScroll: true });
    }
  }

  function drawerTabs(ep) {
    return [
      { key: "content", label: "本期学习" },
      { key: "quiz", label: `互动小测（${ep.quiz.length}）` },
      { key: "tool", label: ep.tool.tabLabel || "动手试一试" },
    ];
  }

  function renderDrawer(ep) {
    $("drawerMeta").innerHTML = `
      <span class="badge badge-teal">第 ${ep.num} 期 · ${esc(ep.module)}</span>
      <span class="badge badge-slate">${esc(ep.readTime)}</span>
      <span class="badge badge-blue">小测 + 动手小工具</span>`;
    $("drawerTitle").textContent = ep.title;
    renderTabs(ep);
    renderDrawerBody(ep);
    syncReadButton();
    $("nextEpisodeBtn").textContent = ep.id === TOTAL ? "回到目录" : "下一期 →";
  }

  function renderTabs(ep) {
    $("drawerTabs").innerHTML = drawerTabs(ep).map((tab) =>
      `<button type="button" class="drawer-tab ${state.drawerTab === tab.key ? "active" : ""}" data-dtab="${tab.key}" aria-selected="${state.drawerTab === tab.key ? "true" : "false"}">${esc(tab.label)}</button>`
    ).join("");
  }

  function syncReadButton() {
    const ep = currentEpisode();
    if (!ep) return;
    const isRead = state.readIds.includes(ep.id);
    const btn = $("toggleReadBtn");
    btn.textContent = isRead ? "已学完（点击取消）" : "完成本期学习";
    btn.classList.toggle("is-read", isRead);
    btn.setAttribute("aria-pressed", isRead ? "true" : "false");
  }

  function gotoDrawerTab(tab) {
    const ep = currentEpisode();
    if (!ep) return;
    state.drawerTab = tab;
    renderTabs(ep);
    renderDrawerBody(ep);
  }

  function renderDrawerBody(ep) {
    const body = $("drawerBody");
    if (state.drawerTab === "quiz") {
      body.innerHTML = renderQuiz(ep);
      initQuiz(ep);
    } else if (state.drawerTab === "tool") {
      body.innerHTML = renderTool(ep);
      initTool(ep);
    } else {
      body.innerHTML = renderContent(ep);
      body.querySelectorAll("[data-goto-tab]").forEach((btn) => {
        btn.addEventListener("click", () => gotoDrawerTab(btn.dataset.gotoTab));
      });
    }
    body.scrollTop = 0;
  }

  function renderContent(ep) {
    const sources = ep.sourceKeys.map((key) => DATA.sources[key] || key).join("、");
    return `
      <div class="h-content">
        <div class="h-core-callout">
          <span>一句话记住</span>
          <p>${esc(ep.core)}</p>
        </div>
        <p class="tiny-note">本期适合：${esc(ep.suitable)}</p>

        <h3>先想一想</h3>
        <p class="h-open-question">${esc(ep.openingQuestion)}</p>

        <h3>先读这一篇</h3>
        <div class="h-article">${paragraphs(ep.intro)}</div>

        <h3>记住这 3 句话</h3>
        <ul class="h-keypoints">
          ${ep.keyPoints.map((point) => `<li>${esc(point)}</li>`).join("")}
        </ul>

        <details class="h-minute">
          <summary>一分钟速记（文字版）</summary>
          <div class="h-article">${paragraphs(ep.oneMinute)}</div>
        </details>

        <p class="h-source">依据：${esc(sources)}。科普内容仅作健康教育参考，不替代医生诊疗；具体目标与用药请遵医嘱。</p>

        <div class="h-content-actions">
          <button type="button" class="btn btn-primary btn-sm" data-goto-tab="quiz">去做本期小测 →</button>
          <button type="button" class="btn btn-secondary btn-sm" data-goto-tab="tool">${esc(ep.tool.tabLabel || "动手试一试")} →</button>
        </div>
      </div>`;
  }

  /* ---------------- Quiz ---------------- */

  function renderQuiz(ep) {
    const quiz = state.quiz;
    const total = ep.quiz.length;
    if (quiz.done) {
      const message = quiz.score === total
        ? "全部答对！可以把解释再读一遍，加深记忆。"
        : "答错的题，把解释再读一遍，比只记分数更重要。";
      return `
        <div class="h-quiz-shell">
          <div class="h-quiz-summary">
            <span class="h-quiz-medal">${total > 2 ? "10 题闯关完成" : "本期小测完成"}</span>
            <div class="h-quiz-score"><strong>${quiz.score}</strong><span>/ ${total}</span></div>
            <p>${esc(message)}</p>
            <p class="tiny-note">别忘了点下方「完成本期学习」，让患者端首页的进度更新。</p>
            <div class="h-quiz-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-quiz-retry>再测一次</button>
              <button type="button" class="btn btn-primary btn-sm" data-quiz-go-tool>去做${esc(ep.tool.tabLabel || "小工具")} →</button>
            </div>
          </div>
        </div>`;
    }

    const q = ep.quiz[quiz.index];
    const selected = quiz.selected;
    const isCorrect = selected === q.answer;
    const progress = Math.round(((quiz.index + (selected === null ? 0 : 1)) / total) * 100);
    const options = q.options.map((option, idx) => {
      let cls = "h-quiz-option";
      if (selected !== null) {
        if (idx === q.answer) cls += " correct";
        if (idx === selected && idx !== q.answer) cls += " wrong";
      }
      const selectedAttr = selected === idx ? ' aria-pressed="true"' : ' aria-pressed="false"';
      return `<button type="button" class="${cls}" data-quiz-option="${idx}" ${selected === null ? "" : "disabled"}${selectedAttr}>${esc(option)}</button>`;
    }).join("");

    return `
      <div class="h-quiz-shell">
        <div class="h-quiz-meta">
          <span>第 ${quiz.index + 1} / ${total} 题</span>
          <span>答对 ${quiz.score} 题</span>
        </div>
        <div class="h-progress-track h-quiz-track"><span class="h-progress-fill" style="width:${progress}%"></span></div>
        <p class="h-quiz-question">${esc(q.q)}</p>
        <div class="h-quiz-options">${options}</div>
        ${selected === null ? "" : `
          <div class="h-quiz-feedback ${isCorrect ? "is-ok" : "is-bad"}" aria-live="polite">
            <strong>${isCorrect ? "回答正确" : "再想一想"}</strong>
            <p>${esc(q.explain)}</p>
          </div>
          <div class="h-quiz-actions">
            <button type="button" class="btn btn-primary btn-sm" data-quiz-next>${quiz.index + 1 < total ? "下一题 →" : "看结果 →"}</button>
          </div>`}
      </div>`;
  }

  function initQuiz(ep) {
    const body = $("drawerBody");
    body.querySelectorAll("[data-quiz-option]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.quiz.selected !== null) return;
        const idx = Number(btn.dataset.quizOption);
        state.quiz.selected = idx;
        if (idx === ep.quiz[state.quiz.index].answer) state.quiz.score += 1;
        renderDrawerBody(ep);
      });
    });

    const next = body.querySelector("[data-quiz-next]");
    if (next) {
      next.addEventListener("click", () => {
        if (state.quiz.index + 1 < ep.quiz.length) {
          state.quiz.index += 1;
          state.quiz.selected = null;
          renderDrawerBody(ep);
        } else {
          state.quiz.done = true;
          renderDrawerBody(ep);
        }
      });
    }

    const retry = body.querySelector("[data-quiz-retry]");
    if (retry) {
      retry.addEventListener("click", () => {
        state.quiz = freshQuiz();
        renderDrawerBody(ep);
      });
    }

    const goTool = body.querySelector("[data-quiz-go-tool]");
    if (goTool) goTool.addEventListener("click", () => gotoDrawerTab("tool"));
  }

  /* ---------------- Mini tools ---------------- */

  function toolHead(tool) {
    return `
      <div class="h-tool-head">
        <span class="badge badge-teal">动手试一试 · 只在本设备计算</span>
        <h3>${esc(tool.title)}</h3>
        <p>${esc(tool.intro)}</p>
      </div>`;
  }

  function toolNote(text) {
    return text ? `<div class="h-tool-note">${esc(text)}</div>` : "";
  }

  function renderTool(ep) {
    const tool = ep.tool;
    const head = toolHead(tool);
    const note = toolNote(tool.note);

    if (tool.type === "flip") {
      return `${head}
        <div class="h-flip-grid">
          ${tool.cards.map((card) => `
            <button type="button" class="h-flip-card" data-flip-card aria-expanded="false">
              <span class="h-flip-tag">${esc(card.tag || "")}</span>
              <span class="h-flip-front">${esc(card.front)}</span>
              <span class="h-flip-back">${esc(card.back)}</span>
              <span class="h-flip-hint">点开看解释</span>
            </button>`).join("")}
        </div>
        ${note}`;
    }

    if (tool.type === "steps") {
      return `${head}
        <div class="h-steps-list">
          ${tool.steps.map((step, idx) => `
            <label class="h-step-item">
              <input type="checkbox" data-step-check="${idx}">
              <span class="h-step-num">${idx + 1}</span>
              <span class="h-step-text"><strong>${esc(step.title)}</strong><small>${esc(step.detail)}</small></span>
            </label>`).join("")}
        </div>
        <div class="h-tool-meter">
          <span>已确认 <strong id="hStepsDone">0</strong> / ${tool.steps.length}</span>
          <div class="h-progress-track"><span class="h-progress-fill" id="hStepsFill"></span></div>
        </div>
        <div class="h-tool-feedback" id="hStepsResult" aria-live="polite">从第 1 步开始，逐项确认。</div>
        ${note}`;
    }

    if (tool.type === "sodium") {
      const examples = (tool.examples || []).map((mg) =>
        `<button type="button" class="h-chip-button" data-sodium-example="${mg}">${mg} mg</button>`
      ).join("");
      return `${head}
        <div class="h-calc-shell">
          <label class="h-input-label" for="hSodiumInput">营养成分表里的“钠”（mg / 每份）</label>
          <div class="h-input-row">
            <input type="number" id="hSodiumInput" min="0" max="10000" step="1" inputmode="decimal" placeholder="例如 600">
            <span class="h-input-unit">mg</span>
          </div>
          <div class="h-chip-row">
            <span class="h-chip-label">没有包装食品？点一个数字试试：</span>
            ${examples}
          </div>
          <div class="h-calc-result" id="hSodiumResult" aria-live="polite">输入“钠”的毫克数，看看大约相当于多少克盐。</div>
        </div>
        ${note}`;
    }

    if (tool.type === "plate") {
      return `${head}
        <div class="h-plate-form">
          ${tool.groups.map((group, gi) => `
            <fieldset class="h-plate-group">
              <legend>${esc(group.label)}</legend>
              ${group.options.map((option, oi) => `
                <label class="h-radio-option">
                  <input type="radio" name="hPlateGroup${gi}" value="${oi}" data-plate-group="${gi}" data-plate-opt="${oi}">
                  <span>${esc(option.label)}</span>
                </label>`).join("")}
            </fieldset>`).join("")}
          <button type="button" class="btn btn-secondary btn-sm h-reset-button" data-plate-reset>重新选</button>
        </div>
        <div class="h-tool-feedback" id="hPlateResult" aria-live="polite">${esc(tool.partialText)}</div>
        ${note}`;
    }

    if (tool.type === "bmi") {
      return `${head}
        <div class="h-bmi-form">
          <label class="h-input-label" for="hBmiHeight">身高（cm）<input type="number" id="hBmiHeight" min="100" max="230" step="0.1" inputmode="decimal" placeholder="如 165"></label>
          <label class="h-input-label" for="hBmiWeight">体重（kg）<input type="number" id="hBmiWeight" min="25" max="300" step="0.1" inputmode="decimal" placeholder="如 65"></label>
          <label class="h-input-label" for="hBmiWaist">腰围（cm）<input type="number" id="hBmiWaist" min="40" max="200" step="0.1" inputmode="decimal" placeholder="如 82"></label>
          <label class="h-input-label" for="hBmiSex">性别（用于腰围界值）
            <select id="hBmiSex">
              <option value="">请选择</option>
              <option value="female">女性</option>
              <option value="male">男性</option>
            </select>
          </label>
        </div>
        <div class="h-form-actions">
          <button type="button" class="btn btn-primary btn-sm" id="hBmiCalc">算一算</button>
          <button type="button" class="btn btn-secondary btn-sm" id="hBmiExample">填入示例</button>
        </div>
        <div class="h-bmi-result h-tool-feedback" id="hBmiResult" aria-live="polite">输入身高、体重和腰围，查看筛查区间。</div>
        ${note}`;
    }

    if (tool.type === "activity") {
      const days = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      const options = [0, 10, 20, 30, 45, 60].map((v) => `<option value="${v}">${v} 分钟</option>`).join("");
      return `${head}
        <div class="h-week-form">
          ${days.map((day, idx) => `
            <label class="h-day-row"><span>${day}</span><select data-activity-day="${idx}" aria-label="${day}运动分钟数">${options}</select></label>`).join("")}
        </div>
        <div class="h-form-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="hActExample">填入示例：5 天 × 30 分钟</button>
        </div>
        <div class="h-activity-total"><span>本周合计</span><strong id="hActTotal">0</strong><span>分钟</span></div>
        <div class="h-progress-track"><span class="h-progress-fill" id="hActFill"></span></div>
        <div class="h-tool-feedback" id="hActResult" aria-live="polite">先把每天想动的分钟数选进来吧。</div>
        ${note}`;
    }

    if (tool.type === "osa") {
      return `${head}
        <div class="h-check-list">
          ${tool.items.map((item, idx) => `
            <label class="h-check-item">
              <input type="checkbox" data-osa-check="${idx}">
              <span>${esc(item)}</span>
            </label>`).join("")}
        </div>
        <div class="h-tool-feedback" id="hOsaResult" aria-live="polite">${esc(tool.lowText)}</div>
        ${note}`;
    }

    if (tool.type === "pattern") {
      const group = (data, name) => `
        <fieldset class="h-pattern-group">
          <legend>${esc(data.question)}</legend>
          ${data.options.map((option) => `
            <label class="h-radio-option">
              <input type="radio" name="${name}" value="${esc(option.value)}">
              <span>${esc(option.label)}</span>
            </label>`).join("")}
        </fieldset>`;
      return `${head}
        <form id="hPatternForm" class="h-pattern-form">
          ${group(tool.clinic, "clinic")}
          ${group(tool.home, "home")}
          <div class="h-form-actions"><button type="submit" class="btn btn-primary btn-sm">看看可能的情境</button></div>
        </form>
        <div class="h-tool-feedback" id="hPatternResult" aria-live="polite">选好两个血压情况，再点“看看可能的情境”。</div>
        ${note}`;
    }

    if (tool.type === "recordChecklist") {
      return `${head}
        <div class="h-record-card">
          <div class="h-record-title">每次记录时，这 5 项别漏</div>
          <div class="h-check-list">
            ${tool.items.map((item, idx) => `
              <label class="h-check-item">
                <input type="checkbox" data-record-check="core-${idx}">
                <span>${esc(item)}</span>
              </label>`).join("")}
          </div>
          ${tool.extra && tool.extra.length ? `
            <div class="h-record-extra-title">复诊时，再带上这 ${tool.extra.length} 样</div>
            <div class="h-check-list">
              ${tool.extra.map((item, idx) => `
                <label class="h-check-item">
                  <input type="checkbox" data-record-check="extra-${idx}">
                  <span>${esc(item)}</span>
                </label>`).join("")}
            </div>` : ""}
        </div>
        <div class="h-tool-feedback" id="hRecordResult" aria-live="polite">还没开始？对照一下，看看还差哪些。</div>
        ${note}`;
    }

    if (tool.type === "commit") {
      const saved = loadCommit();
      return `${head}
        <div class="h-commit-list">
          ${tool.options.map((option, idx) => `
            <label class="h-check-item h-commit-item">
              <input type="checkbox" data-commit-check="${idx}" ${saved.includes(idx) ? "checked" : ""}>
              <span>${esc(option)}</span>
            </label>`).join("")}
        </div>
        <div class="h-tool-feedback" id="hCommitResult" aria-live="polite">先选一个你最愿意做的。</div>
        ${note}`;
    }

    return `${head}<p class="tiny-note">这个互动工具正在准备中。</p>`;
  }

  function initTool(ep) {
    const tool = ep.tool;
    const body = $("drawerBody");

    if (tool.type === "flip") {
      body.querySelectorAll("[data-flip-card]").forEach((card) => {
        card.addEventListener("click", () => {
          const next = card.getAttribute("aria-expanded") !== "true";
          card.setAttribute("aria-expanded", next ? "true" : "false");
          card.classList.toggle("flipped", next);
        });
      });
      return;
    }

    if (tool.type === "steps") {
      const checks = Array.from(body.querySelectorAll("[data-step-check]"));
      const update = () => {
        const done = checks.filter((c) => c.checked).length;
        $("hStepsDone").textContent = String(done);
        $("hStepsFill").style.width = `${Math.round((done / checks.length) * 100)}%`;
        const result = $("hStepsResult");
        if (done === checks.length) {
          result.className = "h-tool-feedback is-ok";
          result.textContent = tool.doneText;
        } else {
          result.className = "h-tool-feedback";
          result.textContent = done === 0 ? "从第 1 步开始，逐项确认。" : `还有 ${checks.length - done} 步没有确认，继续慢慢来。`;
        }
      };
      checks.forEach((c) => c.addEventListener("change", update));
      update();
      return;
    }

    if (tool.type === "sodium") {
      const input = $("hSodiumInput");
      const result = $("hSodiumResult");
      const update = () => {
        const raw = input.value.trim();
        const mg = Number(raw);
        if (raw === "" || !Number.isFinite(mg) || mg < 0) {
          result.className = "h-calc-result";
          result.textContent = "输入“钠”的毫克数，看看大约相当于多少克盐。";
          return;
        }
        const grams = mg / 400;
        const gramsText = grams >= 10 ? grams.toFixed(0) : grams.toFixed(1).replace(/\.0$/, "");
        result.className = "h-calc-result is-filled";
        result.innerHTML = `<strong>约 ${esc(gramsText)} g 盐</strong><span>按钠 400 mg ≈ 盐 1 g 估算</span><p>成人每日食盐建议 <strong>&lt;5 g</strong>（约钠 &lt;2000 mg）。别忘了把一天里所有食物加起来。</p>`;
      };
      input.addEventListener("input", update);
      body.querySelectorAll("[data-sodium-example]").forEach((btn) => {
        btn.addEventListener("click", () => {
          input.value = btn.dataset.sodiumExample;
          update();
          input.focus();
        });
      });
      update();
      return;
    }

    if (tool.type === "plate") {
      const result = $("hPlateResult");
      const update = () => {
        const chosen = tool.groups.map((group, gi) => {
          const checked = body.querySelector(`input[name="hPlateGroup${gi}"]:checked`);
          return checked ? group.options[Number(checked.value)] : null;
        });
        if (chosen.some((item) => item === null)) {
          result.className = "h-tool-feedback";
          result.textContent = tool.partialText;
          return;
        }
        const warnings = chosen.filter((item) => item.level === "warn").map((item) => item.tip);
        const goodCount = chosen.filter((item) => item.level === "good").length;
        if (!warnings.length) {
          result.className = "h-tool-feedback is-ok";
          result.innerHTML = `<strong>搭配不错</strong><p>${esc(tool.allGoodText)}</p>`;
        } else {
          result.className = "h-tool-feedback is-warn";
          result.innerHTML = `<strong>可以再换一换</strong><p>${esc(tool.mixText)}</p><ul>${warnings.map((tip) => `<li>${esc(tip)}</li>`).join("")}</ul><p class="h-small">这一盘里更推荐的选择：${goodCount} / ${tool.groups.length}</p>`;
        }
      };
      body.querySelectorAll("[data-plate-group]").forEach((radio) => radio.addEventListener("change", update));
      const reset = body.querySelector("[data-plate-reset]");
      if (reset) {
        reset.addEventListener("click", () => {
          body.querySelectorAll('input[type="radio"]').forEach((r) => { r.checked = false; });
          update();
        });
      }
      update();
      return;
    }

    if (tool.type === "bmi") {
      const heightEl = $("hBmiHeight");
      const weightEl = $("hBmiWeight");
      const waistEl = $("hBmiWaist");
      const sexEl = $("hBmiSex");
      const result = $("hBmiResult");

      const show = (cls, html) => {
        result.className = `h-tool-feedback h-bmi-result ${cls}`;
        result.innerHTML = html;
      };

      const calc = () => {
        const height = Number(heightEl.value);
        const weight = Number(weightEl.value);
        const waist = Number(waistEl.value);
        const sex = sexEl.value;
        if (!(height >= 100 && height <= 230) || !(weight >= 25 && weight <= 300) || !(waist >= 40 && waist <= 200) || !sex) {
          show("", "<strong>还差一点信息</strong><p>请输入身高（100–230 cm）、体重（25–300 kg）、腰围（40–200 cm），并选择性别。</p>");
          return;
        }
        const bmi = weight / Math.pow(height / 100, 2);
        let bmiLabel = "";
        let bmiTone = "is-ok";
        if (bmi < 18.5) { bmiLabel = "偏瘦范围"; bmiTone = "is-warn"; }
        else if (bmi < 24) { bmiLabel = "正常范围"; bmiTone = "is-ok"; }
        else if (bmi < 28) { bmiLabel = "超重范围"; bmiTone = "is-warn"; }
        else { bmiLabel = "肥胖范围"; bmiTone = "is-bad"; }

        const waistCut = sex === "male" ? 90 : 85;
        const waistHigh = waist >= waistCut;
        const waistText = waistHigh
          ? `腰围达到中心性肥胖筛查界值（${sex === "male" ? "男性" : "女性"} ≥${waistCut} cm）。`
          : `腰围未达到中心性肥胖筛查界值（${sex === "male" ? "男性" : "女性"} ≥${waistCut} cm）。`;
        let extra = "";
        if (bmi >= 24 || waistHigh) {
          const low = (weight * 0.05).toFixed(1);
          const high = (weight * 0.10).toFixed(1);
          extra = `<p>如果医生认为需要减重，减重 5%–10% 约相当于 <strong>${low}–${high} kg</strong>，可以作为和医生讨论的参考目标；别追求“暴瘦”。</p>`;
        } else if (bmi < 18.5) {
          extra = "<p>体重偏轻，不建议自行减重；如有需要，和医生或营养师讨论。</p>";
        } else {
          extra = "<p>目前体重指数和腰围都未达到上述筛查界值；继续保持规律饮食和运动。</p>";
        }
        show(bmiTone, `<strong>BMI ${bmi.toFixed(1)} · ${esc(bmiLabel)}</strong><p>${esc(waistText)}</p>${extra}<p class="h-small">这是筛查工具，不是诊断。</p>`);
      };

      $("hBmiCalc").addEventListener("click", calc);
      $("hBmiExample").addEventListener("click", () => {
        heightEl.value = String(tool.example.height);
        weightEl.value = String(tool.example.weight);
        waistEl.value = String(tool.example.waist);
        sexEl.value = tool.example.sex;
        calc();
      });
      show("", "<strong>结果会显示在这里</strong><p>输入身高、体重和腰围，查看筛查区间。</p>");
      return;
    }

    if (tool.type === "activity") {
      const selects = Array.from(body.querySelectorAll("[data-activity-day]"));
      const result = $("hActResult");
      const update = () => {
        const total = selects.reduce((sum, el) => sum + Number(el.value || 0), 0);
        $("hActTotal").textContent = String(total);
        $("hActFill").style.width = `${Math.min(100, Math.round((total / tool.target) * 100))}%`;
        if (total === 0) {
          result.className = "h-tool-feedback";
          result.textContent = "先把每天想动的分钟数选进来吧。";
        } else if (total < tool.target) {
          result.className = "h-tool-feedback is-warn";
          result.innerHTML = `<strong>还差 ${tool.target - total} 分钟</strong><p>可以分多次累计。从今天快走 10 分钟开始，也可以。</p>`;
        } else if (total === tool.target) {
          result.className = "h-tool-feedback is-ok";
          result.textContent = "达到 150 分钟目标！记得量力而行，再配合每周 2 次力量练习。";
        } else {
          result.className = "h-tool-feedback is-ok";
          result.textContent = "已经达到 150 分钟了！按自己的体力和医生建议来，不用硬撑。";
        }
      };
      selects.forEach((el) => el.addEventListener("change", update));
      $("hActExample").addEventListener("click", () => {
        selects.forEach((el, i) => { el.value = String(tool.examplePlan[i] || 0); });
        update();
      });
      update();
      return;
    }

    if (tool.type === "osa") {
      const checks = Array.from(body.querySelectorAll("[data-osa-check]"));
      const result = $("hOsaResult");
      const update = () => {
        const count = checks.filter((c) => c.checked).length;
        if (count === 0) {
          result.className = "h-tool-feedback";
          result.textContent = tool.lowText;
        } else {
          result.className = "h-tool-feedback is-warn";
          result.textContent = tool.someText.replace("X", String(count));
        }
      };
      checks.forEach((c) => c.addEventListener("change", update));
      update();
      return;
    }

    if (tool.type === "pattern") {
      const form = $("hPatternForm");
      const result = $("hPatternResult");
      form.addEventListener("change", () => {
        result.className = "h-tool-feedback";
        result.textContent = "选好两个血压情况，再点“看看可能的情境”。";
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const formData = new FormData(form);
        const clinic = formData.get("clinic");
        const home = formData.get("home");
        if (!clinic || !home) {
          result.className = "h-tool-feedback";
          result.textContent = "请两个问题都选择后，再看结果。";
          return;
        }
        const out = tool.results[`${clinic}_${home}`];
        if (!out) return;
        result.className = `h-tool-feedback is-${out.tone}`;
        result.innerHTML = `<strong>${esc(out.title)}</strong><p>${esc(out.text)}</p>`;
      });
      return;
    }

    if (tool.type === "recordChecklist") {
      const checks = Array.from(body.querySelectorAll("[data-record-check]"));
      const result = $("hRecordResult");
      const update = () => {
        const core = checks.filter((c) => c.dataset.recordCheck.startsWith("core-") && c.checked).length;
        const extra = checks.filter((c) => c.dataset.recordCheck.startsWith("extra-") && c.checked).length;
        if (core === tool.items.length) {
          result.className = "h-tool-feedback is-ok";
          const extraNote = tool.extra && extra < tool.extra.length
            ? ` 复诊材料还带了 ${extra} / ${tool.extra.length} 项，没带的可以再补上。`
            : tool.extra ? " 复诊材料也都带上了。" : "";
          result.innerHTML = `<strong>核心 ${tool.items.length} 项齐全</strong><p>${esc(tool.allText)}${extraNote}</p>`;
        } else {
          result.className = "h-tool-feedback";
          result.innerHTML = `<p>还有 ${tool.items.length - core} 项没勾上。把这些记全，复诊时医生更容易判断。</p>`;
        }
      };
      checks.forEach((c) => c.addEventListener("change", update));
      update();
      return;
    }

    if (tool.type === "commit") {
      const checks = Array.from(body.querySelectorAll("[data-commit-check]"));
      const result = $("hCommitResult");
      const update = () => {
        const chosen = checks.filter((c) => c.checked).map((c) => Number(c.dataset.commitCheck));
        saveCommit(chosen);
        if (!chosen.length) {
          result.className = "h-tool-feedback";
          result.textContent = "先选一个你最愿意做的。";
          return;
        }
        result.className = "h-tool-feedback is-ok";
        result.innerHTML = `<strong>你把第一步选出来了</strong><p>${esc(tool.feedback)}</p><ul>${chosen.map((i) => `<li>${esc(tool.options[i])}</li>`).join("")}</ul>`;
      };
      checks.forEach((c) => c.addEventListener("change", update));
      update();
    }
  }

  /* ---------------- Drawer wiring / init ---------------- */

  function initDrawer() {
    $("closeDrawerBtn").addEventListener("click", closeDrawer);
    $("drawerBackdrop").addEventListener("click", (event) => {
      if (event.target === $("drawerBackdrop")) closeDrawer();
    });

    $("drawerTabs").addEventListener("click", (event) => {
      const btn = event.target.closest("[data-dtab]");
      if (!btn || !currentEpisode()) return;
      gotoDrawerTab(btn.dataset.dtab);
    });

    $("toggleReadBtn").addEventListener("click", () => {
      const ep = currentEpisode();
      if (!ep) return;
      if (state.readIds.includes(ep.id)) {
        state.readIds = state.readIds.filter((id) => id !== ep.id);
      } else {
        state.readIds = Array.from(new Set([...state.readIds, ep.id])).sort((a, b) => a - b);
      }
      saveReadIds();
      updateProgressUI();
      renderEpisodes();
      syncReadButton();
    });

    $("nextEpisodeBtn").addEventListener("click", () => {
      if (!state.activeEpisodeId) return;
      if (state.activeEpisodeId >= TOTAL) {
        closeDrawer();
        $("episodes").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      openDrawer(state.activeEpisodeId + 1);
    });

    document.addEventListener("keydown", (event) => {
      if ($("drawerBackdrop").classList.contains("hidden")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = $("drawerBackdrop").querySelector(".drawer-panel");
      const focusable = Array.from(panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    window.addEventListener("storage", (event) => {
      if (event.key !== LS_READ_KEY) return;
      state.readIds = loadReadIds();
      updateProgressUI();
      renderEpisodes();
      if (state.activeEpisodeId) syncReadButton();
    });
  }

  function initPatientBackLink() {
    if (QUERY.get("from") !== "app") return;
    const mount = $("backToPatientMount");
    if (!mount) return;
    const row = document.createElement("div");
    row.className = "h-back-row";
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
    mount.appendChild(row);
  }

  /* ---------------- Boot ---------------- */

  initPatientBackLink();
  initHero();
  initDirectory();
  initDrawer();
  applyAudienceUI();
  updateProgressUI();
})();
