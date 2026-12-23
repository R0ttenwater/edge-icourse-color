# 修复记录（CHANGELOG）

版本号与 `manifest.json` 中的 `version` 一致。每条尽量写清「现象 → 根因 → 改动 → 验证」。

## 0.2.1 — 2026-12-23

**修复：初始显示红色，手动点开条目才变绿。**

- 现象：点「读取全部分数」后，部分已完成 / 满分的条目显示红色；手动展开该条目，面板显示「有效分数 100.00/100.00」，这时才变绿。
- 根因：0.2.0 的 `summaryUrlOf()` 只返回 summary 接口的路径，剥掉了页面真实请求里的查询串（如 `?tid=…`）。缺参数的 summary 回包是空壳（没有 `effectiveScore` / `usedTryCount`），旧逻辑把它误当成「次数为 0 → 未提交」涂成红色；手动展开走的是页面自己的完整 URL，能拿到 100/100，所以变绿。
- 改动：
  - `summaryUrlOf()` 优先原样使用 `performance.getEntriesByType('resource')` 中已请求过的同一条 summary 完整 URL；没点过该条时借用任意一条已请求 summary 的查询串；再退用页面地址的 `tid`。`?` 后的参数一律保留。
  - `isExpanded()`：有 `aria-expanded` 属性时只认 `"true"`，折叠面板里的旧值 / 占位不再参与判色（老结构没有该属性时仍按文本读取）。
  - `statusFromSummary()`：既没有分数、次数，也没有满分的空壳回包返回 `null`（未识别），不再猜红；历史实测的「回包只有 `totalScore` → 未提交」规则保留。
  - 回退路径 `autoReadAll()` 等展开面板异步加载，最长约 3 秒（20 × 150ms），读到结果再收起。
- 验证：新增 `test/query.js`（保留真实查询串、无资源样本时由 `tid` 补查询串）；`npm test` 9 个自测脚本全部通过。

## 0.2.0 — 2026-12-23

**新增：不逐条点开的「读取全部分数」。**

- 现象 / 需求：0.1.6 仍需逐项展开读取，条目多时太慢。
- 改动：
  - 面板按钮改为「读取全部分数」。按每个条目按钮 `aria-controls` 中的 `kind` / `id`，直接同源请求 `/front-mooc-learn/api/learn/assessments/{kind}/{id}/summary`；`GET` 不成功再尝试 `POST`，并发上限 4，不点击、不滚动、不翻页。
  - 接口成功但没有可用分数字段时计为失败，不判色；全部条目都失败（接口路径或方法变化等）时自动退回旧的逐条展开读法。
  - 诊断 JSON 新增 `batch`（`total` / `ok` / `fail` / `errors` / `sampleUrl`），可分辨是接口成功还是回退。
- 验证：新增 `test/batch.js`；与既有 `test/assess.js` / `test/auto.js` 等一起运行。

## 0.1.6 — 2026-12-23

**修复：展开详情显示 100/100 却标红；自动读取时颜色可能串行。**

- 根因一：作业展开后同一块里有多个「截止时间」（提交阶段、互评阶段），`statusFromDetail()` 旧逻辑遇到第二个「截止时间」就停止向上查找，读不到「有效分数」，只能依赖旧缓存。
- 改动一：优先按按钮 `aria-controls` 精确读取对应面板 `id=assessment-panel-<kind>-<id>` 的文本；没有该属性时才退回向上爬升，并保留「一个截止时间」的边界限制。
- 根因二：summary 回包用 `pendingBox` / `lastClicked`（此刻正在点谁）猜归属，自动逐条读取时上一条回包晚到会写到下一条头上，出现红绿颠倒。
- 改动二：用 `kind/id` 作为稳定键存入 `state.summary`，回填时用 `findBoxById()` 按 `aria-controls` 精确匹配；诊断 JSON 增加 `summary`。
- 验证：新增 `test/order.js`（回包晚到 / 归属与优先级），既有自测通过。

## 0.1.5 — 2026-12

**修复：无法确认 Edge 加载的是新代码；选择器命中重复。**

- 面板标题和诊断 JSON 增加版本号（来自 `chrome.runtime.getManifest().version`），一眼确认当前加载版本。
- 选择器改为 `button[data-assessment-toggle]`（平台按钮自带标记，一条只命中一次）+ `.learn-assessment-head`，用 `Set` 合并并过滤 `head-row` / `heading`；对条目头本身不再向上爬成整块容器。
- 诊断增加 `version`、`headCount`、`selectorHits`（`toggle` / `head` / `heading` / `row`）。

## 0.1.3 — 2026-12

**实测确认分数来源并改为按 summary 接口判色。**

- 列表接口本身没有分数；页面在点开条目时才请求 `/front-mooc-learn/api/learn/assessments/{quiz|homework}/{id}/summary`，回包结构为 `{ code, message, result, requestId }`。
- `result` 实测字段：`effectiveScore` 有效分数、`totalScore` 满分、`usedTryCount` 已用次数（测验=已作答次数，作业=已提交次数）、`totalTryCount` 允许次数；其他字段名仅作兜底。
- 主世界探针增加 summary 回包识别（按 URL 中的 `kind/id` + result 字段数值特征），隔离世界按 `kind/id` 回填并重新扫描。
- 诊断增加 `html` 片段与 `摘要` 字段，用于确认真实回包字段。

## 0.1.2 — 2026-12

- 新增「自动读一遍」：逐条点开条目头、读展开面板里的「有效分数 / 有效提交次数」、再收起，不点击「前往作答」。
- 针对平台 Next.js 页面列表（不直接渲染分数）调整为不依赖列表接口的读取方式。

## 0.1.0 — 2026-12

- 首个可用版本：MV3 扩展；主世界探针截获页面 JSON / XHR / 旧式 DWR 回包，隔离世界按标题与行内文字上色；右下角面板提供计数、重扫、诊断。

> 0.1.1、0.1.4 为内部过渡版本，没有单独保留变更记录，其修正已并入相邻版本的说明。
