const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const hookCode = fs.readFileSync(path.join(root, "src/main-hook.js"), "utf8");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

const html = `<!DOCTYPE html><html><body>
<div class="list">
  <div class="row row-0"><span class="t">反常积分单元测试</span><span class="m">截止时间: 2026/12/12 22:00</span></div>
  <div class="row row-1"><span class="t">常数项级数的概念和性质单元测试</span><span class="m">截止时间: 2026/12/23 22:00</span></div>
  <div class="row row-2"><span class="t">2025定积分单元作业</span><span class="m">截止时间: 2026/12/08 22:00</span></div>
  <div class="row row-3"><span class="t">还没交的作业</span><span class="m">截止时间: 2026/12/28 22:00</span><span class="s">未提交</span></div>
</div>
</body></html>`;

const payload = {
  result: {
    list: [
      { homeworkName: "反常积分单元测试", myScore: 8, fullScore: 10, submitStatus: "已提交" },
      { quizName: "常数项级数的概念和性质单元测试", myScore: 10, score: 10, submitStatus: "已批改" },
      { homeworkName: "2025定积分单元作业", status: "未提交" },
    ],
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dom = new JSDOM(html, { url: "https://www.icourse163.org/learn/NEU-1?tid=2", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.fetch = async () => ({ clone: () => ({ text: async () => JSON.stringify(payload) }) });

  window.eval(hookCode);
  await window.fetch("https://www.icourse163.org/web/j/mocQuizRpcBean.getHomeworkInfo.rpc");
  await sleep(250);

  window.eval(contentCode);
  await sleep(200);
  await sleep(1200);

  console.log("--- state.rows ---");
  for (const r of window.__icolorState.rows) {
    console.log(JSON.stringify(r));
  }
  console.log("--- row classes ---");
  for (let i = 0; i < 4; i++) {
    const el = window.document.querySelector(".row-" + i);
    console.log("row-" + i, JSON.stringify(el.className));
  }
  console.log("list class:", JSON.stringify(window.document.querySelector(".list").className));
  dom.window.close();
})();
