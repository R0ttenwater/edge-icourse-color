/**
 * MOOC 测验作业上色 · 上色与面板（隔离世界）
 *
 * 输入：主世界探针 postMessage 过来的记录（标题 / 状态 / 得分 / 满分）。
 * 输出：给「测验与作业」列表的每一行加一个淡色底 + 左侧色条。
 *
 * 判定优先级（高 → 低）：
 *   1. 探针记录里明确的状态（满分 / 不满分 / 已完成 / 未完成）
 *   2. 行内文字本身（页面上常直接写「已完成」「未提交」「85 分」）
 *   3. 都没有 → 不上色，只把行记进「未识别」，面板里报数
 */
(() => {
  'use strict';
  if (window.__icolorContent) return;
  window.__icolorContent = true;

  const PENDING_WORDS = /未提交|未完成|未开始|未交|待提交|待完成/i;
  const DONE_WORDS = /已提交|已完成|已批改|已评分|已截止?并?提交/i;

  const state = {
    items: new Map(), // 归一化标题 -> 记录
    detail: new Map(), // 归一化标题 -> 从展开详情读到的状态
    summary: new Map(), // "kind/id"（如 quiz/1258523438）-> summary 接口判出的状态
    batch: null, // 后台批量读取的最近一次结果（诊断用）
    log: [],
    painted: new WeakMap(),
    stats: { green: 0, yellow: 0, red: 0, unknown: 0 },
    rows: [],
    lastScan: 0,
    resources: [],
    framework: '',
  };

  /** 条目按钮上的 aria-controls 形如 assessment-panel-quiz-1258523438，取出稳定身份 kind/id。 */
  function assessmentKeyOf(box) {
    const c = (box && box.getAttribute && box.getAttribute('aria-controls')) || '';
    const m = /assessment-panel-(quiz|homework)-(\d+)/.exec(c);
    return m ? m[1] + '/' + m[2] : '';
  }

  function normTitle(s) {
    return String(s || '')
      .replace(/[\s\u00a0\u3000]+/g, '')
      .replace(/[（(][^)）]*[)）]/g, '')
      .replace(/[：:·,.、，。!！?？\-—_/|"“”'‘’]/g, '');
  }

  const VERSION = (() => {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return '?';
    }
  })();

  const HEAD_SEL = '.learn-assessment-head, button[data-assessment-toggle]';

  function metaNodes() {
    // 首选平台自己的条目头。0.1.5 起再加 data-assessment-toggle 这个属性选择器：
    // 它是按钮自带的标记，一个条目只会命中一次，且天然排除标题栏 head-row/heading。
    const heads = Array.from(
      new Set([
        ...document.querySelectorAll('button[data-assessment-toggle]'),
        ...document.querySelectorAll(HEAD_SEL),
      ]),
    ).filter((el) => !/head-row|heading/.test(String(el.className || '')));
    if (heads.length) return heads;
    const out = [];
    const nodes = document.querySelectorAll('div,span,p,li,dd');
    for (const el of nodes) {
      const text = (el.textContent || '').trim();
      if (text.length === 0 || text.length > 90) continue;
      if (!text.includes('截止')) continue;
      // 只要最内层：子孙里还有「截止」说明它只是包住若干行的容器
      let inner = false;
      for (const child of el.querySelectorAll('*')) {
        if ((child.textContent || '').includes('截止')) {
          inner = true;
          break;
        }
      }
      if (inner) continue;
      out.push(el);
    }
    return out;
  }

  /** 从「截止时间」那一行往上找整个条目框：宽够大、文字不太长。 */
  function rowBox(meta) {
    // 平台自己的条目头就当作条目本身：往下爬会把整块（含展开详情）涂上色，反而看不准
    if (meta.classList && (meta.classList.contains('learn-assessment-head') || /assessment-head/.test(meta.className || ''))) {
      return meta;
    }
    let el = meta;
    for (let i = 0; i < 6; i++) {
      const parent = el.parentElement;
      if (!parent) break;
      el = parent;
      const text = (el.textContent || '').trim();
      if (text.length > 260) break;
      const width = el.getBoundingClientRect().width;
      if (width >= 300) return el;
    }
    return meta.parentElement || meta;
  }

  function titleOf(box) {
    const raw = (box.textContent || '').replace(/\s+/g, ' ').trim();
    const cut = raw.replace(/截止时间[\s\S]*$/, '').trim();
    return cut.length > 0 ? cut : raw;
  }

  function statusFromRecord(box, title) {
    const key = normTitle(title);
    if (!key) return null;
    // 精确命中
    if (state.items.has(key)) return state.items.get(key);
    // 容忍标题被截断（列表里偶尔省略号）
    for (const [k, v] of state.items) {
      if (k.startsWith(key) || key.startsWith(k)) return v;
    }
    return null;
  }

  function statusFromText(text) {
    if (PENDING_WORDS.test(text)) return 'pending';
    if (DONE_WORDS.test(text)) return 'done';
    // 「85 分」「85/100 分」这类直接写在行里的成绩。
    // 注意必须带「分」字：列表里全是 2026/12/08 这种日期，裸的 a/b 会被误判成分数。
    const m = text.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*分/);
    if (m) {
      const got = Number(m[1]);
      const full = Number(m[2]);
      if (full > 0) return got >= full ? 'full' : 'partial';
    }
    const single = text.match(/(?:得分|成绩)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*分/);
    if (single) {
      const got = Number(single[1]);
      return got >= 100 ? 'full' : 'partial';
    }
    // 不带「分」字的 a/b（如行内藏着的 50.00/50.00）。限 1–3 位、且得分不得大于满分，
    // 这样 2026/12/11（四位年）与 12/11（得分>满分）都不会被误当成分数。
    // 先挖掉「有效提交次数 2/3」和日期，避免 2/3 这种计数被当成分数。
    const cleaned = text
      .replace(/有效提交次数[\s\S]{0,12}?\d+\s*\/\s*\d+/g, ' ')
      .replace(/\d{4}\s*\/\s*\d{1,2}\s*\/\s*\d{1,2}/g, ' ');
    const ratio = cleaned.match(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*\/\s*(\d{1,3}(?:\.\d+)?)(?![\d.])/);
    if (ratio) {
      const got = Number(ratio[1]);
      const full = Number(ratio[2]);
      if (full > 0 && full <= 150 && got <= full) return got >= full ? 'full' : 'partial';
    }
    return null;
  }

  /**
   * 展开详情里的「有效分数 50.00/50.00」「有效提交次数 2/3」。
   * 优先读按钮 aria-controls 指向的面板（id=assessment-panel-<kind>-<id>）：
   * 作业展开后同一块里会有多个「截止时间」（提交阶段/互评阶段），以前按「截止时间>1 就停」
   * 的爬升逻辑会把整块判成别的条目，读不到有效分数，只能靠缓存，于是出现「详情 100/100 却标红」。
   */
  function detailStatusFrom(text) {
    const m = text.match(/有效分数[\s\S]{0,30}?(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (m) {
      const got = Number(m[1]);
      const full = Number(m[2]);
      if (full > 0) return got >= full ? 'full' : 'partial';
    }
    const sub = text.match(/有效提交次数[\s\S]{0,20}?(\d+)\s*\/\s*(\d+)/);
    if (sub) return Number(sub[1]) > 0 ? 'done' : 'pending';
    return null;
  }

  function isExpanded(box) {
    const ex = box && box.getAttribute && box.getAttribute('aria-expanded');
    // 没有这个属性（老结构）时只能按文本读；有就只认 true，避免读到折叠面板里的占位/旧值（如 0/2 → 被涂红）
    return ex === null || ex === undefined || ex === 'true';
  }

  function statusFromDetail(box, title) {
    if (!isExpanded(box)) return null;
    // 1) 最准：aria-controls 直接指向自己的展开面板
    const controls = (box && box.getAttribute && box.getAttribute('aria-controls')) || '';
    if (controls) {
      const panelEl = document.getElementById(controls);
      if (panelEl) {
        const st = detailStatusFrom(panelEl.textContent || '');
        if (st) {
          if (title) state.detail.set(normTitle(title), st);
          return st;
        }
      }
    }
    // 2) 没有 aria-controls 时退回向上爬，但仍按「一个截止时间」限边界
    let el = box;
    for (let i = 0; i < 4 && el.parentElement; i++) {
      el = el.parentElement;
      const text = el.textContent || '';
      if (text.length > 4000) break;
      if ((text.match(/截止时间/g) || []).length > 1) break;
      const st = detailStatusFrom(text);
      if (st) {
        if (title) state.detail.set(normTitle(title), st);
        return st;
      }
    }
    return null;
  }

  /**
   * 单条测验/作业的摘要接口（点击条目时请求）返回的分数。
   * 平台真实字段（0.1.3 诊断实测）：
   *   effectiveScore  有效分数（没有该字段 = 没作答/没交或还没评）
   *   totalScore      满分
   *   usedTryCount    已用次数（测验=已作答次数，作业=已提交次数）
   *   totalTryCount   允许次数
   * 其余字段名作为兜底，防止平台换名。
   */
  function statusFromSummary(result) {
    if (!result || typeof result !== 'object') return null;
    const nums = {};
    (function flat(o, d) {
      if (!o || typeof o !== 'object' || d > 3) return;
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v))) nums[k] = Number(v);
        else if (v && typeof v === 'object') flat(v, d + 1);
      }
    })(result, 0);
    const keys = Object.keys(nums);
    const find = (re) => {
      const k = keys.find((n) => re.test(n));
      return k ? nums[k] : null;
    };
    const full = nums.totalScore ?? nums.fullScore ?? find(/^(full|max|all|goal)(score|mark|point)?$/i);
    const got =
      nums.effectiveScore ??
      nums.myScore ??
      find(/^(my|valid|final|best|got|actual|effective)score$/i) ??
      find(/(my|valid|final|best|effective)score/i);
    const used = nums.usedTryCount ?? nums.attemptCount ?? find(/^(used|attempt|submit|commit)(count|times|num)?$/i);
    const has = (v) => v !== null && v !== undefined;
    if (has(got) && got > 0) {
      if (has(full) && full > 0) return got >= full ? 'full' : 'partial';
      return 'done';
    }
    // 一次都没作答/提交（平台对未作答的条目可能同时给 myScore=0）
    if (has(used) && used === 0) return 'pending';
    // 作答/提交过：0 分＝不满分黄，没出分＝黄
    if (has(used) || has(got)) return 'partial';
    // 历史实测：未提交的作业回包只有 totalScore（没有 effectiveScore / usedTryCount）
    if (has(full) && full > 0) return 'pending';
    // 既没有分数、次数也没有满分：空壳/错误回包，宁可不涂也不要谎报红
    return null;
  }

  let pendingBox = null;
  let lastClicked = null;

  function findBoxById(id, kind) {
    const needle = String(id);
    const metas = metaNodes();
    // 精确：aria-controls="assessment-panel-<kind>-<id>"
    for (const meta of metas) {
      const box = rowBox(meta);
      if (!box) continue;
      const c = box.getAttribute('aria-controls') || '';
      if (c.includes(needle) && (!kind || c.includes('-' + kind + '-'))) return box;
    }
    // 宽容：任意属性里带这个 id（但必须带上 kind，避免 quiz/homework 撞号）
    for (const meta of metas) {
      const box = rowBox(meta);
      if (!box) continue;
      const c = (box.getAttribute('aria-controls') || '') + ' ' + (box.outerHTML || '');
      if (kind ? c.includes(kind + '-' + needle) || c.includes(kind + '/' + needle) : c.includes(needle)) return box;
    }
    return null;
  }

  function applySummary(id, kind, result) {
    const st = statusFromSummary(result);
    if (!st) return;
    // 用稳定身份存：不再依赖「此刻正在点谁」的 pendingBox / lastClicked 猜归属，
    // 否则自动读一遍时上一条的回包晚到，会被写到下一条头上（红绿颠倒）。
    const key = (kind || '') + '/' + String(id);
    state.summary.set(key, st);
    const box = findBoxById(id, kind);
    if (box) {
      const title = titleOf(box);
      if (title) state.detail.set(normTitle(title), st);
    }
    if (pendingBox && box === pendingBox) pendingBox = null;
    scheduleScan(80);
  }

  function decide(box, title, text) {
    const rec = statusFromRecord(box, title);
    if (rec && rec.status && rec.status !== 'unknown') return rec.status;
    // 展开面板里的实时内容优先于缓存：重考/补交之后缓存会过期
    const detail = statusFromDetail(box, title);
    if (detail) return detail;
    // summary 接口按 aria-controls 的 kind/id 精确回填，优先级高于按标题的旧缓存
    const key = assessmentKeyOf(box);
    if (key && state.summary.has(key)) return state.summary.get(key);
    const cached = state.detail.get(normTitle(title));
    if (cached) return cached;
    return statusFromText(text);
  }

  function apply(box, status) {
    box.classList.remove('ic-green', 'ic-yellow', 'ic-red', 'ic-unknown');
    if (status === 'full' || status === 'done') box.classList.add('ic-green');
    else if (status === 'partial') box.classList.add('ic-yellow');
    else if (status === 'pending') box.classList.add('ic-red');
    else {
      box.classList.add('ic-unknown');
      return null;
    }
    return status;
  }

  function scan() {
    const stats = { green: 0, yellow: 0, red: 0, unknown: 0 };
    const rows = [];
    const seen = new Set();

    for (const meta of metaNodes()) {
      const box = rowBox(meta);
      if (!box || seen.has(box)) continue;
      seen.add(box);
      const title = titleOf(box);
      if (!title || title.length < 2) continue;

      const text = (box.textContent || '').replace(/\s+/g, ' ').trim();
      const status = decide(box, title, text);
      const applied = apply(box, status);

      if (applied === 'full' || applied === 'done') stats.green++;
      else if (applied === 'partial') stats.yellow++;
      else if (applied === 'pending') stats.red++;
      else stats.unknown++;

      rows.push({
        title,
        status: applied || 'unknown',
        recordStatus: statusFromRecord(box, title)?.status || '',
        boxClass: String(box.className || ''),
        text: text.slice(0, 120),
        html: rows.length < 2 ? String(box.outerHTML || '').slice(0, 260) : undefined,
      });
    }

    state.stats = stats;
    state.rows = rows;
    state.lastScan = Date.now();
    renderPanel();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let autoBusy = false;

  /**
   * 一条条展开、读「有效分数 / 有效提交次数」、再收起。
   * 平台把分数放在折叠面板里，接口又没抓到，这是唯一不靠猜字段的办法。
   * 只点条目头（.learn-assessment-head），不会碰到「前往作答」。
   */
  // ---------------- 后台批量读取（不点开、不滚动、不翻页） ----------------
  // 页面自己不预取分数：列表数据里没有分数，点开条目时它才请求自己的 summary 接口。
  // 这里直接按条目按钮上的 aria-controls id 调同一个接口（同源、带页面 cookie），
  // 不经过点击，所以不会展开任何面板。接口格式不对时整体退回旧的点开读法。
  function summaryUrlOf(kind, id) {
    let sample = '';
    try {
      const all = performance
        .getEntriesByType('resource')
        .map((e) => e.name);
      // 页面自己请求过这一条：原样用它的完整 URL（带查询参数）
      const hit = all.find((n) => n.includes('/assessments/' + kind + '/' + id + '/summary'));
      if (hit) return hit;
      // 没点过这一条：借用任意一条已请求过的 summary 的查询串（缺参数时接口会回空壳，被判成红）
      sample = all.find((n) => /\/assessments\/(quiz|homework)\/\d+\/summary/.test(n)) || '';
    } catch {
      /* 忽略 */
    }
    let q = '';
    if (sample.includes('?')) {
      q = sample.slice(sample.indexOf('?'));
    } else {
      // 完全没样本：页面地址上若有 tid 就带上（课程上下文）
      try {
        const tid = new URLSearchParams(location.search).get('tid');
        if (tid) q = '?tid=' + encodeURIComponent(tid);
      } catch {
        /* 忽略 */
      }
    }
    return '/front-mooc-learn/api/learn/assessments/' + kind + '/' + id + '/summary' + q;
  }

  async function fetchOneSummary(kind, id) {
    if (typeof fetch !== 'function') return { ok: false, error: 'no-fetch' };
    const url = summaryUrlOf(kind, id);
    let lastErr = '';
    for (const method of ['GET', 'POST']) {
      try {
        const res = await fetch(url, {
          method,
          credentials: 'include',
          headers: method === 'POST'
            ? { accept: 'application/json, text/plain, */*', 'content-type': 'application/json' }
            : { accept: 'application/json, text/plain, */*' },
          body: method === 'POST' ? '{}' : undefined,
        });
        const text = await res.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          /* 非 JSON */
        }
        const result = data && (data.result || data.data);
        if (res.ok && result && typeof result === 'object') return { ok: true, result };
        lastErr = 'HTTP ' + res.status + (data && data.code !== undefined ? ' code=' + data.code : '') + (data && data.message ? ' ' + data.message : '');
      } catch (e) {
        lastErr = String((e && e.message) || e);
      }
    }
    return { ok: false, error: lastErr };
  }

  let batchBusy = false;

  async function fetchAllSummaries() {
    if (batchBusy || autoBusy) return;
    batchBusy = true;
    const targets = [];
    const seen = new Set();
    for (const meta of metaNodes()) {
      const box = rowBox(meta);
      const key = assessmentKeyOf(box);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const parts = key.split('/');
      targets.push({ kind: parts[0], id: parts[1], key });
    }
    if (targets.length === 0) {
      // 页面结构不同（没有 aria-controls）：退回旧的点开读
      batchBusy = false;
      await autoReadAll();
      return;
    }
    let ok = 0;
    let fail = 0;
    const errors = [];
    let idx = 0;
    const workerCount = Math.min(4, targets.length);
    const worker = async () => {
      while (idx < targets.length) {
        const t = targets[idx++];
        const r = await fetchOneSummary(t.kind, t.id);
        const st = r.ok ? statusFromSummary(r.result) : null;
        if (st) {
          ok++;
          applySummary(t.id, t.kind, r.result);
        } else {
          fail++;
          if (errors.length < 4) errors.push(t.key + ': ' + (r.ok ? '回包里没有分数字段' : r.error));
        }
        flash('后台读取 ' + (ok + fail) + '/' + targets.length);
      }
    };
    try {
      await Promise.all(Array.from({ length: workerCount }, worker));
    } catch {
      /* 单项异常不中断整批 */
    }
    state.batch = {
      at: Date.now(),
      total: targets.length,
      ok,
      fail,
      errors,
      sampleUrl: summaryUrlOf(targets[0].kind, targets[0].id),
    };
    batchBusy = false;
    if (ok === 0) {
      // 一个都没成功：多半是接口方法/路径与预想不同，退回能工作的方法
      await autoReadAll();
      flash('后台读取 0 成功（' + (errors[0] || '无') + '），已退回点开读');
      return;
    }
    scan();
    flash('已读 ' + ok + '/' + targets.length + (fail ? '，失败 ' + fail : ''));
  }

  async function autoReadAll() {
    if (autoBusy) return;
    autoBusy = true;
    const boxes = [];
    for (const meta of metaNodes()) {
      const box = rowBox(meta);
      if (box && !boxes.includes(box)) boxes.push(box);
    }
    let done = 0;
    let idx = 0;
    for (const box of boxes) {
      idx++;
      const title = titleOf(box);
      if (!title) continue;
      try {
        let st = statusFromDetail(box, title);
        if (!st) {
          pendingBox = box;
          lastClicked = box;
          box.click();
          const key = assessmentKeyOf(box);
          // 面板内容异步加载：等它出现（最多 ~3 秒），不要 800ms 一到就关掉
          for (let w = 0; w < 20; w++) {
            const known = key && state.summary.has(key);
            if (st && (st !== 'pending' || known)) break;
            await sleep(150);
            st = statusFromDetail(box, title) || (known ? state.summary.get(key) : null);
          }
          if (box.getAttribute('aria-expanded') === 'true') box.click();
          await sleep(200);
        }
        if (st) done++;
      } catch {
        /* 单项失败不影响其它项 */
      }
      flash('读取中 ' + idx + '/' + boxes.length);
    }
    autoBusy = false;
    pendingBox = null;
    scan();
    flash('已读 ' + done + '/' + boxes.length + ' 项');
  }

  // ---------------- 面板 ----------------
  let panel = null;
  let panelBody = null;
  let collapsed = false;

  function ensurePanel() {
    // 面板只在顶层窗口出现：页面把列表塞进 iframe 时，子上色但不出面板
    if (window.top !== window) return;
    if (panel && panel.isConnected) return;
    panel = document.createElement('div');
    panel.id = 'icolor-panel';
    panel.innerHTML = [
      '<div class="icp-head">',
      '  <span class="icp-title">MOOC 上色 v' + VERSION + '</span>',
      '  <button class="icp-toggle" title="收起/展开">–</button>',
      '</div>',
      '<div class="icp-body">',
      '  <div class="icp-stats"></div>',
      '  <div class="icp-tip">已完成／满分＝绿，不满分＝黄，未完成＝红</div>',
      '  <div class="icp-actions">',
      '    <button data-act="auto">读取全部分数</button>',
      '    <button data-act="rescan">重扫</button>',
      '    <button data-act="diag">诊断</button>',
      '  </div>',
      '</div>',
    ].join('');
    document.documentElement.appendChild(panel);
    panelBody = panel.querySelector('.icp-body');

    panel.querySelector('.icp-toggle').addEventListener('click', () => {
      collapsed = !collapsed;
      panelBody.style.display = collapsed ? 'none' : '';
      panel.querySelector('.icp-toggle').textContent = collapsed ? '+' : '–';
    });
    panel.querySelector('[data-act="auto"]').addEventListener('click', () => {
      fetchAllSummaries();
    });
    panel.querySelector('[data-act="rescan"]').addEventListener('click', () => {
      scan();
      flash('已重扫');
    });
    panel.querySelector('[data-act="diag"]').addEventListener('click', () => {
      let resources = [];
      try {
        resources = Array.from(new Set(performance.getEntriesByType('resource').map((e) => e.name)))
          .filter((n) => /\/api\/|rpc|dwr|assess|learn/i.test(n))
          .map((n) => n.replace(/^https?:\/\/[^/]+/, '').split('?')[0])
          .slice(0, 40);
      } catch {
        resources = [];
      }
      const metas = metaNodes();
      const text = JSON.stringify(
        {
          version: VERSION,
          url: location.href,
          headCount: metas.length,
          selectorHits: {
            toggle: document.querySelectorAll('button[data-assessment-toggle]').length,
            head: document.querySelectorAll('.learn-assessment-head').length,
            heading: document.querySelectorAll('.learn-assessment-heading').length,
            row: document.querySelectorAll('.learn-assessment-head-row').length,
          },
          records: Array.from(state.items.values()),
          summary: Object.fromEntries(state.summary),
          batch: state.batch,
          rows: state.rows,
          log: ['已加载 v' + VERSION + ' · 条目 ' + metas.length].concat(state.log || []),
          resources,
          framework: state.framework,
          hint: '把这段整个复制发我，就能定位为什么没上色',
        },
        null,
        2
      );
      copy(text);
      flash('诊断已复制');
    });
  }

  function copy(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
      } else fallbackCopy(text);
    } catch {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      /* 忽略 */
    }
    ta.remove();
  }

  let flashTimer = 0;
  function flash(msg) {
    const tip = panel && panel.querySelector('.icp-tip');
    if (!tip) return;
    clearTimeout(flashTimer);
    tip.textContent = msg;
    flashTimer = setTimeout(() => {
      if (tip) tip.textContent = '已完成／满分＝绿，不满分＝黄，未完成＝红';
    }, 1500);
  }

  function renderPanel() {
    ensurePanel();
    if (!panel) return;
    const s = state.stats;
    const stats = panel.querySelector('.icp-stats');
    if (!stats) return;
    stats.innerHTML =
      '<b class="ic-g">' + s.green + '</b> 绿 · ' +
      '<b class="ic-y">' + s.yellow + '</b> 黄 · ' +
      '<b class="ic-r">' + s.red + '</b> 红 · ' +
      '<b class="ic-u">' + s.unknown + '</b> 未识别';
    if (state.rows.length === 0) {
      flash('这页没找到「截止时间」条目');
    } else if (state.items.size === 0 && s.unknown === state.rows.length) {
      flash('没拿到状态数据');
    }
  }

  window.__icolorState = state;

  // ---------------- 消息与生命周期 ----------------
  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || data.source !== 'icolor') return;
    if (data.type === 'summary') {
      applySummary(data.id, data.kind, data.result);
      return;
    }
    if (data.type !== 'state') return;
    state.items = new Map((data.items || []).map((i) => [i.key, i]));
    state.log = data.log || [];
    if (data.framework) state.framework = data.framework;
    // 数据晚于首次扫描到达：收到就重扫一次
    if (state.items.size > 0) scheduleScan(60);
  });

  let scanTimer = 0;
  function scheduleScan(delay) {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, delay === undefined ? 400 : delay);
  }

  const observer = new MutationObserver(() => scheduleScan(600));
  function start() {
    ensurePanel();
    // 跟探针打招呼：它比我们早注入，第一次广播可能已经错过了
    window.postMessage({ source: 'icolor', type: 'hello' }, '*');
    scan();
    observer.observe(document.documentElement, { childList: true, subtree: true });
    // SPA 路由切换不发 load，靠定时兜底一次
    setTimeout(scan, 2500);
    setTimeout(scan, 6000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
