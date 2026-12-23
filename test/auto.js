/**
 * 「自动读一遍」自测：详情文本只有在点开条目后才出现在 DOM 里（模拟平台折叠面板）。
 * 期望：点一次面板按钮后，两行都从 ic-unknown 变成 ic-green。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

const html = `<!DOCTYPE html><html><body>
<div class="list">
  <div class="item item-a">
    <div class="learn-assessment-head"><span>第七讲 线性空间与线性变换测验</span><span>截止时间：2026/12/25 23:00</span></div>
    <div class="detail"></div>
  </div>
  <div class="item item-b">
    <div class="learn-assessment-head"><span>第六讲 二次型 作业</span><span>截止时间：2026/12/11 23:00</span></div>
    <div class="detail"></div>
  </div>
</div>
</body></html>`;

const isFull = (dom) => {
  const a = dom.window.document.querySelector(".item-a .learn-assessment-head");
  return a && a.className.includes("ic-green");
};

(async () => {
  const dom = new JSDOM(html, { url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;

  // 模拟「点开才加载详情」：点击头部时往同级 .detail 里塞文本
  window.document.querySelectorAll(".item").forEach((item) => {
    const head = item.querySelector(".learn-assessment-head");
    head.addEventListener("click", () => {
      const detail = item.querySelector(".detail");
      if (detail.dataset.loaded) return;
      detail.dataset.loaded = "1";
      detail.innerHTML = item.classList.contains("item-a")
        ? "<div>有效分数</div><div>50.00/50.00</div>"
        : "<div>有效提交次数</div><div>1/2</div>";
    });
  });

  window.eval(contentCode);
  await new Promise((r) => setTimeout(r, 800));

  const before = isFull(dom);
  const btn = window.document.querySelector('#icolor-panel [data-act="auto"]');
  if (!btn) {
    console.log("FAIL 面板里没有「自动读一遍」按钮");
    process.exit(1);
  }
  btn.click();
  await new Promise((r) => setTimeout(r, 3000));

  const a = window.document.querySelector(".item-a .learn-assessment-head").className;
  const b = window.document.querySelector(".item-b .learn-assessment-head").className;
  const ok = before === false && a.includes("ic-green") && b.includes("ic-green");
  console.log((before === false ? "PASS " : "FAIL ") + "点之前未识别 → " + before);
  console.log((a.includes("ic-green") ? "PASS " : "FAIL ") + "item-a 读详情后 → " + a);
  console.log((b.includes("ic-green") ? "PASS " : "FAIL ") + "item-b 读详情后 → " + b);
  console.log(ok ? "ALL PASS" : "FAILURES");
  dom.window.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
