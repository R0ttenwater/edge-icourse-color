# MOOC 测验作业上色（edge-icourse-color）

[![test](https://github.com/R0ttenwater/edge-icourse-color/actions/workflows/test.yml/badge.svg)](https://github.com/R0ttenwater/edge-icourse-color/actions/workflows/test.yml)

一个给中国大学 MOOC（`icourse163.org`）课程页「测验与作业」列表按完成情况上色的 Edge 扩展：给每个条目加淡色底 + 左侧色条，一眼看出哪些还没做。

| 标记 | 含义 |
| --- | --- |
| 绿 | 已完成（已提交 / 已批改），或已出分且拿了满分 |
| 黄 | 已作答 / 已提交但没拿满分；或已提交、成绩还没出（如互评中） |
| 红 | 未提交 / 未作答 |
| 无色、细虚线框 | 未识别：页面暂时没有给出可判断的数据，不猜颜色 |

颜色只涂在条目按钮（`.learn-assessment-head`）上，不覆盖展开后的详情，也不影响「前往作答」等按钮。

## 功能

- **自动上色**：打开课程的「测验与作业」页后自动扫描列表，给条目上色。
- **右下角面板**：显示 `绿 / 黄 / 红 / 未识别` 计数和版本号，提供三个按钮：
  - **读取全部分数**：不逐条点开、不滚动。按条目按钮 `aria-controls` 里的 `kind`（`quiz` / `homework`）和数字 id，同源请求平台自己的单条摘要接口，并发 4 个；若全部失败，自动退回逐条点开的读法。
  - **重扫**：页面内容变化后手动重新扫描上色。
  - **诊断**：把一份诊断 JSON 复制到剪贴板（包含版本、条目数、选择器命中数、后台批量结果、summary 缓存、资源列表等），供排查「为什么没上色」用。**扩展不会自动上传它**。
- **手动展开也能判色**：点开某一条后，读取展开面板里的「有效分数 x/y」「有效提交次数 x/y」，立即更新颜色。

**判断优先级**（高 → 低）：主世界探针截到的页面响应记录 → 展开面板的实时内容 → 按 `kind/id` 缓存的 summary 结果 → 按标题缓存的旧结果 → 列表行内文字（如「已完成」「未提交」「85 分」）。

## 安装

需要 **Edge 111 及以上**（用到了 Manifest V3 的 `world: "MAIN"` 内容脚本）；`edge://version` 可查版本。

1. 打开 `edge://extensions/`，右上角打开「开发人员模式」。
2. 点「加载解压缩的扩展」，选择 `manifest.json` 所在目录（从源码运行就选本项目根目录；从 zip 安装就先解压再选解压后的目录）。
3. 打开任意 MOOC 课程页 → 左侧「测验与作业」。

### 更新

覆盖新版代码后，回 `edge://extensions/` 点该扩展的「重新加载」。如果面板标题的版本号还是旧的，说明 Edge 仍在跑旧代码：先「移除」再用新目录「加载解压缩的扩展」。

### 确认版本

右下角面板标题会显示 `MOOC 上色 v0.2.1`；诊断 JSON 里也有 `version` 字段。

## 工作原理

- `src/main-hook.js`（页面主世界，`document_start`）：给 `fetch` / `XMLHttpRequest` 打补丁，页面自己拿到的 JSON 响应（含 `text/plain` 等可解析的文本）都过一遍，按字段特征（标题 + 分数 / 状态）提取任务记录，也兼容旧的 DWR 回包；通过 `window.postMessage` 交给隔离世界。
- `src/content.js`（隔离世界，`document_idle`）：识别条目头（优先 `button[data-assessment-toggle]` / `.learn-assessment-head`），按 `aria-controls="assessment-panel-<kind>-<id>"` 建立稳定身份，综合探针记录、展开详情、summary 结果、行内文字来判色。
- **summary 接口**：列表数据本身不带分数，分数来自点开条目时平台请求的
  `/front-mooc-learn/api/learn/assessments/{quiz|homework}/{id}/summary`。
  实测字段：`effectiveScore`（有效分数）、`totalScore`（满分）、`usedTryCount`（已用次数：测验=已作答次数，作业=已提交次数）、`totalTryCount`（允许次数），其余旧字段名只作兜底。
  - 请求**同源、带页面登录态**（`credentials: 'include'`），先 `GET` 失败再试 `POST`；
  - 请求 URL 优先沿用页面已请求过的同一条完整 URL（含查询串），没有样本时借用其他 summary 请求的查询串，再没有就尝试页面地址上的 `tid`；
  - 回包必须带分数字段才算成功；既没有分数、次数也没有满分的空壳回包保持「未识别」，不涂色。

### 判色规则（摘要接口）

| 回包内容 | 结果 |
| --- | --- |
| `effectiveScore > 0` 且有 `totalScore` | 得分 ≥ 满分 → 绿；否则 → 黄 |
| `effectiveScore > 0` 且无满分字段 | 绿（已完成） |
| `usedTryCount === 0` | 红（未作答 / 未提交） |
| 有 `usedTryCount` 或有效分数为 0（但没有满分字段） | 黄（作答过、未满分或成绩未出） |
| 只有 `totalScore > 0`（历史实测：未提交的作业回包只带满分） | 红 |
| 以上字段都没有（空壳 / 异常回包） | 未识别，不上色 |

## 权限与隐私

- `manifest.json` 没有任何 `permissions`，只声明了三个 `icourse163.org` 域的内容脚本匹配。
- 不读取 Cookie、不接触账号密码、不注入登录逻辑。
- 不向第三方服务器发送数据；扩展只向课程页同源接口请求与页面本身完全相同的单条 summary（带页面已有的登录 Cookie），用于判色。
- 诊断信息只复制到本机剪贴板，由你决定是否发给维护者。

## 已知边界

- 只适用于 `www.icourse163.org` / `learn.icourse163.org` / `icourse163.org`，且只对「测验与作业」列表样式的页面生效。
- 依赖平台的页面结构与接口：条目按钮的 `aria-controls` 约定、summary 接口路径和字段名。平台改版时可能退化为「未识别」，可用「诊断」把 JSON 发来反馈。
- 列表本身不含分数；首次打开后需要点一次「读取全部分数」，或者保留手动逐条展开（也会即时上色）。
- 「读取全部分数」在接口不可用时会自动回退为逐条点开读取：只点条目头（不会点「前往作答」），逐项等面板异步加载（最长约 3 秒）再收起，速度较慢。
- 部分旧字段名（`myScore` / `fullScore` / `attemptCount` 等）是兜底猜测，并非平台真实字段。
- 满分判断为 `得分 >= 满分`；没有满分字段的旧格式按 100 分制估算，非百分制课程可能把满分判成黄色。

## 项目结构

```
manifest.json          MV3 清单：主世界探针 + 隔离世界上色两段 content_scripts
src/main-hook.js       截获 fetch / XHR 响应，提取任务记录并 postMessage
src/content.js         条目定位、判色、上色、summary 批量读取、面板与诊断
src/style.css          条目配色与右下角面板样式
test/all.js            依次运行全部自测（npm test 入口）
test/run.js            基础排序/上色/面板计数断言
test/wire.js           真实 DOM 结构（head-row 包 head）+ 真实 summary 回包
test/summary.js        summary 回包字段解析与判色
test/assess.js         /mooc/learn/.../assessments 形态：只靠展开详情判色
test/auto.js           「读取全部分数」回退路径：逐条点开、读详情、收起
test/order.js          回包晚到 / 展开读取的归属与优先级
test/batch.js          后台批量读取 summary（并发、失败计数、空壳回包）
test/query.js          summary URL 查询串保留与 tid 兜底
test/dwr.js            DWR 老回包解析
test/debug.js          打印每行判定明细（调试用，非断言测试）
CHANGELOG.md           版本修复记录
LICENSE                MIT 许可证
```

## 开发与自测

需要 Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`（`jsdom@31` 的要求）。

```powershell
npm install
npm test           # 依次运行 test/all.js 里的 9 个自测脚本
npm run debug      # 打印判定明细
```

也可以在 `test/` 下单独运行某个脚本，例如 `node test/query.js`。自测用 `jsdom` 构造页面 DOM 与模拟回包，不访问真实 MOOC 站点，不代替真机验证。

## 版本与修复记录

最新版本 **0.2.1**。完整的现象、根因、改动与验证见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[MIT](LICENSE)
