// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as M from "./e2eMore.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL;
it("account badges in the macOS desktop app", async () => {
  D.os(); W.dropGitEnv(); const root = K.tmp("badge"), proj = K.repo(P.join(root, "demo")), exe = await K.claudeExe(); D.build(L);
  const api = CP.spawn(process.execPath, [P.join(import.meta.dirname, "badgeApi.mjs")], { stdio: "ignore" }); await sleep(800);
  const env = Object.entries({ ANTHROPIC_BASE_URL: "http://127.0.0.1:8899", ANTHROPIC_API_KEY: "placeholder", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ENABLE_TOOL_SEARCH: "false", DISABLE_AUTOUPDATER: "1" }).map(([name, value]) => ({ name, value, sensitive: false }));
  const inst = (homePath, x = {}) => ({ driver: "claudeAgent", enabled: true, environment: env, config: { enabled: true, binaryPath: exe, homePath }, ...x });
  const a = await D.launch(root, { providerInstances: { claudeAgent: inst(P.join(root, "one")), claude_lab: inst(P.join(root, "two"), { displayName: "Claude/Lab" }) } }), { page } = a; page.setDefaultTimeout(10_000); const MOD = "claude-opus-4-8";
  const flat = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const badges = async (n) => { const b = await page.evaluate(() => [...document.querySelectorAll("span[aria-hidden]")].filter((e) => !e.children.length && /^(CL|LA|TB)$/.test(e.textContent.trim()) && e.getClientRects().length).map((e) => { let p = e; while (p && (p.textContent ?? "").trim().length < 8) p = p.parentElement; const r = e.getBoundingClientRect(); return `${e.textContent.trim()} | ${(p?.textContent ?? "").slice(0, 70)} | x${Math.round(r.x)}`; })); out(`${L} RESULT ${n}: ${JSON.stringify(b)}`); await K.shot(page, n.replaceAll(" ", "-")); };
  const step = (n, f) => K.part(page, n, async () => { await f(); await sleep(900); await badges(n); });
  try {
    await a.onboarded(); await K.size(a, 1440, 900); K.must(a.home, ["project", "add", proj]);
    const run = async (inst, title, msg) => { const id = await M.thread(a.home, ["--provider", inst, "--model", MOD, "--title", title, proj, "hello"]); await K.until(() => W.recs(a.home, "runs", id).some((r) => r.status === "completed"), 90_000, `${title} first run`); if (msg) { K.must(a.home, ["thread", "send", "--wait", id, msg]); } return id; };
    const parent = await run("claudeAgent", "Quarterly report", "Split the report work across both accounts"), native = await run("claude_lab", "Chart review", "Look at the charts yourself first"), sw = await run("claudeAgent", "Compare the two accounts");
    await sleep(6000); const go = async (id) => { await a.go(`#/${a.environmentId}/${id}`); await sleep(1500); };
    await step("sidebar", () => go(sw));
    await step("timeline", async () => { await go(parent); const w = page.getByText(/^Worked for/).last(); if (await w.count()) await w.click(); });
    await step("lineage", async () => { const p = page.getByText("Previous agents").filter({ visible: true }).first(); if (!(await p.count())) { out(`${L} buttons ${JSON.stringify((await page.locator("button").evaluateAll((b) => b.map((x) => x.getAttribute("aria-label") || x.innerText.slice(0, 30)))).filter(Boolean))}`); } await p.click(); });
    await step("panel", async () => { await page.getByLabel("Open subagents in panel").first().click(); });
    await step("native", async () => { await go(native); const w = page.getByText(/^Worked for/).last(); if (await w.count()) await w.click(); await sleep(500); await page.getByText("Check charts").filter({ visible: true }).first().click(); await sleep(1200); });
    await step("picker", async () => { await go(sw); await page.locator('button[aria-label*="Opus 4.8"]').filter({ visible: true }).first().click(); });
    await step("handoff", async () => { await page.locator('[data-model-picker-provider="claude_lab"] button').click(); await sleep(500); await page.getByRole("option", { name: /Opus/ }).first().click(); await sleep(500); await page.keyboard.press("Escape"); await K.say(page, "Continue on the second account"); await K.until(() => W.recs(a.home, "runs", sw).filter((r) => r.status === "completed").length > 1, 60_000, "handoff run"); await sleep(1500); });
    const rename = async (name) => { const f = P.join(a.home, "userdata", "settings.json"), s = JSON.parse(FS.readFileSync(f, "utf8")); s.providerInstances.claude_lab.displayName = name; FS.writeFileSync(f, JSON.stringify(s)); await sleep(3500); };
    await step("renamed while open", async () => { await go(parent); await rename("Team Blue"); }); await step("renamed back while open", () => rename("Claude/Lab"));
    await step("settings", async () => { const f = P.join(a.home, "userdata", "settings.json"), s = JSON.parse(FS.readFileSync(f, "utf8")); for (const k of ["claudeAgent", "claude_lab"]) s.providerInstances[k].accentColor = "#d97757"; FS.writeFileSync(f, JSON.stringify(s)); await sleep(2500); await a.go("#/settings/providers"); await page.getByText("Claude/Lab").filter({ visible: true }).first().waitFor({ timeout: 20_000 }); });
    await step("one account only", async () => { const f = P.join(a.home, "userdata", "settings.json"), s = JSON.parse(FS.readFileSync(f, "utf8")); delete s.providerInstances.claude_lab; delete s.providerInstances.claudeAgent.accentColor; FS.writeFileSync(f, JSON.stringify(s)); await sleep(3000); await go(parent); });
    out(`${L} done`);
  } finally { await a.close(); api.kill(); }
}, 1_500_000);
