/**
 * MOOC 测验作业上色 · 主世界探针（document_start，早于页面脚本）
 *
 * 它只做一件事：把页面自己请求到的「测验/作业」数据截下来，
 * 按标题整理成 { title, status, got, full } 交给隔离世界的上色脚本。
 *
 * 为什么不去自己请求接口：
 * 1. 站点接口要 csrfKey 与会话 Cookie 同源配对，扩展自己拼极易失败；
 * 2. 页面本来就请求了这些数据，截获是最省事、最不容易被风控盯上的做法；
 * 3. 不让扩展持有任何凭据 —— 权限列表里连 cookies 都没有。
 */
(() => {
  'use strict';
  if (window.__icolorMain) return;
  window.__icolorMain = true;

  // 早期版本按 URL 关键字过滤，结果 /mooc/learn/.../assessments 这类新路径全被挡在门外；
  // 现在改成「凡是 JSON 响应都过一遍」，靠字段特征识别任务对象，靠标题与行匹配去假。
  const TITLE_KEYS = [
    'name', 'title', 'homeworkName', 'quizName', 'examName', 'objectiveName',
    'unitName', 'testName', 'paperName', 'assessmentName', 'assessName', 'itemName',
  ];
  const GOT_KEYS = [
    'myScore', 'userScore', 'stuScore', 'gotScore', 'actualScore', 'studentScore',
    'score2', 'validScore', 'finalScore', 'bestScore', 'highestScore',
  ];
  const FULL_KEYS = [
    'fullScore', 'maxScore', 'totalScore', 'score', 'allScore', 'goalScore',
    'fullMark', 'validFullScore', 'totalFullScore',
  ];
  const STATUS_KEYS = [
    'status', 'state', 'submitStatus', 'homeworkStatus', 'quizStatus', 'stuStatus',
    'isSubmit', 'submitted', 'finished', 'answerStatus', 'submitState', 'statusDesc',
  ];
  const PENDING_WORDS = /未提交|未完成|未开始|未交|待提交|待完成|unsubmit|notsubmit|not_submit|unfinished/i;
  const DONE_WORDS = /已提交|已完成|已批改|已评分|finished|submitted|complete|done|graded/i;

  const records = new Map(); // 归一化标题 -> 记录
  const log = [];
  let postTimer = 0;

  const clock = () => new Date().toTimeString().slice(0, 8);
  function note(line) {
    log.push(clock() + ' ' + line);
    if (log.length > 80) log.shift();
  }

  /** 标题归一化：去空白、去括号补充说明、去标点，用于跨接口与 DOM 匹配。 */
  function normTitle(s) {
    return String(s || '')
      .replace(/[\s\u00a0\u3000]+/g, '')
      .replace(/[（(][^)）]*[)）]/g, '')
      .replace(/[：:·,.、，。!！?？\-—_/|"“”'‘’]/g, '');
  }

  function pick(obj, keys) {
    for (const k of keys) {
      const v = obj[k];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }

  function num(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(String(v).replace(/[^\d.\-]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  /** 标题字段：先查已知别名，再退一步认任何以 name/title 结尾的短字符串。 */
  function findTitle(o) {
    const direct = pick(o, TITLE_KEYS);
    if (typeof direct === 'string' && direct.trim().length >= 2) return direct;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v !== 'string') continue;
      if (!/(name|title)$/i.test(k)) continue;
      const t = v.trim();
      if (t.length >= 2 && t.length <= 80) return t;
    }
    return undefined;
  }

  function hasScoreField(o) {
    if (pick(o, GOT_KEYS) !== undefined) return true;
    if (pick(o, FULL_KEYS) !== undefined) return true;
    return Object.keys(o).some((k) => /(score|grade|point)/i.test(k) && num(o[k]) !== null);
  }

  function hasStatusField(o) {
    if (pick(o, STATUS_KEYS) !== undefined) return true;
    return Object.keys(o).some((k) => /(status|state|submit|finish)/i.test(k));
  }

  function looksLikeTask(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    const title = findTitle(o);
    if (!title) return false;
    // 至少要有一个「得分 / 满分 / 状态」字段，否则只是普通文案对象
    return hasScoreField(o) || hasStatusField(o);
  }

  /** 把接口里的一个对象翻译成统一记录。字段语义有歧义时保守取值，宁可标「未知」也不乱涂色。 */
  function toRecord(o, url) {
    const title = String(findTitle(o)).trim();
    const key = normTitle(title);
    if (!key) return;

    const got = num(pick(o, GOT_KEYS));
    const fullRaw = num(pick(o, FULL_KEYS));
    const statusRaw = String(pick(o, STATUS_KEYS) ?? '');
    const idRaw = o.id ?? o.objectiveId ?? o.homeworkId ?? o.quizId ?? o.paperId ?? '';

    let status = 'unknown';
    if (PENDING_WORDS.test(statusRaw)) status = 'pending';
    else if (DONE_WORDS.test(statusRaw)) status = 'done';

    // 有得分才谈得上「满分/不满分」；满分字段缺失时按 100 兜底（多数测验按百分制）
    if (got !== null && status !== 'pending') {
      const full = fullRaw !== null && fullRaw > 0 ? fullRaw : null;
      if (full !== null) status = got >= full ? 'full' : 'partial';
      else status = got >= 100 ? 'full' : status === 'unknown' ? 'done' : status;
    }

    const prev = records.get(key);
    // 后来的记录如果信息更全（状态已知），覆盖旧值
    if (!prev || prev.status === 'unknown' || status !== 'unknown') {
      records.set(key, {
        key,
        title,
        id: String(idRaw || ''),
        status,
        got,
        full: fullRaw,
        statusRaw,
        from: url.replace(/^https?:\/\/[^/]+/, '').slice(0, 90),
      });
      note('记录 ' + title + ' → ' + status + (got !== null ? ' 得分' + got : '') + (fullRaw !== null ? '/' + fullRaw : ''));
      // 只记前几条的字段名，够下一轮照着补别名，又不至于把诊断撑爆
      if (records.size <= 3) {
        note('字段 ' + title + ' · ' + Object.keys(o).slice(0, 14).join(','));
      }
    }
  }

  /** 深度遍历响应 JSON，找出所有像任务的对象。 */
  function walk(node, url, depth) {
    if (!node || depth > 9) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, url, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    if (looksLikeTask(node)) {
      toRecord(node, url);
      return; // 命中即停，避免把子对象当另一条任务
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === 'object') walk(v, url, depth + 1);
    }
  }

  /** DWR 老式回包：`dwr.engine._remoteHandleCallback('0','0',{...})`，从里面剥出 JSON 字面量。 */
  function extractDwrJson(text) {
    const at = text.lastIndexOf('_remoteHandleCallback(');
    if (at < 0) return null;
    const openObj = text.indexOf('{', at);
    const openArr = text.indexOf('[', at);
    let start;
    if (openObj < 0) start = openArr;
    else if (openArr < 0) start = openObj;
    else start = Math.min(openObj, openArr);
    if (start < 0) return null;
    const openCh = text[start];
    const closeCh = openCh === '{' ? '}' : ']';
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (ch === openCh) depth++;
      else if (ch === closeCh) {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return null;
  }

  const capturedUrls = new Set();

  function shortUrl(u) {
    return String(u || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0].slice(0, 120);
  }

  function shouldCapture(url, contentType) {
    if (/json|text\/plain|javascript/i.test(contentType || '')) return true;
    return /\.(rpc|dwr|json)(\?|$)/i.test(url || '') || /_remoteHandleCallback|dwr\.engine/i.test(contentType || '');
  }

  const SUMMARY_RE = /\/assessments\/(quiz|homework)\/(\d+)\/summary/;

  /** 扁平化一层，取出所有数字字段，供主脚本判色与诊断。 */
  function flatNumbers(obj, out, depth) {
    out = out || {};
    depth = depth || 0;
    if (!obj || typeof obj !== 'object' || depth > 3) return out;
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v))) out[k] = Number(v);
      else if (v && typeof v === 'object') flatNumbers(v, out, depth + 1);
    }
    return out;
  }

  /** 单条测验/作业的摘要接口：这是分数唯一的来源，单独处理。 */
  function handleSummary(kind, id, data) {
    const result = data && (data.result || data.data);
    if (!result || typeof result !== 'object') return;
    const nums = flatNumbers(result);
    const keys = Object.keys(nums).slice(0, 12);
    if (summaryDumped.size < 2) {
      summaryDumped.add(id);
      note('摘要 ' + kind + '/' + id + ' · ' + keys.map((k) => k + '=' + nums[k]).join(' ') + ' · 字段:' + Object.keys(result).slice(0, 10).join(','));
    }
    try {
      window.postMessage({ source: 'icolor', type: 'summary', id, kind, result }, '*');
    } catch {
      /* 结构化克隆失败就放弃这条 */
    }
  }

  const summaryDumped = new Set();

  function ingest(url, text) {
    if (!text || text.length > 4 * 1024 * 1024) return;
    const trimmed = text.trimStart();
    let jsonText = null;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) jsonText = trimmed;
    else if (trimmed.includes('_remoteHandleCallback')) jsonText = extractDwrJson(trimmed);
    if (!jsonText) return;
    let data;
    try {
      data = JSON.parse(jsonText);
    } catch {
      return;
    }
    const before = records.size;
    const m = SUMMARY_RE.exec(url);
    if (m) handleSummary(m[1], m[2], data);
    walk(data, url, 0);
    const short = shortUrl(url);
    if (!capturedUrls.has(short)) {
      capturedUrls.add(short);
      if (capturedUrls.size <= 30) {
        let line = '响应 ' + short;
        if (records.size > before) line += ' ← 命中';
        else {
          // 没命中时把顶层键名记下来：下一轮照着字段名补别名
          const top = data && typeof data === 'object' ? Object.keys(data).slice(0, 8).join(',') : typeof data;
          line += ' 无命中 键:' + top;
        }
        note(line);
      }
    }
    schedulePost();
  }

  function schedulePost() {
    if (postTimer) return;
    postTimer = setTimeout(() => {
      postTimer = 0;
      let list;
      try {
        list = Array.from(records.values());
      } catch {
        list = [];
      }
      window.postMessage(
        { source: 'icolor', type: 'state', items: list, log: log.slice(-20), framework: frameworkInfo() },
        '*'
      );
    }, 150);
  }

  /** 页面若是 Nuxt/Next 之类的 SSR 框架，数据常内嵌在全局变量里，记下来供诊断。 */
  function frameworkInfo() {
    const keys = [
      '__NUXT__', '__NEXT_DATA__', '__INITIAL_STATE__', '__APOLLO_STATE__',
      '__INITIAL_DATA__', '__PRELOADED_STATE__', '__REACT_QUERY_STATE__',
    ];
    return keys.filter((k) => window[k]).join(',');
  }

  // ---------- 截获 fetch ----------
  const rawFetch = window.fetch;
  if (typeof rawFetch === 'function') {
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const p = rawFetch.apply(this, arguments);
      p.then((res) => {
        try {
          const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
          if (!shouldCapture(url, ct)) return;
          const clone = res.clone();
          clone.text().then((t) => ingest(url, t)).catch(() => {});
        } catch {
          /* 忽略不可克隆的响应 */
        }
      }).catch(() => {});
      return p;
    };
  }

  // ---------- 截获 XHR ----------
  const rawOpen = XMLHttpRequest.prototype.open;
  const rawSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__icolorUrl = String(url || '');
    return rawOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const url = this.__icolorUrl || '';
    this.addEventListener('load', () => {
      try {
        let ct = '';
        try {
          ct = this.getResponseHeader('content-type') || '';
        } catch {
          /* 跨域响应读不到头 */
        }
        if (!shouldCapture(url, ct)) return;
        if (this.responseType === '' || this.responseType === 'text') ingest(url, this.responseText);
        else if (this.responseType === 'json') ingest(url, JSON.stringify(this.response));
      } catch {
        /* 忽略 */
      }
    });
    return rawSend.apply(this, arguments);
  };

  window.__icolor = { records, log };

  // 上色脚本晚于页面注入，可能错过第一次广播：它打招呼时补发一次当前状态。
  window.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'icolor' && e.data.type === 'hello') schedulePost();
  });

  note('探针已注入 ' + location.pathname);
  schedulePost();
})();
