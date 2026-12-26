/* Review Anything — 논문 리뷰용 옵시디언 세팅을 플러그인 하나로
 *
 * 이 파일은 tools/sync.mjs 가 만듦 (src/host.js + 기능별 코드). 직접 고치지 말 것.
 *
 *   MODULES : 기능 8개. 각각 원래 따로 있던 플러그인이고, 설정에서 하나씩 켜고 끔
 *   DESIGN  : 글꼴, 보드, 콜아웃 같은 CSS. 하나씩 켜고 끔
 *   STARTER : 논문 폴더의 템플릿과 보드 (없을 때만 만듦)
 *   업데이트 : 깃헙에서 확인만 자동으로, 설치는 사용자가 눌렀을 때만
 *   안내    : 처음 깔면 기능 설명, 업데이트한 뒤에는 패치노트 창을 한 번 띄움
 */
"use strict";
const obsidian = require("obsidian");
const { Plugin, Modal, Notice, Setting, PluginSettingTab, requestUrl, setIcon } = obsidian;

const REPO = "jeehoo0507/review-anything", BRANCH = "main", DIR = "plugins/review-anything";
const EVERY = 3 * 3600 * 1000;      // 켤 때, 그리고 3시간마다 새 버전 확인

const MODULES = {/*@MODULES*/};
const DESIGN = [/*@DESIGN*/];
const STARTER = {/*@STARTER*/};
const CHANGELOG = [/*@CHANGELOG*/];      // 최신이 맨 앞

const MOD = obsidian.Platform?.isMacOS === false ? "Ctrl+" : "⌘", KEY = MOD + "P";
// [열쇠, 이름, 설정 화면 설명, 사용법 [[할 일, 방법], …]]
// 사용법에는 누를 것과 끌 것만 적음. 그림이나 이름만 보면 아는 말은 안 적음
const FEATURES = [
  ["paper", "논문", "arXiv 링크로 노트 만들기, 단계 이동 버튼, 표지 그림. 논문 폴더 안 노트의 status 속성을 자동으로 바꿈",
    [["새 노트", `${KEY} → 논문: arXiv로 새 노트 → 링크 붙여넣기`], ["다음 단계", "노트 위의 읽기 시작, 리뷰 완료 버튼"]]],
  ["home", "홈", "프로필, 집중 타이머, 잔디, 쓴 글 그래프",
    [["열기", "파일 목록 맨 위의 홈"], ["시간 재기", "논문을 고르고 시작 누르기"]]],
  ["graph", "칼럼 그래프", "그래프에 칼럼별 영역 표시, 노드 검색",
    [["영역 만들기", "칼럼 폴더의 글에서 논문 노트를 링크"], ["노드 찾기", `${KEY} → 그래프: 노드 찾기`]]],
  ["columns", "나란히 놓는 열", "글과 그림을 2열, 3열로 배치",
    [["열 나누기", "도구 모음의 열 버튼"], ["폭 바꾸기", "열 사이를 끌기"]]],
  ["table", "표 크기", "선을 끌어서 열 너비와 행 높이 조절",
    [["크기 바꾸기", "표의 선을 끌기"], ["원래대로", "선을 두 번 클릭"]]],
  ["caption", "그림 캡션", "그림 아래에 설명 표시",
    [["넣기", "그림 오른쪽 클릭 → 캡션 넣기"], ["지우기", "캡션 바꾸기에서 내용 비우기"]]],
  ["toolbar", "도구 모음", "편집기 위 서식 버튼",
    [["서식 넣기", "글자 선택 → 버튼 클릭"], ["숨기기", `${KEY} → 툴바 보이기/숨기기`]]],
  ["explorer", "파일 순서", "파일 목록을 끌어서 정렬",
    [["순서 바꾸기", "파일 목록에서 끌기"], ["원래대로", `${KEY} → 파일 목록 순서 초기화`]]],
];

// 켜면 원래 세팅과 같아지는 옵시디언 설정: [열쇠, 값, 설명]
const CONFIG = [
  ["attachmentFolderPath", "Attachments", "붙여넣은 그림은 Attachments 폴더에 모으기"],
  ["showRibbon", false, "왼쪽 리본 숨기기"],
  ["spellcheck", false, "맞춤법 빨간 줄 끄기"],
];
const HOTKEYS = [
  ["workspace:split-vertical", { modifiers: ["Mod"], key: "\\" }, "화면 나누기"],
  ["editor:toggle-fold", { modifiers: ["Mod"], key: "." }, "제목 접기"],
];
const FOLDERS = ["논문", "논문/A. 예정", "논문/B. 읽는 중", "논문/C. 리뷰", "칼럼", "Attachments", "Attachments/표지"];

/* ---------- 업데이트용 순수 함수 (tools/plugin.test.js) ---------- */
const core = {
  FILES: ["main.js", "manifest.json", "styles.css"],
  // release.json 검사: 이 플러그인의 파일 3개와 sha256 만 허락
  checkRelease(r) {
    if (!r || !r.files || typeof r.files !== "object") throw new Error("release.json 모양이 이상해요");
    if (Object.keys(r.files).sort().join() !== core.FILES.join()) throw new Error("허락되지 않은 파일이 있어요");
    for (const [f, h] of Object.entries(r.files)) if (!/^[0-9a-f]{64}$/.test(h)) throw new Error("해시가 이상해요: " + f);
    return r;
  },
  // 옛 플러그인을 이름 대신 숫자로 알아봄 (MODULES 의 from)
  hash(s) { return [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261); },
  // 1.10.0 > 1.9.0 처럼 숫자로 비교
  isNewer(a, b) {
    const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  },
  // "추가: 내용" → ["추가", "내용"]. 종류가 없으면 앞이 빈칸
  note(s) { const m = /^(추가|변경|수정):\s*(.+)$/s.exec(String(s)); return m ? [m[1], m[2]] : ["", String(s)]; },
  notesSince(log, version) { return (Array.isArray(log) ? log : []).filter((e) => e && Array.isArray(e.notes) && core.isNewer(e.version, version)); },
  async sha256(buf) {
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  },
};

/* ---------- 창 ---------- */
/*@GUIDE*/

class UpdateModal extends Modal {
  constructor(plugin, found) { super(plugin.app); this.plugin = plugin; this.found = found; }
  onOpen() {
    const { contentEl: c, plugin: p, found: f } = this;
    this.modalEl.classList.add("ra-modal-notes");
    this.titleEl.setText("Review Anything 업데이트");
    const log = core.notesSince(f.release.changelog, p.manifest.version);
    // 업데이트하기 전엔 맨눈, 누르면 선글라스가 올라옴
    const cast = drawCast();
    cast.classList.add("ra-bare");
    c.append(cast);
    drawNotes(c, log.length ? log : [{ version: f.release.version, notes: ["파일 다시 받기"] }]);
    const later = h("button.later", "나중에"), go = h("button.go", "업데이트");
    later.addEventListener("click", () => this.close());
    go.addEventListener("click", async () => {
      go.disabled = later.disabled = true;
      go.textContent = "받는 중";
      cast.classList.remove("ra-bare");
      try { await p.install(f); }
      catch (e) { console.error("[review-anything]", e); new Notice("업데이트하지 못했어요: " + e.message); }
      this.close();
    });
    c.append(h(".foot", later, go));
  }
  onClose() { this.contentEl.empty(); }
}

// 화면 오른쪽 아래 카드. 업데이트를 누르면 창을 거치지 않고 바로 받음
function drawNews(p, news) {
  const cast = drawCast(), go = h("button.go", "업데이트"), close = h("button.news-close");
  cast.classList.add("ra-bare");
  close.type = go.type = "button";
  close.ariaLabel = "닫기";
  setIcon(close, "x");
  const log = core.notesSince(news.found.release.changelog, p.manifest.version);
  const names = log.flatMap((e) => e.notes.map((n) => core.note(n)[1]));
  const card = h(".news", cast, h(".news-text", h(".news-title", "Review Anything " + news.version), h(".news-list", names.join(", "))), go, close);
  card.role = "status";
  close.addEventListener("click", () => { card.remove(); p.tuck(news); p.data.closed = news.version; return p.save(); });
  go.addEventListener("click", async () => {
    go.disabled = close.disabled = true;
    go.textContent = "받는 중";
    cast.classList.remove("ra-bare");
    try { await p.install(news.found); }
    catch (e) {
      console.error("[review-anything]", e);
      new Notice("업데이트하지 못했어요: " + e.message);
      go.disabled = close.disabled = false;
      go.textContent = "다시 시도";
      cast.classList.add("ra-bare");
    }
  });
  return card;
}

class Settings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl: c, plugin: p } = this;
    c.empty();
    new Setting(c).setName("업데이트").setDesc("지금 버전 " + p.manifest.version)
      .addButton((b) => b.setButtonText("업데이트 확인").setCta().onClick(() => p.check(true)));
    new Setting(c).setName("새 버전 알림").setDesc("옵시디언을 켤 때와 3시간마다 깃헙에서 확인. 자동으로 설치하지는 않음")
      .addToggle((t) => t.setValue(p.data.autoCheck).onChange((v) => { p.data.autoCheck = v; if (v) p.auto(); else p.hush(); return p.save(); }));
    new Setting(c).setName("도움말")
      .addButton((b) => b.setButtonText("사용법").onClick(() => new GuideModal(p, []).open()))
      .addButton((b) => b.setButtonText("패치노트").onClick(() => new NotesModal(this.app, CHANGELOG).open()));
    new Setting(c).setName("시작 설정").setDesc("논문 폴더와 템플릿, 그림 폴더, 단축키")
      .addButton((b) => b.setButtonText("세팅 적용").onClick(() => p.setup()));

    new Setting(c).setName("기능").setHeading();
    for (const [id, name, desc] of FEATURES) {
      const dup = p.standalone(id);
      new Setting(c).setName(name).setDesc(dup ? `꺼짐: 같은 기능인 ${dup} 플러그인이 켜져 있음` : desc)
        .addToggle((t) => t.setValue(p.isOn(id)).setDisabled(!!dup).onChange((v) => p.toggle(id, v)));
    }
    new Setting(c).setName("디자인").setHeading();
    for (const d of DESIGN) {
      new Setting(c).setName(d.name).setDesc(d.desc)
        .addToggle((t) => t.setValue(p.designOn(d)).onChange((v) => { p.data.design[d.id] = v; p.paint(); return p.save(); }));
    }
  }
}

/* ---------- 플러그인 ---------- */
class ReviewAnything extends Plugin {
  async onload() {
    const saved = await this.loadData();
    this.data = Object.assign({ features: {}, design: {}, store: {}, autoCheck: true, greeted: false }, saved);
    this.running = {};
    this.paint();
    this.register(() => this.styleEl?.remove());
    for (const [id] of FEATURES) if (this.isOn(id)) this.start(id);

    this.addSettingTab(new Settings(this.app, this));
    this.addCommand({ id: "update", name: "업데이트 확인", callback: () => this.check(true) });
    this.addCommand({ id: "guide", name: "사용법 보기", callback: () => new GuideModal(this, []).open() });
    this.addCommand({ id: "notes", name: "패치노트 보기", callback: () => new NotesModal(this.app, CHANGELOG).open() });
    this.addCommand({ id: "setup", name: "세팅 적용", callback: () => this.setup() });
    this.app.workspace.onLayoutReady(() => {
      this.greet();
      const t = window.setTimeout(() => this.auto(), 5000);
      this.register(() => window.clearTimeout(t));
      this.registerInterval(window.setInterval(() => this.auto(), EVERY));
    });
    this.register(() => { this.off = true; this.hush(); });
  }

  save() { return this.saveData(this.data); }
  // 다른 기기에서 바뀐 기록이 넘어오면 다시 읽음. 안 읽으면 이 기기의 옛 기록으로 덮어씀
  async onExternalSettingsChange() {
    Object.assign(this.data, await this.loadData());
    for (const f of Object.values(this.running)) await f.onExternalSettingsChange?.();
  }

  /* --- 기능 --- */
  // 같은 기능의 옛 플러그인이 켜져 있으면 두 번 돌지 않게 쉼
  standalone(id) { return [...this.app.plugins.enabledPlugins].find((x) => core.hash(x) === MODULES[id].from) ?? null; }
  isOn(id) { return this.data.features[id] !== false && !this.standalone(id); }

  start(id) {
    if (this.running[id]) return;
    try {
      const mod = { exports: {} };
      MODULES[id].code(mod, mod.exports, require);
      const f = new mod.exports(this.app, { ...this.manifest, id: "review-anything-" + id });
      // 기능마다 저장 칸을 따로 둠
      f.loadData = async () => this.data.store[id] ?? null;
      f.saveData = (d) => { this.data.store[id] = d; return this.save(); };
      const onload = f.onload.bind(f);
      f.onload = async () => { try { await onload(); } catch (e) { this.broken(id, e); } };
      this.running[id] = f;
      this.addChild(f);
    } catch (e) { this.broken(id, e); }
  }

  stop(id) {
    const f = this.running[id];
    if (!f) return;
    delete this.running[id];
    this.removeChild(f);
  }

  // 기능 하나가 고장 나도 나머지는 계속 돌게
  broken(id, e) {
    console.error("[review-anything]", id, e);
    new Notice(`Review Anything: ${FEATURES.find((f) => f[0] === id)[1]} 기능을 켜지 못했어요`);
  }

  toggle(id, on) {
    this.data.features[id] = on;
    if (on) this.start(id); else this.stop(id);
    this.paint();
    return this.save();
  }

  /* --- 디자인 --- */
  designOn(d) { return this.data.design[d.id] ?? d.on; }
  paint() {
    if (!this.styleEl) {
      this.styleEl = document.createElement("style");
      // 테마 다음, 사용자 스니펫 앞 → 사용자가 만든 스니펫이 이김
      const theme = this.app.customCss?.styleEl;
      if (theme?.parentNode) theme.after(this.styleEl); else document.head.append(this.styleEl);
    }
    this.styleEl.textContent = [
      ...FEATURES.filter(([id]) => this.isOn(id)).map(([id]) => MODULES[id].css || ""),
      ...DESIGN.filter((d) => this.designOn(d)).map((d) => d.css),
    ].join("\n");
    this.app.workspace.trigger("css-change");
  }

  /* --- 시작 설정 --- */
  todo() {
    const { vault, hotkeyManager: hk } = this.app, out = [];
    const has = (p) => !!vault.getAbstractFileByPath(p);
    if (FOLDERS.some((f) => !has(f)) || Object.keys(STARTER).some((f) => !has(f))) out.push({ label: "논문 폴더와 템플릿 만들기", run: async () => {
      for (const f of FOLDERS) if (!(await vault.adapter.exists(f))) await vault.createFolder(f);
      for (const [f, text] of Object.entries(STARTER)) if (!(await vault.adapter.exists(f))) await vault.create(f, text);
    } });
    if (vault.getConfig && vault.setConfig) for (const [k, v, label] of CONFIG) {
      if (vault.getConfig(k) !== v) out.push({ label, run: () => vault.setConfig(k, v) });
    }
    // 단축키는 사용자가 정해 둔 게 없을 때만
    if (hk?.getHotkeys && hk.setHotkeys && hk.save) for (const [cmd, key, label] of HOTKEYS) {
      if (!hk.getHotkeys(cmd)) out.push({ label: "단축키로 " + label, key: MOD + key.key, run: () => { hk.setHotkeys(cmd, [key]); return hk.save(); } });
    }
    return out;
  }

  setup() {
    const todo = this.todo();
    if (todo.length) new GuideModal(this, todo, "setup").open();
    else new Notice("이미 다 맞춰져 있어요");
  }

  async apply(todo) {
    const bad = [];
    for (const t of todo) { try { await t.run(); } catch (e) { console.error("[review-anything]", t.label, e); bad.push(t.label); } }
    new Notice(bad.length ? "못 한 것: " + bad.join(", ") : "세팅 적용 완료");
  }

  // 처음이면 기능 설명, 버전이 올라갔으면 그 사이 패치노트. 한 번씩만
  greet() {
    const now = this.manifest.version, first = !this.data.greeted, seen = this.data.seen || "1.0.0";
    if (!first && this.data.seen === now) return;
    this.data.greeted = true;
    this.data.seen = now;
    this.save();
    if (first) { new GuideModal(this, this.todo(), "cover").open(); return; }
    const log = core.notesSince(CHANGELOG, seen);
    if (log.length) new NotesModal(this.app, log).open();
  }

  /* --- 업데이트 --- */
  auto() { if (this.data.autoCheck) return this.check(false); }
  path(f) { return `${this.app.vault.configDir}/${DIR}/${f}`; }

  async get(url) {
    const r = await requestUrl({ url, throw: false });
    if (r.status !== 200) throw new Error(r.status === 404 ? "저장소를 찾을 수 없어요" : "깃헙 응답 " + r.status);
    return r;
  }

  // 커밋 하나를 콕 집어서 받음 → 올리는 도중이어도 파일끼리 안 섞임
  async find() {
    const sha = (await this.get(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`)).json.sha;
    if (!/^[0-9a-f]{40}$/.test(sha || "")) throw new Error("커밋을 읽지 못했어요");
    const base = `https://raw.githubusercontent.com/${REPO}/${sha}/`;
    const release = core.checkRelease((await this.get(base + "release.json")).json);
    const ad = this.app.vault.adapter, files = [];
    for (const f of core.FILES) {
      const p = this.path(f);
      if (!(await ad.exists(p)) || (await core.sha256(await ad.readBinary(p))) !== release.files[f]) files.push(f);
    }
    return { base, release, files };
  }

  async check(manual) {
    try {
      const found = await this.find();
      if (this.off) return;                      // 확인하는 사이에 플러그인이 꺼짐
      if (!found.files.length) { this.hush(); if (manual) new Notice("이미 최신 버전이에요"); return; }
      if (manual) new UpdateModal(this, found).open();
      // 알림은 버전 번호가 올라갔을 때만
      else if (this.data.autoCheck && core.isNewer(found.release.version, this.manifest.version)) this.announce(found);
    } catch (e) {
      console.error("[review-anything]", e);
      if (manual) new Notice("확인 실패: " + e.message);
    }
  }

  // 새 버전 알림: 카드는 누를 때까지 떠 있고, 닫으면 그 버전은 상태바 버튼으로만 남음
  announce(found) {
    const v = found.release.version;
    if (this.news?.version === v) { this.news.found = found; return; }
    this.hush();
    const news = this.news = { version: v, found };
    if (this.data.closed === v) this.tuck(news);
    else document.body.append(news.card = drawNews(this, news));
  }
  tuck(news) {
    news.bar = this.addStatusBarItem();
    news.bar.classList.add("mod-clickable", "ra-update-bar");
    news.bar.textContent = "Review Anything " + news.version + " 업데이트";
    news.bar.addEventListener("click", () => new UpdateModal(this, news.found).open());
  }
  hush() { this.news?.card?.remove(); this.news?.bar?.remove(); this.news = null; }

  async install({ base, release, files }) {
    const ad = this.app.vault.adapter, pm = this.app.plugins, id = this.manifest.id;
    // 1) 전부 받고 검사. 하나라도 틀리면 아무것도 안 바꿈
    const got = await Promise.all(files.map(async (f) => {
      const buf = (await this.get(`${base}.obsidian/${DIR}/${f}`)).arrayBuffer;
      if ((await core.sha256(buf)) !== release.files[f]) throw new Error("파일이 깨졌어요: " + f);
      return [f, buf];
    }));
    // 2) 쓰기. 중간에 실패하면 원래 파일로 되돌림
    const old = [];
    try {
      for (const [f, buf] of got) {
        const p = this.path(f);
        old.push([p, (await ad.exists(p)) ? await ad.readBinary(p) : null]);
        await ad.writeBinary(p, buf);
      }
    } catch (e) {
      for (const [p, buf] of old) if (buf) await ad.writeBinary(p, buf);
      throw e;
    }
    // 3) 껐다 켜서 바로 적용
    await pm.loadManifests();
    await pm.disablePlugin(id);
    await pm.enablePlugin(id);
    new Notice(pm.plugins?.[id] ? `업데이트 완료: ${release.version}` : "받았어요. 옵시디언을 껐다 켜 주세요");
  }
}

module.exports = ReviewAnything;
Object.assign(module.exports, { core, MODULES, DESIGN, STARTER, FEATURES, CHANGELOG });
