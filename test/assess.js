/**
 * 模拟「截图里的那种页面」：header 只有标题 + 截止时间，分数藏在展开详情里。
 * 验证三件事：
 *  1. 展开过详情的条目，能从「有效分数 50.00/50.00」判成满分（绿）；
 *  2. 只有「有效提交次数 2/3」时判成已完成（绿），不会被 2/3 误判成不满分（黄）；
 *  3. 既没记录也没详情、只有截止时间的条目保持未识别，不乱涂色。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

const html = `<!DOCTYPE html><html><body>
<div class="list">
  <div class="item item-a">
    <div class="learn-assessment-head">
      <span class="t">第七讲 线性空间与线性变换测验</span><span class="m">截止时间：2026/12/25 23:00</span>
    </div>
    <div class="detail">
      <div>有效分数</div><div>50.00/50.00</div>
      <div>有效提交次数</div><div>2/3</div>
    </div>
  </div>
  <div class="item item-b">
    <div class="learn-assessment-head">
      <span class="t">第六讲 二次型 作业</span><span class="m">截止时间：2026/12/11 23:00</span>
    </div>
    <div class="detail">
      <div>有效提交次数</div><div>1/2</div>
    </div>
  </div>
  <div class="item item-c">
    <div class="learn-assessment-head">
      <span class="t">第一讲 行列式测验</span><span class="m">截止时间：2026/10/08 23:00</span>
    </div>
  </div>
</div>
</body></html>`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dom = new JSDOM(html, { url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.eval(contentCode);
  await sleep(1200);

  const expected = [
    [".item-a", "ic-green", "有效分数 50/50"],
    [".item-b", "ic-green", "有效提交次数 1/2 → 已完成"],
    [".item-c", null, "只有截止时间 → 未识别"],
  ];

  let fail = 0;
  for (const [sel, want, why] of expected) {
    const el = window.document.querySelector(sel + " .learn-assessment-head");
    const cls = el ? el.className : "(missing)";
    const ok = want ? cls.split(/\s+/).includes(want) : cls.split(/\s+/).includes("ic-unknown");
    if (!ok) fail++;
    console.log((ok ? "PASS " : "FAIL ") + sel + " → " + cls + "  (" + why + ")");
  }
  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  dom.window.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
