/**
 * DWR 老接口回包解析自测：站点部分接口返回的是
 *   dwr.engine._remoteHandleCallback('0','0',{...});
 * 不是纯 JSON，探针要能从中剥出对象并入库。
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const hookCode = fs.readFileSync(path.join(root, "src/main-hook.js"), "utf8");

const body =
  "dwr.engine._remoteHandleCallback('0','0'," +
  JSON.stringify({ list: [{ homeworkName: "DWR 作业", myScore: 5, fullScore: 10 }] }) +
  ");";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "https://www.icourse163.org/learn/NEU-1",
    runScripts: "outside-only",
  });
  const { window } = dom;
  window.fetch = async () => ({ clone: () => ({ text: async () => body }) });

  window.eval(hookCode);
  await window.fetch("https://www.icourse163.org/web/j/mocQuizRpcBean.dwr");
  await sleep(250);

  const records = Array.from(window.__icolor.records.values());
  const hit = records.find((r) => r.title === "DWR 作业");
  console.log(records.length, hit ? hit.status + " " + hit.got + "/" + hit.full : "(none)");
  const ok = hit && hit.status === "partial" && hit.got === 5 && hit.full === 10;
  console.log(ok ? "PASS" : "FAIL");
  dom.window.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
