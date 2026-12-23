/**
 * 摘要接口判色自测：平台在被点击条目时请求
 *   /front-mooc-learn/api/learn/assessments/{quiz|homework}/{id}/summary
 * 返回 {code,message,result:{...}}，分数在 result 里、字段名未知。
 * 这里验证 statusFromSummary 的语义挑字段 + applySummary 的 id 归属。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

const html = `<!DOCTYPE html><html><body>
<div class="item">
  <div class="learn-assessment-head" data-id="1258523438"><span>第七讲 线性空间与线性变换测验</span><span>截止时间：2026/12/25 23:00</span></div>
</div>
<div class="item">
  <div class="learn-assessment-head" data-id="1258523439"><span>第六讲 二次型 作业</span><span>截止时间：2026/12/11 23:00</span></div>
</div>
<div class="item">
  <div class="learn-assessment-head" data-id="1258521546"><span>第五讲 矩阵相似对角化测验</span><span>截止时间：2026/12/03 23:00</span></div>
</div>
</body></html>`;

(async () => {
  const dom = new JSDOM(html, { url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.eval(contentCode);
  await new Promise((r) => setTimeout(r, 700));

  const post = (id, result) => window.postMessage({ source: "icolor", type: "summary", id, result }, "*");

  post("1258523438", { myScore: 50, fullScore: 50, submitCount: 2 });
  post("1258523439", { myScore: 80, fullScore: 100, submitCount: 1 });
  post("1258521546", { myScore: 0, fullScore: 50, submitCount: 0 });
  await new Promise((r) => setTimeout(r, 700));

  const cls = (id) => (window.document.querySelector('[data-id="' + id + '"]') || {}).className || "";
  const cases = [
    ["1258523438", "ic-green", "50/50 满分"],
    ["1258523439", "ic-yellow", "80/100 不满分"],
    ["1258521546", "ic-red", "提交 0 次"],
  ];
  let fail = 0;
  for (const [id, want, why] of cases) {
    const c = cls(id);
    const ok = c.split(/\s+/).includes(want);
    if (!ok) fail++;
    console.log((ok ? "PASS " : "FAIL ") + id + " → " + c + "  (" + why + ")");
  }
  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  dom.window.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
