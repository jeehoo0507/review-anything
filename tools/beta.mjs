/* 베타: 내 보관함에서 바로 쓰는 묶음.  node tools/sync.mjs --beta
 *
 *   공개용과 다른 점
 *   - 개인 기능까지 넣음 (tools/local.json 의 beta.own). 공개용 코드에서 빼는 것도 그대로 둠
 *   - 설정과 기록은 옮기지 않음. 기능마다 원래 플러그인 폴더의 data.json 과 그림을 그대로 씀 → 옛 플러그인으로 되돌려도 이어짐
 *   - 디자인은 안 넣음. 보관함의 스니펫이 원본이고 이미 켜져 있음
 *   - 첫 화면은 처음 한 번, 그리고 ⌘P → 첫 화면 보기. 새로 깐 사람과 똑같이 보이고, 시작 설정은 눌러도 아무것도 안 바꿈
 *   - 공개 버전이 올라간 뒤 처음 켜면 공개용과 같은 순서로 보여 줌: 5초 뒤 업데이트 알림 → 누르면 패치노트 (베타 번호가 오를 때는 안 뜸)
 *   - 업데이트 확인이 없음. 공개용을 받아서 베타를 덮어쓰지 않게
 *     알림은 체험만. ⌘P → 업데이트 알림 보기로도 뜸. 업데이트를 눌러도 받는 것 없이 패치노트로 넘어감
 *
 * 보관함의 plugins/review-anything 에만 쓰고 저장소는 안 건드림. src/host.js 도 그대로 두고 여기서 만들 때만 고침
 */
export const VERSION = /^(\d+\.\d+\.\d+)-beta\.(\d+)$/;

// 공개 버전의 다음 번호 + beta.몇 번째. 내용이 같으면 그대로
export function nextVersion(now, published, same) {
  const next = published.replace(/\d+$/, (n) => +n + 1), m = VERSION.exec(now || "");
  if (m && same && m[1] === next) return now;
  return `${next}-beta.${m && m[1] === next ? +m[2] + 1 : 1}`;
}

// src/host.js → 베타용. cut, swap 은 못 찾으면 멈춤
export function host(s, own, { cut, swap }) {
  s = swap(s, "// 켜면 원래 세팅과 같아지는 옵시디언 설정", `const ALL = [...FEATURES, ...${JSON.stringify(own)}];\n\n// 켜면 원래 세팅과 같아지는 옵시디언 설정`);
  // 설정 화면
  s = cut(s, '    new Setting(c).setName("업데이트")', '    new Setting(c).setName("도움말")', '    new Setting(c).setName("버전").setDesc(p.manifest.version);\n');
  s = swap(s, "for (const [id, name, desc] of FEATURES)", "for (const [id, name, desc] of ALL)");
  s = cut(s, '    new Setting(c).setName("디자인").setHeading();', "  }\n}\n\n/* ---------- 플러그인 ---------- */");
  // 켜는 순서는 MODULES 순서. 하나씩 기다려야 화면이 그려지기 전에 홈 화면과 표, 열이 준비됨
  s = swap(s, "for (const [id] of FEATURES) if (this.isOn(id)) this.start(id);", "for (const id in MODULES) if (this.isOn(id)) { this.start(id); await this.running[id]?.ready; }");
  s = swap(s, '    this.addCommand({ id: "update", name: "업데이트 확인", callback: () => this.check(true) });\n', "");
  s = cut(s, "    this.app.workspace.onLayoutReady(() => {\n      this.greet();", "    this.register(() => { this.off = true;",
    // 다른 기기에서 바뀐 기록: 옵시디언은 켜져 있는 플러그인의 폴더만 알려 주므로 직접 넘김
    `    this.registerEvent(this.app.vault.on("raw", (path) => {\n      for (const f of Object.values(this.running)) if (path === f.manifest.dir + "/data.json") f.onConfigFileChange?.();\n    }));
    this.addCommand({ id: "tour", name: "첫 화면 보기", callback: () => this.tour() });
    this.addCommand({ id: "news", name: "업데이트 알림 보기", callback: () => this.fakeNews() });
    this.app.workspace.onLayoutReady(() => {
      const first = !this.data.greeted, now = CHANGELOG[0].version, log = core.notesSince(CHANGELOG, this.data.seen || "1.0.0");
      if (!first && log.length) { const t = window.setTimeout(() => this.fakeNews(), 5000); this.register(() => window.clearTimeout(t)); return; }
      if (!first && this.data.seen === now) return;
      Object.assign(this.data, { greeted: true, seen: now });
      this.save();
      if (first) this.tour();
    });\n`);
  // 새로 깐 사람이 보는 시작 설정 목록 그대로. run 은 비워 둠
  s = swap(s, "  setup() {\n", `  tour() {
    const all = [["논문 폴더와 템플릿 만들기"], ...CONFIG.map((c) => [c[2]]), ...HOTKEYS.map(([, key, label]) => ["단축키로 " + label, MOD + key.key])];
    new GuideModal(this, all.map(([label, key]) => ({ label, key, run() {} })), "cover").open();
  }

  // 바로 앞 버전을 쓰는 사람처럼. 인터넷도 파일도 안 건드림. 누르거나 닫으면 본 것으로 적음
  fakeNews() {
    const [now, before] = CHANGELOG, found = { release: { version: now.version, changelog: CHANGELOG } };
    const me = Object.assign(Object.create(this), { manifest: { ...this.manifest, version: before.version }, data: {}, save: () => { this.data.seen = now.version; return this.save(); }, install: async () => {
      await new Promise((r) => window.setTimeout(r, 900));
      this.hush();
      me.save();
      new Notice("업데이트 완료: " + now.version);
      new NotesModal(this.app, [now]).open();
    } });
    this.hush();
    const news = this.news = { version: now.version, found, me };
    document.body.append(news.card = drawNews(me, news));
  }

  setup() {\n`);
  // 기능: 원래 폴더를 그대로 씀
  s = swap(s, "  start(id) {\n    if (this.running[id]) return;", "  start(id) {\n    if (this.running[id] || (MODULES[id].desktop && !obsidian.Platform.isDesktopApp)) return;");
  s = swap(s, '{ ...this.manifest, id: "review-anything-" + id }', '{ ...this.manifest, id: "review-anything-" + id, version: MODULES[id].version, dir: `${this.app.vault.configDir}/plugins/${MODULES[id].dir}` }');
  s = cut(s, "      // 기능마다 저장 칸을 따로 둠", "      const onload = f.onload.bind(f);",
    "      const addTab = f.addSettingTab.bind(f);\n      f.addSettingTab = (tab) => { tab.name = ALL.find((x) => x[0] === id)[1]; addTab(tab); };\n");
  s = swap(s, "f.onload = async () => { try { await onload(); } catch (e) { this.broken(id, e); } };", "f.onload = () => (f.ready = (async () => { try { await onload(); } catch (e) { this.broken(id, e); } })());");
  s = swap(s, "FEATURES.find((f) => f[0] === id)[1]", "ALL.find((f) => f[0] === id)[1]");
  return s;
}
