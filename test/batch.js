/**
 * 0.2.0 回归：后台批量读，不点开任何条目。
 *  A. 有 aria-controls 时：直接按 kind/id 请求 summary，四种状态一次上色，click 次数必须为 0。
 *  B. 请求全部失败时：自动退回旧的点开读法（会 click），不会一条都不亮。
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

  // ---------- A. 后台批量读取，不点开 ----------
  {
    const dom = makeDom(`
      <div class="learn-assessment-head-row">${head("quiz", 101, "甲测验")}</div>
      <div class="learn-assessment-head-row">${head("quiz", 102, "乙测验")}</div>
      <div class="learn-assessment-head-row">${head("homework", 103, "丙作业")}</div>
      <div class="learn-assessment-head-row">${head("homework", 104, "丁作业")}</div>`);
    const { window } = dom;
    const calls = [];
    let clicks = 0;
    window.fetch = async (url, init) => {
      const method = (init && init.method) || "GET";
      const m = /assessments\/(quiz|homework)\/(\d+)\/summary/.exec(String(url));
      if (!m) return { ok: false, status: 404, text: async () => "" };
      if (method !== "GET") return { ok: false, status: 405, text: async () => '{"code":405}' };
      calls.push(m[1] + "/" + m[2]);
      await sleep(40 + (Number(m[2]) % 4) * 90); // 故意乱序返回
      const result = {
        101: { effectiveScore: 50, totalScore: 50, usedTryCount: 2 },
        102: { totalScore: 50, usedTryCount: 0, totalTryCount: 2 },
        103: { totalScore: 100, usedTryCount: 2, totalTryCount: 3 },
        104: { effectiveScore: 85, totalScore: 100, usedTryCount: 1 },
      }[m[2]];
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, message: "", result }) };
    };

    window.eval(contentCode);
    await sleep(700);
    for (const b of window.document.querySelectorAll("button[data-assessment-toggle]")) {
      b.addEventListener("click", () => { clicks++; });
    }
    window.document.querySelector('#icolor-panel [data-act="auto"]').click();
    await sleep(1800);

    const byTitle = (t) => Array.from(window.document.querySelectorAll(".learn-assessment-head")).find((b) => (b.querySelector(".learn-assessment-title") || {}).textContent === t);
    check("后台批量：点按钮后零点击（没有展开任何条目）", clicks === 0);
    check("后台批量：只发 4 个 GET，没有瞎试 POST", calls.length === 4 && calls.every((c) => /^(quiz|homework)\/\d+$/.test(c)));
    check("甲测验 50/50 → green", /\bic-green\b/.test(cls(byTitle("甲测验"))));
    check("乙测验 0 次 → red", /\bic-red\b/.test(cls(byTitle("乙测验"))));
    check("丙作业 已交未评 → yellow", /\bic-yellow\b/.test(cls(byTitle("丙作业"))));
    check("丁作业 85/100 → yellow", /\bic-yellow\b/.test(cls(byTitle("丁作业"))));
    dom.window.close();
  }

  // ---------- B. 接口全失败 → 退回点开读 ----------
  {
    const dom = makeDom(`
      <div class="learn-assessment-head-row">
        ${head("quiz", 201, "甲测验")}
        <div id="assessment-panel-quiz-201" class="assessment-panel"></div>
      </div>
      <div class="learn-assessment-head-row">
        ${head("quiz", 202, "乙测验")}
        <div id="assessment-panel-quiz-202" class="assessment-panel"></div>
      </div>`);
    const { window } = dom;
    let clicks = 0;
    window.fetch = async () => ({ ok: false, status: 500, text: async () => "oops" });

    window.eval(contentCode);
    await sleep(700);
    for (const b of window.document.querySelectorAll("button[data-assessment-toggle]")) {
      b.addEventListener("click", () => {
        clicks++;
        const open = b.getAttribute("aria-expanded") === "true";
        b.setAttribute("aria-expanded", open ? "false" : "true");
        const id = b.getAttribute("aria-controls");
        const p = window.document.getElementById(id);
        if (p && !p.textContent.trim()) {
          p.textContent = b.textContent.includes("甲测验") ? "有效分数 50.00/50.00" : "有效分数 40.00/50.00";
        }
      });
    }
    window.document.querySelector('#icolor-panel [data-act="auto"]').click();
    await sleep(4500);

    const byTitle = (t) => Array.from(window.document.querySelectorAll(".learn-assessment-head")).find((b) => (b.querySelector(".learn-assessment-title") || {}).textContent === t);
    check("失败回退：确实点开了条目并读到分数", clicks >= 2);
    check("失败回退：甲 50/50 → green", /\bic-green\b/.test(cls(byTitle("甲测验"))));
    check("失败回退：乙 40/50 → yellow", /\bic-yellow\b/.test(cls(byTitle("乙测验"))));
    dom.window.close();
  }

  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
