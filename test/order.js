/**
 * 回归：0.1.5 的两处错色根因
 *  A. 展开面板：作业面板里有多个「截止时间」，旧爬升逻辑提前 break，读不到有效分数 → 错。
 *  B. 回包归属：旧 applySummary 用 pendingBox/lastClicked 当归属，自动读时上一条回包晚到会写错条目。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function head(kind, id, title) {
  return `<button aria-controls="assessment-panel-${kind}-${id}" aria-expanded="false" class="learn-assessment-head" data-assessment-toggle="true" type="button">
  <span class="learn-assessment-title">${title}</span>
  <span class="learn-assessment-deadline">截止时间：2026/12/12 22:00</span></button>`;
}

function makeDom(body) {
  return new JSDOM(`<!DOCTYPE html><html><body>${body}</body></html>`, {
    url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
}

(async () => {
  let fail = 0;
  const check = (name, cond) => {
    if (cond) console.log("PASS " + name);
    else { fail++; console.log("FAIL " + name); }
  };
  const cls = (el) => String(el.className || "");

  // ---------- A. 展开面板（多个截止时间）直接读出有效分数 ----------
  {
    const dom = makeDom(`
      <div class="learn-assessment-head-row">
        ${head("homework", 1258523439, "2025定积分应用单元作业")}
        <div id="assessment-panel-homework-1258523439" class="assessment-panel">
          <div>作业提交阶段 截止时间：2026/12/12 22:00</div>
          <div>作业批改阶段 学生互评 开始时间：2026/12/12 22:00 截止时间：2026/12/19 22:00</div>
          <div>成绩公布阶段 公布时间：2026/12/19 22:00</div>
          <div>有效分数 100.00/100.00</div>
          <div>有效提交次数 3/3</div>
        </div>
      </div>`);
    const { window } = dom;
    // 模拟用户展开：真实页面展开后 aria-expanded 才为 true
    window.document.querySelector(".learn-assessment-head").setAttribute("aria-expanded", "true");
    window.eval(contentCode);
    await sleep(700);
    const btn = window.document.querySelector(".learn-assessment-head");
    check("展开面板多截止时间：有效分数 100/100 → green", /\bic-green\b/.test(cls(btn)));
    dom.window.close();
  }

  // ---------- B. 回包晚到 / 不按 pendingBox 归属，按 aria-controls 的 kind/id 精确归属 ----------
  {
    const dom = makeDom(`
      <div class="learn-assessment-head-row">${head("quiz", 111, "甲测验")}</div>
      <div class="learn-assessment-head-row">${head("quiz", 222, "乙测验")}</div>
      <div class="learn-assessment-head-row">${head("homework", 333, "丙作业")}</div>`);
    const { window } = dom;
    window.eval(contentCode);
    await sleep(700);

    for (const b of window.document.querySelectorAll(".learn-assessment-head")) {
      b.addEventListener("click", () => {
        b.setAttribute("aria-expanded", b.getAttribute("aria-expanded") === "true" ? "false" : "true");
      });
    }

    // 启动自动读：会依次点开三条并等待回包
    window.document.querySelector('#icolor-panel [data-act="auto"]').click();

    // 在循环早已走到下一条时，补发第一条的 summary（模拟回包晚到）
    await sleep(1200);
    window.postMessage({ source: "icolor", type: "summary", kind: "quiz", id: "111", result: { effectiveScore: 50, totalScore: 50, usedTryCount: 2 } }, "*");
    // 第二条：未作答 → 红；在循环又往下走之后发
    await sleep(1200);
    window.postMessage({ source: "icolor", type: "summary", kind: "quiz", id: "222", result: { totalScore: 50, usedTryCount: 0, totalTryCount: 2 } }, "*");
    // 第三条：已交未评 → 黄
    await sleep(1000);
    window.postMessage({ source: "icolor", type: "summary", kind: "homework", id: "333", result: { totalScore: 100, usedTryCount: 2 } }, "*");
    await sleep(1500);

    const balls = Array.from(window.document.querySelectorAll(".learn-assessment-head"));
    const byTitle = (t) => balls.find((b) => (b.querySelector(".learn-assessment-title") || {}).textContent === t);
    check("回包晚到：甲测验 50/50 → green（没被乙/丙的回包写错）", /\bic-green\b/.test(cls(byTitle("甲测验"))));
    check("回包晚到：乙测验 0 次 → red", /\bic-red\b/.test(cls(byTitle("乙测验"))));
    check("回包晚到：丙作业 已交未评 → yellow", /\bic-yellow\b/.test(cls(byTitle("丙作业"))));
    dom.window.close();
  }

  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
