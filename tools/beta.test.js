/* 베타 묶음 시험. sync.mjs --beta 가 보관함에 쓰기 전에 돌림. 기능 이름은 전부 환경 변수로 받음 */
const test = require("node:test"), assert = require("node:assert/strict"), Module = require("node:module"), fs = require("node:fs"), path = require("node:path");
const DIR = process.env.RA_BETA, PARTS = JSON.parse(process.env.RA_PARTS || "{}"), PREFIX = process.env.RA_PREFIX;
const old = (id) => ".cfg/plugins/" + PREFIX + "-" + PARTS[id];
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

// 옵시디언 1.16 의 Plugin 과 같은 순서: 파일에서 읽고, load 는 onload 를 기다림
class Component {
  constructor() { this._children = []; this._events = []; this._loaded = false; }
  async load() { if (this._loaded) return; this._loaded = true; await this.onload(); for (const c of this._children.slice()) c.load(); }
  unload() { if (!this._loaded) return; this._loaded = false; this._children.splice(0).forEach((c) => c.unload()); this._events.splice(0).forEach((f) => f()); this.onunload(); }
  onload() {} onunload() {}
  addChild(c) { this._children.push(c); if (this._loaded) c.load(); return c; }
  removeChild(c) { this._children.splice(this._children.indexOf(c), 1); c.unload(); return c; }
  register(f) { this._events.push(f); } registerEvent() {} registerDomEvent() {} registerInterval() {}
}
class Plugin extends Component {
  constructor(app, manifest) { super(); this.app = app; this.manifest = manifest; }
  addCommand(c) { c.id = this.manifest.id + ":" + c.id; assert.ok(!this.app.cmds.has(c.id), "명령 겹침: " + c.id); this.app.cmds.add(c.id); this.register(() => this.app.cmds.delete(c.id)); }
  addSettingTab(t) { this.app.tabs.push(t.name); } addStatusBarItem() { return el(); } addRibbonIcon() { return el(); }
  registerView(type) { this.app.views.push(type); } registerMarkdownPostProcessor() { this.app.processors++; } registerMarkdownCodeBlockProcessor() { this.app.processors++; } registerEditorExtension() {}
  async loadData() { await tick(2); this.app.reads.push(this.manifest.dir); const s = this.app.disk[this.manifest.dir + "/data.json"]; return s ? JSON.parse(s) : null; }
  async saveData(d) { this.app.disk[this.manifest.dir + "/data.json"] = JSON.stringify(d); }
  onConfigFileChange() { this.app.told.push(this.manifest.id); }
}
let notices = [], opened = [];
const fake = { Component, Plugin, Modal: class { constructor(app) { this.app = app; } open() { opened.push(this); } }, PluginSettingTab: class { constructor(app, p) { this.name = p.manifest.name; } }, Setting: class {},
  Notice: class { constructor(t) { notices.push(t); } }, ItemView: class {}, FuzzySuggestModal: class {}, SuggestModal: class {}, MarkdownRenderChild: class {}, MarkdownRenderer: {}, MarkdownView: class {}, TFile: class {}, TFolder: class {}, Menu: class { showAtPosition() {} }, Scope: class {}, SearchComponent: class {}, Platform: { isDesktopApp: true, isMacOS: true },
  setIcon() {}, setTooltip() {}, normalizePath: (p) => p, requestUrl: async () => { throw new Error("켤 때 인터넷에 묻지 않음"); } };
const orig = Module._load;
Module._load = (n, ...a) => (n === "obsidian" ? fake : n === "@codemirror/view" ? { ViewPlugin: { fromClass: () => ({}) }, EditorView: { updateListener: { of: () => ({}) }, domEventHandlers: () => ({}) }, Decoration: {}, WidgetType: class {} } : orig(n, ...a));
const el = () => ({ textContent: "", style: {}, append() {}, after() {}, remove() { this.gone = true; }, classList: { add() {}, remove() {}, toggle() {} }, addClass() {}, removeClass() {}, toggleClass() {}, setAttribute() {}, replaceChildren() {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], empty() {}, setText() {}, createSpan: el, createDiv: el, createEl: el });
global.window = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {} };
global.document = { createElement: el, head: el(), body: el(), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, removeEventListener() {} };
global.MutationObserver = global.ResizeObserver = class { observe() {} disconnect() {} };

const RA = require(path.join(DIR, "main.js")), manifest = { ...JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")), dir: ".cfg/plugins/review-anything" };
function vault({ disk = {}, enabled = ["review-anything"] } = {}) {
  notices = []; opened = [];
  const on = {}, listen = { on: (n, f) => ((on[n] ??= []).push(f), {}), trigger() {} };
  const app = { cmds: new Set(), ready: [], tabs: [], views: [], processors: 0, reads: [], told: [], disk, on, commands: { commands: {} }, loadLocalStorage: () => null, saveLocalStorage() {},
    workspace: { ...listen, onLayoutReady: (f) => app.ready.push(f), getLeavesOfType: () => [], iterateAllLeaves() {}, getActiveFile: () => null, updateOptions() {} }, metadataCache: { ...listen, resolvedLinks: {}, getFileCache: () => null },
    vault: { ...listen, configDir: ".cfg", getMarkdownFiles: () => [], getAllLoadedFiles: () => [], getAbstractFileByPath: () => null, getRoot: () => ({ children: [] }), adapter: { exists: async () => false, getResourcePath: (p) => p } },
    plugins: { enabledPlugins: new Set(enabled), plugins: {}, manifests: {}, getPlugin: () => null } };
  return { app, p: new RA(app, manifest) };
}

test("모든 기능이 켜지고, load 가 끝났을 때 홈 화면까지 준비됨", async () => {
  const { app, p } = vault();
  await p.load();                                   // 더 안 기다림
  assert.deepEqual(notices, []);
  assert.deepEqual(Object.keys(p.running), Object.keys(PARTS));
  assert.ok(app.views.includes(PREFIX + "-home"));  // 예전에 열어 둔 홈 탭이 그대로 열림
  assert.ok(app.processors >= 2);
  for (const c of ["review-anything-paper:arxiv", "review-anything-paper:pdf", "review-anything-home:open", "review-anything-share:share", "review-anything-columns:insert-2"]) assert.ok(app.cmds.has(c), c);
  assert.equal(new Set(app.tabs).size, app.tabs.length, "설정 이름이 겹침: " + app.tabs);
  p.unload();
  assert.equal(app.cmds.size, 0);
});

test("설정과 기록은 원래 플러그인 폴더에서 읽고 거기에 씀", async () => {
  const at = (id) => old(id) + "/data.json", order = { order: { "/": ["b", "a"] } };
  const { app, p } = vault({ disk: { [at("explorer")]: JSON.stringify(order), [at("table")]: '{"tables":{"x":1}}' } });
  await p.load();
  assert.deepEqual(p.running.explorer.data.order, order.order);
  await p.running.table.saveData({ tables: { x: 2 } });
  assert.equal(app.disk[at("table")], '{"tables":{"x":2}}');
  assert.equal(app.disk[at("explorer")], JSON.stringify(order));
  assert.equal(app.disk[manifest.dir + "/data.json"], undefined);       // 켜기만 해서는 새 파일도 안 만듦
  for (const [id, f] of Object.entries(p.running)) assert.equal(f.manifest.dir, old(id));
});

test("다른 기기에서 바뀐 기록은 그 기능에만 알림", async () => {
  const { app, p } = vault();
  await p.load();
  app.on.raw.forEach((f) => f(old("home") + "/data.json"));
  assert.deepEqual(app.told, ["review-anything-home"]);
});

test("옛 플러그인이 켜져 있으면 그 기능은 쉼", async () => {
  const all = vault({ enabled: Object.values(PARTS).map((x) => PREFIX + "-" + x) });
  await all.p.load();
  assert.deepEqual(Object.keys(all.p.running), []);
  const one = vault({ enabled: [PREFIX + "-" + PARTS.home] });
  await one.p.load();
  assert.ok(!one.p.running.home && one.p.running.share);
});

test("하나가 고장 나도 나머지는 켜짐", async () => {
  const good = RA.MODULES.home.code, { p } = vault(), e = console.error;
  RA.MODULES.home.code = () => { throw new Error("고장"); }; console.error = () => {};
  try { await p.load(); } finally { RA.MODULES.home.code = good; console.error = e; }
  assert.ok(!p.running.home && p.running.share && p.running.table);
  assert.equal(notices.length, 1);
});

test("휴대폰에서는 컴퓨터 전용 기능을 안 켬", async () => {
  fake.Platform.isDesktopApp = false;
  const { p } = vault();
  try { await p.load(); } finally { fake.Platform.isDesktopApp = true; }
  assert.ok(!p.running.terminal && !p.running.web && p.running.home);
});

test("첫 화면: 처음 한 번만 뜨고, 시작 설정을 눌러도 아무것도 안 바뀜", async () => {
  const { app, p } = vault(), mine = manifest.dir + "/data.json";
  await p.load();
  assert.equal(opened.length, 0);
  app.ready.at(-1)(); await tick();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].at, "cover");
  assert.equal(opened[0].todo.length, 6);
  const before = JSON.stringify(app.disk);
  await p.apply(opened[0].todo);                       // vault 에 createFolder, setConfig 가 없어서 진짜로 부르면 실패함
  assert.deepEqual(notices, ["세팅 적용 완료"]);
  assert.equal(JSON.stringify(app.disk), before);
  const again = vault({ disk: { [mine]: app.disk[mine] } });
  await again.p.load(); again.app.ready.at(-1)();
  assert.equal(opened.length, 0);
  assert.ok(again.app.cmds.has("review-anything:tour"));
  again.p.tour();
  assert.equal(opened.length, 1);
});

test("공개 버전이 올라간 뒤: 5초 뒤 업데이트 알림, 누르면 패치노트, 그다음부터는 안 뜸", async () => {
  const mine = manifest.dir + "/data.json", [now, before] = RA.CHANGELOG.map((e) => e.version), wait = window.setTimeout, late = [];
  window.setTimeout = (f, ms) => { if (ms === 5000) late.push(f); else setTimeout(f, 0); return 0; };
  const start = async (data) => { late.length = 0; const v = vault({ disk: { [mine]: JSON.stringify(data) } }); await v.p.load(); v.app.ready.at(-1)(); await tick(); return v; };
  const seen = (v) => JSON.parse(v.app.disk[mine]).seen;
  try {
    const a = await start({ greeted: true, seen: before });
    assert.ok(!a.p.news && !opened.length && late.length === 1);
    late[0]();
    assert.ok(a.p.news.card);
    assert.equal(seen(a), before);                               // 안 누르고 껐다 켜면 다시 뜸
    await a.p.news.me.install(); await tick();
    assert.equal(opened.length, 1);
    assert.deepEqual(opened[0].log.map((e) => e.version), [now]);
    assert.equal(seen(a), now);
    await start(JSON.parse(a.app.disk[mine]));
    assert.ok(!late.length && !opened.length);
  } finally { window.setTimeout = wait; }
});

test("공개용으로 덮어쓰는 업데이트가 없음", async () => {
  const { app, p } = vault();
  await p.load();
  assert.ok(!app.cmds.has("review-anything:update"));
  assert.match(manifest.version, /^\d+\.\d+\.\d+-beta\.\d+$/);
  assert.equal(RA.DESIGN.length, 0);
});

test("베타 번호", async () => {
  const { nextVersion: v } = await import("./beta.mjs");
  assert.equal(v("", "1.0.1", false), "1.0.2-beta.1");
  assert.equal(v("1.0.2-beta.1", "1.0.1", false), "1.0.2-beta.2");
  assert.equal(v("1.0.2-beta.2", "1.0.1", true), "1.0.2-beta.2");
  assert.equal(v("1.0.2-beta.9", "1.0.2", false), "1.0.3-beta.1");
});
