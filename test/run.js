/**
 * 纯本地验收：用 jsdom 造一个「很像截图的」测验与作业列表 + 一段很像平台接口的响应，
 * 跑探针与上色脚本，断言四类颜色都对。
 *
 * 它验证的是逻辑：标题归一化、状态推导、DOM 行定位、上色类名。
 * 站点真实 DOM 结构可能不同，所以 README 里写明了「没抓状态就点诊断」。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const hookCode = fs.readFileSync(path.join(root, "src/main-hook.js"), "utf8");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

const rows = [
  {
    title: "反常积分单元测试",
    meta: "截止时间: 2026/12/12 22:00",
  },
  {
    title: "常数项级数的概念和性质单元测试",
    meta: "截止时间: 2026/12/23 22:00",
  },
  {
    title: "2025定积分单元作业",
    meta: "截止时间: 2026/12/08 22:00",
  },
  {
    title: "还没交的作业",
    meta: "截止时间: 2026/12/28 22:00",
    extra: "未提交",
  },
];

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<div class="list">
${rows
  .map(
    (r, i) => `<div class="row row-${i}"><span class="t">${r.title}</span><span class="m">${r.meta}</span>${
      r.extra ? `<span class="s">${r.extra}</span>` : ""
    }</div>`
  )
  .join("\n")}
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

  // 假的 fetch：只回应一个业务接口，模拟页面自己拉到的数据
  window.fetch = async () => ({
    clone: () => ({ text: async () => JSON.stringify(payload) }),
  });

  window.eval(hookCode);
  if (!window.__icolorMain) throw new Error("探针没有注入");

  // 让探针捕获一次"页面请求"
  await window.fetch("https://www.icourse163.org/web/j/mocQuizRpcBean.getHomeworkInfo.rpc");
  await sleep(300);

  const captured = Array.from(window.__icolor.records.values());
  console.log("探针捕获记录:", captured.length);
  for (const c of captured) console.log("  -", c.title, c.status, c.got, "/", c.full);

  window.eval(contentCode);
  await sleep(200);

  // 触发一次 DOM 变化，让 MutationObserver 去扫描
  const list = window.document.querySelector(".list");
  const probe = window.document.createElement("div");
  list.appendChild(probe);
  await sleep(900);

  const expected = [
    ["row-0", "ic-yellow"], // 8/10 不满分
    ["row-1", "ic-green"],  // 10/10 满分
    ["row-2", "ic-red"],    // 未提交
    ["row-3", "ic-red"],    // 行内写"未提交"，无接口记录
  ];

  let failures = 0;
  for (const [cls, want] of expected) {
    const el = window.document.querySelector("." + cls);
    const got = el ? el.className : "(missing)";
    const ok = el && el.classList.contains(want);
    if (!ok) failures++;
    console.log((ok ? "PASS " : "FAIL ") + cls + " → " + got + " (期望含 " + want + ")");
  }

  const panel = window.document.getElementById("icolor-panel");
  console.log((panel ? "PASS " : "FAIL ") + "面板存在" + (panel ? "：" + panel.querySelector(".icp-stats").textContent : ""));
  if (!panel) failures++;

  console.log(failures === 0 ? "ALL PASS" : failures + " FAILURES");
  dom.window.close();
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => {
  console.error("测试崩了:", e);
  process.exit(2);
});
