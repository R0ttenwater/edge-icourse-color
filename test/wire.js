/**
 * 用真实页面结构 + 真实 summary 回包做判色自测。
 * 结构来自 0.1.3 诊断：外层 div.learn-assessment-head-row 里套 button.learn-assessment-head，
 * 按钮上有 aria-controls="assessment-panel-quiz-<id>"。
 * 回包字段来自 0.1.3 诊断的「摘要」行：effectiveScore / totalScore / usedTryCount / durationMinutes。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const contentCode = fs.readFileSync(path.join(root, "src/content.js"), "utf8");

function item(kind, id, title, deadline) {
  return `<div class="learn-assessment-head-row">
  <button aria-controls="assessment-panel-${kind}-${id}" aria-expanded="false" class="learn-assessment-head" data-assessment-toggle="true" type="button">
    <span class="learn-assessment-title">${title}</span>
    <span class="learn-assessment-deadline">截止时间：${deadline}</span>
  </button>
</div>`;
}

const html = `<!DOCTYPE html><html><body>
<div class="learn-assessment-heading"><h2>测验与作业</h2></div>
${item("quiz", 1258523438, "第一讲 行列式测验", "2026/10/08 23:00")}
${item("homework", 1258523439, "第一讲 行列式作业", "2026/10/08 23:00")}
${item("quiz", 1258521546, "第五讲 矩阵相似对角化测验", "2026/12/03 23:00")}
${item("homework", 1258520633, "第六讲 二次型 作业", "2026/12/11 23:00")}
${item("quiz", 1258523444, "第七讲 线性空间与线性变换测验", "2026/12/25 23:00")}
</body></html>`;

(async () => {
  const dom = new JSDOM(html, {
    url: "https://www.icourse163.org/mooc/learn/NEU-1/assessments?tid=2",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.eval(contentCode);
  await new Promise((r) => setTimeout(r, 800));

  const post = (kind, id, result) =>
    window.postMessage({ source: "icolor", type: "summary", id, kind, result }, "*");

  // 真实回包 1：测验已作答 2 次，50/50
  post("quiz", 1258523438, {
    kind: "quiz",
    aid: 3535211340,
    deadline: 1791471600000,
    description: "",
    scoreReleaseTime: 0,
    evaluateStart: 0,
    evaluateEnd: 0,
    durationMinutes: 90,
    judgeType: 0,
    effectiveScore: 50,
    effectiveScoreRule: 2,
    totalScore: 50,
    usedTryCount: 2,
    totalTryCount: 2,
  });
  // 真实回包 2：作业未提交，只有 totalScore
  post("homework", 1258523439, {
    kind: "homework",
    deadline: 1791471600000,
    scoreReleaseTime: 1791732600000,
    evaluateStart: 1791473400000,
    evaluateEnd: 1791730800000,
    durationMinutes: 0,
    judgeType: 1,
    totalScore: 100,
  });
  // 测验：交过但没满分
  post("quiz", 1258521546, { effectiveScore: 40, totalScore: 50, usedTryCount: 4, totalTryCount: 5 });
  // 作业：交过、还没评（无 effectiveScore）
  post("homework", 1258520633, { totalScore: 100, usedTryCount: 2 });
  // 测验：一次都没做
  post("quiz", 1258523444, { totalScore: 50, usedTryCount: 0, totalTryCount: 2 });

  await new Promise((r) => setTimeout(r, 800));

  const heads = Array.from(window.document.querySelectorAll(".learn-assessment-head"));
  const rows = Array.from(window.document.querySelectorAll(".learn-assessment-head-row"));
  const titleOf = (el) => (el.querySelector(".learn-assessment-title") || {}).textContent || "";
  const statusOf = (t) => {
    const el = heads.find((h) => titleOf(h).trim() === t);
    if (!el) return "MISSING";
    const m = String(el.className).match(/\bic-(green|yellow|red|unknown)\b/);
    return m ? m[1] : "none";
  };

  let fail = 0;
  const expect = (title, want, why) => {
    const got = statusOf(title);
    const ok = got === want;
    if (!ok) fail++;
    console.log((ok ? "PASS " : "FAIL ") + title + " → " + got + "（期望 " + want + "， " + why + "）");
  };

  expect("第一讲 行列式测验", "green", "50/50");
  expect("第一讲 行列式作业", "red", "未提交（无 effectiveScore/使用次数）");
  expect("第五讲 矩阵相似对角化测验", "yellow", "40/50 不满分");
  expect("第六讲 二次型 作业", "yellow", "已提交未评分");
  expect("第七讲 线性空间与线性变换测验", "red", "尝试 0 次");

  // 只应着色按钮，不应着色外层行/标题栏
  const paintedRows = rows.filter((r) => /ic-(green|yellow|red)/.test(String(r.className))).length;
  if (paintedRows > 0) {
    fail++;
    console.log("FAIL 外层 learn-assessment-head-row 被着色 " + paintedRows + " 处");
  } else {
    console.log("PASS 只给 learn-assessment-head 上色");
  }
  const heading = window.document.querySelector(".learn-assessment-heading");
  if (!heading) {
    fail++;
    console.log("FAIL 测试夹具缺少标题栏，无法验证排除");
  } else if (/\bic-/.test(String(heading.className))) {
    fail++;
    console.log("FAIL 标题栏被当成条目：" + heading.className);
  } else {
    console.log("PASS 标题栏 learn-assessment-heading 未被当成条目");
  }
  const toggles = window.document.querySelectorAll('button[data-assessment-toggle]').length;
  if (toggles !== 5) {
    fail++;
    console.log("FAIL data-assessment-toggle 命中 " + toggles + " 个，应为 5");
  } else {
    console.log("PASS data-assessment-toggle 恰好命中 5 个条目");
  }
  const unknowns = heads.filter((h) => /\bic-unknown\b/.test(String(h.className))).length;
  if (unknowns > 0) {
    fail++;
    console.log("FAIL 仍有 " + unknowns + " 个条目是 unknown");
  } else {
    console.log("PASS 5 个条目全部有状态，无 unknown");
  }

  console.log(fail === 0 ? "ALL PASS" : fail + " FAILURES");
  dom.window.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
