const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { createHash } = require("node:crypto");
const fs = require("node:fs"), path = require("node:path");

/* 옵시디언 흉내: 플러그인이 쓰는 것만 */
class Component {
  constructor() { this._children = []; this._events = []; this._loaded = false; }
  load() { if (this._loaded) return; this._loaded = true; const r = this.onload(); this._children.slice().forEach((c) => c.load()); return r; }
  unload() { if (!this._loaded) return; this._loaded = false; this._children.splice(0).forEach((c) => c.unload()); this._events.splice(0).forEach((f) => f()); this.onunload(); }
  onload() {} onunload() {}
  addChild(c) { this._children.push(c); if (this._loaded) c.load(); return c; }
  removeChild(c) { this._children.splice(this._children.indexOf(c), 1); c.unload(); return c; }
  register(f) { this._events.push(f); } registerEvent() {} registerDomEvent() {} registerInterval() {}
}
class Plugin extends Component {
  constructor(app, manifest) { super(); this.app = app; this.manifest = manifest; }
  addCommand(c) { c.id = this.manifest.id + ":" + c.id; assert.ok(!this.app.cmds.has(c.id), "명령 겹침: " + c.id); this.app.cmds.add(c.id); this.register(() => this.app.cmds.delete(c.id)); }
  addSettingTab() { this.app.tabs++; } addStatusBarItem() { return el(); } addRibbonIcon() { return el(); } registerView(type) { this.app.views.push(type); } registerMarkdownPostProcessor() {} registerEditorExtension() {}
  async loadData() { return this.app.disk ? JSON.parse(this.app.disk) : null; }
  async saveData(d) { this.app.disk = JSON.stringify(d); }
}
let notices = [], opened = null, web = {};
const bytes = (s) => { const b = Buffer.from(s); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const fake = { Component, Plugin, Modal: class { constructor(app) { this.app = app; } open() { opened = this; } }, PluginSettingTab: class {}, Setting: class {},
  Notice: class { constructor(t) { notices.push(t); this.noticeEl = this.messageEl = { addEventListener() {} }; } },
  ItemView: class {}, MarkdownView: class {}, TFile: class {}, TFolder: class {}, Menu: class { showAtPosition() {} }, Scope: class {}, SearchComponent: class {}, Platform: {},
  setIcon() {}, setTooltip() {}, normalizePath: (p) => p,
  requestUrl: async ({ url }) => (url in web ? { status: 200, arrayBuffer: bytes(web[url]), get json() { return JSON.parse(web[url]); } } : { status: 404 }) };
const orig = Module._load;
Module._load = (n, ...a) => (n === "obsidian" ? fake : n === "@codemirror/view" ? { ViewPlugin: { fromClass: () => ({}) }, EditorView: { updateListener: { of: () => ({}) }, domEventHandlers: () => ({}) }, Decoration: {}, WidgetType: class {} } : orig(n, ...a));

const el = () => ({ textContent: "", style: {}, kids: [], on: {}, append(...k) { this.kids.push(...k); }, remove() { this.gone = true; }, classList: { add() {}, remove() {}, toggle() {} }, removeClass() {}, toggleClass() {}, addEventListener(t, f) { this.on[t] = f; }, removeEventListener() {}, dataset: {}, setAttribute() {}, replaceChildren(...k) { this.kids = k; this.lastChild = k.at(-1); } });
global.window = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {} };
global.document = { createElement: el, head: { append(e) { this.last = e; } }, body: el(), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, removeEventListener() {} };
global.MutationObserver = global.ResizeObserver = class { observe() {} disconnect() {} };

const ROOT = path.join(__dirname, "../.obsidian/plugins/review-anything");
const RA = require(ROOT + "/main.js");
const manifest = JSON.parse(fs.readFileSync(ROOT + "/manifest.json", "utf8"));
const tick = () => new Promise((r) => setTimeout(r, 5));

function vault({ disk = null, files = {}, enabled = [], config = {}, hotkeys = {} } = {}) {
  notices = []; opened = null;
  const store = { ...files }, log = [], ws = { on: () => ({}), trigger() {}, onLayoutReady(f) { f(); }, getLeavesOfType: () => [], iterateAllLeaves() {}, getActiveFile: () => null, getActiveViewOfType: () => null };
  const app = { cmds: new Set(), tabs: 0, views: [], loadLocalStorage: () => null, saveLocalStorage() {}, disk: disk && JSON.stringify(disk), workspace: ws, metadataCache: { on: () => ({}), resolvedLinks: {}, getFileCache: () => null },
    vault: { configDir: ".cfg", on: () => ({}), getMarkdownFiles: () => [], getAllLoadedFiles: () => [], getAbstractFileByPath: (p) => (p in store ? { path: p } : null), getRoot: () => ({ children: [] }),
      getConfig: (k) => config[k], setConfig: (k, v) => { config[k] = v; }, createFolder: async (p) => { assert.ok(!(p in store)); store[p] = null; }, create: async (p, s) => { assert.ok(!(p in store)); store[p] = s; },
      adapter: { exists: async (p) => p in store, readBinary: async (p) => bytes(store[p]), writeBinary: async (p, b) => { if (app.fail === p) { app.fail = null; throw new Error("디스크"); } store[p] = Buffer.from(b).toString(); } } },
    hotkeyManager: { getHotkeys: (c) => hotkeys[c], setHotkeys: (c, k) => { hotkeys[c] = k; }, save: async () => log.push("hotkeys") },
    plugins: { enabledPlugins: new Set(enabled), plugins: { "review-anything": {} }, loadManifests: async () => log.push("manifests"), disablePlugin: async (i) => log.push("off " + i), enablePlugin: async (i) => log.push("on " + i) } };
  return { app, store, log, config, hotkeys, p: new RA(app, manifest) };
}
const quiet = async (f) => { const e = console.error; console.error = () => {}; try { return await f(); } finally { console.error = e; } };

test("기능 8개가 모두 켜지고, 끄면 명령까지 깨끗이 사라짐", async () => {
  const { app, p } = vault();
  await p.load(); await tick();
  assert.deepEqual(notices, []);
  assert.deepEqual(Object.keys(p.running), RA.FEATURES.map((f) => f[0]));
  assert.deepEqual(Object.keys(RA.MODULES).sort(), RA.FEATURES.map((f) => f[0]).sort());
  for (const c of ["review-anything-paper:arxiv", "review-anything-columns:insert-2", "review-anything-toolbar:toggle-underline", "review-anything:update"]) assert.ok(app.cmds.has(c), c);
  assert.ok(![...app.cmds].some((c) => /pdf/.test(c)));
  p.unload();
  assert.equal(app.cmds.size, 0);
  assert.ok(p.styleEl.gone);
});

test("도구 모음이 부르는 명령이 진짜 있음", async () => {
  const { app, p } = vault();
  await p.load(); await tick();
  const used = [...RA.MODULES.toolbar.code.toString().matchAll(/"(review-anything-\w+:[\w-]+)"/g)].map((m) => m[1]);
  const [cols] = /"(review-anything-columns:insert-)" \+ n/.exec(RA.MODULES.toolbar.code.toString()).slice(1);
  for (const c of [...used.filter((x) => x !== cols), cols + 2, cols + 3]) assert.ok(app.cmds.has(c), c);
});

test("기능 하나씩 끄고 켜기, 다음에도 기억", async () => {
  const { app, p } = vault();
  await p.load(); await tick();
  await p.toggle("columns", false);
  assert.ok(!app.cmds.has("review-anything-columns:insert-2"));
  assert.ok(app.cmds.has("review-anything-paper:arxiv"));
  const again = vault({ disk: JSON.parse(app.disk) });
  await again.p.load(); await tick();
  assert.ok(!again.p.running.columns && again.p.running.table);
  await again.p.toggle("columns", true); await tick();
  assert.ok(again.app.cmds.has("review-anything-columns:insert-2"));
});

test("기능마다 저장 칸이 따로, 서로 안 덮어씀", async () => {
  const { app, p } = vault({ disk: { greeted: true, seen: manifest.version, store: { explorer: { order: { "/": ["b", "a"] } }, table: { tables: { x: 1 } } } } });
  await p.load(); await tick();
  assert.deepEqual(p.running.explorer.data.order, { "/": ["b", "a"] });
  await p.running.graph.saveData({ on: false });
  const d = JSON.parse(app.disk);
  assert.deepEqual(d.store.graph, { on: false });
  assert.deepEqual(d.store.table.tables, { x: 1 });
});

test("하나가 고장 나도 나머지는 켜짐", async () => {
  const { p } = vault(), good = RA.MODULES.table.code;
  RA.MODULES.table.code = () => { throw new Error("고장"); };
  try { await quiet(async () => { await p.load(); await tick(); }); } finally { RA.MODULES.table.code = good; }
  assert.ok(p.running.paper && !p.running.table);
  assert.match(notices[0], /표 크기/);
});

test("같은 기능의 옛 플러그인이 켜져 있으면 쉼", async () => {
  const old = process.env.RA_OLD, { p } = vault({ enabled: ["남의-columns", old] });     // 이름은 tools/sync.mjs 가 넘겨줌
  await p.load(); await tick();
  assert.ok(!p.running.columns && p.running.table);
  assert.equal(p.standalone("columns"), old);                       // 이름이 비슷한 남의 플러그인은 상관없음
});

test("디자인: 기본은 켜짐, Attachments 숨기기만 꺼짐", async () => {
  const { p } = vault();
  await p.load();
  assert.match(p.styleEl.textContent, /Kakao Big Sans/);
  assert.doesNotMatch(p.styleEl.textContent, /data-path="Attachments"/);
  p.data.design["hide-attachments"] = true; p.data.design.fonts = false; p.paint();
  assert.match(p.styleEl.textContent, /data-path="Attachments"/);
  assert.doesNotMatch(p.styleEl.textContent, /--font-text-theme/);
  assert.match(p.styleEl.textContent, /attr\(alt\)/);          // 글꼴을 꺼도 캡션은 보임
  await p.toggle("caption", false);
  assert.doesNotMatch(p.styleEl.textContent, /attr\(alt\)/);
});

test("시작 설정: 있는 파일과 단축키는 안 건드리고, 두 번째에는 할 일이 없음", async () => {
  const mine = [{ modifiers: ["Alt"], key: "x" }];
  const { p, store, config, hotkeys } = vault({ files: { "논문": null, "논문/Review Temp.md": "내 템플릿" }, hotkeys: { "editor:toggle-fold": mine } });
  await p.load();
  assert.ok(opened);
  assert.deepEqual(config, {});                       // 누르기 전에는 안 바뀜
  for (const t of p.todo()) await t.run();
  assert.equal(store["논문/Review Temp.md"], "내 템플릿");
  assert.ok("논문/A. 예정" in store && "논문/논문 목록.base" in store);
  assert.equal(config.attachmentFolderPath, "Attachments");
  assert.equal(hotkeys["editor:toggle-fold"], mine);
  assert.deepEqual(p.todo(), []);
});

test("처음 깔면 기능 설명 한 번, 그다음부터는 안 뜸", async () => {
  const { app, p } = vault();
  await p.load();
  assert.equal(opened.constructor.name, "GuideModal");
  assert.equal(opened.at, "cover");
  assert.ok(opened.todo.length);
  assert.ok(RA.FEATURES.every((f) => f.length === 4 && f.every(Boolean) && f[3].length && f[3].every((x) => x.length === 2)));
  const again = vault({ disk: JSON.parse(app.disk) });
  await again.p.load();
  assert.equal(opened, null);
});

test("업데이트한 뒤에는 그 사이 패치노트만 한 번", async () => {
  const keep = RA.CHANGELOG.splice(0);
  RA.CHANGELOG.push({ version: "1.10.0", notes: ["셋"] }, { version: "1.9.0", notes: ["둘"] }, { version: "1.0.1", notes: ["하나"] }, { version: "1.0.0", notes: ["첫 버전"] });
  try {
    const run = async (disk, version) => { const v = vault({ disk }); v.p.manifest = { ...manifest, version }; await v.p.load(); return [opened?.log?.map((e) => e.version), JSON.parse(v.app.disk)]; };
    let [log, disk] = await run({ greeted: true, seen: "1.0.1" }, "1.10.0");
    assert.deepEqual(log, ["1.10.0", "1.9.0"]);
    [log] = await run(disk, "1.10.0");
    assert.equal(log, undefined);
    [log] = await run({ greeted: true }, "1.10.0");               // 1.0.0 에는 seen 기록이 없었음
    assert.deepEqual(log, ["1.10.0", "1.9.0", "1.0.1"]);
    [log] = await run({ greeted: true, seen: "2.0.0" }, "1.10.0");   // 옛 버전으로 내려가면 안 띄움
    assert.equal(log, undefined);
  } finally { RA.CHANGELOG.splice(0, 99, ...keep); }
});

test("이 버전의 패치노트가 있음", () => {
  assert.equal(RA.CHANGELOG[0].version, manifest.version);
  assert.ok(RA.CHANGELOG[0].notes.length);
  assert.deepEqual(RA.core.notesSince("이상한 값", "1.0.0"), []);
});

/* --- 업데이트 --- */
const SHA = "a".repeat(40), GH = "jeehoo0507/review-anything", RAW = `https://raw.githubusercontent.com/${GH}/${SHA}/`;
const hash = (s) => createHash("sha256").update(s).digest("hex");
function remote(files, broken) {
  web = { [`https://api.github.com/repos/${GH}/commits/main`]: JSON.stringify({ sha: SHA }),
    [RAW + "release.json"]: JSON.stringify({ version: "9.9.9", files: Object.fromEntries(Object.entries(files).map(([f, s]) => [f, hash(s)])) }) };
  for (const [f, s] of Object.entries(files)) web[`${RAW}.obsidian/plugins/review-anything/${f}`] = f === broken ? "나쁜것" : s;
}
const at = (f) => ".cfg/plugins/review-anything/" + f;
const NEW = { "main.js": "새것", "manifest.json": "{}", "styles.css": "c" };
const have = () => vault({ files: { [at("main.js")]: "옛것", [at("manifest.json")]: "{}", [at("styles.css")]: "c", [at("data.json")]: "내 설정" }, disk: { greeted: true, seen: manifest.version } });

test("업데이트: 바뀐 파일만 받아 바로 다시 켜고, 개인 설정은 그대로", async () => {
  remote(NEW);
  const { p, store, log } = have();
  await p.load();
  const f = await p.find();
  assert.deepEqual(f.files, ["main.js"]);
  await p.install(f);
  assert.equal(store[at("main.js")], "새것");
  assert.equal(store[at("data.json")], "내 설정");
  assert.deepEqual(log, ["manifests", "off review-anything", "on review-anything"]);
  assert.deepEqual((await p.find()).files, []);
});

test("업데이트: 파일이 깨졌으면 아무것도 안 바꾸고, 쓰다 실패하면 되돌림", async () => {
  const all = { "main.js": "새것", "manifest.json": "새", "styles.css": "새" };
  remote(all, "styles.css");
  let v = have(); await v.p.load();
  let before = { ...v.store };
  await assert.rejects(async () => v.p.install(await v.p.find()), /깨졌어요/);
  assert.deepEqual(v.store, before);
  remote(all);
  v = have(); await v.p.load(); before = { ...v.store };
  v.app.fail = at("manifest.json");
  await assert.rejects(async () => v.p.install(await v.p.find()), /디스크/);
  assert.deepEqual(v.store, before);
  assert.deepEqual(v.log, []);
});

test("업데이트: 이 플러그인의 파일 3개 말고는 거절", () => {
  const ok = Object.fromEntries(RA.core.FILES.map((f) => [f, "0".repeat(64)]));
  assert.ok(RA.core.checkRelease({ files: ok }));
  for (const bad of ["data.json", "../../../노트.md", "../other/main.js"]) assert.throws(() => RA.core.checkRelease({ files: { ...ok, [bad]: "0".repeat(64) } }), /허락되지/);
  assert.throws(() => RA.core.checkRelease({ files: { ...ok, "main.js": "x" } }), /해시/);
  assert.throws(() => RA.core.checkRelease(null));
});

test("업데이트: 새 버전 카드는 닫을 때까지 하나만 뜨고, 닫으면 상태바 버튼만 남음", async () => {
  remote(NEW);
  const { app, p, store } = have();
  await p.load();
  await p.auto();
  const { card } = p.news;
  assert.ok(card && !p.news.bar);
  await p.auto();
  assert.equal(p.news.card, card);                                   // 또 확인해도 겹치지 않음
  assert.equal(store[at("main.js")], "옛것");                         // 누르기 전에는 설치 안 함
  await card.kids.at(-1).on.click();
  assert.ok(card.gone && p.news.bar);
  const again = vault({ files: store, disk: JSON.parse(app.disk) });  // 껐다 켜도 그 버전 카드는 안 뜸
  await again.p.load(); await again.p.auto();
  assert.ok(again.p.news.bar && !again.p.news.card);
  again.p.unload();
  assert.equal(again.p.news, null);                                  // 플러그인을 끄면 알림도 사라짐
});

test("업데이트: 확인하는 사이에 플러그인을 끄면 카드가 안 남음", async () => {
  remote(NEW);
  const { p } = have();
  await p.load();
  const wait = p.auto();
  p.unload();
  await wait;
  assert.ok(!p.news);
});

test("업데이트: 카드에서 바로 설치, 실패하면 다시 누를 수 있음", async () => {
  remote(NEW, "main.js");
  const { p, store } = have();
  await p.load(); await p.auto();
  const [, , go, close] = p.news.card.kids;
  const run = quiet(() => go.on.click());
  assert.ok(go.disabled && close.disabled);                          // 받는 동안은 못 닫음
  await run;
  assert.equal(store[at("main.js")], "옛것");
  assert.ok(!go.disabled && !close.disabled);
  assert.match(notices[0], /업데이트하지 못했어요/);
  remote(NEW);
  await go.on.click();
  assert.equal(store[at("main.js")], "새것");
});

test("업데이트: 알림은 끌 수 있고, 번호가 그대로면 안 뜨고, 인터넷이 없으면 조용함", async () => {
  remote(NEW);
  const { p } = have();
  await p.load();
  p.data.autoCheck = false;
  await p.auto();
  assert.ok(!p.news);
  p.data.autoCheck = true;
  const rel = JSON.parse(web[RAW + "release.json"]);
  web[RAW + "release.json"] = JSON.stringify({ ...rel, version: manifest.version });
  await p.auto();
  assert.ok(!p.news);
  web = {};
  await quiet(async () => { await p.check(false); assert.equal(notices.length, 0); await p.check(true); assert.match(notices[0], /확인 실패/); });
});

test("깃헙 패치노트: 종류별로 묶고, 그림은 그 버전 주소로", async () => {
  const { body } = await import("./release.mjs"), page = (name, tag, art, how = [["고친 것", "문제"]]) => ({ name, tag, art, how });
  const s = body({ version: "1.2.0", notes: [], pages: [page("가", "수정", "update"), page("나", "추가", "a.webp", [["열기", "누르기"]]), page("다", "추가", "home")] }, () => true);
  assert.ok(s.indexOf("## 추가") < s.indexOf("## 수정"));
  assert.match(s, /1\.2\.0\/docs\/patch\/a\.webp[^\n]*<b>나<\/b><br>열기: 누르기/);
  assert.match(s, /1\.2\.0\/docs\/readme\/home\.webp/);
  assert.match(s, /<td[^>]*><b>가<\/b><br>문제<\/td>/);
  assert.equal(body({ version: "1.0.0", notes: ["첫 버전"] }), "- 첫 버전\n");
});

test("패치노트 양식: 빈 칸은 무시하고 ## 하나를 한 장으로 읽음", async () => {
  const { BLANK, readPatch } = await import("./patch.mjs");
  const S = ["table"], page = (x) => readPatch("## 표\n" + x, S);
  assert.deepEqual(readPatch(BLANK, S), []);
  assert.deepEqual(readPatch(BLANK + "\n## 표 선\n종류: 수정\n그림: table\n- 끌기: ⌘P → 표: 선\n- : \n\n## 둘\n종류: 추가\n그림:\n", S),
    [{ name: "표 선", tag: "수정", art: "table", how: [["끌기", "⌘P → 표: 선"]] }, { name: "둘", tag: "추가", art: "", how: [] }]);
  assert.equal(page("종류: 추가\n그림: 화면.webp")[0].art, "화면.webp");
  assert.throws(() => page("종류: 기타"), /종류는/);
  assert.throws(() => page("종류: 추가\n그림: 없는것"), /그런 그림이 없어요/);
  assert.throws(() => page("종류: 추가\n그림: ../a.png"), /파일 이름만/);
  assert.throws(() => page("종류: 추가\n그냥 문장"), /모양이어야/);
  assert.throws(() => page("종류: 추가\n- 가: 나\n- 다: 라\n- 마: 바"), /두 줄까지/);
  assert.deepEqual(RA.core.note("추가: 가: 나"), ["추가", "가: 나"]);
  assert.deepEqual(RA.core.note("첫 버전"), ["", "첫 버전"]);
});

test("홈: 처음에는 비어 있고, 쓴 글은 빈칸을 뺀 글자 수로 셈", async () => {
  const { app, p } = vault();
  await p.load(); await tick();
  const home = p.running.home, { core } = home.constructor;
  assert.ok(app.views.includes("review-anything-home"));
  assert.deepEqual(home.data.profile, { name: "", bio: "", avatar: "bacon" });
  assert.deepEqual([home.data.sessions, home.data.reviews, home.data.files, home.data.timer], [[], [], [], null]);
  assert.equal(core.letters("어텐션은 a b\n😀"), 7);
  assert.equal(core.letters(""), 0);
  assert.equal(core.num(12345), "12,345자");
  assert.match(home.asset("shades.svg"), /^data:image\/svg/);
  for (const n of ["bacon", "hippocrates", "galileo", "descartes"]) assert.match(home.asset(n + ".webp"), /^data:image\/webp/);
});

test("홈: 노트를 고치면 그날 글자 수가 기록되고, 기록은 자기 칸에 저장됨", async () => {
  const { app, p } = vault(), now = Date.now(), f = { path: "메모.md", extension: "md", stat: { ctime: now, mtime: now, size: 9 } };
  await p.load(); await tick();
  const home = p.running.home;
  assert.ok(await home.count(f, "가나 다"));
  assert.deepEqual(Object.values(home.data.tokens[0]), [3]);
  await home.save();
  assert.deepEqual(JSON.parse(app.disk).store.home.files, ["메모.md"]);
});

test("다른 기기에서 바뀐 홈 기록을 다시 읽음", async () => {
  const { app, p } = vault();
  await p.load(); await tick();
  const d = JSON.parse(app.disk);
  d.store.home = { sessions: [{ at: 1, sec: 60, file: -1 }] };
  app.disk = JSON.stringify(d);
  await p.onExternalSettingsChange();
  assert.equal(p.running.home.data.sessions.length, 1);
  await p.running.table.saveData({ tables: {} });
  assert.equal(JSON.parse(app.disk).store.home.sessions.length, 1);
});
