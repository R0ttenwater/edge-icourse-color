/**
 * 0.2.1 回归：
 *  A. 批量读的 URL 必须带完整查询串（性能条目里取到的原 URL + 借用别的条目的 query）。
 *  B. 折叠面板里的占位文本不能当真（aria-expanded=false 时不读）。
 *  C. summary 回包是空壳/没有分数字段时保持 unknown，不能猜成红色。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function head(kind, id, title, expanded) {
  return `<button aria-controls="assessment-panel-${kind}-${id}" aria-expanded="${expanded ? "true" : "false"}" class="learn-assessment-head" data-assessment-toggle="true" type="button">
  <span class="learn-assessment-title">${title}</span>
  <span class="learn-assessment-deadline">截止时间：2026/12/25 23:00</span></button>`;
}

(async () => {
  let fail = 0;
  const check = (name, cond) => {
    if (cond) console.log("PASS " + name);
    else { fail++; console.log("FAIL " + name); }
  };
  const cls = (el) => String(el.className || "");

  // ---------- A. 查询串保留 ----------
  {
    const dom = new JSDOM(`<!DOCTYPE html><html><body>
      <div class="learn-assessment-head-row">${head("quiz", 123, "甲测验", false)}</div>
    </body></html>`, {
      url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=1487793463",
      runScripts: "outside-only",
      pretendToBeVisual: true,
    });
    const { window } = dom;
    const seen = [];
    window.performance.getEntriesByType = () => [
      { name: "https://www.icourse163.org/front-mooc-learn/api/learn/assessments/quiz/999/summary?tid=1487793463&termId=2" },
    ];
    window.fetch = async (url) => {
      seen.push(String(url));
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, result: { effectiveScore: 50, totalScore: 50, usedTryCount: 2 } }) };
    };
    window.eval(contentCode);
    await sleep(700);
    window.document.querySelector('#icolor-panel [data-act="auto"]').click();
    await sleep(1200);
    check("批量读沿用页面真实查询串", seen.length > 0 && seen[0].includes("/assessments/quiz/123/summary?tid=1487793463&termId=2"));
    check("带查询串后 甲测验 → green", /\bic-green\b/.test(cls(window.document.querySelector(".learn-assessment-head"))));
    dom.window.close();
  }

  // ---------- B/C. 折叠面板不读 + 空壳回包不涂红 ----------
  {
    const dom = new JSDOM(`<!DOCTYPE html><html><body>
      <div class="learn-assessment-head-row">
        ${head("quiz", 456, "乙测验", false)}
        <div id="assessment-panel-quiz-456" class="assessment-panel">有效分数 100.00/100.00 有效提交次数 2/3</div>
      </div>
    </body></html>`, {
      url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2",
      runScripts: "outside-only",
      pretendToBeVisual: true,
    });
    const { window } = dom;
    window.eval(contentCode);
    await sleep(700);
    const btn = window.document.querySelector(".learn-assessment-head");
    check("折叠面板的文本不被当真（不涂色）", !/\bic-(green|yellow|red)\b/.test(cls(btn)));
    window.postMessage({ source: "icolor", type: "summary", kind: "quiz", id: "456", result: { code: 0, message: "" } }, "*");
    await sleep(400);
    check("空壳回包不涂红", !/\bic-red\b/.test(cls(btn)) && /\bic-unknown\b/.test(cls(btn)));
    btn.setAttribute("aria-expanded", "true");
    window.document.querySelector('#icolor-panel [data-act="rescan"]').click();
    await sleep(400);
    check("展开后读到 100/100 → green", /\bic-green\b/.test(cls(btn)));
    dom.window.close();
  }

  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
