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

const MODULES = {

/* ==================== 기능: paper ==================== */
paper: { from: 3904967881, code(module, exports, require) {
/* Paper — 논문 노트 도우미: 단계 이동 버튼, arXiv 로 새 노트. */
"use strict";

/* ---------- 순수 함수 (tests/core.test.js) ---------- */
const core = (() => {
  const ROOT = "논문";
  const TEMPLATE = "논문/Review Temp.md";
  const STAGES = [
    { dir: "A. 예정", status: "To Read", icon: "book-open", label: "읽기 시작" },
    { dir: "B. 읽는 중", status: "Reading", icon: "check-circle", label: "리뷰 완료" },
    { dir: "C. 리뷰", status: "Reviewed", icon: null, label: null },
  ];

  /* --- 1. 단계 --- */
  // 단계 폴더 바로 아래 .md 면 단계 번호(0,1,2), 아니면 -1
  function stageOf(path) {
    const parts = String(path || "").split("/");
    if (parts.length !== 3 || parts[0] !== ROOT || !/\.md$/i.test(parts[2])) return -1;
    return STAGES.findIndex((s) => s.dir === parts[1]);
  }

  // step = +1 (다음) / -1 (이전). 갈 곳이 없으면 null
  function movedPath(path, step) {
    const i = stageOf(path);
    const j = i + step;
    if (i < 0 || j < 0 || j >= STAGES.length) return null;
    return `${ROOT}/${STAGES[j].dir}/${path.split("/")[2]}`;
  }

  // status 값 → 단계 번호 (To Read / Reading / Reviewed, 대소문자·공백 무시, 폴더 이름도 받음). 모르면 -1
  function stageOfStatus(v) {
    const k = String(v ?? "").toLowerCase().replace(/\s+/g, "");
    if (!k) return -1;
    return STAGES.findIndex((s) => s.status.toLowerCase().replace(/\s+/g, "") === k || s.dir.toLowerCase().replace(/\s+/g, "") === k);
  }

  // 단계 폴더 노트를 to 단계로 보낼 경로 (같은 단계·잘못된 단계면 null)
  function stagePath(path, to) {
    const i = stageOf(path);
    if (i < 0 || to < 0 || to >= STAGES.length || to === i) return null;
    return `${ROOT}/${STAGES[to].dir}/${path.split("/")[2]}`;
  }

  // 손으로(파일 탐색기) 다른 폴더에 옮긴 노트의 새 단계. 폴더가 그대로거나 단계 폴더가 아니면 -1
  function stageAfterMove(oldPath, newPath) {
    return folderOf(String(oldPath || "")) === folderOf(newPath) ? -1 : stageOf(newPath);
  }

  // 칸 안 순서: keys 에서 dragged 를 빼고 before 앞에 넣음 (before 가 없거나 못 찾으면 맨 끝)
  function reorder(keys, dragged, before) {
    const out = keys.filter((k) => k !== dragged);
    const i = before == null ? -1 : out.indexOf(before);
    out.splice(i < 0 ? out.length : i, 0, dragged);
    return out;
  }

  // 새 순서대로 rank 1,2,3… — 값이 바뀌는 것만 [key, rank]
  function rankUpdates(keys, ranks) {
    const out = [];
    keys.forEach((k, i) => { if (ranks.get(k) !== i + 1) out.push([k, i + 1]); });
    return out;
  }

  function folderOf(path) { return path.slice(0, path.lastIndexOf("/")); }

  // 내 컴퓨터 시간 기준 YYYY-MM-DD
  function today(d = new Date()) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // A 에서 B·C 로 나갈 때만, read 가 비어 있으면 채움
  function shouldSetRead(fromStage, toStage, read) {
    if (!(fromStage === 0 && toStage >= 1)) return false;
    return read == null || String(read).trim() === "";
  }

  /* --- 2. arXiv --- */
  // 주소·번호 → 버전 뺀 번호 | null
  function arxivId(input) {
    const s = String(input || "").trim();
    let m = /(\d{4}\.\d{4,5})(v\d+)?/.exec(s);
    if (m) return m[1];
    m = /([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/.exec(s);
    return m ? m[1] : null;
  }

  const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
  const squash = (s) => s.replace(/\s+/g, " ").trim();

  // arXiv API(Atom) 응답 → {title, year, journal, comment} | null (항목이 없거나 오류 항목이면 null)
  function parseArxivAtom(xml) {
    const entry = /<entry>([\s\S]*?)<\/entry>/.exec(String(xml || ""));
    if (!entry) return null;
    const get = (tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(entry[1]); return m ? squash(unescapeXml(m[1])) : ""; };
    const title = get("title");
    const published = get("published");
    if (!title || title === "Error" || !/^\d{4}/.test(published)) return null;
    return { title, year: +published.slice(0, 4), journal: get("arxiv:journal_ref"), comment: get("arxiv:comment") };
  }

  // [이름, 찾을 글자]. 뒤에 바로 숫자가 붙어도 됨 (ICLR2019)
  const VENUES = [
    ["NeurIPS", "NeurIPS|NIPS"], ["ICLR", "ICLR"], ["ICML", "ICML"], ["CVPR", "CVPR"], ["ICCV", "ICCV"], ["ECCV", "ECCV"],
    ["WACV", "WACV"], ["BMVC", "BMVC"], ["AAAI", "AAAI"], ["IJCAI", "IJCAI"], ["ACL", "ACL"], ["EMNLP", "EMNLP"], ["NAACL", "NAACL"],
    ["COLING", "COLING"], ["COLM", "COLM"], ["KDD", "KDD"], ["ICASSP", "ICASSP"], ["Interspeech", "Interspeech"], ["ICRA", "ICRA"],
    ["IROS", "IROS"], ["CoRL", "CoRL"], ["MICCAI", "MICCAI"], ["SIGGRAPH", "SIGGRAPH"],
    ["TPAMI", "TPAMI|Pattern Analysis and Machine Intelligence"], ["TMLR", "TMLR|Transactions on Machine Learning Research"],
    ["JMLR", "JMLR|Journal of Machine Learning Research"], ["IEEE Access", "IEEE Access"], ["Nature", "Nature"],
  ].map(([name, alt]) => [name, new RegExp(`(?<![A-Za-z])(?:${alt})(?![A-Za-z])`)]);

  // journal_ref·comment 에서 학회+연도. 못 찾으면 "arXiv preprint"
  function guessVenue(journal, comment) {
    for (const text of [journal, comment]) {
      if (!text) continue;
      let best = null;
      for (const [name, re] of VENUES) {
        const m = re.exec(text);
        if (m && (!best || m.index < best.index)) best = { name, index: m.index, end: m.index + m[0].length };
      }
      if (!best) continue;
      const near = text.slice(Math.max(0, best.index - 12), best.end + 12);
      const y = /(?<!\d)((?:19|20)\d{2})(?!\d)/.exec(near), yy = /['’](\d{2})(?!\d)/.exec(near);
      const year = y ? y[1] : yy ? "20" + yy[1] : null;
      return year ? `${best.name} ${year}` : best.name;
    }
    return "arXiv preprint";
  }

  // 제목 → 파일 이름 (옵시디언에서 못 쓰는 글자 빼고 공백 정리)
  function noteName(title) {
    return squash(String(title || "").replace(/[\\/:*?"<>|#^[\]]/g, " ")).slice(0, 180).trim();
  }

  /* --- 4. 표지 --- */
  const COVER_DIR = "Attachments/표지";
  function coverPath(basename) { return `${COVER_DIR}/${basename}.png`; }

  return { ROOT, TEMPLATE, STAGES, COVER_DIR, coverPath, stageOf, stageOfStatus, stagePath, stageAfterMove, reorder, rankUpdates, movedPath, folderOf, today, shouldSetRead,
    arxivId, parseArxivAtom, guessVenue, noteName };
})();

/* ---------- 표지: PDF 첫 페이지 위쪽(제목·저자·초록 시작)을 1200×630 으로 자름 ----------
 *  */
const COVER_W = 1200, COVER_H = 630;
async function renderCover(pdfjs, bytes, doc) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    // 본문 글자 범위 = 가로 글자들의 좌우·맨 위 (옆에 세로로 찍힌 arXiv 표시는 빼고)
    let L = Infinity, R = -Infinity, T = Infinity;
    try {
      for (const it of (await page.getTextContent()).items) {
        const m = it.transform;
        if (!m || !it.str || !it.str.trim() || Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01) continue;
        L = Math.min(L, m[4]); R = Math.max(R, m[4] + it.width); T = Math.min(T, base.height - (m[5] + (it.height || Math.abs(m[3]))));
      }
    } catch (_) {}
    if (!(R - L > base.width * 0.3)) { L = 0; R = base.width; T = 0; }      // 글자를 못 읽은 PDF → 위쪽 전체
    const cw = R - L + 48, x0 = L - 24, y0 = Math.max(0, T - 28), z = COVER_W / cw;
    const vp = page.getViewport({ scale: z });
    const full = doc.createElement("canvas");
    full.width = Math.ceil(vp.width); full.height = Math.ceil(vp.height);
    const fctx = full.getContext("2d");
    fctx.fillStyle = "#fff"; fctx.fillRect(0, 0, full.width, full.height);
    await page.render({ canvasContext: fctx, viewport: vp }).promise;
    const out = doc.createElement("canvas");
    out.width = COVER_W; out.height = COVER_H;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, COVER_W, COVER_H);
    ctx.drawImage(full, Math.round(x0 * z), Math.round(y0 * z), COVER_W, COVER_H, 0, 0, COVER_W, COVER_H);
    return out;
  } finally { pdf.destroy(); }
}
function canvasPng(canvas) {
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? b.arrayBuffer().then(ok, no) : no(new Error("png"))), "image/png"));
}

/* ---------- 플러그인 ---------- */
let obsidian = null;
try { obsidian = require("obsidian"); } catch (_) {}

class ArxivModal extends (obsidian ? obsidian.Modal : class {}) {
  constructor(app, onSubmit) { super(app); this.onSubmit = onSubmit; }
  onOpen() {
    this.titleEl.setText("arXiv로 새 논문 노트");
    const input = this.contentEl.createEl("input", { type: "text", placeholder: "arxiv.org/abs/2205.14756 또는 2205.14756" });
    input.style.width = "100%";
    const go = () => { const v = input.value; this.close(); this.onSubmit(v); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } });
    window.setTimeout(() => input.focus(), 0);
  }
  onClose() { this.contentEl.empty(); }
}

class PaperStage extends (obsidian ? obsidian.Plugin : class {}) {
  async onload() {

    this.addCommand({ id: "next", name: "논문: 다음 단계로", icon: "arrow-right", checkCallback: (check) => this.cmd(check, +1) });
    this.addCommand({ id: "prev", name: "논문: 이전 단계로", icon: "arrow-left", checkCallback: (check) => this.cmd(check, -1) });
    this.addCommand({ id: "arxiv", name: "논문: arXiv로 새 노트", icon: "file-plus", callback: () => new ArxivModal(this.app, (v) => this.fromArxiv(v)).open() });
    this.addCommand({ id: "cover", name: "논문: 표지 다시 만들기", icon: "image", checkCallback: (check) => {
      const f = this.app.workspace.getActiveFile();
      if (!f || core.stageOf(f.path) < 0) return false;
      if (!check) this.makeCover(f, true);
      return true;
    } });

    this.coverFailed = new Set();     // 이번 실행에서 실패한 노트 (다시 안 두드림)
    this.coverBusy = Promise.resolve();
    this.moving = new Set();
    this.ranking = new Set();      // 보드에서 끌어 놓는 중인 노트 (rank 는 끌기 쪽이 정함)
    // 보드 카드 끌기: 옵시디언보다 먼저(capture) 놓은 자리를 읽어 둠
    this.registerDomEvent(window, "drop", (e) => this.onBoardDrop(e), { capture: true });
    this.app.workspace.onLayoutReady(() => {
      this.refresh(); this.scheduleCovers(3000);
      for (const f of this.app.vault.getMarkdownFiles()) this.syncStatus(f);   // status 없는 논문 노트 채움
    });
    this.registerEvent(this.app.vault.on("create", () => this.scheduleCovers()));
    this.registerEvent(this.app.vault.on("rename", (f, old) => { this.followFolder(f, old); this.renameCover(f, old); }));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refresh()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refresh()));
    this.registerEvent(this.app.metadataCache.on("changed", (f) => { this.syncStatus(f); this.refresh(); this.scheduleCovers(); }));   // 별칭·링크를 고치면 다시
  }

  onunload() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      for (const k of ["_mlstageBtn"]) { leaf.view[k]?.remove(); delete leaf.view[k]; }
    }
  }

  cmd(check, step) {
    const f = this.app.workspace.getActiveFile();
    if (!f || !core.movedPath(f.path, step)) return false;
    if (!check) this.move(f, step);
    return true;
  }

  // 노트마다 버튼: 단계 버튼(A·B). 상황이 바뀌면 다시 만듦
  refresh() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof obsidian.MarkdownView)) continue;
      const f = view.file;
      const stage = core.stageOf(f?.path);
      const st = core.STAGES[stage];
      const want = st && st.icon ? st : null;
      if (view._mlstageBtn && view._mlstageBtn._stage !== want) { view._mlstageBtn.remove(); delete view._mlstageBtn; }
      if (want && !view._mlstageBtn) {
        const next = core.STAGES[core.STAGES.indexOf(want) + 1];
        view._mlstageBtn = view.addAction(want.icon, `${want.label} → ${next.dir}`, () => { if (view.file) this.move(view.file, +1); });
        view._mlstageBtn._stage = want;
      }
    }
  }

  /* --- 1. 단계 이동 --- */
  move(file, step) { return this.moveTo(file, core.stageOf(file.path) + step); }

  // 폴더 옮기고 status·read 맞춤. 보드에서 카드를 끌어도(→ status 바뀜) 여기로 옴
  async moveTo(file, toStage) {
    const { Notice, normalizePath } = obsidian;
    const from = core.stageOf(file.path);
    const to = core.stagePath(file.path, toStage);
    if (!to || this.moving.has(file.path)) return;
    const dest = normalizePath(to);
    if (this.app.vault.getAbstractFileByPath(dest)) {
      new Notice(`이미 같은 이름 노트가 있어요: ${dest}`);
      await this.setStatus(file, from);      // 끌어 놓은 status 를 원래대로
      return;
    }
    const old = file.path;                   // renameFile 뒤에는 file.path 가 바뀌므로 따로 적어 둠
    this.moving.add(old).add(dest);
    try {
      const dir = core.folderOf(dest);
      if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
      const setRead = core.shouldSetRead(from, toStage, this.app.metadataCache.getFileCache(file)?.frontmatter?.read);
      const top = this.ranking.has(file.path) ? null : this.topRank(toStage, file);
      await this.app.fileManager.renameFile(file, dest);      // 옮긴 뒤에 속성을 써야 "다른 폴더 status" 로 다시 안 옮김
      await this.app.fileManager.processFrontMatter(file, (m) => {
        m.status = core.STAGES[toStage].status;
        if (setRead) m.read = core.today();
        if (top !== null) m.rank = top;
      });
      new Notice(`→ ${core.STAGES[toStage].dir}`);
    } catch (e) {
      console.error("review-anything-paper", e);
      new Notice("옮기지 못했어요: " + (e?.message || e));
    } finally {
      this.moving.delete(old); this.moving.delete(dest);
    }
    this.refresh();
  }

  async setStatus(file, stage) {
    const want = core.STAGES[stage]?.status;
    if (!want) return;
    try { await this.app.fileManager.processFrontMatter(file, (m) => { if (m.status !== want) m.status = want; }); }
    catch (e) { console.error("review-anything-paper status", e); }
  }

  // 파일 탐색기에서 다른 단계 폴더로 옮기면 폴더가 우선: status 를 새 폴더에 맞춤 (안 그러면 옛 status 때문에 되돌아감)
  async followFolder(file, oldPath) {
    if (!(file instanceof obsidian.TFile) || this.moving.has(oldPath)) return;      // 버튼·보드로 옮기는 중이면 moveTo 가 씀
    const path = file.path, stage = core.stageAfterMove(oldPath, path);
    if (stage < 0) return;
    this.moving.add(path);
    try { await this.setStatus(file, stage); } finally { this.moving.delete(path); }
  }

  // 속성이 바뀌면: status 가 다른 단계면 그 폴더로 옮김, 비었거나 엉뚱하면 지금 폴더 값으로 채움
  syncStatus(file) {
    if (!(file instanceof obsidian.TFile) || this.moving.has(file.path)) return;
    const stage = core.stageOf(file.path);
    if (stage < 0) return;
    const want = core.stageOfStatus(this.app.metadataCache.getFileCache(file)?.frontmatter?.status);
    if (want < 0) { if (core.STAGES[stage].status !== this.app.metadataCache.getFileCache(file)?.frontmatter?.status) this.setStatus(file, stage); return; }
    if (want !== stage) this.moveTo(file, want);
  }

  // 끌어 놓은 자리(칸 안 위아래)대로 그 칸 노트들 rank 를 1,2,3… 으로 다시 씀
  onBoardDrop(e) {
    const d = this.app.dragManager?.draggable;
    if (d?.type !== "kanban-card" || !d.view || !d.entry?.file) return;
    const view = d.view;
    if (!/^(note\.)?status$/.test(view.config?.groupBy?.property ?? "")) return;   // 우리 논문 보드만
    const colEl = e.target?.closest?.(".bases-kanban-column");
    const col = colEl && view.columns?.find((c) => c.containerEl && colEl.contains(c.containerEl));
    if (!col?.group) return;
    const dragged = d.entry.file;
    const entries = col.group.entries.map((x) => x.file);
    // 화면에 그려진 카드(끄는 카드 빼고) 중 놓은 높이보다 아래 있는 첫 카드 앞에 넣음
    const shown = (col.items || [])
      .filter((it) => it.entry?.file && it.entry.file !== dragged && it.el?.isConnected)
      .map((it) => ({ file: it.entry.file, r: it.el.getBoundingClientRect() }))
      .sort((a, b) => a.r.top - b.r.top);
    let before = shown.find((s) => (s.r.top + s.r.bottom) / 2 > e.clientY)?.file ?? null;
    if (!before && shown.length) {                     // 맨 아래 보이는 카드 뒤 = 그다음 노트 앞
      const rest = entries.filter((f) => f !== dragged);
      before = rest[rest.indexOf(shown[shown.length - 1].file) + 1] ?? null;
    }
    const order = core.reorder(entries, dragged, before);
    const ranks = new Map(order.map((f) => [f, this.app.metadataCache.getFileCache(f)?.frontmatter?.rank]));
    const updates = core.rankUpdates(order, ranks);
    if (!updates.length) return;
    const key = dragged.path;                // 끌기로 폴더가 바뀌면 dragged.path 도 바뀜
    this.ranking.add(key);
    (async () => {
      try {
        for (const [f, r] of updates) await this.app.fileManager.processFrontMatter(f, (m) => { m.rank = r; });
      } catch (err) { console.error("review-anything-paper rank", err); }
      finally { setTimeout(() => this.ranking.delete(key), 1500); }
    })();
  }

  // 버튼·명령으로 옮긴 노트는 새 칸 맨 위
  topRank(stage, except) {
    let min = Infinity;
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (f === except || core.stageOf(f.path) !== stage) continue;
      const r = Number(this.app.metadataCache.getFileCache(f)?.frontmatter?.rank);
      if (Number.isFinite(r)) min = Math.min(min, r);
    }
    return Number.isFinite(min) ? min - 1 : null;
  }

  /* --- 2. arXiv 로 새 노트 --- */
  async fromArxiv(input) {
    const { Notice, normalizePath, requestUrl, TFile } = obsidian;
    const id = core.arxivId(input);
    if (!id) { new Notice("arXiv 주소나 번호가 아니에요"); return; }
    const link = `https://arxiv.org/abs/${id}`;
    // 이미 있는 노트 (같은 번호)
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(core.ROOT + "/")) continue;
      const pl = this.app.metadataCache.getFileCache(f)?.frontmatter?.["paper link"];
      if (pl && core.arxivId(String(pl)) === id) { new Notice("이미 있는 논문이에요"); await this.app.workspace.getLeaf(false).openFile(f); return; }
    }
    let info;
    try {
      const res = await requestUrl({ url: `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, throw: false });
      info = res.status === 200 ? core.parseArxivAtom(res.text) : null;
    } catch (e) { console.error("review-anything-paper arxiv", e); }
    if (!info) { new Notice(`arXiv 에서 ${id} 를 못 찾았어요`); return; }
    const name = core.noteName(info.title) || id;
    const path = normalizePath(`${core.ROOT}/${core.STAGES[0].dir}/${name}.md`);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) { new Notice("같은 이름 노트가 있어요"); await this.app.workspace.getLeaf(false).openFile(existing); return; }
    try {
      const dir = core.folderOf(path);
      if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
      const tpl = this.app.vault.getAbstractFileByPath(core.TEMPLATE);
      const body = tpl instanceof TFile ? await this.app.vault.read(tpl) : "";
      const file = await this.app.vault.create(path, body);
      await this.app.fileManager.processFrontMatter(file, (m) => {
        m.year = info.year;
        m.Conference = core.guessVenue(info.journal, info.comment);
        m["paper link"] = link;
        m.status = core.STAGES[0].status;
      });
      await this.app.workspace.getLeaf(false).openFile(file);
      new Notice(`→ ${core.STAGES[0].dir} / ${name}`);
    } catch (e) {
      console.error("review-anything-paper", e);
      new Notice("노트를 만들지 못했어요: " + (e?.message || e));
    }
  }

  /* --- 4. 표지 (베이스 카드 그림) --- */
  scheduleCovers(ms = 2000) {
    window.clearTimeout(this.coverTimer);
    this.coverTimer = window.setTimeout(() => this.ensureCovers(), ms);
  }

  async ensureCovers() {
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (core.stageOf(f.path) < 0 || this.coverFailed.has(f.path)) continue;
      if (this.app.vault.getAbstractFileByPath(core.coverPath(f.basename))) continue;
      await this.makeCover(f, false);
    }
  }

  // arXiv 원문
  async coverSource(file) {
    const id = core.arxivId(String(this.app.metadataCache.getFileCache(file)?.frontmatter?.["paper link"] || ""));
    if (!id) return null;
    const res = await obsidian.requestUrl({ url: `https://arxiv.org/pdf/${id}`, throw: false });
    return res.status === 200 && res.arrayBuffer && res.arrayBuffer.byteLength > 1000 ? res.arrayBuffer : null;
  }

  makeCover(file, force) {
    // 한 번에 하나씩 (PDF 렌더는 무거움)
    this.coverBusy = this.coverBusy.then(async () => {
      const path = core.coverPath(file.basename);
      const ad = this.app.vault.adapter;
      if (!force && (await ad.exists(path))) return;
      try {
        const bytes = await this.coverSource(file);
        if (!bytes) { this.coverFailed.add(file.path); if (force) new obsidian.Notice("표지로 쓸 arXiv 링크가 없어요"); return; }
        const png = await canvasPng(await renderCover(await obsidian.loadPdfJs(), bytes, document));
        if (!(await ad.exists(core.COVER_DIR))) await this.app.vault.createFolder(core.COVER_DIR);
        const old = this.app.vault.getAbstractFileByPath(path);
        if (old instanceof obsidian.TFile) await this.app.vault.modifyBinary(old, png);
        else await this.app.vault.createBinary(path, png);
        if (force) new obsidian.Notice("표지를 만들었어요");
      } catch (e) {
        console.error("review-anything-paper cover", file.path, e);
        this.coverFailed.add(file.path);
        if (force) new obsidian.Notice("표지를 못 만들었어요: " + (e?.message || e));
      }
    });
    return this.coverBusy;
  }

  // 노트 이름이 바뀌면 표지 파일 이름도 같이
  async renameCover(file, oldPath) {
    this.refresh();
    if (!(file instanceof obsidian.TFile) || file.extension !== "md") return;
    const oldBase = oldPath.split("/").pop().replace(/\.md$/i, "");
    if (oldBase === file.basename) return;
    const from = this.app.vault.getAbstractFileByPath(core.coverPath(oldBase));
    if (from instanceof obsidian.TFile && !this.app.vault.getAbstractFileByPath(core.coverPath(file.basename))) {
      try { await this.app.vault.rename(from, core.coverPath(file.basename)); } catch (e) { console.error("review-anything-paper cover rename", e); }
    }
  }

}

module.exports = PaperStage;
module.exports.core = core;
module.exports.renderCover = renderCover;
} },

/* ==================== 기능: graph ==================== */
graph: { from: 1047481162, code(module, exports, require) {
/* Graph Columns — 그래프 보기에서 칼럼마다 영역, 그리고 노드 찾기
 *
 *
 * 구조
 *   1. core     : 순수 함수 (묶음, 색, 배치, 외곽선) → tests/core.test.js
 *   2. GraphHook: 그래프 하나에 붙어서 배치 보정 + 영역 그리기
 *   3. GraphSearch: 그래프 하나에 붙는 찾기 칸 (고르면 그 노드로 날아가며 확대)
 *   4. 플러그인  : 칼럼 링크 모으기, 그래프 창 찾아 붙이기, 켜기/끄기
 *
 * 옵시디언 공개 API 에 그래프가 없어서 view.renderer 내부를 씀.
 * 모양이 달라져 있으면(업데이트) 아무것도 안 하고 원래 그래프를 그대로 둠.
 */
const obsidian = (() => { try { return require("obsidian"); } catch (_) { return { Plugin: class {} }; } })();
const { Plugin, Notice, Scope, SearchComponent } = obsidian;

const COLUMN_DIR = "칼럼/", PAPER_DIR = "논문/";

/* =====================================================================
 * 1. core
 * ===================================================================== */
const core = (() => {
  const PALETTE = [0x2383e2, 0xd9730d, 0x0f9d76, 0x9065b0, 0xd44c8f, 0xcb912f, 0xd44c47, 0x2aa5b8, 0x6b8e23, 0x9f6b53];
  const SPACING = 90, PAD = 50, MARGIN = 95, GAP = 150;   // 논문 사이, 테두리 여백, 남과의 거리, 영역 사이

  const inDir = (path, dir) => path.startsWith(dir) && path.endsWith(".md");
  const nameOf = (path) => path.split("/").pop().replace(/\.md$/, "");

  function arxivIds(text) {
    const out = new Set();
    for (const m of String(text || "").matchAll(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/gi)) out.add(m[1]);
    return [...out];
  }

  // 칼럼 → 그 칼럼이 링크한 논문 노트
  //   links: {칼럼: {링크된 경로: 횟수}}, columnArxiv: {칼럼: [id]}, paperArxiv: {논문 노트: [id]}
  function buildGroups(columns, links, columnArxiv = {}, paperArxiv = {}) {
    const byId = new Map();
    for (const [p, ids] of Object.entries(paperArxiv)) for (const id of ids) byId.set(id, [...(byId.get(id) || []), p]);
    const groups = [];
    for (const c of columns) {
      const papers = new Set(Object.keys(links[c] || {}).filter((p) => inDir(p, PAPER_DIR)));
      for (const id of columnArxiv[c] || []) for (const p of byId.get(id) || []) papers.add(p);
      if (papers.size) groups.push({ id: c, name: nameOf(c), papers: [...papers].sort() });
    }
    return groups;
  }

  // 색 번호: 이미 받은 칼럼은 그대로, 새 칼럼은 안 쓰는 가장 작은 번호
  function assignColors(prev, columns) {
    const out = {}, used = new Set();
    for (const c of columns) if (Number.isInteger(prev?.[c]) && prev[c] >= 0 && !used.has(prev[c])) { out[c] = prev[c]; used.add(prev[c]); }
    for (const c of columns) if (!(c in out)) { let i = 0; while (used.has(i)) i++; out[c] = i; used.add(i); }
    return out;
  }
  function colorOf(i) {
    if (i < PALETTE.length) return PALETTE[i];
    const h = (i * 137.508) % 360, f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.5 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return (f(0) << 16) | (f(8) << 8) | f(4);
  }

  // 지금 그래프에 보이는 것만: 칼럼 노드가 있고 논문이 하나 이상
  function visibleGroups(groups, has) {
    return groups.map((g) => ({ ...g, members: has(g.id) ? [g.id, ...g.papers.filter(has)] : [] })).filter((g) => g.members.length > 1);
  }

  const radius = (n) => SPACING * Math.sqrt(n) + 30;

  // 배치 보정 한 번: 멤버는 원 안으로, 남은 원 밖으로, 영역끼리는 떨어지게
  //   pos: Map(id → [x, y]) 를 고침. 움직인 id 를 돌려줌. fixed = 지금 끌고 있는 노드
  function constrain(pos, groups, fixed, k = 0.35) {
    const moved = new Set();
    const shift = (id, dx, dy) => {
      if (id === fixed || (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01)) return;
      const p = pos.get(id); p[0] += dx; p[1] += dy; moved.add(id);
    };
    const gs = groups.map((g) => ({ ids: g.members, set: new Set(g.members), r: radius(g.members.length) }));
    const center = (g) => { let x = 0, y = 0; for (const id of g.ids) { const p = pos.get(id); x += p[0]; y += p[1]; } g.x = x / g.ids.length; g.y = y / g.ids.length; };
    const away = (dx, dy, i) => { const d = Math.hypot(dx, dy); return d > 1e-6 ? [dx / d, dy / d, d] : [Math.cos(i * 2.4), Math.sin(i * 2.4), 0]; };

    gs.forEach(center);
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i], b = gs[j];
      const [ux, uy, d] = away(b.x - a.x, b.y - a.y, i + j);
      const both = (id) => a.set.has(id) && b.set.has(id), share = a.ids.some(both);
      const need = (share ? a.r + b.r - 60 : a.r + b.r + GAP) - d;   // 같은 논문을 나눠 가진 칼럼은 그 논문 쪽만 겹침
      if (need <= 0) continue;
      const s = need * k / 2;
      for (const id of a.ids) if (!both(id)) shift(id, -ux * s, -uy * s);
      for (const id of b.ids) if (!both(id)) shift(id, ux * s, uy * s);
      center(a); center(b);
    }
    for (const g of gs) {
      let i = 0;
      for (const [id, p] of pos) {
        const [ux, uy, d] = away(p[0] - g.x, p[1] - g.y, i++);
        if (g.set.has(id)) { if (d > g.r) shift(id, -ux * (d - g.r) * k, -uy * (d - g.r) * k); }
        else if (d < g.r + MARGIN) { const s = (g.r + MARGIN - d) * k; shift(id, ux * s, uy * s); }
      }
    }
    return moved;
  }

  // 말랑한 외곽선: 점들을 감싼 둥근 조약돌 모양. 변 가운데는 살짝 들어가고, 부딪히면 눌림.
  //   points: 이 영역의 점 [[x, y]…] (첫 점 = 칼럼)
  //   rivals: 다른 영역들의 점 목록 [points…] → 맞닿으면 서로 눌려 가운데서 나뉨
  //   strangers: 영역 밖 점들 → 가까이 오면 그만큼 움푹 들어감
  // 거리 함수(안쪽이 음수)를 격자에서 재고, 0 인 곳을 이어서 선을 만듦.
  const SAG = 16, DENT = 34, SEAM = 14, SPINE = 12;   // 변이 들어가는 최대 깊이, 남의 점 둘레, 영역 사이 틈, 절대 안 끊기는 심(칼럼-논문 선)
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
  const smax = (a, b, k) => -smin(-a, -b, k);

  function hull(points) {
    const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => {
      const h = [];
      for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
      h.pop();
      return h;
    };
    return half(pts).concat(half(pts.reverse()));
  }
  // 점 p 에서 선분 a-b 까지 [거리, 선분 위 위치 0~1]
  function toSegment(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
    const u = len2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
    return [Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy), u];
  }
  function pebble(points, pad) {
    const h = hull(points), edges = h.map((a, i) => { const b = h[(i + 1) % h.length]; return { a, b, sag: Math.min(SAG, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.07) }; });
    if (!edges.length) edges.push({ a: points[0], b: points[0], sag: 0 });
    return (x, y) => {
      let best = Infinity, sag = 0, within = h.length > 2;
      for (const { a, b, sag: s } of edges) {
        const [e, u] = toSegment(x, y, a, b);
        if (e < best) { best = e; sag = s * (4 * u * (1 - u)) ** 2; }   // 제곱: 점 둘레는 둥글게 두고 가운데만
        if (within && (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) within = false;
      }
      return (within ? -best : best) - pad + sag;
    };
  }

  function outline(points, { rivals = [], strangers = [], pad = PAD } = {}) {
    const box = boxOf(points), m = pad + 12, x0 = box.l - m, y0 = box.t - m, w = box.r - box.l + 2 * m, h = box.b - box.t + 2 * m;
    const step = Math.max(7, Math.max(w, h) / 60), nx = Math.ceil(w / step) + 1, ny = Math.ceil(h / step) + 1;
    const same = (a, b) => a[0] === b[0] && a[1] === b[1];
    const mine = pebble(points, pad);
    // 같이 가진 논문은 양쪽 다 덮어야 하므로, 상대 쪽에서는 그 논문을 빼고 겨룸
    const foes = rivals.map((r) => r.filter((p) => !points.some((q) => same(p, q)))).filter((r) => r.length).map((r) => pebble(r, pad));
    const near = strangers.filter(([x, y]) => x > x0 - DENT && x < x0 + w + DENT && y > y0 - DENT && y < y0 + h + DENT);
    const field = (x, y) => {
      const own = mine(x, y);
      let d = own, bone = Infinity;
      if (own > 30) return own;                         // 바깥이 확실하면 나머지는 안 봐도 됨
      for (const f of foes) d = smax(d, (own - f(x, y) + SEAM) / 2, 16);
      for (const [sx, sy] of near) d = smax(d, DENT - Math.hypot(x - sx, y - sy), 24);
      for (let i = 1; i < points.length; i++) bone = Math.min(bone, toSegment(x, y, points[0], points[i])[0]);
      return smin(d, bone - SPINE, 10);
    };
    const v = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = field(x0 + i * step, y0 + j * step);
    // 격자 칸마다 경계가 지나는 두 변을 잇고(안쪽이 왼쪽), 끝과 끝을 따라가며 고리로 만듦
    const at = new Map(), next = new Map();
    const cut = (i, j, down) => {                       // 점 (i, j) 에서 오른쪽 또는 아래 변의 경계 위치
      const key = (j * nx + i) * 2 + (down ? 1 : 0);
      if (!at.has(key)) { const a = v[j * nx + i], b = down ? v[(j + 1) * nx + i] : v[j * nx + i + 1], f = a / (a - b); at.set(key, [x0 + (i + (down ? 0 : f)) * step, y0 + (j + (down ? f : 0)) * step]); }
      return key;
    };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const tl = v[j * nx + i] < 0, tr = v[j * nx + i + 1] < 0, br = v[(j + 1) * nx + i + 1] < 0, bl = v[(j + 1) * nx + i] < 0;
      const sides = [[tl, tr, i, j, false], [tr, br, i + 1, j, true], [br, bl, i, j + 1, false], [bl, tl, i, j, true]];   // 시계 방향
      const go = [];
      sides.forEach(([a, b, ci, cj, down], k) => { if (a !== b) go.push({ out: a, key: cut(ci, cj, down), k }); });
      for (const s of go) if (s.out) { let e = null; for (let k = 1; k < 4 && !e; k++) e = go.find((g) => !g.out && g.k === (s.k + k) % 4); next.set(s.key, e.key); }
    }
    let best = [], most = 0;
    while (next.size) {
      const line = [], first = next.keys().next().value;
      for (let k = first; next.has(k);) { line.push(at.get(k)); const n = next.get(k); next.delete(k); k = n; }
      const area = Math.abs(line.reduce((s, [x, y], i) => { const [x2, y2] = line[(i + 1) % line.length]; return s + x * y2 - x2 * y; }, 0));
      if (area > most) { most = area; best = line; }     // 심 덕분에 영역은 한 덩어리 → 가장 큰 고리
    }
    return best.flatMap((p, i) => { const q = best[(i + 1) % best.length]; return [[0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]], [0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]]; });   // 모서리 한 번 깎기
  }

  // 이름 자리: 보통 영역 위 가운데. 겹치는 영역이 있으면 그 반대쪽으로 비키고, 위에 겹쳐 있으면 영역 아래로
  //   box = {l, r, t, b}
  function boxOf(line) {
    const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
    return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
  }
  function labelSpot(box, boxes) {
    const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
    let dx = 0, dy = 0;
    for (const o of boxes) if (o !== box && o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t) { dx += (o.l + o.r) / 2 - cx; dy += (o.t + o.b) / 2 - cy; }
    const below = dy < 0 && -dy > Math.abs(dx);
    const side = Math.abs(dx) > 1 && !below ? -Math.sign(dx) * 0.25 * (box.r - box.l) : 0;
    return { x: cx + side, y: below ? box.b : box.t, below };
  }

  /* 찾기 */
  const plain = (s) => String(s || "").normalize("NFC").toLowerCase();
  // 노트 속성 → 찾을 수 있는 [{key, value}]. 주소, 날짜, 별칭(따로 다룸)은 뺌. [[링크]] 는 이름만
  function propsOf(frontmatter, bodyTags = []) {
    const out = [], seen = new Set();
    const add = (key, v) => {
      if (typeof v !== "string" && typeof v !== "number") return;
      const value = String(v).replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/^#/, "").trim();
      if (!value || /^https?:\/\//i.test(value) || /^\d{4}-\d{2}-\d{2}/.test(value) || seen.has(key + "\n" + value)) return;
      seen.add(key + "\n" + value);
      out.push({ key, value });
    };
    for (const [k, v] of Object.entries(frontmatter || {})) {
      if (/^(alias|aliases|cssclass|cssclasses|position)$/i.test(k)) continue;
      const tag = /^tags?$/i.test(k), list = Array.isArray(v) ? v : tag && typeof v === "string" ? v.split(/[,\s]+/) : [v];
      for (const x of list) add(tag ? "태그" : k, x);
    }
    for (const t of bodyTags) add("태그", t);
    return out;
  }
  // items: [{id, name, aliases, props, weight}] → 잘 맞는 순서
  //   이름이나 별칭 하나에 낱말이 모두 있으면 먼저: 똑같음 > 앞부분 > 낱말 앞부분 > 중간
  //   그다음 속성: 낱말마다 이름, 별칭, 속성 중 어디든 있으면 됨. 값이 똑같은 것 > 일부만 같은 것
  //   같으면 연결이 많은 것, 짧은 이름. why = 맞은 속성들
  function searchNodes(items, query, max = 50) {
    const q = plain(query).replace(/(^|\s)#/g, "$1").trim().replace(/\s+/g, " "), words = q.split(" ");
    if (!q) return [];
    const rank = (text) => {
      const t = plain(text);
      if (!words.every((w) => t.includes(w))) return 9;
      if (t === q) return 0;
      if (t.startsWith(q)) return 1;
      return words.every((w) => t.startsWith(w) || /[^\p{L}\p{N}]/u.test(t[t.indexOf(w) - 1] || "a")) ? 2 : 3;
    };
    const hits = [];
    for (const it of items) {
      const own = rank(it.name);
      let best = own, alias = "";
      for (const a of it.aliases || []) { const r = rank(a); if (r < best) { best = r; alias = a; } }
      let why = [];
      if (best === 9 && it.props?.length) {
        const props = it.props.map((p) => ({ ...p, t: plain(p.value) })), names = [it.name, ...(it.aliases || [])].map(plain);
        const same = props.filter((p) => p.t === q), part = (p) => words.some((w) => p.t.includes(w));
        if (same.length) { best = 4; why = same; }
        else if (words.every((w) => names.some((n) => n.includes(w)) || props.some((p) => p.t.includes(w)))) {
          best = words.every((w) => names.some((n) => n.includes(w)) || props.some((p) => p.t === w)) ? 4 : 5;
          why = props.filter(part);
        }
      }
      if (best < 9) hits.push({ ...it, alias, why: why.map(({ key, value }) => ({ key, value })), rank: best });
    }
    return hits.sort((a, b) => a.rank - b.rank || (b.weight || 0) - (a.weight || 0) || a.name.length - b.name.length).slice(0, max);
  }
  // 가까이 다가간 배율 (화면 px / 그래프 거리). 이어진 노드가 멀면 조금 덜 다가감
  function fitScale(node, around, width, height) {
    const far = Math.max(0, ...around.map((n) => Math.hypot(n.x - node.x, n.y - node.y)));
    return Math.max(1.5, Math.min(3, far ? Math.min(width, height) * 0.6 / far : 2.4));
  }
  // 전체 보기: 모든 노드가 여백을 두고 들어오는 자리 {x, y, scale}
  function fitAll(nodes, width, height) {
    const on = nodes.filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y));
    if (!on.length) return null;
    const xs = on.map((n) => n.x), ys = on.map((n) => n.y);
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    return { x: (l + r) / 2, y: (t + b) / 2, scale: Math.min(1.2, width / (r - l + 200), height / (b - t + 200)) };
  }
  // 날아가는 중의 화면: from = {scale, panX, panY}, p = 0~1. 노드가 화면 가운데로 미끄러지면서 배율이 바뀜
  function flight(from, node, scale, width, height, p) {
    const e = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2, s = from.scale * (scale / from.scale) ** e;
    const ox = node.x * from.scale + from.panX - width / 2, oy = node.y * from.scale + from.panY - height / 2;
    return { scale: s, panX: width / 2 + ox * (1 - e) - node.x * s, panY: height / 2 + oy * (1 - e) - node.y * s };
  }

  // [{key, value}] → "태그 CV, NLP / year 2021"
  function whyText(why) {
    const by = new Map();
    for (const { key, value } of why) by.set(key, [...(by.get(key) || []), value]);
    return [...by].map(([k, v]) => k + " " + v.join(", ")).join(" / ");
  }

  return { propsOf, searchNodes, whyText, fitAll, fitScale, flight, PAD, MARGIN, boxOf, labelSpot, inDir, nameOf, arxivIds, buildGroups, assignColors, colorOf, visibleGroups, radius, constrain, outline };
})();

/* =====================================================================
 * 2. 그래프 하나에 붙는 부분
 * ===================================================================== */
class GraphHook {
  // getGroups() → [{id, name, papers, color}]
  constructor(renderer, getGroups, PIXI) {
    this.r = renderer; this.getGroups = getGroups; this.PIXI = PIXI;
    this.hanger = null; this.layer = null; this.labels = new Map();
    this.worker = renderer.worker;
    this.orig = this.worker.onmessage;
    this.mine = (e) => {
      let out = e;
      try { out = this.adjust(e) || e; } catch (err) { this.fail(err); }
      return this.orig.call(this.worker, out);
    };
    this.worker.onmessage = this.mine;
    this.attach();
  }

  static fits(r) { return !!(r && r.worker && typeof r.worker.onmessage === "function" && r.nodeLookup && Array.isArray(r.nodes) && typeof r.changed === "function"); }

  groups() { const n = this.r.nodeLookup; return core.visibleGroups(this.getGroups(), (id) => Object.hasOwn(n, id)); }

  // 배치 계산 결과를 받아 보정하고, 보정한 자리를 계산기에도 돌려줌
  adjust(e) {
    const { id: ids, buffer } = e.data || {};
    if (!ids || !buffer) return null;
    const groups = this.groups();
    if (!groups.length) return null;
    const f = new Float32Array(buffer, 0, ids.length * 2).slice();        // 공유 메모리면 계산기가 덮어쓰므로 복사
    const pos = new Map(ids.map((id, i) => [id, [f[i * 2], f[i * 2 + 1]]]));
    const ready = groups.filter((g) => g.members.every((m) => pos.has(m)));
    const moved = core.constrain(pos, ready, this.r.dragNode?.id);
    if (!moved.size) return null;
    const nodes = {};
    // 노드 목록은 지금 화면 기준으로 전부 보내야 함 (빠진 노드는 계산기가 지움). false = 자리 그대로
    for (const n of this.r.nodes) nodes[n.id] = moved.has(n.id) ? pos.get(n.id).slice() : false;
    this.worker.postMessage({ nodes });
    ids.forEach((id, i) => { const p = pos.get(id); f[i * 2] = p[0]; f[i * 2 + 1] = p[1]; });
    return { data: { id: ids, buffer: f.buffer } };
  }

  // 그래프가 화면을 다시 만들면(창 이동 등) hanger 가 바뀌므로 그때마다 다시 붙임
  attach() {
    const h = this.r.hanger;
    if (!h || h === this.hanger) return;
    this.hanger = h;
    this.labels.clear();
    this.layer = new this.PIXI.Graphics();
    this.layer.eventMode = "none";
    this.layer.zIndex = -10;                                  // 선과 노드 뒤
    h.addChild(this.layer);
    const sort = h.sortChildren;
    h.sortChildren = (...a) => {                              // 매 프레임, 노드 자리가 정해진 뒤 그리기 직전에 불림
      try { this.draw(); } catch (err) { this.fail(err); }
      return sort.apply(h, a);
    };
    this.r.changed();
  }

  // 영역마다 외곽선. 점이 안 움직였으면 지난번 것을 그대로 씀
  areas() {
    const ok = (n) => n && Number.isFinite(n.x) && Number.isFinite(n.y), spot = (n) => [Math.round(n.x * 2) / 2, Math.round(n.y * 2) / 2];
    const groups = this.groups().filter((grp) => grp.members.every((id) => ok(this.r.nodeLookup[id])));
    if (!groups.length) return [];
    const taken = new Set(groups.flatMap((grp) => grp.members));
    const pts = groups.map((grp) => grp.members.map((id) => spot(this.r.nodeLookup[id])));
    const free = this.r.nodes.filter((n) => !taken.has(n.id) && ok(n)).map(spot);
    const key = JSON.stringify([groups.map((grp) => [grp.id, grp.name, grp.color]), pts, free]);
    if (key !== this.key) {
      this.key = key;
      this.cache = groups.map((grp, i) => {
        const line = core.outline(pts[i], { rivals: pts.filter((_, j) => j !== i), strangers: free });
        return { grp, line, box: core.boxOf(line) };
      });
    }
    return this.cache;
  }

  draw() {
    const g = this.layer, r = this.r;
    if (!g || g.destroyed) return;
    g.clear();
    const dpr = window.devicePixelRatio || 1, px = dpr / r.scale, seen = new Set();
    const dark = document.body.classList.contains("theme-dark");
    const areas = this.areas();
    const boxes = areas.map((a) => a.box);
    for (const { grp, line, box } of areas) {
      g.lineStyle(1.5 * px, grp.color, dark ? 0.7 : 0.5);
      g.beginFill(grp.color, dark ? 0.16 : 0.1);
      g.drawPolygon(line.flat());
      g.endFill();
      const t = this.label(grp), spot = core.labelSpot(box, boxes);
      t.anchor.set(0.5, spot.below ? 0 : 1);
      t.x = spot.x; t.y = spot.y + (spot.below ? 6 : -6) * px;
      t.scale.set(px);
      seen.add(grp.id);
    }
    for (const [id, t] of this.labels) if (!seen.has(id)) { t.destroy(); this.labels.delete(id); }
  }

  label(grp) {
    let t = this.labels.get(grp.id);
    if (t && (t.destroyed || t.text !== grp.name || t._color !== grp.color)) { if (!t.destroyed) t.destroy(); t = null; }
    if (!t) {
      t = new this.PIXI.Text(grp.name, new this.PIXI.TextStyle({ fontSize: 15, fontWeight: "700", fill: grp.color, fontFamily: '"Kakao Big Sans", Pretendard, "Apple SD Gothic Neo", sans-serif' }));
      t.resolution = 3; t._color = grp.color; t.eventMode = "none"; t.anchor.set(0.5, 1); t.zIndex = 3;
      this.hanger.addChild(t);
      this.labels.set(grp.id, t);
    }
    return t;
  }

  wake() { this.worker.postMessage({ alpha: 0.3, run: true }); this.r.changed(); }

  // 내부 구조가 예상과 다르면 조용히 떨어져서 원래 그래프는 계속 보이게
  fail(err) {
    if (!this.failed) console.error("review-anything-graph", err);
    this.failed = true;
    setTimeout(() => this.detach(), 0);
  }

  detach() {
    if (this.worker.onmessage === this.mine) this.worker.onmessage = this.orig;
    if (this.hanger) delete this.hanger.sortChildren;
    for (const t of this.labels.values()) if (!t.destroyed) t.destroy();
    this.labels.clear();
    if (this.layer && !this.layer.destroyed) this.layer.destroy();
    this.layer = this.hanger = null;
    if (!this.r.destroyed) this.r.changed();
  }
}

/* =====================================================================
 * 3. 그래프에서 노드 찾기
 * ===================================================================== */
class GraphSearch {
  // infoOf(id) → 그 노트의 {aliases, props}
  constructor(view, infoOf) {
    this.view = view; this.r = view.renderer; this.infoOf = infoOf;
    this.found = null; this.hits = []; this.at = 0;
    this.away = false;                                      // 찾기로 다가가 있음
    const el = this.el = this.r.containerEl.createDiv("mlgs");
    el.dataset.ignoreSwipe = "true";
    this.box = new SearchComponent(el).setPlaceholder("노드 찾기").onChange((q) => this.type(q));
    this.input = this.box.inputEl;
    this.box.clearButtonEl?.addEventListener("click", () => { if (this.away) this.home(); });   // ✕ 는 전체 보기로. 글자만 지울 때는 그대로
    this.list = el.createDiv("mlgs-list");
    this.list.hide();
    this.input.addEventListener("keydown", (e) => this.key(e));
    this.input.addEventListener("focus", () => { if (this.input.value && !this.found) this.type(this.input.value); });
    this.input.addEventListener("blur", () => this.list.hide());

    // 찾은 노드는 마우스를 움직여도 계속 밝게 (옵시디언은 마우스가 벗어나면 끔)
    this.r.getHighlightNode = () => this.r.dragNode || this.r.highlightNode || (this.found && this.r.nodeLookup[this.found.id] === this.found ? this.found : null);
    this.onDown = () => { this.stop(); this.light(null); };
    this.onWheel = () => this.stop();
    this.r.interactiveEl.addEventListener("pointerdown", this.onDown);
    this.r.interactiveEl.addEventListener("wheel", this.onWheel, { passive: true });

    if (!view.scope && Scope) {                             // 그래프가 켜져 있을 때 Cmd/Ctrl+F, Esc
      this.scope = view.scope = new Scope(view.app.scope);
      this.scope.register(["Mod"], "f", () => { this.focus(); return false; });
      this.scope.register([], "Escape", (e) => {
        const on = el.ownerDocument.activeElement;
        if (e.isComposing || (on !== this.input && on?.matches?.("input, textarea, [contenteditable=true]"))) return;
        this.escape();
        return false;
      });
    }
  }

  static fits(r) { return !!(r && r.containerEl && r.interactiveEl && r.nodeLookup && Array.isArray(r.nodes) && ["setPan", "setScale", "changed", "getHighlightNode"].every((k) => typeof r[k] === "function")); }

  focus() { this.input.focus(); this.input.select(); }

  type(query) {
    if (!query.trim()) { this.light(null); this.hits = []; this.list.hide(); return; }
    this.light(null);
    const items = this.r.nodes.map((n) => ({ id: n.id, name: n.getDisplayText(), ...this.infoOf(n.id), weight: n.weight }));
    this.hits = core.searchNodes(items, query);
    this.at = 0;
    this.show();
  }

  show() {
    this.list.empty();
    if (!this.hits.length) this.list.createDiv({ cls: "mlgs-none", text: "지금 그래프에 없어요" });
    this.hits.forEach((h, i) => {
      const row = this.list.createDiv({ cls: "suggestion-item mlgs-item" + (i === this.at ? " is-selected" : "") });
      row.createDiv({ cls: "mlgs-name", text: h.alias || h.name });
      if (h.alias || h.why.length) row.createDiv({ cls: "mlgs-sub", text: h.alias ? h.name : core.whyText(h.why) });
      row.addEventListener("mousedown", (e) => { e.preventDefault(); this.pick(i); });
      if (i === this.at) row.scrollIntoView({ block: "nearest" });
    });
    this.list.show();
  }

  key(e) {
    if (e.isComposing) return;                              // 한글 조합 중
    const n = this.hits.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (n) { this.at = (this.at + (e.key === "ArrowDown" ? 1 : n - 1)) % n; this.show(); } }
    else if (e.key === "Enter") { if (n) this.pick(this.at); }
    else if (e.key === "Escape") this.escape();
    else return;
    e.preventDefault(); e.stopPropagation();
  }

  // 글자만 치던 중이면 지우기만, 아니면 전체 보기로
  escape() {
    const typing = this.input.value && !this.away && this.input.ownerDocument.activeElement === this.input;
    this.box.setValue(""); this.type("");
    if (typing) return;
    this.input.blur();
    this.home();
  }

  pick(i) {
    const node = this.hits[i] && this.r.nodeLookup[this.hits[i].id];
    if (!node) return;
    this.at = i;
    this.list.hide();
    this.light(node);
    this.away = true;
    const r = this.r, around = [...Object.keys(node.forward), ...Object.keys(node.reverse)].map((id) => r.nodeLookup[id]).filter(Boolean);
    this.fly(node, core.fitScale(node, around, r.width, r.height));
  }

  light(node) { this.found = node; this.r.changed(); }

  home() {
    this.away = false;
    this.light(null);
    const all = core.fitAll(this.r.nodes, this.r.width, this.r.height);
    if (all) this.fly(all, all.scale);
  }

  // to: 노드나 {x, y}, zoom: 화면 px / 그래프 거리
  fly(to, zoom) {
    this.stop();
    const r = this.r, win = r.containerEl.win || window, dpr = win.devicePixelRatio || 1;
    const from = { scale: r.scale, panX: r.panX, panY: r.panY }, scale = zoom * dpr;
    const time = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 800;
    let start = null;
    const step = (now) => {
      this.frame = null;
      if (r.destroyed || !r.hanger) return;
      start ??= now;
      const p = time ? Math.min(1, (now - start) / time) : 1;
      const v = core.flight(from, to, scale, r.width * dpr, r.height * dpr, p);   // 노드가 움직이는 중이어도 따라감
      r.panvX = r.panvY = 0;
      r.targetScale = v.scale;
      r.setPan(v.panX, v.panY); r.setScale(v.scale);
      r.changed();
      if (p < 1) this.frame = win.requestAnimationFrame(step);
    };
    this.cancel = () => win.cancelAnimationFrame(this.frame);
    this.frame = win.requestAnimationFrame(step);
  }
  stop() { if (this.frame) this.cancel(); this.frame = null; }

  detach() {
    this.stop();
    this.found = null;
    delete this.r.getHighlightNode;
    this.r.interactiveEl.removeEventListener("pointerdown", this.onDown);
    this.r.interactiveEl.removeEventListener("wheel", this.onWheel);
    if (this.scope && this.view.scope === this.scope) this.view.scope = null;
    this.el.remove();
    if (!this.r.destroyed) this.r.changed();
  }
}

/* =====================================================================
 * 4. 플러그인
 * ===================================================================== */
class RaGraphColumns extends Plugin {
  async onload() {
    this.data = Object.assign({ on: true, colors: {} }, await this.loadData());
    this.hooks = new Map();          // renderer → GraphHook
    this.searches = new Map();       // renderer → GraphSearch
    this.groups = [];
    this.arxivCache = new Map();     // 칼럼 경로 → {mtime, ids}

    this.addCommand({ id: "toggle", name: "그래프: 칼럼 영역 켜기/끄기", icon: "lucide-group", callback: async () => {
      this.data.on = !this.data.on;
      await this.saveData(this.data);
      new Notice(this.data.on ? "칼럼 영역 켜짐" : "칼럼 영역 꺼짐");
      this.scan();
    } });

    this.addCommand({ id: "find", name: "그래프: 노드 찾기", icon: "lucide-search", callback: () => this.find() });

    this.app.workspace.onLayoutReady(() => {
      this.refresh();
      this.registerEvent(this.app.metadataCache.on("resolved", () => this.later()));
      this.registerEvent(this.app.metadataCache.on("changed", () => this.later()));
      this.registerEvent(this.app.vault.on("delete", () => this.later()));
      this.registerEvent(this.app.vault.on("rename", (f, old) => {
        if (old in this.data.colors) { this.data.colors[f.path] = this.data.colors[old]; delete this.data.colors[old]; }   // 이름을 바꿔도 같은 색
        this.later();
      }));
      this.registerEvent(this.app.workspace.on("layout-change", () => this.scan()));
      this.registerInterval(window.setInterval(() => this.scan(), 1000));   // 그래프는 창이 뜬 뒤 늦게 준비됨
    });
  }

  onunload() {
    clearTimeout(this.timer);
    for (const h of this.hooks?.values() || []) h.detach();
    this.hooks?.clear();
    for (const s of this.searches?.values() || []) s.detach();
    this.searches?.clear();
  }

  // 지금 보는 그래프의 찾기 칸으로. 열린 그래프가 없으면 전체 그래프를 엶
  async find() {
    const ws = this.app.workspace, pickLeaf = () => [ws.activeLeaf, ...ws.getLeavesOfType("graph"), ...ws.getLeavesOfType("localgraph")].find((l) => GraphSearch.fits(l?.view?.renderer));
    if (!pickLeaf()) { this.app.commands.executeCommandById("graph:open"); await new Promise((r) => setTimeout(r, 300)); }
    const leaf = pickLeaf();
    if (!leaf) return;
    await ws.revealLeaf(leaf);
    this.scan();
    this.searches.get(leaf.view.renderer)?.focus();
  }

  infoOf(id) {
    const c = this.app.metadataCache.getCache(id), a = c?.frontmatter?.aliases;
    return { aliases: (Array.isArray(a) ? a : a ? [a] : []).map(String), props: core.propsOf(c?.frontmatter, (c?.tags || []).map((t) => t.tag)) };
  }

  later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.refresh(), 300); }

  async refresh() {
    const { vault, metadataCache: mc } = this.app;
    const files = vault.getMarkdownFiles();
    const columns = files.filter((f) => core.inDir(f.path, COLUMN_DIR)), columnArxiv = {}, paperArxiv = {};
    for (const f of columns) {
      let c = this.arxivCache.get(f.path);
      if (!c || c.mtime !== f.stat.mtime) { c = { mtime: f.stat.mtime, ids: core.arxivIds(await vault.cachedRead(f)) }; this.arxivCache.set(f.path, c); }
      columnArxiv[f.path] = c.ids;
    }
    for (const f of files) if (core.inDir(f.path, PAPER_DIR)) paperArxiv[f.path] = core.arxivIds(JSON.stringify(mc.getFileCache(f)?.frontmatter || {}));
    const paths = columns.map((f) => f.path).sort();
    const colors = core.assignColors(this.data.colors, paths);
    if (paths.length && JSON.stringify(colors) !== JSON.stringify(this.data.colors)) { this.data.colors = colors; await this.saveData(this.data); }
    const next = core.buildGroups(paths, mc.resolvedLinks, columnArxiv, paperArxiv).map((g) => ({ ...g, color: core.colorOf(colors[g.id]) }));
    const changed = JSON.stringify(next) !== JSON.stringify(this.groups);
    this.groups = next;
    this.scan();
    if (changed) for (const h of this.hooks.values()) h.wake();
  }

  // 열린 그래프(전체, 로컬)마다 하나씩 붙이고, 닫힌 것은 정리
  scan() {
    const live = new Set();
    if (this.data.on && window.PIXI) for (const type of ["graph", "localgraph"]) for (const leaf of this.app.workspace.getLeavesOfType(type)) {
      const r = leaf.view?.renderer;
      if (!GraphHook.fits(r) || r.destroyed) continue;
      live.add(r);
      const h = this.hooks.get(r);
      if (h) { if (!h.failed) h.attach(); continue; }
      const hook = new GraphHook(r, () => this.groups, window.PIXI);
      this.hooks.set(r, hook);
      hook.wake();
    }
    for (const [r, h] of this.hooks) if (!live.has(r)) { h.detach(); this.hooks.delete(r); }

    // 찾기 칸은 영역을 꺼도 있음
    const open = new Set();
    for (const type of ["graph", "localgraph"]) for (const leaf of this.app.workspace.getLeavesOfType(type)) {
      const r = leaf.view?.renderer;
      if (!GraphSearch.fits(r) || r.destroyed) continue;
      open.add(r);
      if (!this.searches.has(r)) this.searches.set(r, new GraphSearch(leaf.view, (id) => this.infoOf(id)));
    }
    for (const [r, s] of this.searches) if (!open.has(r)) { s.detach(); this.searches.delete(r); }
  }
}

module.exports = RaGraphColumns;
module.exports.core = core;
module.exports.GraphHook = GraphHook;
module.exports.GraphSearch = GraphSearch;
} },

/* ==================== 기능: columns ==================== */
columns: { from: 469987135, code(module, exports, require) {
/* Columns  v1 — 노션처럼 열 나누기
 *
 *
 * 저장 형식 = Obsidian 기본 콜아웃 (플러그인을 꺼도 내용이 위아래로 그대로 보임)
 *   > [!열|40|60]
 *   > 왼쪽 열
 *   >
 *   > ---
 *   >
 *   > 오른쪽 열
 *   - `---` 로 열을 나눔. 앞뒤에 빈 `>` 줄 필수 (바로 위가 글이면 제목이 돼 버림)
 *   - |40|60 = 열 폭 비율(%). 없으면 똑같이.  [!cols] [!columns] 도 같음
 *
 * 구조
 *   1. core   : 계산만 하는 순수 함수 (DOM·Obsidian 없음) → tests/core.test.js
 *   2. 플러그인 : 콜아웃을 열로 바꿔 그리기, 경계 끌기, 폭 저장, 넣기 명령
 */
const obsidian = (() => { try { return require("obsidian"); } catch (_) { return { Plugin: class {}, Notice: class {} }; } })();
const { Plugin, Notice } = obsidian;

/* =====================================================================
 * 1. core
 * ===================================================================== */
const core = (() => {
  const TYPES = ["열", "cols", "columns"];
  const MIN = 10;                     // 한 열은 최소 10%

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isColsType = (t) => TYPES.includes(String(t || "").trim().toLowerCase());

  // 콜아웃 머리줄: "> [!열|40|60]- 제목"   중첩이면 "> > [!열]"
  const HEAD = /^(\s*(?:>\s*)+\[!)([^\]|]*)((?:\|[^\]]*)?)(\][+-]?.*)$/;
  function parseHead(line) {
    const m = HEAD.exec(String(line));
    if (!m) return null;
    return { pre: m[1], type: m[2], meta: m[3].replace(/^\|/, ""), post: m[4] };
  }
  const isColsHead = (line) => { const h = parseHead(line); return !!h && isColsType(h.type); };

  function parseMeta(meta) {
    const parts = String(meta || "").split("|").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return null;
    const nums = parts.map(Number);
    return nums.some((n) => !isFinite(n) || n <= 0) ? null : nums;
  }

  // 정수 % 로, 합 100 (큰 나머지부터 1씩)
  function toPercents(raw) {
    const sum = raw.reduce((a, b) => a + b, 0);
    const exact = raw.map((x) => (x / sum) * 100);
    const out = exact.map(Math.floor);
    let left = 100 - out.reduce((a, b) => a + b, 0);
    exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
    return out;
  }

  // 열 n 개의 폭(%). 숫자가 없거나 개수가 다르면 똑같이
  function widths(meta, n) {
    if (n <= 0) return [];
    const w = parseMeta(meta);
    return toPercents(w && w.length === n ? w : Array(n).fill(1));
  }

  // i 번째와 i+1 번째 사이 경계를 dPct 만큼 (오른쪽 +). 두 열 합은 그대로, 1% 단위, 최소 MIN
  function resize(ws, i, dPct) {
    const a = ws[i], b = ws[i + 1], tot = a + b;
    const na = clamp(Math.round(a + dPct), Math.min(MIN, tot / 2), Math.max(tot - MIN, tot / 2));
    const out = ws.slice();
    out[i] = Math.round(na); out[i + 1] = tot - out[i];
    return out;
  }

  // 모두 같으면(±1) 숫자를 안 씀
  const formatMeta = (ws) => (Math.max(...ws) - Math.min(...ws) <= 1 ? "" : ws.join("|"));

  // 머리줄의 폭 숫자만 바꿈 (접기 +/-, 제목, 중첩 > 는 그대로)
  function setMeta(line, ws) {
    const h = parseHead(line);
    if (!h || !isColsType(h.type)) return null;
    const m = formatMeta(ws);
    return h.pre + h.type + (m ? "|" + m : "") + h.post;
  }

  // lines 안에서 k 번째(0부터) 열 머리줄의 위치
  function findHead(lines, k) {
    let seen = 0;
    for (let i = 0; i < lines.length; i++) if (isColsHead(lines[i]) && seen++ === k) return i;
    return -1;
  }

  // 구분선 기준으로 묶음 나누기
  function splitGroups(items, isSep) {
    const groups = [[]];
    for (const it of items) { if (isSep(it)) groups.push([]); else groups[groups.length - 1].push(it); }
    return groups;
  }

  // CSS grid: 열 | 경계 | 열 …  (minmax(0,…) 이라 긴 글·큰 그림이 폭을 밀어내지 못함)
  const gridTemplate = (ws) => ws.map((w) => `minmax(0, ${w}fr)`).join(" var(--mlcol-gap) ");

  // 마우스 이동 px → 열 폭 %  (경계 폭을 뺀 실제 열 폭 기준)
  const dxToPct = (dx, colsWidth) => (colsWidth > 0 ? (dx / colsWidth) * 100 : 0);

  // 빈 열 = "> " 한 줄 (끝 공백 = 글 쓸 자리). 안내 글자는 안 넣음
  function template(n) {
    const out = ["> [!열]"];
    for (let i = 1; i <= n; i++) {
      if (i > 1) out.push(">", "> ---", ">");
      out.push("> ");
    }
    return out;
  }

  // 머리줄 아래 각 열의 원문 줄 번호들.  lines[head] = 머리줄
  // 같은 깊이의 > 가 이어지는 동안만. 구분선은 빈 줄 바로 다음의 --- (글 바로 다음이면 제목이라 아님)
  const quoteDepth = (pre) => (pre.match(/>/g) || []).length;
  function stripQuote(line, d) {
    let rest = String(line);
    for (let i = 0; i < d; i++) {
      const m = /^\s*>\s?/.exec(rest);
      if (!m) return null;
      rest = rest.slice(m[0].length);
    }
    return rest;
  }
  const isRule = (rest) => /^(-{3,}|\*{3,}|_{3,})$/.test(rest.replace(/\s/g, ""));
  function columnRanges(lines, head) {
    const h = parseHead(lines[head]);
    if (!h) return [];
    const d = quoteDepth(h.pre), cols = [[]];
    let prevBlank = true;
    for (let j = head + 1; j < lines.length; j++) {
      const rest = stripQuote(lines[j], d);
      if (rest == null) break;
      if (prevBlank && isRule(rest)) { cols.push([]); prevBlank = true; continue; }
      cols[cols.length - 1].push(j);
      prevBlank = rest.trim() === "";
    }
    return cols;
  }

  // 그 열을 누르면 커서를 둘 곳: 글 있는 마지막 줄 끝. 비었으면 "> " 줄(글 쓸 자리), 없으면 가운데 줄
  function caretLine(lines, range, d) {
    if (!range.length) return -1;
    const filled = range.filter((j) => stripQuote(lines[j], d).trim() !== "");
    if (filled.length) return filled[filled.length - 1];
    const slot = range.find((j) => /\s$/.test(lines[j]));
    return slot != null ? slot : range[Math.floor((range.length - 1) / 2)];
  }

  // 커서 줄에 넣는 방법.  빈 줄이면 그 줄을 바꿈, 글이 있으면 아래에 빈 줄 하나 두고.
  // 아래 줄이 글이면 빈 줄을 하나 더 (안 그러면 그 글이 마지막 열로 빨려 들어감)
  function insertPlan(lineText, nextLine, n) {
    const body = template(n);
    const replace = String(lineText).trim() === "";
    const lines = replace ? body.slice() : ["", "", ...body];   // 줄 끝 + 빈 줄 하나
    if (nextLine != null && String(nextLine).trim() !== "") lines.push("");
    const first = replace ? 1 : 3;                // 첫 열 줄 = 커서 줄 + first
    return { replace, text: lines.join("\n"), selLine: first, selFrom: 2, selTo: 2 };
  }

  return { TYPES, MIN, clamp, isColsType, parseHead, isColsHead, parseMeta, toPercents, widths, resize,
    formatMeta, setMeta, findHead, splitGroups, gridTemplate, dxToPct, template, insertPlan,
    quoteDepth, stripQuote, columnRanges, caretLine };
})();

/* =====================================================================
 * 2. 플러그인
 * ===================================================================== */
class RaColumns extends Plugin {
  onload() {
    this.registerMarkdownPostProcessor((el, ctx) => this.process(el, ctx));
    for (const n of [2, 3]) {
      this.addCommand({
        id: "insert-" + n, name: n + "열 넣기", icon: n === 2 ? "columns-2" : "columns-3",
        editorCallback: (editor) => this.insert(editor, n),
      });
    }
  }

  onunload() {
    document.body.classList.remove("mlcol-resizing");
  }

  /* ---------- 그리기 ---------- */
  // 읽기 화면은 문단 묶음마다, 편집 화면(라이브 미리보기)은 콜아웃 위젯마다 불림
  process(el, ctx) {
    const all = [...(el.matches && el.matches(".callout") ? [el] : []), ...el.querySelectorAll(".callout")];
    let k = 0;
    for (const co of all) {
      if (!core.isColsType(co.dataset.callout)) continue;
      this.build(co, { section: el, ctx, k: k++ });
    }
  }

  build(co, src) {
    const content = co.querySelector(":scope > .callout-content");
    if (!content || content.querySelector(":scope > .mlcol-row")) return;
    co.classList.add("mlcol-callout");
    const kids = [...content.children];
    const groups = core.splitGroups(kids, (n) => n.tagName === "HR");
    kids.forEach((n) => { if (n.tagName === "HR") n.remove(); });
    const row = document.createElement("div");
    row.className = "mlcol-row";
    groups.forEach((g, i) => {
      if (i) {
        const gut = row.appendChild(document.createElement("div"));
        // interactive-child: 편집 화면에서 눌러도 원문 보기로 안 넘어감 (Obsidian 기본 규칙)
        gut.className = "mlcol-gutter interactive-child";
        gut.setAttribute("aria-label", "끌어서 열 폭 조절");
        gut.addEventListener("pointerdown", (e) => this.startDrag(e, co, row, gut, i - 1));
        for (const t of ["mousedown", "click", "dblclick"]) gut.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
      }
      const col = row.appendChild(document.createElement("div"));
      // 편집 화면에서 누르면 그 열 원문에 바로 커서 (Obsidian 기본은 블록 맨 위부터 펼침)
      col.className = "mlcol";
      const ci = i;
      col.addEventListener("click", (e) => this.clickColumn(e, co, ci));
      for (const n of g) col.appendChild(n);
    });
    content.appendChild(row);
    const ws = core.widths(co.dataset.calloutMetadata, groups.length);
    co._mlcol = { ws, src };
    row.style.gridTemplateColumns = core.gridTemplate(ws);
  }

  /* ---------- 경계 끌기 ---------- */
  startDrag(e, co, row, gut, i) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const st = co._mlcol, start = st.ws.slice(), x0 = e.clientX;
    const gw = [...row.querySelectorAll(":scope > .mlcol-gutter")].reduce((a, g) => a + g.getBoundingClientRect().width, 0);
    const W = row.getBoundingClientRect().width - gw;
    let cur = start;
    const show = (ws) => { row.style.gridTemplateColumns = core.gridTemplate(ws); gut.dataset.label = ws[i] + " : " + ws[i + 1]; };
    gut.classList.add("is-active");
    document.body.classList.add("mlcol-resizing");
    show(start);
    try { gut.setPointerCapture(e.pointerId); } catch (_) {}

    const move = (ev) => { cur = core.resize(start, i, core.dxToPct(ev.clientX - x0, W)); show(cur); };
    const end = (keep) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", key, true);
      gut.classList.remove("is-active");
      delete gut.dataset.label;
      document.body.classList.remove("mlcol-resizing");
      if (!keep || cur.join() === start.join()) { show(start); delete gut.dataset.label; return; }
      st.ws = cur;
      this.commit(co, cur);
    };
    const up = (ev) => { ev.stopPropagation(); end(true); };
    const cancel = () => end(false);
    const key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", key, true);
  }

  /* ---------- 폭 저장 ---------- */
  commit(co, ws) {
    const { src } = co._mlcol;
    if (this.commitEditor(co, ws)) return true;
    if (this.commitFile(ws, src)) return true;
    new Notice("열 폭을 저장하지 못했어요. 원문의 [!열|…] 숫자를 직접 고쳐 주세요.");
    return false;
  }

  // 편집 화면(라이브 미리보기)에서 이 열 콜아웃의 원문 위치 찾기
  //   → { cm, first(위젯 첫 줄 번호), lines(거기부터 원문), head(lines 안 머리줄 위치) }
  locate(co) {
    const src = co._mlcol && co._mlcol.src, block = co.closest(".cm-embed-block");
    if (!src || !block) return null;
    const sp = src.ctx && src.ctx.sourcePath;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view, cm = v && v.editor && v.editor.cm;
      if (!cm || !cm.contentDOM.contains(block)) continue;
      if (sp && v.file && v.file.path !== sp) return null;       // 다른 노트를 끼워 넣은 것
      let pos;
      try { pos = cm.posAtDOM(block); } catch (_) { return null; }
      const doc = cm.state.doc, first = doc.lineAt(pos).number;
      const lines = [];
      for (let n = first; n <= Math.min(doc.lines, first + 5000); n++) lines.push(doc.line(n).text);
      const head = core.findHead(lines, src.k);
      return head < 0 ? null : { cm, first, lines, head };
    }
    return null;
  }

  // 편집 화면: k 번째 열 머리줄을 바꿈 (되돌리기 가능)
  commitEditor(co, ws) {
    const at = this.locate(co);
    if (!at) return false;
    const line = at.cm.state.doc.line(at.first + at.head), next = core.setMeta(line.text, ws);
    if (next == null) return false;
    if (next !== line.text) at.cm.dispatch({ changes: { from: line.from, to: line.to, insert: next } });
    return true;
  }

  clickColumn(e, co, i) {
    if (e.button !== 0 || e.defaultPrevented) return;
    if (e.target.closest("a, button, input, textarea, select, .mlcol-gutter, .edit-block-button")) return;
    if (e.target.closest(".mlcol") !== co.querySelector(":scope > .callout-content > .mlcol-row").children[i * 2]) return;  // 안쪽 열이 처리
    const at = this.locate(co);
    if (!at) return;                                              // 읽기 화면 등 → 기본 동작
    const d = core.quoteDepth(core.parseHead(at.lines[at.head]).pre);
    const j = core.caretLine(at.lines, core.columnRanges(at.lines, at.head)[i] || [], d);
    if (j < 0) return;
    e.preventDefault(); e.stopPropagation();
    const line = at.cm.state.doc.line(at.first + j);
    at.cm.focus();
    at.cm.dispatch({ selection: { anchor: line.to }, scrollIntoView: true });
  }

  // 읽기 화면: 파일에서 그 문단 묶음 안의 k 번째 열 머리줄을 바꿈
  commitFile(ws, src) {
    const info = src.ctx && src.ctx.getSectionInfo && src.ctx.getSectionInfo(src.section);
    const file = info && this.app.vault.getAbstractFileByPath(src.ctx.sourcePath);
    if (!info || !file) return false;
    this.app.vault.process(file, (data) => {
      const ls = data.split("\n");
      const idx = core.findHead(ls.slice(info.lineStart, info.lineEnd + 1), src.k);
      if (idx < 0) return data;
      const next = core.setMeta(ls[info.lineStart + idx], ws);
      if (next == null) return data;
      ls[info.lineStart + idx] = next;
      return ls.join("\n");
    });
    return true;
  }

  /* ---------- 넣기 ---------- */
  insert(editor, n) {
    const cur = editor.getCursor();
    const line = editor.getLine(cur.line);
    const next = cur.line + 1 < editor.lineCount() ? editor.getLine(cur.line + 1) : null;
    const plan = core.insertPlan(line, next, n);
    if (plan.replace) editor.replaceRange(plan.text, { line: cur.line, ch: 0 }, { line: cur.line, ch: line.length });
    else editor.replaceRange(plan.text, { line: cur.line, ch: line.length });
    const ln = cur.line + plan.selLine;
    editor.setSelection({ line: ln, ch: plan.selFrom }, { line: ln, ch: plan.selTo });
  }
}

RaColumns.core = core;
module.exports = RaColumns;
module.exports.core = core;
} },

/* ==================== 기능: table ==================== */
table: { from: 1209265766, code(module, exports, require) {
/* Table Size  v1.2 — 표 열 너비·행 높이를 경계선을 끌어서 조절
 *
 *
 * - 칸 오른쪽 경계를 끌면 그 열 너비, 아래쪽 경계를 끌면 그 행 높이가 바뀜. Esc = 취소
 * - 표의 맨 왼쪽 선을 끌면 오른쪽은 그대로 두고 첫 열이 왼쪽으로 넓어짐
 * - 경계를 두 번 누르면 원래대로 (열: 표 전체 열 너비, 행: 그 행 높이)
 * - 크기는 플러그인 data.json 에 저장 (노트 원문은 안 바꿈)
 *   열쇠 = 노트 경로 + 머리행 글자 (+ 같은 머리행이면 몇 번째). 편집 화면에서 표를 고치면 크기가 따라감
 * - 읽기 화면·편집 화면(라이브 미리보기)·웹 게시 모두 같은 크기
 *
 * 구조
 *   1. core   : 계산만 하는 순수 함수 (DOM·Obsidian 없음) → tests/core.test.js
 *   2. 플러그인 : 크기 입히기, 경계 찾기·끌기, 저장, 이름 바꿈/삭제 따라가기
 */
const obsidian = (() => { try { return require("obsidian"); } catch (_) { return { Plugin: class {} }; } })();
const { Plugin } = obsidian;

/* =====================================================================
 * 1. core
 * ===================================================================== */
const core = (() => {
  const MIN_W = 40, MAX_W = 2000, MIN_H = 24, MAX_H = 1200;
  const EDGE = 5, EDGE_ROW = 3;         // 열 경계 ±5px, 행 경계 ±3px 안이면 잡힘 (행은 낮아서 좁게)
  const SLOP = 3;                       // 이만큼 움직여야 끌기 (그냥 누를 때 손떨림으로 크기가 저장되지 않게)
  const NEW_W = 100;                    // 너비를 정해 둔 표에 새로 넣은 열
  const SEP = "␟";                 // 경로와 머리행 사이 (파일 이름에 안 나오는 글자)

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const norm = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

  // 같은 머리행 표가 여럿이면 둘째부터 뒤에 번호 (n = 0,1,2…)
  const keyOf = (path, headers, n = 0) => String(path || "") + SEP + headers.map(norm).join("|") + (n ? SEP + n : "");
  const pathOfKey = (key) => String(key).split(SEP)[0];

  // 열 i 를 dx 만큼 (다른 열은 그대로 → 표 전체 폭이 바뀜, 노션처럼)
  function resizeCol(ws, i, dx) {
    const out = ws.map((w) => Math.round(w));
    out[i] = Math.round(clamp(ws[i] + dx, MIN_W, MAX_W));
    return out;
  }

  // 맨 왼쪽 선을 dx 만큼: 첫 열이 그만큼 넓어지고(왼쪽 = 음수) 표 시작 자리 x 도 옮김 → 오른쪽은 안 움직임. minX = 화면 왼쪽 끝
  function resizeLeft(ws, x0, dx, minX) {
    const d = clamp(clamp(dx, ws[0] - MAX_W, ws[0] - MIN_W), Math.min(0, minX - x0), Infinity), out = ws.map((w) => Math.round(w));
    out[0] = Math.round(ws[0] - d);
    return { c: out, x: Math.round(x0 + d) };
  }

  // 행 i 높이 = 시작 높이 + dy
  const resizeRow = (h0, dy) => Math.round(clamp(h0 + dy, MIN_H, MAX_H));

  // 행 높이 배열: i 번째만 바꾸고 나머지는 0(=자동) 으로 채움, 끝의 0 은 잘라냄
  function setRow(rs, n, i, h) {
    const out = Array.from({ length: n }, (_, k) => (rs && rs[k]) || 0);
    out[i] = h || 0;
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }

  // 저장값 정리: 열 개수가 다르면 열 너비는 무시 (열을 넣거나 뺀 표)
  function fit(entry, nCols, nRows) {
    if (!entry) return null;
    const c = Array.isArray(entry.c) && entry.c.length === nCols && entry.c.every((w) => w > 0)
      ? entry.c.map((w) => clamp(Math.round(w), MIN_W, MAX_W)) : null;
    const r = Array.isArray(entry.r) ? entry.r.slice(0, nRows).map((h) => (h > 0 ? clamp(Math.round(h), MIN_H, MAX_H) : 0)) : [];
    if (!c && !r.some((h) => h)) return null;
    return c && Number.isFinite(entry.x) ? { c, r, x: entry.x } : { c, r };
  }

  // 경계 찾기.  cells: 첫 행 칸들의 {left,right}, rows: 행들의 {top,bottom}, box: 표 {left,right,top,bottom}
  //   → {type:"col", i} | {type:"left"} | {type:"row", i} | null.   열 경계가 우선 (모서리에서)
  function hit(cells, rows, box, x, y, edge = EDGE, edgeRow = EDGE_ROW) {
    if (x < box.left - edge || x > box.right + edge || y < box.top - edge || y > box.bottom + edge) return null;
    let best = null;
    cells.forEach((c, i) => { const d = Math.abs(x - c.right); if (d <= edge && (!best || d < best.d)) best = { type: "col", i, d }; });
    if (best) return { type: best.type, i: best.i };
    if (Math.abs(x - box.left) <= edge) return { type: "left", i: 0 };
    rows.forEach((r, i) => { const d = Math.abs(y - r.bottom); if (d <= edgeRow && x >= box.left && x <= box.right && (!best || d < best.d)) best = { type: "row", i, d }; });
    return best && { type: best.type, i: best.i };
  }

  /* --- 같은 머리행 표 구분 --- */
  // 노트 원문의 표들 [{line(0부터), head}]. 코드 블록 안은 뺌, 콜아웃(>) 안은 넣음
  function tablesIn(text) {
    const lines = String(text || "").split("\n").map((l) => l.replace(/^\s*(?:>\s?)*/, "")), out = [];
    let fence = null;
    lines.forEach((l, i) => {
      const f = /^\s*(`{3,}|~{3,})/.exec(l);
      if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; return; }
      if (fence || !l.includes("|") || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] || "") || !lines[i + 1].includes("|")) return;
      out.push({ line: i, head: l.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map(norm).join("|") });
    });
    return out;
  }
  // line 줄부터 k 번째 표가 같은 머리행 표 중 몇 번째(n)이고 모두 몇 개(same)인지. tables = tablesIn 결과나 원문
  function place(tables, line, k = 0) {
    const all = Array.isArray(tables) ? tables : tablesIn(tables);
    const me = all.filter((t) => t.line >= line)[k];
    if (!me) return { n: 0, same: 1 };
    const twins = all.filter((t) => t.head === me.head);
    return { n: twins.indexOf(me), same: twins.length };
  }

  const blank = (headers) => !headers.some((h) => norm(h));
  const copy = (v) => (v ? JSON.parse(JSON.stringify(v)) : null);
  // 저장 모양: {c, r} + 맨 왼쪽 선을 옮긴 표만 x (열 너비가 있을 때만)
  const tidy = (e) => ({ c: (e && e.c) || null, r: (e && e.r) || [], ...(e && e.c && Number.isFinite(e.x) ? { x: e.x } : {}) });
  const isEmpty = (e) => !e || (!e.c && !(e.r || []).some((h) => h));

  // 저장값 찾기. 둘째 표에 제 값이 없으면 첫 표 값 (예전 저장값이 그대로 보이게). 머리행이 다 빈 표는 제 값만
  function lookup(map, path, headers, n = 0) {
    return map[keyOf(path, headers, n)] || (n && !blank(headers) ? map[keyOf(path, headers)] : null) || null;
  }
  // 저장. 첫 표를 바꿀 땐 그 값을 같이 쓰던 표들에 지금 값을 먼저 적어 둠
  function put(map, path, headers, n, same, entry) {
    const key = keyOf(path, headers, n), base = keyOf(path, headers);
    if (!n && !blank(headers)) for (let i = 1; i < same; i++) {
      const k = keyOf(path, headers, i);
      if (!map[k]) map[k] = copy(map[base]) || { c: null, r: [] };
    }
    if (isEmpty(entry) && !(n && map[base])) delete map[key];
    else map[key] = tidy(entry);
  }

  /* --- 표를 고치면 크기도 따라가기 --- */
  // 새 칸(행)마다 옛 번호, 새로 생긴 건 -1.  순서만 바뀜 → 글자로 찾음, 개수가 바뀜 → 앞뒤가 같은 만큼 맞춤
  function align(was, now) {
    if (was.length === now.length) {
      const moved = new Set(was).size === was.length && now.every((t) => was.includes(t)) && new Set(now).size === now.length;
      return now.map((t, i) => (moved ? was.indexOf(t) : i));
    }
    const min = Math.min(was.length, now.length);
    let a = 0, b = 0;
    while (a < min && was[a] === now[a]) a++;
    while (b < min - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
    return now.map((_, i) => {
      if (i < a) return i;
      if (i >= now.length - b) return i - now.length + was.length;
      return i < was.length - b ? i : -1;
    });
  }
  // was/now = {h: 머리행 글자들, rows: 행 글자들}
  function follow(entry, was, now) {
    if (!entry) return null;
    const c = entry.c && entry.c.length === was.h.length ? align(was.h, now.h).map((i) => (i < 0 ? NEW_W : entry.c[i])) : entry.c || null;
    const r = align(was.rows, now.rows).map((i) => (i < 0 ? 0 : (entry.r || [])[i] || 0));
    while (r.length && !r[r.length - 1]) r.pop();
    return tidy({ c, r, x: entry.x });
  }

  // 노트 이름 바꿈: 그 노트 열쇠만 새 경로로 (내용은 그대로)
  function renameKeys(map, oldPath, newPath) {
    const out = {};
    for (const [k, v] of Object.entries(map || {})) out[pathOfKey(k) === oldPath ? newPath + k.slice(oldPath.length) : k] = v;
    return out;
  }
  function dropKeys(map, path) {
    const out = {};
    for (const [k, v] of Object.entries(map || {})) if (pathOfKey(k) !== path) out[k] = v;
    return out;
  }

  return { MIN_W, MAX_W, MIN_H, MAX_H, EDGE, EDGE_ROW, SLOP, NEW_W, SEP, clamp, norm, keyOf, pathOfKey, resizeLeft, tablesIn, place, blank, copy, tidy, isEmpty, lookup, put, align, follow, resizeCol, resizeRow, setRow, fit, hit, renameKeys, dropKeys };
})();

/* =====================================================================
 * 2. DOM 도우미 (플러그인·dom-check 공용)
 * ===================================================================== */
const dom = (() => {
  const rowsOf = (table) => [...table.rows];
  const headCells = (table) => { const r = table.rows[0]; return r ? [...r.cells] : []; };
  // 편집 중인 칸에는 원래 글자 틀(숨김)과 편집기 틀이 같이 들어 있음 → 첫 틀만 읽음 (안 그러면 글자가 두 번)
  const wraps = (cell) => [...cell.children].filter((n) => n.classList.contains("table-cell-wrapper"));
  const textOf = (cell) => (wraps(cell)[0] || cell).textContent;
  const headers = (table) => headCells(table).map(textOf);
  const sig = (table) => ({ h: headers(table).map(core.norm), rows: rowsOf(table).map((r) => [...r.cells].map((c) => core.norm(textOf(c))).join("|")) });
  const editing = (table) => headCells(table).some((c) => wraps(c).length > 1);      // 머리행 칸을 고치는 중

  // 표 시작 자리(x = 본문 왼쪽 끝에서 몇 px, 음수면 여백 쪽)를 옮길 때 미는 상자. 넘치면 잘리는 틀이 있으면 그 틀째로 밂
  function hostOf(table) {
    const w = table.closest(".cm-table-widget"), p = table.parentElement;
    return w || (p && (p.classList.contains("el-table") || p.classList.contains("table-wrapper")) ? p : table);
  }
  const textLeft = (table) => { const p = hostOf(table).parentElement; return p.getBoundingClientRect().left + p.clientLeft + (parseFloat(getComputedStyle(p).paddingLeft) || 0); };
  const leftOf = (table) => Math.round(table.getBoundingClientRect().left - textLeft(table));
  // 왼쪽으로 갈 수 있는 끝: 넘친 걸 자르는 가장 가까운 바깥 틀 안쪽 8px
  function minLeft(table) {
    let p = hostOf(table).parentElement;
    while (p && p !== document.documentElement && getComputedStyle(p).overflowX === "visible") p = p.parentElement;
    const edge = p && p !== document.documentElement ? p.getBoundingClientRect().left + p.clientLeft : 0;
    return Math.min(0, Math.round(edge + 8 - textLeft(table)));
  }
  function place(table, x) {
    const host = hostOf(table), on = Number.isFinite(x);
    if (!on) {
      if (!table.classList.contains("mlts-x")) return;
      for (const el of new Set([host, table])) {
        el.style.removeProperty("margin-left"); el.style.removeProperty("margin-right");
        if (!el.getAttribute("style")) el.removeAttribute("style");
      }
      table.classList.remove("mlts-x");
      return;
    }
    table.classList.add("mlts-x");
    if (x < 0 && table.isConnected && host.parentElement) x = Math.max(x, minLeft(table));      // 창이 좁아져도 안 잘리게
    const live = host.classList.contains("cm-table-widget");
    // 웹 게시에서도 화면 왼쪽 밖으로 안 나가게 (본문이 가운데일 때 남는 여백까지만)
    const m = live ? `calc(${x}px - ${getComputedStyle(host).paddingLeft || "0px"})` : x < 0 ? `max(${x}px, calc((100% - 100vw) / 2 + 8px))` : x + "px";
    host.style.setProperty("margin-left", m, "important");
    if (host !== table) table.style.setProperty("margin-left", "0", "important");
    table.style.setProperty("margin-right", "auto", "important");
  }

  // 크기 입히기. entry = core.fit 결과 (null 이면 모두 풀기)
  // 열 너비는 <colgroup> 에 씀: 칸(th)에 쓰면 그 칸을 누를 때 옵시디언이 style 을 통째로 지워서 너비가 풀림
  function apply(table, entry) {
    const rows = rowsOf(table), c = entry && entry.c;
    table.classList.toggle("mlts-sized", !!entry);        // 이 플러그인이 손댄 표 표시
    table.classList.toggle("mlts-cols", !!c);
    let g = [...table.children].find((n) => n.classList.contains("mlts-g"));
    if (c) {
      const doc = table.ownerDocument;
      if (!g) { g = doc.createElement("colgroup"); g.className = "mlts-g"; table.prepend(g); }
      while (g.children.length > c.length) g.lastChild.remove();
      while (g.children.length < c.length) g.append(doc.createElement("col"));
      c.forEach((w, i) => { g.children[i].style.width = w + "px"; });
      table.style.tableLayout = "fixed";
      table.style.width = c.reduce((x, y) => x + y, 0) + "px";
    } else {
      if (g) g.remove();
      table.style.removeProperty("table-layout");
      table.style.removeProperty("width");
    }
    place(table, c ? entry.x : null);
    rows.forEach((r, i) => {
      const h = entry && entry.r && entry.r[i];
      if (h) r.style.height = h + "px"; else r.style.removeProperty("height");
      if (!r.getAttribute("style")) r.removeAttribute("style");
    });
    if (!table.getAttribute("style")) table.removeAttribute("style");
    if (!table.getAttribute("class")) table.removeAttribute("class");
  }

  function geometry(table) {
    const b = table.getBoundingClientRect();
    return {
      box: { left: b.left, right: b.right, top: b.top, bottom: b.bottom },
      cells: headCells(table).map((c) => { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right }; }),
      rows: rowsOf(table).map((t) => { const r = t.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }),
    };
  }

  return { rowsOf, headCells, headers, textOf, sig, editing, leftOf, minLeft, apply, geometry };
})();

/* =====================================================================
 * 3. 플러그인
 * ===================================================================== */
const VIEWS = ".markdown-reading-view, .markdown-preview-view, .markdown-source-view.mod-cm6 .cm-table-widget";

class RaTableSize extends Plugin {
  async onload() {
    this.data = Object.assign({ tables: {} }, await this.loadData());
    this.info = new WeakMap();      // 표 → {path, h, n, same}: 어느 저장값을 쓰는 표인지
    this.sigs = new Map();          // 열쇠 → 마지막으로 본 행들 (같은 노트를 두 창에서 열어도 한 번만 옮기게)
    // 읽기 화면 + MarkdownRenderer.render (웹 게시 포함)
    this.registerMarkdownPostProcessor((el, ctx) => {
      const sec = ctx.getSectionInfo && ctx.getSectionInfo(el), before = {};
      [...el.querySelectorAll("table")].forEach((t, k) => {
        const h = dom.headers(t), key = core.keyOf("", h);
        const n = (before[key] = (before[key] ?? -1) + 1);      // 원문 자리를 모르면 (웹 게시 등) 그려진 순서로 셈
        const at = sec ? core.place(sec.text, sec.lineStart, k) : { n, same: n + 1 };
        this.paint(t, ctx.sourcePath, { h, ...at });
      });
    });
    // 편집 화면: 표 위젯은 따로 그려지므로 화면이 바뀔 때마다 입힘
    this.registerEditorExtension(this.editorExtension());
    this.registerDomEvent(document, "pointermove", (e) => this.hover(e), true);
    this.registerDomEvent(document, "pointerdown", (e) => this.down(e), true);
    this.registerDomEvent(document, "dblclick", (e) => this.reset(e), true);
    this.registerEvent(this.app.vault.on("rename", (f, old) => {
      const next = core.renameKeys(this.data.tables, old, f.path);
      if (JSON.stringify(next) !== JSON.stringify(this.data.tables)) { this.data.tables = next; this.saveData(this.data); }
    }));
    this.registerEvent(this.app.vault.on("delete", (f) => {
      const next = core.dropKeys(this.data.tables, f.path);
      if (Object.keys(next).length !== Object.keys(this.data.tables).length) { this.data.tables = next; this.saveData(this.data); }
    }));
    this.app.workspace.onLayoutReady(() => this.repaintAll());
    this.registerEvent(this.app.workspace.on("resize", () => this.repaintAll()));      // 왼쪽으로 나간 표가 좁은 창에서 안 잘리게
  }

  onunload() {
    document.body.classList.remove("mlts-col", "mlts-row", "mlts-dragging");
    document.querySelectorAll("table.mlts-sized").forEach((t) => dom.apply(t, null));
  }

  editorExtension() {
    let cmView;
    try { cmView = require("@codemirror/view"); } catch (_) { return []; }
    const plugin = this;
    return cmView.ViewPlugin.fromClass(class {
      constructor(view) {
        this.view = view; this.track = { seen: [], changed: [] };
        this.on = () => this.schedule();            // 표 칸을 옮겨 다닐 땐 update 가 안 올 수 있음
        view.dom.addEventListener("focusin", this.on); view.dom.addEventListener("focusout", this.on);
        this.schedule();
      }
      update(u) { if (u.docChanged) plugin.shift(this.track, u.changes); this.schedule(); }
      schedule() {
        cancelAnimationFrame(this.raf);
        this.raf = requestAnimationFrame(() => plugin.paintEditor(this.view, this.track));
      }
      destroy() {
        cancelAnimationFrame(this.raf);
        this.view.dom.removeEventListener("focusin", this.on); this.view.dom.removeEventListener("focusout", this.on);
      }
    });
  }

  // 글이 바뀌면 기억해 둔 표 자리도 같이 밀어 둠
  shift(track, changes) {
    for (const s of track.seen) s.pos = changes.mapPos(s.pos, 1);
    track.changed = track.changed.map(([a, b]) => [changes.mapPos(a, -1), changes.mapPos(b, 1)]);
    changes.iterChangedRanges((_a, _b, from, to) => track.changed.push([from, to]));
  }

  // 편집 화면의 표들: 지난번에 본 표와 견줘 바뀐 만큼 저장값을 옮긴 뒤 크기를 입힘
  paintEditor(view, track) {
    const tables = [...view.dom.querySelectorAll(".cm-table-widget table")];
    if (!tables.length && !track.seen.length) return;
    const path = this.pathOfEditor(view);
    if (!path) return;
    const doc = view.state.doc, all = core.tablesIn(doc.toString());
    // 지운 표는 잊음 (그 자리에 새로 만든 표가 옛 크기를 안 물려받게)
    const starts = new Set(all.map((t) => t.line));
    track.seen = track.seen.filter((o) => o.pos <= doc.length && starts.has(doc.lineAt(o.pos).number - 1));
    // 머리행을 고치는 중엔 화면 글자(옛것)와 원문(새것)이 달라서 다 고칠 때까지 기다림
    const busy = tables.some(dom.editing);
    const now = [], jobs = [];
    for (const t of tables) {
      let pos;
      try { pos = view.posAtDOM(t.closest(".cm-table-widget")); } catch (_) { this.paint(t, path); continue; }
      const near = track.seen.filter((s) => s.pos === pos), sig = dom.sig(t);
      // 앞 표를 지워 자리가 겹치면: 머리행이 같은 것 중 뒤엣것이 이 표
      const old = near.filter((s) => String(s.sig.h) === String(sig.h)).sort((a, b) => b.at.n - a.at.n)[0] || near[near.length - 1];
      if (busy) { this.paint(t, path, old && old.at); continue; }
      const at = { h: sig.h, ...core.place(all, doc.lineAt(pos).number - 1) };
      if (old) jobs.push({ old, sig, at });
      else if (core.blank(sig.h) && track.changed.some(([a, b]) => a <= pos && pos <= b)) jobs.push({ fresh: true, sig, at });
      now.push({ t, pos, sig, at });
    }
    if (busy) return;
    this.carry(path, jobs);
    for (const s of now) { this.sigs.set(core.keyOf(path, s.at.h, s.at.n), String(s.sig.rows)); this.paint(s.t, path, s.at); }
    // 화면 밖으로 나간 표도 기억해 둠 (다시 보일 때 견줌)
    track.seen = track.seen.filter((o) => !now.some((s) => s.pos === o.pos)).concat(now.map(({ pos, sig, at }) => ({ pos, sig, at })));
    track.changed = [];
  }

  // 바뀐 표의 저장값을 새 열쇠로. 모두 읽은 다음 한꺼번에 씀 (자리가 서로 바뀌어도 안 섞이게)
  carry(path, jobs) {
    const map = this.data.tables, drop = [], set = [];
    for (const { old, fresh, sig, at } of jobs) {
      const key = core.keyOf(path, at.h, at.n);
      if (fresh) { if (map[key]) drop.push(key); continue; }        // 새로 넣은 빈 표: 옛 빈 표 크기를 안 물려받음
      const was = core.keyOf(path, old.at.h, old.at.n);
      if (was === key && String(old.sig.rows) === String(sig.rows)) continue;
      if (this.sigs.get(was) !== String(old.sig.rows)) continue;    // 다른 창이 이미 옮김
      const e = core.lookup(map, path, old.at.h, old.at.n);
      if (!e) continue;
      const next = core.follow(e, old.sig, sig);
      if (was === key && JSON.stringify(next) === JSON.stringify(core.tidy(e))) continue;
      if (was !== key && map[was]) drop.push(was);
      if (was !== key) this.sigs.delete(was);
      set.push([key, next]);
    }
    if (!drop.length && !set.length) return;
    for (const k of drop) delete map[k];
    for (const [k, v] of set) map[k] = v;
    this.saveData(this.data);
  }

  pathOfEditor(view) {
    try { const f = view.state.field(obsidian.editorInfoField); if (f && f.file) return f.file.path; } catch (_) {}
    return this.pathOf(view.dom);
  }

  // 표가 들어 있는 노트 경로 (화면 기준)
  pathOf(el) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (v && v.file && v.containerEl.contains(el)) return v.file.path;
    }
    return null;
  }

  // 이 표가 쓰는 저장값 자리. 아직 모르는 표면 머리행 글자로 (첫 번째 표로 봄)
  placeOf(table, path) {
    return this.info.get(table) || (path ? { path, h: dom.headers(table), n: 0, same: 1 } : null);
  }

  entryFor(table, at) {
    return core.fit(core.lookup(this.data.tables, at.path, at.h, at.n), dom.headCells(table).length, table.rows.length);
  }

  paint(table, path, at) {
    if (at && path) this.info.set(table, { path, h: at.h, n: at.n, same: at.same });
    const p = this.placeOf(table, path);
    if (!p) return;
    const e = this.entryFor(table, p);
    if (e || table.classList.contains("mlts-sized")) dom.apply(table, e);
  }

  repaintAll() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (!v || !v.file) continue;
      for (const t of v.containerEl.querySelectorAll("table")) if (t.closest(VIEWS)) this.paint(t, v.file.path);
    }
  }

  /* ---------- 경계 찾기 ---------- */
  target(e) {
    const t = e.target && e.target.closest && e.target.closest("table");
    if (!t || !t.closest(VIEWS) || !t.rows.length) return null;
    const grip = e.target.closest(".table-row-drag-handle, .table-col-drag-handle");          // 옵시디언의 행·열 옮기기 손잡이
    const g = dom.geometry(t);
    const h = core.hit(g.cells, g.rows, g.box, e.clientX, e.clientY);
    // 손잡이 위에서는 안 잡음. 단 행 손잡이와 맞닿은 맨 왼쪽 선 3px 은 잡음
    if (grip && !(h && h.type === "left" && g.box.left - e.clientX <= 3)) return null;
    return h && { table: t, hit: h, g };
  }

  hover(e) {
    if (this.dragging) return;
    const at = e.buttons ? null : this.target(e);
    document.body.classList.toggle("mlts-col", !!at && at.hit.type !== "row");
    document.body.classList.toggle("mlts-row", !!at && at.hit.type === "row");
  }

  /* ---------- 끌기 ---------- */
  down(e) {
    if (e.button !== 0 || this.dragging) return;
    const at = this.target(e);
    if (!at) return;
    const place = this.placeOf(at.table, this.pathOf(at.table));
    if (!place) return;
    e.preventDefault(); e.stopPropagation();
    const { table, hit, g } = at;
    const old = core.copy(core.lookup(this.data.tables, place.path, place.h, place.n));
    const nRows = g.rows.length;
    // 시작할 때 지금 보이는 열 너비를 그대로 잡음 → 처음 끌어도 다른 열이 안 움직임
    const c0 = g.cells.map((c) => Math.round(c.right - c.left));
    const r0 = (old && old.r) || [];
    const h0 = Math.round(g.rows[hit.i].bottom - g.rows[hit.i].top);
    const x0 = e.clientX, y0 = e.clientY;
    const cOld = old && old.c && old.c.length === c0.length ? old.c : null;
    const base = cOld || c0;            // 열 끌기는 이 너비에서 시작
    const xOld = cOld && Number.isFinite(old.x) ? old.x : undefined;
    const left = hit.type === "left" ? { x: dom.leftOf(table), min: dom.minLeft(table) } : null;
    const start = core.tidy({ c: cOld, r: r0, x: xOld });
    let cur = start;
    let started = false;
    this.dragging = true;
    document.body.classList.add("mlts-dragging", hit.type === "row" ? "mlts-row" : "mlts-col");

    const show = (entry) => { dom.apply(table, core.fit(entry, c0.length, nRows)); };
    const move = (ev) => {
      ev.preventDefault();
      if (!started && Math.abs(hit.type === "row" ? ev.clientY - y0 : ev.clientX - x0) <= core.SLOP) return;
      started = true;
      cur = hit.type === "col"
        ? { c: core.resizeCol(base, hit.i, ev.clientX - x0), r: r0, x: xOld }
        : left ? { ...core.resizeLeft(base, left.x, ev.clientX - x0, left.min), r: r0 }
        : { c: cOld, x: xOld, r: core.setRow(r0, nRows, hit.i, core.resizeRow(h0, ev.clientY - y0)) };
      show(cur);
    };
    const finish = (keep) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", key2, true);
      document.body.classList.remove("mlts-dragging", "mlts-col", "mlts-row");
      this.dragging = false;
      const next = core.tidy(cur);
      if (!keep || JSON.stringify(next) === JSON.stringify(start)) { show(old); return; }
      this.store(place, next);
    };
    const up = (ev) => { ev.preventDefault(); ev.stopPropagation(); finish(true); };
    const cancel = () => finish(false);
    const key2 = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", key2, true);
  }

  // 경계 두 번 누르기 = 원래대로
  reset(e) {
    const at = this.target(e);
    if (!at) return;
    const place = this.placeOf(at.table, this.pathOf(at.table));
    if (!place) return;
    e.preventDefault(); e.stopPropagation();
    const old = core.lookup(this.data.tables, place.path, place.h, place.n) || {};
    const next = at.hit.type !== "row" ? { c: null, r: old.r || [] } : { c: old.c || null, x: old.x, r: core.setRow(old.r, at.g.rows.length, at.hit.i, 0) };
    this.store(place, next);
  }

  store(at, entry) {
    core.put(this.data.tables, at.path, at.h, at.n, at.same, entry);
    this.saveData(this.data);
    this.repaintAll();
  }
}

RaTableSize.core = core;
module.exports = RaTableSize;
module.exports.core = core;
module.exports.dom = dom;
} },

/* ==================== 기능: caption ==================== */
caption: { from: 1515977478, css: String.raw`
/* 이미지 캡션: 카카오테크처럼  < 설명 >   ( ![[그림.png|설명|폭]], 넣기는 Caption 플러그인 )
   alt 는 설명, 설명이 없으면 파일 이름 → 확장자로 끝나면 캡션 아님 */
.image-embed[alt]:not([alt=""]):not([alt$=".png" i]):not([alt$=".jpg" i]):not([alt$=".jpeg" i]):not([alt$=".gif" i]):not([alt$=".webp" i]):not([alt$=".svg" i]):not([alt$=".bmp" i]):not([alt$=".avif" i]):not([alt$=".heic" i]):not([alt="left"]):not([alt^="left|"]):not([alt="right"]):not([alt^="right|"]):not([alt="center"]):not([alt^="center|"]) {
  flex-direction: column;      /* 편집·읽기 화면의 그림 틀은 가로 flex → 설명이 옆에 붙지 않게 */
  align-items: center;
}
.image-embed[alt]:not([alt=""]):not([alt$=".png" i]):not([alt$=".jpg" i]):not([alt$=".jpeg" i]):not([alt$=".gif" i]):not([alt$=".webp" i]):not([alt$=".svg" i]):not([alt$=".bmp" i]):not([alt$=".avif" i]):not([alt$=".heic" i]):not([alt="left"]):not([alt^="left|"]):not([alt="right"]):not([alt^="right|"]):not([alt="center"]):not([alt^="center|"])::after {
  content: "< " attr(alt) " >";
  display: block;
  box-sizing: border-box;
  width: 0; min-width: 100%;   /* 설명이 길어도 그림 틀을 넓히지 않고 줄바꿈 */
  text-align: center;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-normal);
  margin-top: -0.6em;          /* 읽기 화면은 그림 아래 여백 1.2em 이 있음 */
}
:is(.cm-line, .cm-content) > .image-embed[alt]:not([alt=""]):not([alt$=".png" i]):not([alt$=".jpg" i]):not([alt$=".jpeg" i]):not([alt$=".gif" i]):not([alt$=".webp" i]):not([alt$=".svg" i]):not([alt$=".bmp" i]):not([alt$=".avif" i]):not([alt$=".heic" i]):not([alt="left"]):not([alt^="left|"]):not([alt="right"]):not([alt^="right|"]):not([alt="center"]):not([alt^="center|"])::after { margin-top: 0.4em; }
`, code(module, exports, require) {
/* Caption  v1 — 그림 캡션 넣기·바꾸기·지우기
 *
 *
 * - 캡션은 노트 원문의 ![[그림.png|설명|폭]] 에 저장 (Obsidian 기본 문법, 플러그인을 꺼도 남음)
 * - 보이는 모양은 스니펫 fonts.css 의 "이미지 캡션" 규칙 → 웹 게시도 같은 모양
 */
const obsidian = (() => { try { return require("obsidian"); } catch (_) { return { Plugin: class {}, Modal: class {} }; } })();
const { Plugin, Modal, Menu, Notice, MarkdownView } = obsidian;

/* ===== 1. core — 순수 함수 ===== */
const core = (() => {
  const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|avif|heic)$/i;
  const isSize = (s) => /^\s*\d+\s*(x\s*\d+\s*)?$/.test(s);
  const decode = (s) => { try { return decodeURIComponent(s); } catch (_) { return s; } };
  const target = (s) => decode(String(s || "").trim().replace(/^<|>$/g, "")).split("#")[0].trim();

  // 캡션에 못 쓰는 글자 정리: 줄바꿈 → 빈칸, 링크 문법을 깨는 [ ] | → ( ) /
  const clean = (s) => String(s || "").replace(/\s+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\\?\|/g, "/").trim();

  // "설명|433" → {caption, size}.  표 안에서는 구분자가 \|
  function split(alias) {
    if (alias == null) return { caption: "", size: "" };
    const parts = alias.split(/\\?\|/);
    const size = isSize(parts[parts.length - 1]) ? parts.pop().trim() : "";
    return { caption: parts.join("|").trim(), size };
  }

  // 코드 블록·인라인 코드를 같은 길이의 빈칸으로 (그 안의 ![[...]] 는 그림이 아님)
  function mask(text) {
    const blank = (s) => s.replace(/[^\n]/g, " ");
    let fence = null;
    return text.split("\n").map((line) => {
      const m = /^[\s>]*(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null;
        return blank(line);
      }
      if (m && !(m[1][0] === "`" && m[2].includes("`"))) { fence = m[1]; return blank(line); }
      return line.replace(/(`+)(?!`).*?[^`]\1(?!`)/g, blank);
    }).join("\n");
  }

  // 글 안의 그림 끼워넣기 전부: [{from, to, target, caption, size, raw}]
  function images(text) {
    const out = [], src = mask(text);
    const re = /!\[\[([^\]|\\]+)((?:\\?\|)[^\]]*)?\]\]|!\[([^\]]*)\]\((<[^>\n]+>|[^)\s]+)([^)\n]*)\)/g;
    for (let m; (m = re.exec(src));) {
      const wiki = m[1] != null;
      const t = target(wiki ? m[1] : m[4]);
      if (!IMG.test(t) || /^[a-z][a-z0-9+.-]*:/i.test(t)) continue;      // 다른 노트, 웹 그림은 빼기
      out.push({ from: m.index, to: m.index + m[0].length, raw: m[0], target: t, ...split(wiki ? (m[2] ? m[2].replace(/^\\?\|/, "") : null) : m[3]) });
    }
    return out;
  }

  // 캡션만 바꾼 원문. 폭은 그대로. 빈 캡션 = 지우기
  function setCaption(raw, caption) {
    const cap = clean(caption);
    const w = /^!\[\[([^\]|\\]+)((?:\\?\|)[^\]]*)?\]\]$/.exec(raw);
    const m = w ? null : /^!\[([^\]]*)\](\(.*\))$/.exec(raw);
    if (!w && !m) return raw;
    const alias = w ? (w[2] ? w[2].replace(/^\\?\|/, "") : null) : m[1];
    const { size } = split(alias);
    const sep = raw.includes("\\|") ? "\\|" : "|";
    const body = [cap, size].filter(Boolean).join(sep);
    return w ? "![[" + w[1] + (body ? sep + body : "") + "]]" : "![" + body + "]" + m[2];
  }

  // from 자리부터 같은 그림의 k 번째 (0부터)
  function pick(text, src, k = 0, from = 0, to = Infinity) {
    const want = target(src);
    return images(text).filter((i) => i.target === want && i.from >= from && i.to <= to)[k] || null;
  }

  return { isSize, clean, split, mask, images, setCaption, pick, target };
})();

/* ===== 2. 입력 창 ===== */
class CaptionModal extends Modal {
  constructor(app, value, onSave) { super(app); this.value = value; this.onSave = onSave; }
  onOpen() {
    this.titleEl.setText("그림 캡션");
    const input = this.contentEl.createEl("input", { type: "text", placeholder: "설명 (비우면 캡션이 지워져요)" });
    input.value = this.value;
    input.style.width = "100%";
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;           // 한글 조합 중 Enter 는 무시
      e.preventDefault();
      const v = core.clean(input.value);
      if (core.isSize(v)) { new Notice("숫자만 쓰면 그림 폭으로 읽혀요. 글자도 같이 써 주세요."); return; }
      this.close();
      this.onSave(v);
    });
    input.focus(); input.select();
  }
  onClose() { this.contentEl.empty(); }
}

/* ===== 3. 플러그인 ===== */
class CaptionPlugin extends Plugin {
  onload() {
    this.rendered = new WeakMap();      // 읽기 화면 그림 → {ctx, section}
    this.registerMarkdownPostProcessor((el, ctx) => {
      el.querySelectorAll(".internal-embed").forEach((e) => this.rendered.set(e, { ctx, section: el }));
    });
    const bind = (doc) => this.registerDomEvent(doc, "contextmenu", (e) => this.onMenu(e), true);
    bind(document);
    this.registerEvent(this.app.workspace.on("window-open", (w) => bind(w.doc)));
    this.addCommand({ id: "edit", name: "그림 캡션 넣기 (커서 줄)", editorCallback: (ed) => this.fromCursor(ed) });
  }

  onMenu(e) {
    const embed = e.target && e.target.closest && e.target.closest(".internal-embed.image-embed");
    if (!embed || !embed.closest(".markdown-source-view, .markdown-preview-view")) return;
    const at = this.locate(embed);
    if (!at) return;
    // 같은 클릭에 Obsidian 이 만드는 메뉴와 한 메뉴를 씀 (Menu.forEvent)
    Menu.forEvent(e).addItem((i) => i.setSection("image").setIcon("lucide-captions")
      .setTitle(at.image.caption ? "캡션 바꾸기" : "캡션 넣기")
      .onClick(() => this.ask(at)));
  }

  ask(at) { new CaptionModal(this.app, at.image.caption, (v) => at.save(v)).open(); }

  viewOf(el) {
    let found = null;
    this.app.workspace.iterateAllLeaves((l) => { if (l.view instanceof MarkdownView && l.view.contentEl.contains(el)) found = l.view; });
    return found;
  }

  // 그림 → 노트 원문 자리. 못 찾으면 null (메뉴에 안 나옴)
  locate(embed) {
    const view = this.viewOf(embed);
    if (!view || !view.file || (embed.parentElement && embed.parentElement.closest(".markdown-embed"))) return null;   // 끼워 넣은 다른 노트 안
    const src = embed.getAttribute("src");
    const nth = (root) => [...root.querySelectorAll(".internal-embed.image-embed")].filter((x) => core.target(x.getAttribute("src")) === core.target(src)).indexOf(embed);

    const cm = view.editor && view.editor.cm;
    if (cm && cm.contentDOM.contains(embed)) {
      let block = embed;
      while (block.parentElement !== cm.contentDOM) block = block.parentElement;
      let from;
      try { from = cm.state.doc.lineAt(cm.posAtDOM(block)).from; } catch (_) { return null; }
      const image = core.pick(cm.state.doc.toString(), src, Math.max(0, block === embed ? 0 : nth(block)), from);
      return image && { image, save: (v) => this.saveEditor(cm, image, v) };
    }

    const r = this.rendered.get(embed), info = r && r.ctx.getSectionInfo(r.section);
    if (!info || r.ctx.sourcePath !== view.file.path) return null;
    const lines = info.text.split("\n"), len = (n) => lines.slice(0, n).reduce((a, l) => a + l.length + 1, 0);
    const image = core.pick(info.text, src, Math.max(0, nth(r.section)), len(info.lineStart), len(info.lineEnd + 1));
    return image && { image, save: (v) => this.saveFile(view.file, image, v) };
  }

  // 창이 떠 있는 사이 글이 바뀌었으면 덮어쓰지 않음
  saveEditor(cm, image, v) {
    if (cm.state.doc.sliceString(image.from, image.to) !== image.raw) return this.moved();
    const insert = core.setCaption(image.raw, v);
    if (insert !== image.raw) cm.dispatch({ changes: { from: image.from, to: image.to, insert }, userEvent: "input" });
  }
  async saveFile(file, image, v) {
    let ok = true;
    await this.app.vault.process(file, (data) => {
      ok = data.slice(image.from, image.to) === image.raw;
      return ok ? data.slice(0, image.from) + core.setCaption(image.raw, v) + data.slice(image.to) : data;
    });
    if (!ok) this.moved();
  }
  moved() { new Notice("그 사이에 글이 바뀌어서 캡션을 못 넣었어요. 다시 해 주세요."); }

  fromCursor(ed) {
    const cm = ed.cm, line = cm.state.doc.lineAt(cm.state.selection.main.head), at = cm.state.selection.main.head;
    const here = core.images(cm.state.doc.toString()).filter((i) => i.from >= line.from && i.to <= line.to);
    const image = here.find((i) => at >= i.from && at <= i.to) || here[0];
    if (!image) { new Notice("커서 줄에 그림이 없어요"); return; }
    this.ask({ image, save: (v) => this.saveEditor(cm, image, v) });
  }
}

module.exports = CaptionPlugin;
module.exports.default = CaptionPlugin;
module.exports.core = core;
} },

/* ==================== 기능: toolbar ==================== */
toolbar: { from: 673820423, code(module, exports, require) {
/* Toolbar — 노트 위에 고정된 글쓰기 툴바 (워드·한글처럼)
 * 버튼은 Obsidian 기본 아이콘(clickable-icon) 그대로, 동작은 Obsidian 기본 편집 명령 그대로.
 * 읽기 모드에서는 숨김.
 */
const { Plugin, MarkdownView, Menu, setIcon, setTooltip, Platform } = require("obsidian");
const MOD = Platform?.isMacOS === false ? "Ctrl+" : "⌘";

const H = (level) => ({ heading: level });

// 밑줄: 마크다운엔 문법이 없어 <u>…</u> 로 (Obsidian 이 그대로 밑줄로 보여 줌).
// text = 줄 전체, [from, to) = 선택 범위. 이미 감싸져 있으면 벗기고, 아니면 감쌈.
const U0 = "<u>", U1 = "</u>";
function toggleUnderline(text, from, to) {
  const sel = text.slice(from, to);
  if (sel.startsWith(U0) && sel.endsWith(U1) && sel.length >= U0.length + U1.length)        // 태그까지 골랐을 때
    return { text: text.slice(0, from) + sel.slice(U0.length, sel.length - U1.length) + text.slice(to), from, to: to - U0.length - U1.length };
  if (text.slice(from - U0.length, from) === U0 && text.slice(to, to + U1.length) === U1)     // 안쪽 글자만 골랐을 때
    return { text: text.slice(0, from - U0.length) + sel + text.slice(to + U1.length), from: from - U0.length, to: to - U0.length };
  return { text: text.slice(0, from) + U0 + sel + U1 + text.slice(to), from: from + U0.length, to: to + U0.length };
}

// ==형광펜== 안의 $수식$ 자리 찾기. 옵시디언 편집 화면은 수식에서 형광펜을 끊어서, 그 자리를 따로 칠해야 함.
// 줄 하나를 받아 [{ from, to, color, math: [[from, to], …] }] — 수식이 든 형광펜만.
const HL_COLORS = { "🔴": "red", "🟥": "red", "🟠": "orange", "🟧": "orange", "🟡": "yellow", "🟨": "yellow",
  "🟢": "green", "🟩": "green", "🔵": "blue", "🟦": "blue", "🟣": "purple", "🟪": "purple" };
function mathHighlights(line) {
  const out = [], blank = (c) => c === undefined || /\s/.test(c);
  let open = -1, math = [], i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "`") {                                   // 코드 안의 == 와 $ 는 그냥 글자
      const run = /^`+/.exec(line.slice(i))[0];
      let end = i + run.length;
      while ((end = line.indexOf(run, end)) >= 0 && (line[end - 1] === "`" || line[end + run.length] === "`")) end++;
      i = end < 0 ? i + run.length : end + run.length;
      continue;
    }
    if (c === "$") {
      const n = line[i + 1] === "$" ? 2 : 1, end = mathEnd(line, i, n);
      if (end > 0) { if (open >= 0) math.push([i, end]); i = end; } else i += n;
      continue;
    }
    if (c === "=" && line[i + 1] === "=") {
      if (open >= 0 && !blank(line[i - 1])) {
        if (math.length) out.push({ from: open, to: i + 2, color: HL_COLORS[String.fromCodePoint(line.codePointAt(open + 2))] || "", math });
        open = -1;
      } else if (open < 0 && !blank(line[i + 2])) { open = i; math = []; }
      i += 2;
      continue;
    }
    i++;
  }
  return out;
}
// $ 나 $$ 로 연 수식이 끝나는 자리. 옵시디언처럼 "$5 와 $6" 은 수식이 아님
function mathEnd(line, at, n) {
  const start = at + n;
  if (n === 1 && /\s/.test(line[start] || " ")) return -1;
  for (let i = start; i < line.length; i++) {
    if (line[i] === "\\") { i++; continue; }
    if (line[i] !== "$") continue;
    if (n === 2) { if (line[i + 1] === "$" && i > start) return i + 2; continue; }
    if (i > start && !/\s/.test(line[i - 1]) && !/\d/.test(line[i + 1] || "")) return i + 1;
  }
  return -1;
}
const GROUPS = [
  [
    { icon: "heading", tip: "제목", menu: [["본문", H(0)], ["제목 1", H(1)], ["제목 2", H(2)], ["제목 3", H(3)], ["제목 4", H(4)]] },
  ],
  [
    { icon: "bold", tip: `굵게 (${MOD}B)`, cmd: "editor:toggle-bold" },
    { icon: "italic", tip: `기울임 (${MOD}I)`, cmd: "editor:toggle-italics" },
    { icon: "underline", tip: `밑줄 (${MOD}U)`, cmd: "review-anything-toolbar:toggle-underline" },
    { icon: "strikethrough", tip: "취소선", cmd: "editor:toggle-strikethrough" },
    { icon: "highlighter", tip: "형광펜", cmd: "editor:toggle-highlight" },
    { icon: "code", tip: "인라인 코드", cmd: "editor:toggle-code" },
    { icon: "eraser", tip: "서식 지우기", cmd: "editor:clear-formatting" },
  ],
  [
    { icon: "list", tip: "글머리 목록", cmd: "editor:toggle-bullet-list" },
    { icon: "list-ordered", tip: "번호 목록", cmd: "editor:toggle-numbered-list" },
    { icon: "list-checks", tip: "체크리스트", cmd: "editor:cycle-list-checklist" },
    { icon: "indent-decrease", tip: "내어쓰기", cmd: "editor:unindent-list" },
    { icon: "indent-increase", tip: "들여쓰기", cmd: "editor:indent-list" },
  ],
  [
    { icon: "quote", tip: "인용", cmd: "editor:toggle-blockquote" },
    { icon: "message-square-warning", tip: "콜아웃", cmd: "editor:insert-callout" },
    { icon: "square-code", tip: "코드 블록", cmd: "editor:insert-codeblock" },
    { icon: "sigma", tip: "수식 블록", cmd: "editor:insert-mathblock" },
    { icon: "table", tip: "표 (크기 고르기)", table: true },
    { icon: "columns-2", tip: "열 나누기 (2열, 3열)", cols: true },
    { icon: "minus", tip: "구분선", cmd: "editor:insert-horizontal-rule" },
  ],
  [
    { icon: "link", tip: "노트 링크 [[ ]]", cmd: "editor:insert-wikilink" },
    { icon: "external-link", tip: "웹 링크", cmd: "editor:insert-link" },
    { icon: "paperclip", tip: "파일 첨부", cmd: "editor:attach-file" },
    { icon: "superscript", tip: "각주", cmd: "editor:insert-footnote" },
  ],
  [
    { icon: "undo-2", tip: "실행 취소", cmd: "editor:undo" },
    { icon: "redo-2", tip: "다시 실행", cmd: "editor:redo" },
  ],
];

const RaToolbar = class RaToolbar extends Plugin {
  // 한 줄 안의 선택만 (여러 줄이면 줄마다 따로 감싸면 HTML 이 깨지지 않음 → 지금은 첫 줄 기준 한 번에)
  underline(editor) {
    const a = editor.getCursor("from"), b = editor.getCursor("to");
    if (a.line !== b.line) {
      const sel = editor.getSelection();
      const r = toggleUnderline(sel, 0, sel.length);
      editor.replaceSelection(r.text);
      return;
    }
    const line = editor.getLine(a.line);
    const r = toggleUnderline(line, a.ch, b.ch);
    editor.replaceRange(r.text, { line: a.line, ch: 0 }, { line: a.line, ch: line.length });
    editor.setSelection({ line: a.line, ch: r.from }, { line: a.line, ch: r.to });
  }

  onload() {
    this.registerEditorExtension(this.highlightMath());
    this.addCommand({
      id: "toggle-underline", name: "밑줄", icon: "underline",
      hotkeys: [{ modifiers: ["Mod"], key: "u" }],
      editorCallback: (editor) => this.underline(editor),
    });
    const refresh = () => this.refreshAll();
    this.app.workspace.onLayoutReady(refresh);
    this.registerEvent(this.app.workspace.on("layout-change", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
    this.addCommand({
      id: "toggle", name: "툴바 보이기/숨기기",
      callback: () => { document.body.toggleClass("mltb-hidden", !document.body.hasClass("mltb-hidden")); },
    });
  }

  // 편집 화면: 형광펜 전체를 투명한 표시로 한 번 더 감싸고, styles.css 가 그 안의 수식만 칠함
  highlightMath() {
    let cm, Prec;
    try { cm = require("@codemirror/view"); ({ Prec } = require("@codemirror/state")); } catch (_) { return []; }
    const { ViewPlugin, Decoration } = cm, mark = (cls) => Decoration.mark({ class: cls });
    const build = (view) => {
      const found = [];
      let last = -1;                                   // 접힌 줄은 보이는 범위가 둘로 나뉘어 두 번 올 수 있음
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = view.state.doc.lineAt(pos);
          if (line.from > last && line.text.includes("==") && line.text.includes("$")) for (const h of mathHighlights(line.text)) {
            const color = h.color ? " cm-highlight-" + h.color : "";
            found.push(mark("mltb-hl" + color).range(line.from + h.from, line.from + h.to));
            for (const [a, b] of h.math) found.push(mark("mltb-hl-math" + color).range(line.from + a, line.from + b));
          }
          last = Math.max(last, line.from);
          pos = line.to + 1;
        }
      }
      return Decoration.set(found, true);
    };
    // 맨 뒤 순위여야 옵시디언이 그린 수식까지 감싸짐 (앞 순위면 수식에서 또 끊김)
    return Prec.lowest(ViewPlugin.fromClass(class {
      constructor(view) { this.decorations = build(view); }
      update(u) { if (u.docChanged || u.viewportChanged) this.decorations = build(u.view); }
    }, { decorations: (v) => v.decorations }));
  }

  onunload() {
    document.querySelectorAll(".mltb-bar").forEach((el) => el.remove());
    this.closePicker();
    document.body.removeClass("mltb-hidden");
  }

  refreshAll() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      let bar = view.containerEl.querySelector(":scope > .mltb-bar");
      if (!bar) bar = this.build(view);
      bar.toggleClass("is-preview", view.getMode() === "preview");
    }
  }

  build(view) {
    const header = view.containerEl.querySelector(":scope > .view-header");
    const bar = createDiv({ cls: "mltb-bar" });
    if (header) header.after(bar); else view.containerEl.prepend(bar);
    GROUPS.forEach((group, gi) => {
      if (gi) bar.createDiv({ cls: "mltb-sep" });
      for (const b of group) {
        const el = bar.createDiv({ cls: "clickable-icon mltb-btn", attr: { "aria-label": b.tip } });
        setIcon(el, b.icon);
        if (setTooltip) setTooltip(el, b.tip, { placement: "bottom" });
        // 누를 때 편집기 커서·선택이 사라지지 않게
        el.addEventListener("mousedown", (e) => e.preventDefault());
        el.addEventListener("click", (e) => {
          if (b.menu) return this.headingMenu(view, e);
          if (b.table) return this.tablePicker(view, el);
          if (b.cols) return this.colsMenu(view, e);
          this.run(view, b.cmd);
        });
      }
    });
    return bar;
  }

  focus(view) {
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
    view.editor && view.editor.focus();
  }

  run(view, cmd) {
    this.focus(view);
    // 되돌리기·다시 실행은 편집기에 직접 (명령은 툴바에서 누르면 안 먹음)
    if (cmd === "editor:undo" && view.editor) return view.editor.undo();
    if (cmd === "editor:redo" && view.editor) return view.editor.redo();
    this.app.commands.executeCommandById(cmd);
  }

  headingMenu(view, e) {
    const m = new Menu();
    for (const [label, opt] of GROUPS[0][0].menu) {
      m.addItem((i) => i.setTitle(label).onClick(() => this.setHeading(view, opt.heading)));
    }
    m.showAtMouseEvent(e);
  }

  // 열 나누기: Columns 플러그인 명령 (꺼져 있으면 메뉴 항목이 비활성)
  colsMenu(view, e) {
    const m = new Menu();
    for (const n of [2, 3]) {
      const id = "review-anything-columns:insert-" + n;
      m.addItem((i) => {
        i.setTitle(n + "열").setIcon(n === 2 ? "columns-2" : "columns-3").onClick(() => this.run(view, id));
        if (!this.app.commands.findCommand(id)) i.setDisabled(true);
      });
    }
    m.showAtMouseEvent(e);
  }

  /* ---------- 표 크기 고르기 (워드처럼 칸 위로 마우스 → 클릭) ---------- */
  tablePicker(view, anchor) {
    this.closePicker();
    const MAXR = 10, MAXC = 8;
    const pop = document.body.createDiv({ cls: "menu mltb-table-pop" });
    const label = pop.createDiv({ cls: "mltb-table-label", text: "표 넣기" });
    const grid = pop.createDiv({ cls: "mltb-table-grid" });
    grid.style.gridTemplateColumns = `repeat(${MAXC}, 18px)`;
    const cells = [];
    for (let r = 1; r <= MAXR; r++) for (let c = 1; c <= MAXC; c++) {
      const cell = grid.createDiv({ cls: "mltb-table-cell" });
      cell.dataset.r = r; cell.dataset.c = c;
      cells.push(cell);
    }
    const mark = (R, C) => {
      cells.forEach((x) => x.toggleClass("is-on", +x.dataset.r <= R && +x.dataset.c <= C));
      label.setText(R && C ? `${R}행 × ${C}열 (첫 행은 제목)` : "표 넣기");
    };
    grid.addEventListener("mouseover", (e) => { const t = e.target.closest(".mltb-table-cell"); if (t) mark(+t.dataset.r, +t.dataset.c); });
    grid.addEventListener("mouseleave", () => mark(0, 0));
    grid.addEventListener("mousedown", (e) => e.preventDefault());
    grid.addEventListener("click", (e) => {
      const t = e.target.closest(".mltb-table-cell");
      if (!t) return;
      this.closePicker();
      this.insertTable(view, +t.dataset.r, +t.dataset.c);
    });
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 220)) + "px";
    pop.style.top = r.bottom + 4 + "px";
    this.picker = pop;
    const away = (e) => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) this.closePicker(); };
    const esc = (e) => { if (e.key === "Escape") this.closePicker(); };
    setTimeout(() => { document.addEventListener("mousedown", away, true); document.addEventListener("keydown", esc, true); });
    this.pickerOff = () => { document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", esc, true); };
  }

  closePicker() {
    if (this.picker) { this.picker.remove(); this.picker = null; }
    if (this.pickerOff) { this.pickerOff(); this.pickerOff = null; }
  }

  insertTable(view, rows, cols) {
    this.focus(view);
    const ed = view.editor;
    if (!ed) return;
    const row = (cellsText) => "| " + cellsText.join(" | ") + " |";
    const head = row(Array(cols).fill("  "));
    const sep = row(Array(cols).fill("---"));
    const body = Array.from({ length: Math.max(rows - 1, 1) }, () => row(Array(cols).fill("  ")));
    const table = [head, sep, ...body].join("\n");
    const cur = ed.getCursor();
    const line = ed.getLine(cur.line);
    const nextLine = cur.line + 1 < ed.lineCount() ? ed.getLine(cur.line + 1) : "";
    const tail = nextLine.trim() ? "\n" : "";             // 표 뒤에 빈 줄 (표가 다음 글과 붙지 않게)
    let start;
    if (line.trim()) {
      // 글이 있는 줄: 그 줄 끝에서 빈 줄 하나 띄우고
      ed.replaceRange("\n\n" + table + tail, { line: cur.line, ch: line.length });
      start = cur.line + 2;
    } else {
      // 빈 줄: 그 자리에 (윗줄에 글이 있으면 빈 줄 하나 띄우고)
      const prev = cur.line > 0 && ed.getLine(cur.line - 1).trim() ? "\n" : "";
      ed.replaceRange(prev + table + tail, { line: cur.line, ch: 0 }, { line: cur.line, ch: line.length });
      start = cur.line + (prev ? 1 : 0);
    }
    // 커서를 첫 칸에 → 바로 입력
    ed.setCursor({ line: start, ch: 2 });
  }

  // 선택한 줄들(또는 커서 줄)을 제목 n / 본문으로
  setHeading(view, level) {
    this.focus(view);
    const ed = view.editor;
    if (!ed) return;
    const from = ed.getCursor("from").line, to = ed.getCursor("to").line;
    const prefix = level ? "#".repeat(level) + " " : "";
    const changes = [];
    for (let l = from; l <= to; l++) {
      const text = ed.getLine(l);
      const m = text.match(/^(#{1,6}\s+)/);
      const cut = m ? m[1].length : 0;
      changes.push({ from: { line: l, ch: 0 }, to: { line: l, ch: cut }, text: prefix });
    }
    ed.transaction({ changes });
  }
};

module.exports = RaToolbar;
module.exports.toggleUnderline = toggleUnderline;
module.exports.mathHighlights = mathHighlights;
} },

/* ==================== 기능: explorer ==================== */
explorer: { from: 2215270762, code(module, exports, require) {
/* Explorer Order — 왼쪽 파일 목록을 노션처럼 끌어서 순서 바꾸기
 * - 항목 위쪽/아래쪽 가장자리에 놓으면: 그 위/아래로 순서 이동 (다른 폴더면 그 폴더로 옮기고 그 자리에)
 * - 폴더 한가운데에 놓으면: Obsidian 원래 동작 (폴더 안으로 이동)
 * - 순서는 이 플러그인 data.json 에 폴더별로 저장. 폴더·파일 섞어서 자유롭게.
 * - 처음 보는 항목(새 파일)은 원래 정렬대로 맨 아래.
 */
const { Plugin, TFolder, TFile, Notice } = require("obsidian");

const EDGE_FOLDER = 0.28;   // 폴더: 위·아래 28% = 순서 이동, 가운데 = 폴더 안으로
const LINE_CLS = ["mleo-before", "mleo-after"];

module.exports = class RaExplorerOrder extends Plugin {
  async onload() {
    this.data = Object.assign({ order: {} }, await this.loadData());
    this.marked = null;
    this.app.workspace.onLayoutReady(() => this.patchAll());
    this.registerEvent(this.app.workspace.on("layout-change", () => this.patchAll()));

    this.registerEvent(this.app.vault.on("rename", (f, oldPath) => this.onRename(f, oldPath)));
    this.registerEvent(this.app.vault.on("delete", (f) => this.onDelete(f)));

    this.registerDomEvent(document, "dragover", (e) => this.onDragOver(e), true);
    this.registerDomEvent(document, "dragleave", (e) => { if (!e.relatedTarget || !this.explorerEl(e.relatedTarget)) this.clearLine(); }, true);
    this.registerDomEvent(document, "drop", (e) => this.onDrop(e), true);
    this.registerDomEvent(document, "dragend", () => this.clearLine(), true);

    this.addCommand({
      id: "reset-order", name: "파일 목록 순서 초기화 (원래 정렬로)",
      callback: async () => { this.data.order = {}; await this.saveData(this.data); this.resort(); new Notice("순서를 초기화했어요."); },
    });
  }

  onunload() {
    this.clearLine();
    for (const v of this.views()) {
      if (v.__mleoOrig) { v.getSortedFolderItems = v.__mleoOrig; delete v.__mleoOrig; v.requestSort && v.requestSort(); }
    }
  }

  /* ---------- 정렬 가로채기 ---------- */
  views() { return this.app.workspace.getLeavesOfType("file-explorer").map((l) => l.view).filter(Boolean); }

  patchAll() {
    for (const v of this.views()) {
      if (v.__mleoOrig || typeof v.getSortedFolderItems !== "function") continue;
      const orig = v.getSortedFolderItems;
      v.__mleoOrig = orig;
      const plugin = this;
      v.getSortedFolderItems = function (folder) {
        const items = orig.call(this, folder);
        return plugin.applyOrder(folder, items);
      };
      v.requestSort ? v.requestSort() : v.sort && v.sort();
    }
  }

  applyOrder(folder, items) {
    const list = this.data.order[folder.path];
    if (!list || !list.length) return items;
    const rank = new Map(list.map((p, i) => [p, i]));
    const known = [], rest = [];
    for (const it of items) (rank.has(it.file.path) ? known : rest).push(it);
    known.sort((a, b) => rank.get(a.file.path) - rank.get(b.file.path));
    return known.concat(rest);
  }

  resort() { for (const v of this.views()) v.requestSort ? v.requestSort() : v.sort && v.sort(); }

  // 지금 화면에 보이는 순서 (정렬 반영) 그대로의 자식 경로 목록
  currentOrder(folder) {
    const v = this.views()[0];
    if (v && v.getSortedFolderItems) return v.getSortedFolderItems(folder).map((it) => it.file.path);
    return folder.children.map((c) => c.path);
  }

  /* ---------- 끌어놓기 ---------- */
  explorerEl(el) { return el instanceof Element ? el.closest(".nav-files-container") : null; }

  dragged() {
    const d = this.app.dragManager && this.app.dragManager.draggable;
    if (!d) return [];
    if (d.files) return d.files.filter(Boolean);
    if (d.file) return [d.file];
    return [];
  }

  // 커서 아래 항목과 위치(before/after/inside)
  targetAt(e) {
    if (!this.explorerEl(e.target)) return null;
    const self = e.target.closest(".tree-item-self");
    if (!self) return null;
    const path = self.getAttribute("data-path");
    const file = path != null && this.app.vault.getAbstractFileByPath(path);
    if (!file) return null;
    const r = self.getBoundingClientRect();
    const f = (e.clientY - r.top) / r.height;
    let where;
    if (file instanceof TFolder) where = f < EDGE_FOLDER ? "before" : f > 1 - EDGE_FOLDER ? "after" : "inside";
    else where = f < 0.5 ? "before" : "after";
    // 펼친 폴더의 아래쪽 = 그 폴더 첫 자리처럼 보이므로 '안쪽'으로 둠
    if (where === "after" && file instanceof TFolder && !self.parentElement.hasClass("is-collapsed") && file.children.length) where = "inside";
    return { self, file, where };
  }

  valid(dragged, t) {
    if (!dragged.length || t.where === "inside") return false;
    for (const d of dragged) {
      if (d === t.file) return false;
      if (d instanceof TFolder && (t.file.path + "/").startsWith(d.path + "/")) return false; // 자기 안으로
    }
    return true;
  }

  onDragOver(e) {
    const t = this.targetAt(e);
    const dragged = t ? this.dragged() : [];
    if (!t || !this.valid(dragged, t)) { this.clearLine(); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    this.showLine(t.self, t.where);
  }

  async onDrop(e) {
    const t = this.targetAt(e);
    const dragged = t ? this.dragged() : [];
    this.clearLine();
    if (!t || !this.valid(dragged, t)) return;
    e.preventDefault(); e.stopPropagation();
    const parent = t.file.parent;
    // 다른 폴더에서 왔으면 먼저 옮기기
    const moved = [];
    for (const d of dragged) {
      if (d.parent === parent) { moved.push(d.path); continue; }
      const dest = (parent.isRoot() ? "" : parent.path + "/") + d.name;
      if (this.app.vault.getAbstractFileByPath(dest)) { new Notice(`"${d.name}" 이(가) 이미 그 폴더에 있어요.`); continue; }
      try { await this.app.fileManager.renameFile(d, dest); moved.push(dest); }
      catch (err) { new Notice("옮기지 못했어요: " + err.message); }
    }
    if (!moved.length) return;
    const list = this.currentOrder(parent).filter((p) => !moved.includes(p));
    let idx = list.indexOf(t.file.path);
    if (idx < 0) idx = list.length;
    if (t.where === "after") idx += 1;
    list.splice(idx, 0, ...moved);
    this.data.order[parent.path] = list;
    await this.saveData(this.data);
    this.resort();
  }

  showLine(self, where) {
    if (this.marked && (this.marked.el !== self || this.marked.where !== where)) this.clearLine();
    self.addClass(where === "before" ? LINE_CLS[0] : LINE_CLS[1]);
    this.marked = { el: self, where };
  }
  clearLine() { if (this.marked) { this.marked.el.removeClass(...LINE_CLS); this.marked = null; } }

  /* ---------- 이름 바꾸기·삭제 따라가기 ---------- */
  async onRename(f, oldPath) {
    const swap = (p) => (p === oldPath ? f.path : p.startsWith(oldPath + "/") ? f.path + p.slice(oldPath.length) : p);
    const before = JSON.stringify(this.data.order);
    const next = {};
    for (const [key, list] of Object.entries(this.data.order)) next[swap(key)] = list.map(swap);
    this.data.order = next;
    if (JSON.stringify(next) !== before) await this.saveData(this.data);
  }

  async onDelete(f) {
    const o = this.data.order;
    let changed = false;
    for (const key of Object.keys(o)) {
      if (key === f.path || key.startsWith(f.path + "/")) { delete o[key]; changed = true; continue; }
      const nl = o[key].filter((p) => p !== f.path && !p.startsWith(f.path + "/"));
      if (nl.length !== o[key].length) { o[key] = nl; changed = true; }
    }
    if (changed) await this.saveData(this.data);
  }
};
} },

/* ==================== 기능: home ==================== */
home: { from: 373126979, code(module, exports, require) {
/* Home — 홈 탭 하나에 프로필, 논문 타이머, 잔디, 쓴 글, 읽는 중인 논문. */
"use strict";

/* ---------- 순수 함수 (tests/core.test.js) ---------- */
const core = (() => {
  const MIN = 60000;
  const STAGES = ["논문/A. 예정", "논문/B. 읽는 중", "논문/C. 리뷰"];
  const TEMPLATE = "논문/Review Temp.md";
  const p2 = (n) => String(n).padStart(2, "0");

  /* --- 날짜: 전부 내 컴퓨터 시간 기준 YYYY-MM-DD --- */
  function day(t) { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
  function date(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(s, n) { const d = date(s); d.setDate(d.getDate() + n); return day(d); }
  function dayName(s) { const d = date(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; }
  // 속성 read 값: 실제 있는 날짜만
  function validDay(v) { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v ?? "")); return m && day(date(m[1])) === m[1] ? m[1] : null; }

  /* --- 저장 모양 --- */
  // files: 노트 경로 목록. days, reviews, sessions, tokens 는 그 번호를 가리킴 → 이름이 바뀌면 한 곳만 고침
  function normalize(raw) {
    const r = raw && typeof raw === "object" ? raw : {}, p = r.profile || {};
    return {
      profile: { name: String(p.name ?? ""), bio: String(p.bio ?? ""), avatar: String(p.avatar || "bacon") },
      paper: Number.isInteger(r.paper) ? r.paper : -1,
      chart: ["text", "time"].includes(r.chart) ? r.chart : "both",      // 그래프에서 볼 것
      ask: r.ask !== false,      // 타이머 없이 글을 쓰면 물어볼지
      what: String(r.what ?? ""),      // 논문 없이 할 때 적은 하는 일
      files: Array.isArray(r.files) ? r.files : [],
      reviews: (Array.isArray(r.reviews) ? r.reviews : []).filter((x) => x && Number.isInteger(x.file) && validDay(x.day)),
      days: r.days && typeof r.days === "object" ? r.days : {},      // 1.3 까지 적던 고친 노트. 이제 안 세고 보관만 함
      sessions: (Array.isArray(r.sessions) ? r.sessions : []).filter(Boolean).map(({ min, ...s }) => (s.sec > 0 ? s : { ...s, sec: (min || 0) * 60 })),      // 1.1 까지는 분만 적었음
      tokens: r.tokens && typeof r.tokens === "object" && !Array.isArray(r.tokens) ? r.tokens : {},      // { 노트 번호: { 날짜: 그날 마지막 글자 수 } }
      timer: timerOf(r.timer),
      seeded: !!r.seeded,
    };
  }
  // 1.0 의 거꾸로 가는 타이머({ total, endAt, left })가 켜져 있었으면 그때까지 읽은 시간을 이어 감
  function timerOf(t) {
    if (!t || !(t.startedAt > 0)) return null;
    const file = Number.isInteger(t.file) ? t.file : -1;
    if (t.total > 0) return t.kind === "focus" ? { startedAt: t.startedAt, since: t.endAt == null ? null : t.endAt - t.total, spent: t.endAt == null ? Math.max(0, t.total - t.left) : 0, file } : null;
    return { startedAt: t.startedAt, since: t.since > 0 ? t.since : null, spent: Math.max(0, Number(t.spent) || 0), file };
  }

  function fileId(data, path) {
    if (!path) return -1;
    const i = data.files.indexOf(path);
    return i >= 0 ? i : data.files.push(path) - 1;
  }
  // 만든 날로 세는 노트. 논문은 리뷰와 타이머로만 세고, 칼럼은 안 셈
  function isNote(path) { return /\.md$/i.test(path) && !/^(논문|칼럼)\//.test(path); }
  // 리뷰 폴더로 들어온 날 = 리뷰를 끝낸 날. 그날 도로 나가면 취소, 뒤에 나가면 기록은 남음. 바뀌었으면 true
  function moved(data, from, to, today) {
    const a = stageOf(from), b = stageOf(to);
    if (a === b || a < 0) return false;
    const id = fileId(data, to), at = data.reviews.findIndex((r) => r.file === id && r.day === today);
    if (b === 2 && at < 0) { data.reviews.push({ file: id, day: today }); return true; }
    if (a === 2 && at >= 0) { data.reviews.splice(at, 1); return true; }
    return false;
  }
  // 새 이름이 이미 목록에 있으면(지웠다 다시 만든 노트) 두 번호를 하나로 합침
  function rename(data, from, to) {
    const a = data.files.indexOf(from), b = data.files.indexOf(to);
    if (a < 0 || a === b) return false;
    data.files[a] = to;
    if (b >= 0) {
      data.files[b] = null;
      for (const d in data.days) data.days[d] = [...new Set(data.days[d].map((i) => (i === b ? a : i)))];
      for (const s of [...data.sessions, ...data.reviews]) if (s.file === b) s.file = a;
      data.tokens[a] ??= data.tokens[b]; delete data.tokens[b];
      if (!data.tokens[a]) delete data.tokens[a];
      data.reviews = data.reviews.filter((r, k, all) => all.findIndex((x) => x.file === r.file && x.day === r.day) === k);
      if (data.timer?.file === b) data.timer.file = a;
      if (data.paper === b) data.paper = a;
    }
    return true;
  }

  /* --- 잔디 --- */
  function secondsByDay(sessions) {
    const out = {};
    for (const s of sessions) { const d = day(s.at); out[d] = (out[d] || 0) + s.sec; }
    return out;
  }
  // 날마다 리뷰를 끝낸 논문. shelf = 지금 리뷰 폴더의 노트 [{ path, read }]: 끝낸 날 기록이 없으면 read 날짜로
  function reviewsByDay(data, shelf, exists) {
    const out = {}, add = (d, path) => { if (path && exists(path) && !(out[d] ||= []).includes(path)) out[d].push(path); };
    for (const r of data.reviews) add(r.day, data.files[r.file]);
    const known = new Set(data.reviews.map((r) => data.files[r.file]));
    for (const { path, read } of shelf) { const d = validDay(read); if (d && !known.has(path)) add(d, path); }
    return out;
  }
  // 이름이 날짜(2026-12-26.md)인 노트는 그 날짜로 셈: 자정을 넘겨 쓴 노트. 만든 날보다 뒤의 날짜는 만든 날로
  function noteDay(path, made) {
    const name = path.split("/").pop().replace(/\.md$/, "");
    return validDay(name) === name && name < made ? name : made;
  }
  // 날마다 만든 노트. files = 지금 있는 노트 [{ path, stat }] → 지우면 저절로 빠짐. 빈 노트는 안 셈
  function notesByDay(files) {
    const out = {};
    for (const { path, stat } of files) if (isNote(path) && stat.size > 0) (out[noteDay(path, day(stat.ctime))] ||= []).push(path);
    return out;
  }
  // 리뷰를 끝낸 날은 제일 진하게, 아니면 집중한 시간과 만든 노트 수 가운데 진한 쪽
  function level(reviews, sec, notes) {
    if (reviews) return 4;
    const a = sec <= 0 ? 0 : sec < 1800 ? 1 : sec < 3600 ? 2 : sec < 7200 ? 3 : 4, b = notes <= 0 ? 0 : notes === 1 ? 1 : notes <= 3 ? 2 : notes <= 6 ? 3 : 4;
    return Math.max(a, b);
  }
  /* --- 쓴 글 --- */
  // 셀 글만 남김: 속성, 그림, 링크 주소를 뺌. skip = 안 셀 줄(리뷰 틀에 원래 있던 줄)
  function clean(text, skip) {
    let t = text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
    if (skip) t = t.split("\n").filter((l) => !skip.has(l.trim())).join("\n");
    return t.replace(/!\[\[[^\]]*\]\]/g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\]\([^)]*\)/g, "]").trim();
  }
  // 빈칸을 뺀 글자 수
  function letters(text) { return [...text.replace(/\s/g, "")].length; }
  // 글자 수를 적음. 처음 보는 노트는 전부 만든 날에 쓴 것으로, 그 뒤로는 고친 날에. 바뀌었으면 true
  function snap(data, path, n, made, edited) {
    const id = fileId(data, path), log = (data.tokens[id] ||= {}), last = Object.keys(log).sort().pop();
    if (last && log[last] === n) return false;
    log[!last ? made : edited > last ? edited : last] = n;
    return true;
  }
  // 날마다 노트별로 늘어난 글자 { 날짜: [{ path, n }] }. 줄어든 날은 0. 지운 노트는 뺌
  function tokensByDay(data, exists) {
    const out = {};
    for (const id in data.tokens) {
      const path = data.files[id], log = data.tokens[id];
      if (!path || !exists(path)) continue;
      let prev = 0;
      for (const d of Object.keys(log).sort()) { if (log[d] > prev) (out[d] ||= []).push({ path, n: log[d] - prev }); prev = log[d]; }
    }
    for (const d in out) out[d].sort((a, b) => b.n - a.n);
    return out;
  }
  function num(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ",") + "자"; }

  // 한 줄 = 한 주(일요일부터). 마지막 줄 = 이번 주. 오늘보다 뒤는 null
  function weeks(today, n) {
    const start = addDays(today, -date(today).getDay() - (n - 1) * 7), out = [];
    for (let w = 0; w < n; w++) out.push(Array.from({ length: 7 }, (_, i) => { const d = addDays(start, w * 7 + i); return d > today ? null : d; }));
    return out;
  }
  // 달 이름을 붙일 줄: [줄 번호, "12월"]. 앞 이름과 겹칠 만큼 가까우면 뺌
  function monthLabels(cols) {
    const out = [];
    let prev = null;
    cols.forEach((c, i) => {
      const m = c[0].slice(0, 7);
      if (m !== prev && (prev !== null || c[0].slice(8) <= "07")) {
        if (out.length && i - out[out.length - 1][0] < 3) out.pop();
        out.push([i, Number(m.slice(5)) + "월"]);
      }
      prev = m;
    });
    return out.filter(([i]) => i <= cols.length - 2 || cols.length < 3);
  }
  // 오늘 아직 안 했으면 어제까지로 셈
  function streak(active, today) {
    let d = active(today) ? today : addDays(today, -1), n = 0;
    while (active(d)) { n++; d = addDays(d, -1); }
    return n;
  }
  // 이번 주(일요일부터) 집중한 초
  function weekSeconds(byDay, today) {
    let sum = 0;
    for (let i = date(today).getDay(); i >= 0; i--) sum += byDay[addDays(today, -i)] || 0;
    return sum;
  }

  /* --- 타이머(0부터 올라감): { startedAt, since: 지금 돌기 시작한 때 | null(멈춤), spent: 그 전까지 쌓인 시간, file } --- */
  function start(file, now) { return { startedAt: now, since: now, spent: 0, file }; }
  function elapsed(t, now) { return t.spent + (t.since == null ? 0 : Math.max(0, now - t.since)); }
  function pause(t, now) { return t.since == null ? t : { ...t, spent: elapsed(t, now), since: null }; }
  function resume(t, now) { return t.since != null ? t : { ...t, since: now }; }
  // 두 번 재는 사이(시계 gap, 깨어 있던 시간 awake)에 컴퓨터가 잠들었으면 잠든 길이. 화면이 가려져 느리게 도는 것은 잠든 게 아님
  function slept(gap, awake) { return gap - awake > MIN ? gap - awake : gap > 30 * MIN ? gap : 0; }
  // 끝낸 집중을 초까지 기록. 1분 미만과 이미 적은 것(다른 기기)은 안 적음
  function record(data, t, now) {
    const sec = Math.floor(elapsed(t, now) / 1000);
    if (sec < 60 || data.sessions.some((s) => s.at === t.startedAt)) return 0;
    data.sessions.push({ at: t.startedAt, sec, file: t.file, ...(t.file < 0 && data.what.trim() && { what: data.what.trim() }) });
    return sec;
  }

  // 한 노트에 이어서 쓰고 있는지. 노트를 바꾸거나 1분 쉬면 새로 셈 (노트를 여는 것도 한 번 바뀐 것으로 들어옴)
  function writing(w, path, now) { return { path, from: w && w.path === path && now - w.last < MIN ? w.from : now, last: now }; }

  // 화면용: 끝낸 기록 + 지금 재고 있는 것(1분부터, 분 단위). 저장은 끝내기를 누를 때 record 가 한 번만 함
  function withLive(data, now) {
    const t = data.timer, sec = t ? Math.floor(elapsed(t, now) / 1000) : 0;
    if (sec < 60 || data.sessions.some((s) => s.at === t.startedAt)) return data.sessions;
    return [...data.sessions, { at: t.startedAt, sec: sec - (sec % 60), file: t.file, live: true, ...(t.file < 0 && data.what.trim() && { what: data.what.trim() }) }];
  }
  // 그날 한 일마다 시간을 합침. 같은 논문, 같은 이름으로 적은 일은 한 줄
  function tasks(sessions, d) {
    const by = new Map();
    for (const s of sessions) {
      if (day(s.at) !== d) continue;
      const key = s.file >= 0 ? s.file : "=" + (s.what || ""), one = by.get(key) || { file: s.file, what: s.what, sec: 0, live: false };
      one.sec += s.sec; one.live ||= !!s.live;
      by.set(key, one);
    }
    return [...by.values()].sort((a, b) => b.sec - a.sec);
  }

  /* --- 글자 --- */
  function clock(ms) { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), ms2 = `${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`; return h ? `${h}:${ms2}` : ms2; }
  // 합계(total)는 초를 안 보여 줌
  function span(sec, total) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = total ? 0 : sec % 60;
    return [h && `${h}시간`, m && `${m}분`, s && `${s}초`].filter(Boolean).join(" ") || (sec > 0 ? "1분 미만" : "0분");
  }
  function dayText(d, reviews, sec, notes) {
    const parts = [reviews && `리뷰 ${reviews}편`, sec && `집중 ${span(sec, true)}`, notes && `노트 ${notes}개`].filter(Boolean);
    return `${dayName(d)}, ${parts.join(", ") || "기록 없음"}`;
  }

  function stageOf(path) {
    if (path === TEMPLATE || !/\.md$/i.test(path || "")) return -1;
    return STAGES.indexOf(path.slice(0, path.lastIndexOf("/")));
  }

  return { MIN, STAGES, TEMPLATE, day, date, addDays, dayName, validDay, normalize, fileId, isNote, moved, rename, secondsByDay, reviewsByDay, notesByDay, clean, letters, snap, tokensByDay, num, level, weeks, monthLabels, streak, weekSeconds,
    start, elapsed, pause, resume, slept, record, writing, withLive, tasks, clock, span, dayText, stageOf };
})();

/* ---------- 화면 ---------- */
let obsidian = null;
try { obsidian = require("obsidian"); } catch (_) {}

const VIEW = "review-anything-home";
// 얼굴 위치는 눈 가운데가 (0,0), 단위 em. bg = 그림 바탕, tone = 잔디와 타이머 색
const CAST = {
  bacon: { label: "베이컨", bg: "#8fc9a5", tone: "#4cb878", w: 52.06, x: -23.65, y: -17.55, g: 13.5, r: 1.4 },
  hippocrates: { label: "히포크라테스", bg: "#ffc92e", tone: "#eab308", w: 63.69, x: -31.7, y: -13.48, g: 17.16, r: -3.6 },
  galileo: { label: "갈릴레이", bg: "#ef5b3f", tone: "#ef5b3f", w: 45.31, x: -22.62, y: -12.52, g: 16.5, r: 1.5 },
  descartes: { label: "데카르트", bg: "#2270ad", tone: "#3b8fd4", w: 40.18, x: -26.21, y: -12.61, g: 15.98, r: -1.0 },
};
const SEEN = "review-anything-home-seen";
const BARS = 30;       // 쓴 글 그래프의 날 수
const CELL = 15;       // 잔디 한 칸 + 틈

function h(sel, ...kids) {
  const [tag, ...cls] = sel.split(".");
  const el = document.createElement(tag || "div");
  if (cls.length) el.className = cls.map((c) => "mlh-" + c).join(" ");
  el.append(...kids.filter((k) => k != null && k !== false));
  return el;
}
function button(sel, label, fn, icon) {
  const b = h("button." + sel);
  b.type = "button";
  if (icon) { obsidian.setIcon(b, icon); b.setAttribute("aria-label", label); } else b.textContent = label;
  b.addEventListener("click", fn);
  return b;
}

class HomeView extends (obsidian ? obsidian.ItemView : class {}) {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.picked = null; this.bar = null; this.cols = 0; }
  getViewType() { return VIEW; }
  getDisplayText() { return "홈"; }
  getIcon() { return "sprout"; }

  async onOpen() {
    const c = this.contentEl;
    c.replaceChildren();
    c.classList.add("mlh-view");
    this.profileEl = h("section.profile"); this.timerEl = h("section.timer"); this.grassEl = h("section.grass"); this.wroteEl = h("section.wrote"); this.papersEl = h("section.papers");
    this.page = h(".page", this.profileEl, this.timerEl, this.grassEl, this.wroteEl, this.papersEl);
    c.append(this.page);
    this.drawProfile();
    this.refresh();
    this.sizer = new ResizeObserver(() => { const n = this.fitCols(); if (n && n !== this.cols) this.drawGrass(); });
    this.sizer.observe(this.page);
  }
  async onClose() { this.sizer?.disconnect(); }

  refresh() {
    if (!this.page) return;
    this.today = core.day(Date.now());
    const { tone } = CAST[this.plugin.data.profile.avatar] || CAST.bacon;
    this.page.style.setProperty("--mlh-tone", tone);
    this.page.style.setProperty("--mlh-time", tone === CAST.descartes.tone ? "#e59a1c" : "#3b8fd4");      // 잔디가 파란 인물이면 시간은 주황
    this.drawStats(); this.drawTimer(); this.drawGrass(); this.drawWrote(); this.drawPapers();
  }

  /* --- 프로필 --- */
  drawProfile() {
    const p = this.plugin, me = p.data.profile;
    this.avatarEl = h("button.avatar");
    this.avatarEl.type = "button";
    this.avatarEl.setAttribute("aria-label", "그림 바꾸기");
    this.avatarEl.addEventListener("click", (e) => this.avatarMenu(e));
    this.drawAvatar();
    const field = (key, sel, hint) => {
      const i = h("input." + sel);
      i.type = "text"; i.value = me[key]; i.placeholder = hint; i.spellcheck = false; i.maxLength = 80;
      i.setAttribute("aria-label", hint);
      i.addEventListener("change", () => { p.data.profile[key] = i.value.trim(); p.save(); });
      i.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) i.blur(); });
      return i;
    };
    this.statsEl = h("dl.stats");
    this.profileEl.replaceChildren(this.avatarEl, h(".who", field("name", "name", "이름"), field("bio", "bio", "한 줄 소개"), this.statsEl));
  }
  drawAvatar() {
    const a = this.plugin.data.profile.avatar, c = CAST[a], box = this.avatarEl;
    box.replaceChildren();
    if (!c) { const img = h("img.photo"); img.src = a; img.alt = ""; box.append(img); box.style.background = ""; return; }
    box.style.background = c.bg;
    const face = h("img.face"), shades = h("img.shades");
    face.src = this.plugin.asset(a + ".webp"); shades.src = this.plugin.asset("shades.svg"); face.alt = shades.alt = "";
    Object.assign(face.style, { width: c.w + "em", left: c.x + "em", top: c.y + "em" });
    Object.assign(shades.style, { width: c.g + "em", left: -c.g / 2 + "em", top: -c.g * (3) / 32 + "em", rotate: c.r + "deg" });
    const eyes = h("span.eyes", face, shades);
    box.append(eyes);
  }
  avatarMenu(e) {
    const p = this.plugin, m = new obsidian.Menu();
    const set = (v) => { p.data.profile.avatar = v; p.save(); p.eachHome((x) => { x.drawAvatar(); x.refresh(); }); };
    for (const [id, c] of Object.entries(CAST)) m.addItem((i) => i.setTitle(c.label).setChecked(p.data.profile.avatar === id).onClick(() => set(id)));
    m.addSeparator();
    m.addItem((i) => i.setTitle("내 그림 고르기").setIcon("image").onClick(() => {
      const f = document.createElement("input");
      f.type = "file"; f.accept = "image/*";
      f.addEventListener("change", async () => {
        if (!f.files[0]) return;
        try { set(await squareImage(f.files[0])); } catch (err) { console.error("[review-anything-home]", err); new obsidian.Notice("그림을 못 읽었어요"); }
      });
      f.click();
    }));
    m.showAtMouseEvent(e);
  }
  drawStats() {
    const p = this.plugin, n = [0, 0, 0];
    for (const f of this.app.vault.getMarkdownFiles()) { const s = core.stageOf(f.path); if (s >= 0) n[s]++; }
    const sec = core.secondsByDay(p.sessions()), done = p.reviews(), wrote = p.notes();
    const active = (d) => !!done[d] || !!wrote[d] || sec[d] > 0;
    const row = [["리뷰한 논문", n[2] + "편"], ["읽는 중", n[1] + "편"], ["이번 주 집중", core.span(core.weekSeconds(sec, this.today), true)], ["연속", core.streak(active, this.today) + "일"]];
    this.statsEl.replaceChildren(...row.map(([k, v]) => h(".stat", h("dt", k), h("dd", v))));
  }

  /* --- 타이머 --- */
  drawTimer() {
    const p = this.plugin, t = p.data.timer, running = !!t && t.since != null, free = (t ? t.file : p.data.paper) < 0;
    // 하는 일을 적는 중에는 다시 그리지 않음 (한글 조합과 커서가 끊김)
    const state = [!!t, running, free].join();
    if (this.whatEl?.isConnected && document.activeElement === this.whatEl && state === this.timerState) return;
    this.timerState = state;
    this.avatarEl.classList.toggle("mlh-focus", running);
    this.clockEl = h(".clock");
    this.clockEl.classList.toggle("mlh-still", !running);
    const path = p.data.files[t ? t.file : p.data.paper];
    const paper = button("paper", path ? p.title(path) : t ? "논문 없이 집중" : "논문 고르기", (e) => { if (t) p.openNote(path); else this.paperMenu(e); });
    paper.disabled = !!t && !path;
    this.timerEl.replaceChildren(h(".main", this.clockEl, h(".line", free ? this.whatField() : paper, !t && button("pick", "논문 고르기", (e) => this.paperMenu(e), "chevron-down"))), h(".side", ...(t
      ? [button("go", running ? "잠깐 멈춤" : "계속", () => p.toggle()), button("quiet", "끝내기", () => p.stop())]
      : [button("go", "시작", () => p.begin())])));
    this.tick();
  }
  // 논문 없이 할 때: 하는 일을 적는 칸. 엔터 = 시작
  whatField() {
    const p = this.plugin, i = (this.whatEl = h("input.what"));
    i.type = "text"; i.value = p.data.what; i.placeholder = "무엇을 할까요?"; i.maxLength = 80; i.spellcheck = false;
    i.setAttribute("aria-label", "하는 일");
    i.addEventListener("input", () => { p.data.what = i.value; });
    i.addEventListener("change", () => p.save());
    i.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { i.blur(); if (!p.data.timer) p.begin(); } });
    return i;
  }
  tick() { const t = this.plugin.data.timer; this.clockEl.textContent = core.clock(t ? core.elapsed(t, Date.now()) : 0); }
  paperMenu(e) {
    const p = this.plugin, m = new obsidian.Menu(), cur = p.data.files[p.data.paper];
    const pick = (path) => { p.data.paper = core.fileId(p.data, path); p.save(); p.redraw(); };
    for (const [stage, title] of [[1, "읽는 중"], [0, "예정"]]) {
      const list = p.papers(stage);
      if (!list.length) continue;
      m.addItem((i) => i.setTitle(title).setIsLabel(true));
      for (const f of list) m.addItem((i) => i.setTitle(p.title(f.path)).setChecked(f.path === cur).onClick(() => pick(f.path)));
      m.addSeparator();
    }
    m.addItem((i) => i.setTitle("논문 없이").setChecked(!cur).onClick(() => { pick(null); this.whatEl?.focus(); }));
    m.showAtMouseEvent(e);
  }

  /* --- 잔디 --- */
  fitCols() { return Math.max(0, Math.min(53, Math.floor((this.grassEl.clientWidth - 26) / CELL))); }
  drawGrass() {
    const p = this.plugin, n = (this.cols = this.fitCols());
    if (!n) return;
    const sec = core.secondsByDay(p.sessions()), done = p.reviews(), wrote = p.notes(), cols = core.weeks(this.today, n);
    const grid = h(".grid");
    grid.tabIndex = 0;
    grid.setAttribute("role", "group"); grid.setAttribute("aria-label", "");
    let total = 0;
    cols.forEach((col, x) => col.forEach((d, y) => {
      if (!d) return;
      const reviews = (done[d] || []).length, notes = (wrote[d] || []).length, m = sec[d] || 0, lv = core.level(reviews, m, notes);
      if (lv) total++;
      const cell = h("span.cell");
      cell.dataset.d = d; cell.dataset.lv = lv;
      cell.style.gridArea = `${y + 2} / ${x + 2}`;
      cell.setAttribute("aria-label", core.dayText(d, reviews, m, notes));
      if (d === this.picked) cell.classList.add("mlh-picked");
      grid.append(cell);
    }));
    for (const [x, text] of core.monthLabels(cols)) { const l = h("span.month", text); l.style.gridArea = `1 / ${x + 2}`; grid.append(l); }
    for (const [y, text] of [[1, "월"], [3, "수"], [5, "금"]]) { const l = h("span.week", text); l.style.gridArea = `${y + 2} / 1`; grid.append(l); }
    grid.addEventListener("click", (e) => { const d = e.target.dataset?.d; if (d) this.pick(d === this.picked ? null : d); });
    grid.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const d = this.picked ? core.addDays(this.picked, step) : this.today;
      if (d <= this.today && d >= cols[0][0]) { this.pick(d); this.grassEl.querySelector(".mlh-grid").focus(); }
    });
    this.dayEl = h(".day");
    this.grassEl.replaceChildren(h(".head", h("h2", "잔디"), h("span.note", `${total}일 기록`)), grid, this.dayEl);
    this.drawDay();
  }
  pick(d) { this.picked = d; this.drawGrass(); }
  row(icon, path, text, extra, what) {
    const p = this.plugin, i = h("span.icon"); obsidian.setIcon(i, icon);
    const b = button("link", path ? p.title(path) : what || "논문 없이 집중", () => p.openNote(path));
    b.disabled = !path || !this.app.vault.getAbstractFileByPath(path);
    return h(".row", i, b, text && h("span.note", text), extra);
  }
  drawDay() {
    const p = this.plugin, d = this.picked;
    if (!d) { this.dayEl.remove(); return; }
    const sessions = p.sessions().filter((s) => core.day(s.at) === d), reviews = p.reviews()[d] || [], notes = p.notes()[d] || [];
    this.dayEl.replaceChildren(h("h3", core.dayText(d, reviews.length, sessions.reduce((a, s) => a + s.sec, 0), notes.length)),
      ...sessions.map((s) => this.row("timer", p.data.files[s.file], core.span(s.sec) + (s.live ? ", 재는 중" : ""), !s.live && button("x", "기록 지우기", () => { p.data.sessions.splice(p.data.sessions.indexOf(s), 1); p.save(); p.redraw(); }, "x"), s.what)),
      ...reviews.map((path) => this.row("check", path, "리뷰 완료")),
      ...notes.map((path) => this.row("file-text", path)));
  }

  /* --- 쓴 글과 집중. 함께 = 가운데 선 위로 글자, 아래로 시간. 글, 시간 = 그것만 크게 --- */
  drawWrote() {
    const p = this.plugin, mode = p.data.chart, by = p.written(), all = p.sessions(), sec = core.secondsByDay(all), days = Array.from({ length: BARS }, (_, i) => core.addDays(this.today, i - BARS + 1));
    if (this.bar && !days.includes(this.bar)) this.bar = null;
    const total = (a) => a.reduce((x, n) => x + n, 0), time = (n) => core.span(n, true);
    const sums = days.map((d) => total((by[d] || []).map((x) => x.n))), secs = days.map((d) => sec[d] || 0), focus = total(secs);
    const up = mode === "time" ? secs : sums, max = Math.max(...up), top = up.indexOf(max), low = mode === "both" && focus > 0;
    const most = Math.max(3600, ...secs);      // 아래 막대는 적어도 한 시간을 꽉 찬 길이로
    const say = (i) => (mode === "time" ? `집중 ${time(secs[i])}` : core.num(sums[i]) + (low && secs[i] ? `, 집중 ${time(secs[i])}` : ""));
    const plot = h(".bars");
    plot.tabIndex = 0;
    plot.setAttribute("role", "group"); plot.setAttribute("aria-label", "");
    plot.classList.toggle("mlh-has-pick", !!this.bar);
    plot.classList.toggle("mlh-has-time", low);
    days.forEach((d, i) => {
      const col = h("span.col"), bar = h(mode === "time" ? "span.bar.bar-time" : "span.bar");
      col.dataset.d = d;
      col.setAttribute("aria-label", `${core.dayName(d)}, ${say(i)}`);
      col.classList.toggle("mlh-picked-bar", d === this.bar);
      if (up[i]) { bar.style.height = `max(3px, ${(up[i] / max) * 100}%)`; col.append(bar); }
      if (max && i === top) { const l = h("span.peak", mode === "time" ? time(max) : core.num(max)); l.dataset.side = i < 3 ? "left" : i > BARS - 4 ? "right" : ""; bar.append(l); }
      if (low) { const box = h("span.low"); if (secs[i]) { const b = h("span.time"); b.style.height = `max(3px, ${(secs[i] / most) * 100}%)`; box.append(b); } col.append(box); }
      if ((BARS - 1 - i) % 7 === 0) col.append(h("span.tick", i === BARS - 1 ? "오늘" : core.dayName(d)));
      plot.append(col);
    });
    const pick = (d) => { this.bar = d; this.drawWrote(); };
    plot.addEventListener("click", (e) => { const d = e.target.closest("[data-d]")?.dataset.d; if (d) pick(d === this.bar ? null : d); });
    plot.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const d = this.bar ? core.addDays(this.bar, step) : this.today;
      if (days.includes(d)) { pick(d); this.wroteEl.querySelector(".mlh-bars").focus(); }
    });
    const seg = h(".seg", ...[["both", "함께"], ["text", "글"], ["time", "시간"]].map(([id, text]) => {
      const b = button("seg-btn", text, () => { p.data.chart = id; p.save(); this.drawWrote(); this.wroteEl.querySelector("[aria-pressed=true]").focus({ preventScroll: true }); });
      b.setAttribute("aria-pressed", String(id === mode));
      return b;
    }));
    const sum = h("span.note", `${BARS}일 동안 `, mode !== "time" && h("span.key", core.num(total(sums))), (low || mode === "time") && h("span.key.key-time", time(focus)));
    this.wroteEl.replaceChildren(h(".head.wrote-head", h("h2", "쓴 글과 집중"), sum, seg), plot);
    if (!this.bar) return;
    const notes = mode === "time" ? [] : (by[this.bar] || []).map((x) => this.row("file-text", x.path, core.num(x.n)));
    const done = mode === "text" ? [] : core.tasks(all, this.bar).map((x) => { const r = this.row("timer", p.data.files[x.file], core.span(x.sec) + (x.live ? ", 재는 중" : ""), null, x.what); r.classList.add("mlh-row-time"); return r; });
    this.wroteEl.append(h(".day", h("h3", `${core.dayName(this.bar)}, ${say(days.indexOf(this.bar))}`), ...notes, ...done));
  }

  /* --- 읽는 중인 논문 --- */
  drawPapers() {
    const p = this.plugin, list = p.papers(1), t = p.data.timer, all = p.sessions();
    const rows = list.map((f) => {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter, id = p.data.files.indexOf(f.path);
      const sec = all.reduce((a, s) => a + (s.file === id && id >= 0 ? s.sec : 0), 0);
      const cover = this.app.vault.getAbstractFileByPath(`Attachments/표지/${f.basename}.png`), thumb = h("span.thumb");
      if (cover) { const img = h("img"); img.src = this.app.vault.getResourcePath(cover); img.alt = ""; img.loading = "lazy"; thumb.append(img); }
      const open = h("button.open", thumb, h("span.text", h("span.title", f.basename), h("span.note", [fm?.Conference, sec && core.span(sec, true)].filter(Boolean).join(", "))));
      open.type = "button";
      open.addEventListener("click", () => p.openNote(f.path));
      const here = !!t && id >= 0 && t.file === id, running = here && t.since != null;
      const play = button("play", running ? "잠깐 멈춤" : here ? "계속" : "타이머 시작", () => (here ? p.toggle() : p.begin(f.path)), running ? "pause" : "play");
      return h(".item", open, play);
    });
    this.papersEl.replaceChildren(h(".head", h("h2", "읽는 중")), ...(rows.length ? rows : [h("p.note", "논문 보드에서 카드를 읽는 중으로 옮기면 여기에 나와요.")]));
  }
}

// 가운데를 정사각형으로 잘라 작게 저장 (data.json 안에 들어감)
async function squareImage(file) {
  const bmp = await createImageBitmap(file), s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas");
  c.width = c.height = 240;
  c.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 240, 240);
  return c.toDataURL("image/webp", 0.85);
}

/* ---------- 플러그인 ---------- */
class Home extends (obsidian ? obsidian.Plugin : class {}) {
  async onload() {
    this.data = core.normalize(await this.loadData());
    const seen = this.app.loadLocalStorage(SEEN), t = this.data.timer;      // 이 기기에서 타이머를 마지막으로 본 때
    if (t?.since != null && seen > t.since && Date.now() - seen > 5 * core.MIN) { this.data.timer = core.pause(t, seen); this.away = true; }
    this.registerView(VIEW, (leaf) => new HomeView(leaf, this));
    this.addCommand({ id: "open", name: "홈 열기", icon: "sprout", callback: () => this.openHome() });
    this.addCommand({ id: "timer", name: "타이머: 시작, 잠깐 멈춤", icon: "timer", callback: () => (this.data.timer ? this.toggle() : this.begin(this.activePaper())) });
    this.addCommand({ id: "stop", name: "타이머: 끝내기", icon: "square", checkCallback: (check) => { if (!this.data.timer) return false; if (!check) this.stop(); return true; } });

    this.addRibbonIcon("sprout", "홈 열기", () => this.openHome());
    this.statusEl = this.addStatusBarItem();
    this.statusEl.classList.add("mod-clickable", "mlh-status");
    this.registerDomEvent(this.statusEl, "click", (e) => this.menu(e, this.activePaper()));

    const { workspace, vault, metadataCache } = this.app;
    this.registerEvent(vault.on("rename", (f, old) => { const a = core.rename(this.data, old, f.path), b = core.moved(this.data, old, f.path, core.day(Date.now())); if (a || b) this.save(); this.later(); }));
    this.registerEvent(vault.on("create", (f) => { if (this.ready) this.count(f); this.later(); }));
    this.registerEvent(vault.on("delete", () => this.later()));
    this.registerEvent(metadataCache.on("changed", (f, text) => { if (this.ready) this.count(f, text); if (core.stageOf(f.path) >= 0 || core.isNote(f.path)) this.later(); }));
    this.registerEvent(workspace.on("editor-change", (_, view) => this.wrote(view)));
    this.registerEvent(workspace.on("layout-change", () => this.decorate()));
    this.registerEvent(workspace.on("file-open", () => this.decorate()));
    this.registerEvent(workspace.on("active-leaf-change", () => this.decorate()));
    this.registerInterval(window.setInterval(() => this.tick(), 500));
    workspace.onLayoutReady(() => { this.ready = true; this.decorate(); this.redraw(); this.countAll(); if (this.away) { this.save(); this.sayAway(); } });
    // 켤 때 속성을 아직 다 못 읽었으면 다 읽은 뒤에 한 번 더 그림
    this.registerEvent(metadataCache.on("resolved", () => { if (!this.resolved) { this.resolved = true; this.later(); } }));
  }
  onunload() {
    this.askEl?.remove();
    window.clearTimeout(this.laterTimer);
    if (this.soonTimer) { window.clearTimeout(this.soonTimer); this.save(); }
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) { leaf.view._mlhBtn?.remove(); delete leaf.view._mlhBtn; }
    this.see();
    document.querySelectorAll(".mlh-empty, .mlh-nav").forEach((el) => el.remove());
  }
  // 다른 기기에서 바뀐 기록이 넘어오면 다시 읽음
  async onExternalSettingsChange() {
    this.data = core.normalize(await this.loadData());
    this.eachHome((v) => { v.drawProfile(); });
    this.redraw();
  }

  save() { return this.saveData(this.data); }
  asset(f) { return f === "shades.svg" ? COVER.shades : COVER.cast.find((c) => c.name + ".webp" === f).src; }
  eachHome(fn) { for (const l of this.app.workspace.getLeavesOfType(VIEW)) if (l.view instanceof HomeView && l.view.page) fn(l.view); }
  // 글을 쓰는 동안에는 저장을 30초에 한 번만. 그 사이에 꺼져도 다음에 켤 때 countAll 이 다시 셈
  soon() { this.soonTimer ||= window.setTimeout(() => { this.soonTimer = 0; this.save(); }, 30000); }
  redraw() { this.eachHome((v) => v.refresh()); this.drawStatus(); if (this.data.timer?.since != null) this.askEl?.remove(); }
  later() { if (!this.ready) return; window.clearTimeout(this.laterTimer); this.laterTimer = window.setTimeout(() => this.redraw(), 400); }

  // 별칭이 있으면 별칭으로 (긴 제목 대신)
  title(path) {
    const f = this.app.vault.getAbstractFileByPath(path), a = f && this.app.metadataCache.getFileCache(f)?.frontmatter?.aliases;
    const alias = Array.isArray(a) ? a.find((x) => typeof x === "string" && x) : typeof a === "string" ? a : "";
    return alias || path.split("/").pop().replace(/\.md$/i, "");
  }
  papers(stage) {
    const rank = (f) => { const r = Number(this.app.metadataCache.getFileCache(f)?.frontmatter?.rank); return Number.isFinite(r) ? r : Infinity; };
    return this.app.vault.getMarkdownFiles().filter((f) => core.stageOf(f.path) === stage).sort((a, b) => (rank(a) === rank(b) ? a.basename.localeCompare(b.basename) : rank(a) - rank(b)));
  }
  activePaper() { const f = this.app.workspace.getActiveFile(); return f && core.stageOf(f.path) >= 0 ? f.path : undefined; }
  openNote(path) {
    const f = path && this.app.vault.getAbstractFileByPath(path);
    if (f) return this.app.workspace.getLeaf("tab").openFile(f);
  }
  async openHome(leaf) {
    const { workspace } = this.app, open = workspace.getLeavesOfType(VIEW)[0];
    const to = open || leaf || workspace.getLeaf("tab");
    if (!open) await to.setViewState({ type: VIEW, active: true });
    await workspace.revealLeaf(to);
  }

  /* --- 기록 --- */
  notes() { return core.notesByDay(this.app.vault.getMarkdownFiles()); }
  written() { return core.tokensByDay(this.data, (path) => !!this.app.vault.getAbstractFileByPath(path)); }
  // 노트 하나의 글자을 셈. text 가 없으면 읽어서
  async count(f, text) {
    if (f?.extension !== "md" || f.path === core.TEMPLATE) return false;
    let n;
    try {
      text = core.clean(text ?? (await this.app.vault.cachedRead(f)), f.path.startsWith("논문/") ? this.skip : null);
      n = core.letters(text);
    } catch (err) { console.error("[review-anything-home]", err); return false; }
    if (!core.snap(this.data, f.path, n, core.day(f.stat.ctime), core.day(f.stat.mtime))) return false;
    this.soon(); this.later();
    return true;
  }
  // 켤 때 한 번: 처음 보는 노트와, 꺼져 있는 동안 바뀐 노트
  async countAll() {
    const { vault } = this.app, tpl = vault.getAbstractFileByPath(core.TEMPLATE);
    try { this.skip = new Set((tpl ? await vault.cachedRead(tpl) : "").split("\n").map((l) => l.trim()).filter(Boolean)); } catch (_) { this.skip = new Set(); }
    for (const f of vault.getMarkdownFiles()) await this.count(f);
  }
  // 날마다 리뷰를 끝낸 논문
  reviews() {
    return core.reviewsByDay(this.data, this.papers(2).map((f) => ({ path: f.path, read: this.app.metadataCache.getFileCache(f)?.frontmatter?.read })), (path) => !!this.app.vault.getAbstractFileByPath(path));      // 지운 논문은 안 셈
  }

  sessions() { return core.withLive(this.data, Date.now()); }

  /* --- 타이머 --- */
  // 다른 논문이 돌고 있으면 그건 기록하고 새로 시작
  begin(path) {
    if (this.data.timer) this.stop();
    if (path !== undefined) this.data.paper = core.fileId(this.data, path);
    this.data.timer = core.start(this.data.paper, Date.now());
    this.see(); this.save(); this.redraw();
  }
  toggle() {
    const t = this.data.timer;
    if (!t) return;
    this.data.timer = t.since == null ? core.resume(t, Date.now()) : core.pause(t, Date.now());
    if (this.data.timer.since == null) this.hush();
    this.see(); this.save(); this.redraw();
  }
  stop() {
    const t = this.data.timer;
    if (!t) return;
    const sec = core.record(this.data, t, Date.now());
    this.data.timer = null;
    this.hush();
    this.save(); this.redraw();
    new obsidian.Notice(sec ? `${core.span(sec)} 기록했어요` : "1분이 안 돼서 기록하지 않았어요");
  }
  // 방금 스스로 멈추거나 끝냈으면 10분은 안 물어봄
  hush() { this.quiet = Math.max(this.quiet || 0, Date.now() + 10 * core.MIN); }
  // 타이머 없이 10초 넘게 쓰고 있으면 노트 아래에서 물어봄. 멈춰 둔 채로 써도 같음
  wrote(view) {
    const now = Date.now();
    if (!this.data.ask || this.data.timer?.since != null || now < (this.quiet || 0) || view?.getViewType?.() !== "markdown" || !view.file) return;
    this.writing = core.writing(this.writing, view.file.path, now);
    if (now - this.writing.from >= 10000) this.askTimer(view);
  }
  askTimer(view) {
    if (this.askEl?.isConnected && this.askEl.parentElement === view.containerEl) return;
    this.askEl?.remove();
    const paused = !!this.data.timer, close = () => { this.askEl.remove(); view.editor.focus(); };
    this.askEl = h(".ask", h("span.ask-text", paused ? "타이머가 멈춰 있어요" : "타이머가 꺼져 있어요"),
      button("ask-go", paused ? "계속" : "켜기", () => { close(); if (this.data.timer) this.toggle(); else this.beginNote(view.file.path); }),
      button("ask-no", "안 켜기", () => { close(); this.quiet = Date.now() + 60 * core.MIN; }));
    view.containerEl.append(this.askEl);
  }
  // 논문 노트면 그 논문으로, 아니면 노트 이름을 하는 일로
  beginNote(path) {
    if (core.stageOf(path) >= 0) { this.begin(path); return; }
    this.data.what = this.title(path).slice(0, 80);
    this.begin(null);
  }
  see() { if (this.data.timer?.since != null) this.app.saveLocalStorage(SEEN, (this.seenAt = Date.now())); }
  sayAway() { new obsidian.Notice("자리를 비운 동안 타이머를 멈춰 뒀어요", 8000); }
  tick() {
    const now = Date.now(), awake = performance.now(), last = this.last, t = this.data.timer;
    this.last = { now, awake };
    if (this.lastDay && this.lastDay !== core.day(now)) this.later();      // 자정이 지나면 잔디 한 칸 추가
    this.lastDay = core.day(now);
    if (t?.since == null) return;
    const gone = last ? core.slept(now - last.now, awake - last.awake) : 0;
    if (gone) { this.data.timer = core.pause(t, now - gone); this.save(); this.redraw(); this.sayAway(); return; }
    if (now - (this.seenAt || 0) > 20000) this.see();
    this.eachHome((v) => v.tick());
    const min = Math.floor(core.elapsed(t, now) / core.MIN);
    if (this.lastMin !== undefined && this.lastMin !== min) this.later();      // 1분마다 잔디, 그래프, 합계에 더함
    this.lastMin = min;
    this.drawStatus();
  }

  /* --- 상태 표시줄, 노트 위 버튼, 새 탭 --- */
  drawStatus() {
    const t = this.data.timer, el = this.statusEl, key = !t ? "timer" : t.since == null ? "pause" : "running";
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      const icon = h("span.status-icon");
      obsidian.setIcon(icon, key === "pause" ? "pause" : "timer");
      el.replaceChildren(icon, h("span.status-text"));
      el.setAttribute("aria-label", "타이머"); el.setAttribute("data-tooltip-position", "top");
    }
    el.lastChild.textContent = t ? core.clock(core.elapsed(t, Date.now())) : "";
  }
  menu(e, path) {
    const m = new obsidian.Menu(), t = this.data.timer, other = path && this.data.files[t?.file] !== path;
    if (t) {
      m.addItem((i) => i.setTitle(t.since == null ? "계속" : "잠깐 멈춤").setIcon(t.since == null ? "play" : "pause").onClick(() => this.toggle()));
      m.addItem((i) => i.setTitle("끝내기").setIcon("square").onClick(() => this.stop()));
    }
    if (!t || other) m.addItem((i) => i.setTitle(path ? `${this.title(path)} 시작` : "시작").setIcon("timer").onClick(() => this.begin(path ?? null)));
    m.addSeparator();
    m.addItem((i) => i.setTitle("타이머 없이 쓰면 묻기").setChecked(this.data.ask).onClick(() => { this.data.ask = !this.data.ask; if (!this.data.ask) this.askEl?.remove(); this.save(); }));
    m.addItem((i) => i.setTitle("홈 열기").setIcon("sprout").onClick(() => this.openHome()));
    m.showAtMouseEvent(e);
  }
  decorate() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (!(v instanceof obsidian.MarkdownView)) continue;
      const want = core.stageOf(v.file?.path) >= 0;
      if (want && !v._mlhBtn) v._mlhBtn = v.addAction("timer", "타이머", (e) => (this.data.timer ? this.menu(e, v.file?.path) : this.begin(v.file?.path)));
      else if (!want && v._mlhBtn) { v._mlhBtn.remove(); delete v._mlhBtn; }
    }
    // 파일 목록 맨 위의 "홈"
    const here = !!this.app.workspace.getActiveViewOfType(HomeView);
    for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
      const list = leaf.view.containerEl.querySelector(".nav-files-container");
      if (!list) continue;
      let nav = list.parentElement.querySelector(".mlh-nav");
      if (!nav) {
        const icon = h("span.nav-icon");
        obsidian.setIcon(icon, "sprout");
        nav = h("button.nav", icon, "홈");
        nav.type = "button";
        nav.addEventListener("click", () => this.openHome());
        list.before(nav);
      }
      nav.classList.toggle("mlh-here", here);
    }
    for (const leaf of this.app.workspace.getLeavesOfType("empty")) {
      const list = leaf.view.containerEl.querySelector(".empty-state-action-list"), tpl = list?.querySelector(".text-icon-button");
      if (!tpl || list.querySelector(".mlh-empty")) continue;
      const b = tpl.cloneNode(true), icon = b.querySelector(".text-button-icon"), label = b.querySelector(".text-button-label");
      b.classList.add("mlh-empty"); b.classList.remove("mlnt-action");
      b.querySelectorAll(".empty-state-hotkey").forEach((k) => k.remove());
      if (icon) { icon.replaceChildren(); obsidian.setIcon(icon, "sprout"); }
      if (label) label.textContent = "홈";
      b.onclick = (e) => { e.preventDefault(); this.openHome(leaf); };
      list.append(b);
    }
  }
}

module.exports = Home;
module.exports.core = core;
} },
};
const DESIGN = [
{ id: "bases-notion", name: "보드와 갤러리", desc: "논문 보드와 갤러리 카드 모양", on: true, css: String.raw`
/* 베이스(Bases) 보드·갤러리를 노션처럼 부드럽게.
 * 카드 배치(위치·높이)는 옵시디언이 이 CSS 를 적용한 견본 카드를 재서 계산 → 여백·줄높이를 바꿔도 안 겹침. */

body {
  --nt-text: #37352f;
  --nt-muted: rgba(55, 53, 47, 0.65);
  --nt-faint: rgba(55, 53, 47, 0.3);
  --nt-line: rgba(55, 53, 47, 0.09);
  --nt-card-shadow: 0 0 0 1px rgba(15, 15, 15, 0.06), 0 2px 4px rgba(15, 15, 15, 0.06);
  --nt-card-shadow-hover: 0 0 0 1px rgba(15, 15, 15, 0.08), 0 6px 16px rgba(15, 15, 15, 0.10);

  /* 보드 */
  --bases-kanban-container-padding: 18px 28px 28px;
  --bases-kanban-container-gap: 18px;
  --bases-kanban-column-background: transparent;
  --bases-kanban-column-header-background: transparent;
  --bases-kanban-card-background: var(--background-primary);
  --bases-kanban-card-radius: 10px;
  --bases-kanban-card-shadow: var(--nt-card-shadow);
  --bases-kanban-card-shadow-hover: var(--nt-card-shadow-hover);
  --bases-kanban-line-height: 26px;
  --bases-kanban-cover-background: #f7f6f3;

  /* 갤러리 */
  --bases-cards-radius: 10px;
  --bases-cards-shadow: var(--nt-card-shadow);
  --bases-cards-shadow-hover: var(--nt-card-shadow-hover);
  --bases-cards-line-height: 26px;
  --bases-cards-cover-background: #f7f6f3;
}
.theme-dark {
  --nt-text: rgba(255, 255, 255, 0.86);
  --nt-muted: rgba(255, 255, 255, 0.55);
  --nt-faint: rgba(255, 255, 255, 0.25);
  --nt-line: rgba(255, 255, 255, 0.08);
  --nt-card-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07);
  --nt-card-shadow-hover: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 6px 16px rgba(0, 0, 0, 0.35);
  --bases-kanban-card-background: #252525;
  --bases-cards-background: #252525;
  --bases-kanban-cover-background: #2f2f2f;
  --bases-cards-cover-background: #2f2f2f;
}

/* ---- 칸 ---- */
.bases-kanban-column { border-color: transparent; }
.bases-kanban-column-header { padding: 4px 2px 10px; }
.bases-kanban-column-header .bases-group-property { display: none; }
.bases-kanban-column-count { color: var(--nt-faint); font-size: 13px; }

/* 칸 제목 = 노션 상태 알약 (●  To Read) */
.bases-kanban-column-header .bases-group-value {
  --nt-pill-bg: rgba(227, 226, 224, 0.7);
  --nt-pill-fg: #32302c;
  --nt-pill-dot: #91918e;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px 2px 8px;
  border-radius: 999px;
  background: var(--nt-pill-bg);
  color: var(--nt-pill-fg);
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
}
.bases-kanban-column-header .bases-group-value::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--nt-pill-dot);
  flex-shrink: 0;
}
/* 칸 순서대로 회색 · 갈색 · 주황 (노션 To Read / Reading / Reviewed) */
.bases-kanban-column:nth-child(2) .bases-group-value { --nt-pill-bg: #eee0da; --nt-pill-fg: #44312a; --nt-pill-dot: #a27763; }
.bases-kanban-column:nth-child(3) .bases-group-value { --nt-pill-bg: #fadec9; --nt-pill-fg: #49290e; --nt-pill-dot: #d9730d; }
.theme-dark .bases-kanban-column-header .bases-group-value { --nt-pill-bg: #373737; --nt-pill-fg: rgba(255,255,255,.85); --nt-pill-dot: #9b9b9b; }
.theme-dark .bases-kanban-column:nth-child(2) .bases-group-value { --nt-pill-bg: #4a3328; --nt-pill-dot: #b48a73; }
.theme-dark .bases-kanban-column:nth-child(3) .bases-group-value { --nt-pill-bg: #5c3b23; --nt-pill-dot: #e2883b; }

/* ---- 카드 ---- */
.bases-kanban-card,
.bases-cards-item {
  padding: 12px 14px 12px;        /* 옆 여백 (옵시디언 기본은 0 → 글자가 테두리에 붙음) */
  color: var(--nt-text);
  transition: box-shadow 160ms ease, background-color 160ms ease;
}
.bases-kanban-card:hover,
.bases-cards-item:hover { background-color: var(--background-primary-alt); }

/* 표지: 위 모서리 둥글게(카드가 잘라 줌) + 아래 가는 선 */
.bases-kanban-card-cover,
.bases-cards-cover { border-bottom: 1px solid var(--nt-line); }

/* 제목 */
.bases-kanban-card-property.mod-title .bases-kanban-card-line,
.bases-cards-property.mod-title .bases-cards-line {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--nt-text);
}

/* 속성 값: 이름 숨기고 값만, 작고 부드럽게 */
.bases-kanban-card-label,
.bases-cards-label { display: none; }
.bases-kanban-card-property:not(.mod-title) .bases-kanban-card-line,
.bases-cards-property:not(.mod-title) .bases-cards-line {
  font-size: 13px;
  color: var(--nt-muted);
}
.bases-kanban-card-line:empty::before,
.bases-kanban-card-line .value-list-container:empty::before,
.bases-cards-line:empty::before,
.bases-cards-line .value-list-container:empty::before { color: var(--nt-faint); opacity: 0.5; }

/* 태그: 노션 파스텔 알약, 순서대로 색 */
.bases-kanban-card .multi-select-pill,
.bases-cards-item .multi-select-pill {
  --pill-radius: 4px;
  --pill-border-width: 0;
  --pill-weight: 400;
  --pill-padding-x: 6px;
  --pill-padding-y: 2px;
  --pill-background: #e3e2e0;
  --pill-background-hover: #e3e2e0;
  --pill-color: #32302c;
  --pill-color-hover: #32302c;
  --pill-decoration: none;
  --pill-decoration-hover: none;
  font-size: 12.5px;
}
.bases-kanban-card .multi-select-pill:nth-child(6n+1), .bases-cards-item .multi-select-pill:nth-child(6n+1) { --pill-background: #fdecc8; --pill-background-hover: #fdecc8; --pill-color: #402c1b; --pill-color-hover: #402c1b; }
.bases-kanban-card .multi-select-pill:nth-child(6n+2), .bases-cards-item .multi-select-pill:nth-child(6n+2) { --pill-background: #ffe2dd; --pill-background-hover: #ffe2dd; --pill-color: #5d1715; --pill-color-hover: #5d1715; }
.bases-kanban-card .multi-select-pill:nth-child(6n+3), .bases-cards-item .multi-select-pill:nth-child(6n+3) { --pill-background: #eee0da; --pill-background-hover: #eee0da; --pill-color: #442a1e; --pill-color-hover: #442a1e; }
.bases-kanban-card .multi-select-pill:nth-child(6n+4), .bases-cards-item .multi-select-pill:nth-child(6n+4) { --pill-background: #dbeddb; --pill-background-hover: #dbeddb; --pill-color: #1c3829; --pill-color-hover: #1c3829; }
.bases-kanban-card .multi-select-pill:nth-child(6n+5), .bases-cards-item .multi-select-pill:nth-child(6n+5) { --pill-background: #d3e5ef; --pill-background-hover: #d3e5ef; --pill-color: #183347; --pill-color-hover: #183347; }
.bases-kanban-card .multi-select-pill:nth-child(6n+6), .bases-cards-item .multi-select-pill:nth-child(6n+6) { --pill-background: #e8deee; --pill-background-hover: #e8deee; --pill-color: #412454; --pill-color-hover: #412454; }
.theme-dark .bases-kanban-card .multi-select-pill,
.theme-dark .bases-cards-item .multi-select-pill {
  --pill-background: #373737; --pill-background-hover: #373737;
  --pill-color: rgba(255,255,255,.82); --pill-color-hover: rgba(255,255,255,.82);
}
` },
{ id: "callout", name: "콜아웃", desc: "둥근 상자와 아이콘", on: true, css: String.raw`
/* 콜아웃 — 부드러운 상자 + 아이콘 칩
   - [!열] (review-anything-columns) 은 상자가 없는 콜아웃이라 제외
   - 웹 게시도 이 스니펫을 그대로 씀 */
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) {
  --co-chip: 26px;
  --co-gap: 11px;
  padding: 16px 20px 17px 16px;
  border-radius: 12px;
  border: 0;
  background-color: color-mix(in oklch, var(--callout-color) 6%, transparent);
}
.theme-dark .callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) {
  background-color: color-mix(in oklch, var(--callout-color) 11%, transparent);
}

/* 제목: 색 칩 안의 아이콘 + 진한 글씨 */
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title {
  gap: var(--co-gap);
  align-items: center;
  min-height: var(--co-chip);
  line-height: 1.5;
  color: var(--h2-color);
}
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-icon {
  width: var(--co-chip); height: var(--co-chip);
  justify-content: center;
  border-radius: 8px;
  background: color-mix(in oklch, var(--callout-color) 16%, transparent);
  color: var(--callout-color);
}
.theme-dark .callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-icon {
  background: color-mix(in oklch, var(--callout-color) 24%, transparent);
}
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-icon::after { content: none; }
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-icon .svg-icon { width: 16px; height: 16px; color: inherit; stroke-width: 2.2px; }
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-fold { color: var(--text-faint); }
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-title > .callout-fold .svg-icon { width: 16px; height: 16px; }

/* 본문: 제목 글자와 같은 줄에서 시작 */
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-content {
  padding-left: calc(var(--co-chip) + var(--co-gap));
  line-height: 1.75;
}
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-content > :first-child { margin-top: 4px; }
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-content > :last-child { margin-bottom: 0; }
/* 목록: Obsidian 은 li 에도 들여쓰기가 있어 두 번 밀림 → 한 번만 */
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-content > :is(ul, ol) { padding-left: 22px; }
.callout:not([data-callout="열"], [data-callout="cols"], [data-callout="columns"]) > .callout-content > :is(ul, ol) > li { margin-block: .25rem; margin-inline-start: 0; }

/* 부록 전용 [!appendix]- : 얇은 테두리, 제목 줄만 회색 띠, 내용은 바탕색
   (.callout 을 두 번 쓴 건 위의 어두운 모드 규칙보다 우선하게 하려고) */
.callout.callout[data-callout="appendix"] { --co-icon: 18px; --co-gap: 9px; margin-block: 8px; padding: 0; background-color: transparent; }
.callout.callout[data-callout="appendix"] > .callout-title { min-height: 0; color: var(--text-normal); }
.callout.callout[data-callout="appendix"] > .callout-title > .callout-title-inner { font-weight: 600; }
.callout.callout[data-callout="appendix"] > .callout-title:has(> .callout-fold) > .callout-icon { display: none; }
.callout.callout[data-callout="appendix"] > .callout-title > .callout-fold { padding: 0; color: var(--text-faint); }
.callout.callout[data-callout="appendix"] > .callout-title > .callout-fold::after { content: none; }
.callout.callout[data-callout="appendix"] > .callout-title > .callout-fold .svg-icon { width: 18px; height: 18px; }
.callout.callout[data-callout="appendix"] > .callout-title > .callout-fold { order: -1; }
.callout.callout[data-callout="appendix"] { border: 1px solid var(--background-modifier-border); border-radius: 10px; }
.callout.callout[data-callout="appendix"] > .callout-title { padding: 14px 16px 14px 14px; background-color: var(--background-secondary); }
.callout.callout[data-callout="appendix"] > .callout-content { border-top: 1px solid var(--background-modifier-border); }
.callout.callout[data-callout="appendix"] > .callout-content { padding: 12px 20px 18px; }
.callout.callout[data-callout="appendix"] > .callout-title:hover { background-color: color-mix(in srgb, var(--text-normal) 9%, var(--background-primary)); }

/* 편집기: 콜아웃 사이의 빈 줄(지우면 두 콜아웃이 합쳐짐)이 한 줄 높이로 보여 너무 벌어짐 → 8px 로 줄임.
   빈 줄에 글을 쓰면 원래 높이로 돌아옴. 바깥 여백은 0 (옵시디언도 편집기에서는 0) */
.markdown-source-view.mod-cm6 .callout.callout[data-callout="appendix"] { margin-block: 0; }
.cm-callout:has(> .markdown-rendered > .callout[data-callout="appendix"]) + .cm-line:has(> br:only-child):has(+ .cm-callout > .markdown-rendered > .callout[data-callout="appendix"]) {
  height: 8px; min-height: 0; line-height: 8px; padding-block: 0;
}
` },
{ id: "dark", name: "다크 모드", desc: "바탕을 거의 검게", on: true, css: String.raw`
/* dark: 모던 다크 (Linear, Vercel 느낌)
   - 바탕은 거의 검정, 사이드바는 한 단계 더 어둡게
   - 파란 끼 있는 회색(Tailwind gray) 대신 중성 회색(zinc)
   - 선은 아주 옅게, 칸 구분은 색 차이로
   - 다크에서만 적용 (라이트는 그대로). body.theme-dark 라서 다른 스니펫의 .theme-dark 보다 우선 */

body.theme-dark {
  /* 바탕 */
  --background-primary: #111113;
  --background-primary-alt: #17171a;
  --background-secondary: #0c0c0e;
  --background-secondary-alt: #141416;
  --titlebar-background: #0c0c0e;
  --titlebar-background-focused: #0c0c0e;
  --tab-container-background: #0c0c0e;
  --ribbon-background: #0c0c0e;
  --ribbon-background-collapsed: #111113;

  /* 선, 눌림 */
  --background-modifier-border: #222226;
  --background-modifier-border-hover: #2e2e33;
  --background-modifier-border-focus: #3f3f46;
  --background-modifier-hover: rgba(255, 255, 255, .045);
  --background-modifier-active-hover: rgba(255, 255, 255, .07);
  --background-modifier-form-field: #17171a;
  --divider-color: #1c1c20;
  --tab-outline-color: #1c1c20;
  --interactive-normal: #1b1b1e;
  --interactive-hover: #242428;
  --scrollbar-thumb-bg: rgba(255, 255, 255, .08);
  --scrollbar-active-thumb-bg: rgba(255, 255, 255, .16);

  /* 글자: 중성 회색 */
  --text-normal: #d4d4d8;
  --text-muted: #a1a1aa;
  --text-faint: #6b6b73;
  --h1-color: #fafafa;
  --h2-color: #f4f4f5;
  --h3-color: #f4f4f5;
  --h4-color: #f4f4f5;
  --h5-color: #f4f4f5;
  --h6-color: #a1a1aa;
  --inline-title-color: #fafafa;
  --bold-color: #e4e4e7;
  --link-color: #e4e4e7;
  --link-external-color: #e4e4e7;

  /* 형광펜: 기본 노랑 40% 는 검정 위에서 탁한 올리브색 → 호박색을 옅게 + 글자를 따뜻한 흰색으로 */
  --text-highlight-bg-rgb: 234, 179, 8;
  --text-highlight-bg: rgba(var(--text-highlight-bg-rgb), .26);
  --highlight-background: var(--text-highlight-bg);   /* fonts.css 의 편집 화면 <mark> 용 */
  --mark-text: #fef3c7;

  /* 인용, 구분선, 글머리표 */
  --blockquote-border-color: #2a2a2f;
  --hr-color: #232327;
  --list-marker-color: #52525b;

  /* 노션식 base 카드 */
  --nt-line: rgba(255, 255, 255, .06);
  --nt-card-shadow: 0 0 0 1px rgba(255, 255, 255, .06);
  --nt-card-shadow-hover: 0 0 0 1px rgba(255, 255, 255, .11), 0 8px 24px rgba(0, 0, 0, .5);
  --bases-kanban-card-background: #17171a;
  --bases-cards-background: #17171a;
  --bases-kanban-cover-background: #1e1e22;
  --bases-cards-cover-background: #1e1e22;
}

/* 형광펜 글자: 읽기 화면, 편집 화면 둘 다 */
body.theme-dark .markdown-rendered mark,
body.theme-dark .markdown-source-view mark,
body.theme-dark .cm-s-obsidian span.cm-highlight {
  color: var(--mark-text);
  border-radius: 3px;
}
body.theme-dark .markdown-rendered mark strong,
body.theme-dark .cm-s-obsidian span.cm-highlight.cm-strong { color: #fffbeb; }

/* 표 선 */
body.theme-dark .markdown-rendered th,
body.theme-dark .markdown-rendered td { border-color: #27272a; }

/* 글머리표 (fonts.css 의 연회색은 다크에서 너무 밝음) */
body.theme-dark .markdown-rendered ul > li::marker { color: #52525b; }
body.theme-dark .markdown-rendered ol > li::marker { color: #71717a; }

/* 인라인 코드 */
body.theme-dark .markdown-rendered :not(pre) > code,
body.theme-dark .cm-s-obsidian span.cm-inline-code {
  background: #1c1c20; color: #e4e4e7; border-color: #2e2e33;
}

/* 코드 블록: 바탕보다 살짝 어둡게 + 옅은 테두리 */
body.theme-dark .markdown-rendered pre,
body.theme-dark .markdown-source-view.mod-cm6 .HyperMD-codeblock { --code-background: #0b0b0d; }
body.theme-dark .markdown-source-view.mod-cm6 .HyperMD-codeblock { background: #0b0b0d; }
body.theme-dark .markdown-rendered pre { box-shadow: inset 0 0 0 1px #1f1f23; }

/* 활성 탭: 바탕과 같은 색으로 붙어 보이게 */
body.theme-dark .workspace-tab-header.is-active { background-color: var(--background-primary); }
` },
{ id: "fold", name: "제목 접기", desc: "접기 화살표 항상 표시", on: true, css: String.raw`
/* 제목 접기 — 누르기 쉽게
   - 화살표를 항상 옅게 보여 주고, 누르는 자리를 넓힘 (기본은 마우스를 올려야 보임)
   - 접힌 제목은 화살표가 진함. 뒤의 … 는 옵시디언 기본 모양 그대로
   - 단축키 ⌘. = 커서가 있는 제목 접기·펴기 (hotkeys.json) */
.markdown-source-view.mod-cm6 .HyperMD-header .cm-fold-indicator .collapse-indicator,
.markdown-preview-view :is(h1, h2, h3, h4, h5, h6) > .heading-collapse-indicator {
  opacity: .75;
  padding-inline: 6px;
  border-radius: 6px;
  cursor: pointer;
  transition: opacity .12s ease, background-color .12s ease;
}
.markdown-source-view.mod-cm6 .HyperMD-header .cm-fold-indicator .collapse-indicator:hover,
.markdown-preview-view :is(h1, h2, h3, h4, h5, h6) > .heading-collapse-indicator:hover {
  opacity: 1;
  background-color: var(--background-modifier-hover);
}
.markdown-source-view.mod-cm6 .HyperMD-header .cm-fold-indicator.is-collapsed .collapse-indicator,
.markdown-preview-view .is-collapsed > .heading-collapse-indicator { opacity: 1; }

.markdown-source-view.mod-cm6 .HyperMD-header .cm-fold-indicator .collapse-indicator svg.svg-icon,
.markdown-preview-view .heading-collapse-indicator svg.svg-icon { width: 14px; height: 14px; }
.markdown-preview-view .heading-collapse-indicator { margin-inline-start: -27px; }
` },
{ id: "fonts", name: "글꼴과 본문", desc: "카카오 큰글씨(따로 설치해야 함), 줄간격", on: true, css: String.raw`
/* fonts: 카카오테크 블로그(tech.kakao.com) 조합
   - 전부 카카오 큰글씨 (Kakao Big Sans), 없으면 Pretendard
   - 본문 16px / 줄간격 1.75 / 회색 본문 + 진한 제목
   - 헤딩: 28 / 24 / 20px, 굵게, 장식 없음
   - 코드: Monaco */

body {
  --font-text-theme: "Kakao Big Sans", "Pretendard", "Apple SD Gothic Neo", sans-serif;
  --font-interface-theme: "Kakao Big Sans", "Pretendard", "Apple SD Gothic Neo", sans-serif;
  --font-monospace-theme: Monaco, Consolas, "Andale Mono", "D2Coding", monospace;

  --font-text-size: 16px;
  --line-height-normal: 1.75;

  --h1-size: 1.75em;  --h1-weight: 700;  --h1-line-height: 1.3;   /* 28px */
  --h2-size: 1.5em;   --h2-weight: 700;  --h2-line-height: 1.35;  /* 24px */
  --h3-size: 1.25em;  --h3-weight: 700;  --h3-line-height: 1.6;   /* 20px */
  --h4-size: 1.1em;   --h4-weight: 700;
  --h5-size: 1.0em;   --h5-weight: 700;
  --h6-size: 0.9em;   --h6-weight: 700;

  --inline-title-size: 35px;            /* 카카오테크 글 제목 크기 */
  --inline-title-line-height: 1.25;
  --inline-title-weight: 700;
}

/* 색: 본문은 회색, 제목은 진하게 (라이트 = 카카오테크 그대로) */
.theme-light {
  --text-normal: #374151;
  --h1-color: #000000;
  --h2-color: #111827;
  --h3-color: #111827;
  --h4-color: #111827;
  --h5-color: #111827;
  --h6-color: #4b5563;
  --inline-title-color: #000000;
  --bold-color: #374151;
  --link-color: #333333;
  --link-external-color: #333333;
}
.theme-dark {
  --text-normal: #d1d5db;
  --h1-color: #ffffff;
  --h2-color: #f3f4f6;
  --h3-color: #f3f4f6;
  --h4-color: #f3f4f6;
  --h5-color: #f3f4f6;
  --h6-color: #9ca3af;
  --inline-title-color: #ffffff;
  --bold-color: #e5e7eb;
  --link-color: #e5e7eb;
  --link-external-color: #e5e7eb;
}

/* 헤딩 간격: 위 28px, 아래 14px */
.markdown-rendered h2, .markdown-rendered h3, .markdown-rendered h4 {
  margin-top: 28px;
  margin-bottom: 14px;
}

/* 문단 간격 */
.markdown-rendered p { margin-block: 14px; }

/* 편집 모드에서 # 기호 흐리게 */
.cm-formatting-header { opacity: .35; }

/* 카카오테크와 다르게 보이던 원인 보정
   1) Obsidian 기본 헤딩/제목 자간이 음수(-0.015em)라 글자가 붙어 보임 → normal
   2) Obsidian 은 글자 안티앨리어싱 방식이 달라 굵기가 다르게 보일 수 있음 → auto */
.inline-title,
.markdown-rendered h1, .markdown-rendered h2, .markdown-rendered h3,
.markdown-rendered h4, .markdown-rendered h5, .markdown-rendered h6,
.HyperMD-header, .HyperMD-header .cm-header {
  letter-spacing: normal !important;
}
body { -webkit-font-smoothing: auto; }

/* ---------- 제목: 논문/카카오테크처럼 가운데 ---------- */
.inline-title {
  text-align: center;
  margin-top: 0.6em;
  margin-bottom: 0.3em;
}
/* 제목 아래 속성(날짜·태그 등)은 작고 흐리게, 가운데 */
.markdown-source-view .metadata-container,
.markdown-preview-view .metadata-container {
  --metadata-label-font-size: 12px;
  --metadata-input-font-size: 13px;
  max-width: none;          /* 노션처럼 본문 폭 그대로, 왼쪽 정렬 */
  margin: 0 0 2em;
  text-align: left;
  color: var(--text-muted);
}
.metadata-container .metadata-add-button,
.metadata-container .metadata-properties { justify-content: flex-start; text-align: left; margin-left: 0; }
.metadata-properties-heading { display: none; }   /* "속성" 글자 숨김 */

/* ---------- 이미지: 노션처럼 ---------- */
.image-embed:not([alt^="left"]):not([alt^="right"]) > img:not(.emoji) {
  display: block;
  margin: 1.2em auto;
  max-width: 100%;
  border-radius: 6px;
}

/* ---------- 본문 요소: 카카오테크 스타일 ---------- */

/* 링크: 진한 회색 + 밑줄 */
.markdown-rendered a, .cm-s-obsidian .cm-hmd-internal-link, .cm-s-obsidian .cm-link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* 인용문: 왼쪽 회색 4px 선, 기울임, 진한 글씨 */
body { --blockquote-border-thickness: 4px; --blockquote-border-color: #e5e7eb; --blockquote-font-style: italic; }
.theme-dark { --blockquote-border-color: #374151; }
.markdown-rendered blockquote {
  margin: 1rem 0;
  padding-left: 16px;
  color: var(--h2-color);
  line-height: 1.75;
}

/* 목록: 들여쓰기 1.6em (게시 사이트와 같음), 항목 간격 0.5rem, 글머리표 연회색 / 번호 회색
   옵시디언은 항목(li)에도 들여쓰기가 있어 두 번 밀림 → 항목 쪽은 0 (클래스를 두 번 쓴 건 기본 규칙보다 우선하게 하려고) */
.markdown-rendered ul, .markdown-rendered ol { padding-left: 1.6em; margin: 1rem 0; }
.markdown-rendered li { margin: .5rem 0; }
.markdown-rendered.markdown-rendered :is(ul, ol) > li { margin-inline-start: 0; }
.markdown-rendered ul > li::marker { color: #d1d5db; }
.markdown-rendered ol > li::marker { color: #6b7280; }
body { --list-marker-color: #d1d5db; --list-bullet-size: .35em; }
/* 편집 화면: '1. ' 입력해도 줄이 오른쪽으로 밀리지 않게 (기본 .75em 들여쓰기 제거) */
.markdown-source-view.is-live-preview { --list-indent-editing: 0; --indentation-guide-editing-indent: .1em; }

/* 구분선 */
body { --hr-color: #e5e7eb; }
.theme-dark { --hr-color: #374151; }
.markdown-rendered hr { margin: 1rem 0; }

/* 인라인 코드: 회색 알약 모양 */
body { --code-size: .85em; }
.markdown-rendered :not(pre) > code, .cm-s-obsidian span.cm-inline-code {
  background: #dddddd;
  color: #374151;
  border: 1px solid #bcbec0;
  border-radius: 20px;
  padding: 2px 5px;
}
.theme-dark .markdown-rendered :not(pre) > code,
.theme-dark .cm-s-obsidian span.cm-inline-code {
  background: #2a2f38; color: #e5e7eb; border-color: #3f4652;
}

/* 코드 블록: GitHub 다크 (라이트 테마에서도 어둡게) */
.markdown-rendered pre, .markdown-source-view.mod-cm6 .HyperMD-codeblock {
  --code-background: #161b22;
  --code-normal: #c9d1d9;
}
.markdown-rendered pre { border-radius: 6px; margin: 1.5rem 0; padding: 1em; }
.markdown-rendered pre code { background: none; border: 0; padding: 0; }
/* 코드 블록 안 글씨 12px (인라인 코드는 그대로) */
.markdown-rendered pre, .markdown-rendered pre code { font-size: 12px; }
.markdown-source-view.mod-cm6 .HyperMD-codeblock { font-size: 12px; }
body {
  --code-comment: #8b949e; --code-keyword: #ff7b72; --code-string: #a5d6ff;
  --code-function: #d2a8ff; --code-value: #79c0ff; --code-property: #79c0ff;
  --code-tag: #7ee787; --code-operator: #ff7b72; --code-important: #ffa657; --code-punctuation: #c9d1d9;
}
.markdown-source-view.mod-cm6 .HyperMD-codeblock { background: #161b22; color: #c9d1d9; }

/* 표: 색 없이 선만, 가운데 정렬 */
.markdown-rendered table { font-size: 14px; border-collapse: collapse; margin: 1rem auto; }
.markdown-rendered th {
  background: transparent; font-weight: 700;
  text-align: center; padding: 4px 8px 12px;
  border: 1px solid #d1d5db;
}
.markdown-rendered td {
  text-align: center; padding: 8px;
  border: 1px solid #e5e7eb;
}
.theme-dark .markdown-rendered th { border-color: #374151; }
.theme-dark .markdown-rendered td { border-color: #374151; }

/* ---------- 제목 영역 / 본문 영역 구분 (노션처럼 여백만) ---------- */
.markdown-source-view.mod-cm6 .cm-contentContainer { margin-top: 1.6em; }
.markdown-preview-view .mod-header { margin-bottom: 2.4em; }
.inline-title { padding-top: 0.8em; }


/* 편집 화면의 <mark> 태그도 == 형광펜과 같은 색 */
.markdown-source-view mark { background-color: var(--highlight-background); color: var(--text-normal); }

/* 태그·속성 알약에서 g, y, p 아래가 잘리는 것 보정
   Obsidian 이 글자 상자를 line-height 1 + overflow hidden 으로 두는데
   Kakao Big Sans 는 꼬리가 그 밖으로 나감. 안쪽 여백을 주고 같은 만큼 빼서
   알약 크기는 그대로, 보이는 영역만 넓힘 */
.multi-select-pill-content {
  padding-block: .25em;
  margin-block: -.25em;
}
` },
{ id: "image-center", name: "그림 가운데", desc: "본문 그림 가운데 정렬", on: true, css: String.raw`
/* 본문에 넣은 이미지는 기본 가운데 (노션처럼). 폭은 ![[그림.png|400]] 의 숫자 (Obsidian 기본).
   열·콜아웃·인용 안의 이미지는 건드리지 않음. */

/* 편집 화면(라이브 미리보기) ①: 이미지가 줄 안에 그려질 때 → 그 줄을 가운데 정렬 */
.markdown-source-view.mod-cm6 .cm-line:not(.HyperMD-quote):has(> .internal-embed.image-embed) {
  text-align: center;
}

/* 편집 화면 ②: 이미지가 줄 대신 블록으로 그려질 때 (폭 = 이미지, margin 0 !important) → 좌우 auto */
.markdown-source-view.mod-cm6 .cm-content > .internal-embed.image-embed {
  margin-left: auto !important;
  margin-right: auto !important;
}

/* 읽기 화면: 본문 문단의 이미지만 (콜아웃·열·인용 안 제외) */
.markdown-rendered .internal-embed.image-embed:not(.callout .internal-embed, blockquote .internal-embed) {
  display: flex;
  justify-content: center;
}

/* 머메이드 그림: 본문 폭보다 작으면 가운데 (옵시디언 기본은 왼쪽). 편집, 읽기 화면 둘 다 */
.mermaid > svg.pele {
  display: block;
  margin-inline: auto;
}
` },
{ id: "page-view", name: "본문 폭", desc: "A4에서 여백을 뺀 폭", on: true, css: String.raw`
/* page-view: 본문 폭을 PDF(A4) 본문 폭에 맞춤 (쪽 넘어가는 점선은 뺌)
   - 본문 폭을 PDF 본문 폭(A4 - 여백)과 같게 맞춰서 화면 줄바꿈 = PDF 줄바꿈
   - 강제 쪽 나눔: <div class="page-break"></div>
   - 노트 하나만 끄려면 properties 에  cssclasses: [no-page]  */

body {
  --page-h: 297mm;
  --page-w: 210mm;
  --page-m: 20mm;
  --page-body-h: calc(var(--page-h) - 2 * var(--page-m));
}
.theme-light { --page-cut-color: rgba(0, 0, 0, .55); }
.theme-dark  { --page-cut-color: rgba(255, 255, 255, .6); }

@media screen {
  .markdown-preview-view:not(.no-page),
  .markdown-source-view.mod-cm6:not(.no-page) {
    --file-line-width: calc(var(--page-w) - 2 * var(--page-m));
  }

  /* 강제 쪽 나눔 표시 */
  .page-break {
    margin: 1.5em 0;
    border-top: 2px dashed var(--text-faint);
    height: 0;
    text-align: center;
  }
  .page-break::after {
    content: "쪽 나눔";
    position: relative; top: -0.75em;
    padding: 0 .6em;
    font-size: .75em;
    color: var(--text-faint);
    background: var(--background-primary);
  }
}

/* ---------- PDF 내보내기: 잘림 방지 ---------- */
@media print {
  @page { size: A4; margin: 20mm; }
  .page-break { break-after: page; page-break-after: always; border: 0; height: 0; }
  .page-break::after { content: none; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  img, figure, table, pre, blockquote, .callout, .math-block,
  .mermaid, svg, li { break-inside: avoid; page-break-inside: avoid; }
  p { orphans: 3; widows: 3; }
}
` },
{ id: "hide-attachments", name: "Attachments 폴더 숨기기", desc: "파일 목록에서만 숨김. 파일은 그대로", on: false, css: String.raw`
.nav-folder:has(> .nav-folder-title[data-path="Attachments"]),
.tree-item:has(> .tree-item-self[data-path="Attachments"]) { display: none; }
` },
];
const STARTER = {
  "논문/논문 목록.base": "filters:\n  and:\n    - file.inFolder(\"논문\")\n    - file.ext == \"md\"\n    - file.basename != \"Review Temp\"\nformulas:\n  cover: '\"Attachments/표지/\" + file.basename + \".png\"'\nproperties:\n  note.status:\n    displayName: 상태\n  file.name:\n    displayName: 논문\n  note.aliases:\n    displayName: 약칭\n  note.Conference:\n    displayName: 학회\n  note.read:\n    displayName: 읽은 날\n  note.year:\n    displayName: 연도\nviews:\n  - type: kanban\n    name: 상태\n    groupBy:\n      property: status\n      direction: ASC\n    groupOrder:\n      - To Read\n      - Reading\n      - Reviewed\n    order:\n      - file.name\n      - aliases\n      - tags\n      - Conference\n      - read\n    sort:\n      - property: rank\n        direction: ASC\n      - property: read\n        direction: DESC\n    columnWidth: 300\n    image: formula.cover\n    imageAspectRatio: 0.525\n  - type: cards\n    name: 갤러리\n    order:\n      - file.name\n      - aliases\n      - Conference\n      - status\n    sort:\n      - property: year\n        direction: DESC\n    image: formula.cover\n    imageAspectRatio: 0.525\n    cardSize: 260\n  - type: list\n    name: 목록\n    order:\n      - file.name\n      - aliases\n      - Conference\n      - year\n    sort:\n      - property: year\n        direction: DESC\n  - type: kanban\n    name: 학회\n    groupBy:\n      property: Conference\n      direction: ASC\n    order:\n      - file.name\n      - aliases\n      - tags\n      - status\n    sort:\n      - property: year\n        direction: DESC\n    columnWidth: 280\n    image: formula.cover\n    imageAspectRatio: 0.525\n  - type: table\n    name: all\n    order:\n      - file.name\n      - status\n      - aliases\n      - tags\n      - Conference\n      - year\n      - dataset\n      - read\n    sort:\n      - property: year\n        direction: DESC\n",
  "논문/Review Temp.md": "---\naliases:\ntags:\nyear:\nConference:\npaper link:\nread:\ndataset:\n---\n## TL;DR\n\n## Background\n\n## Problem\n\n## Observation\n\n## Solution\n\n## Method\n\n## Experiment\n\n## Result\n\n## Q&A\n\n## Limitations\n\n\n",
};
const CHANGELOG = [
  {"version":"1.1.0","date":"2026-12-27","notes":["추가: 홈 화면","추가: 집중 타이머","추가: 타이머 묻기","추가: 잔디와 그래프","수정: 수식 형광펜","수정: 머메이드 그림","수정: 패치노트 창"],"pages":[{"name":"홈 화면","tag":"추가","art":"home","how":[["열기","파일 목록 맨 위의 홈"],["그림 바꾸기","프로필 그림 누르기"]]},{"name":"집중 타이머","tag":"추가","art":"data:image/webp;base64,UklGRrRjAABXRUJQVlA4IKhjAAAQ2QGdASpgBM8CPkkkj0YioiGhIbaI6FAJCWlu/BucGMry7k0+UfRfFr+F/JXYpu8/3H9pf7f+0HTE6p97Pyj68M8fpH6+/q/7/+7v+X+cfoU8wD9Of9N/dv7z2G/2u9QH6w/s37vv+A/aP3Jfsd7AH8//sX/n7Aj9uPYA/mH+X/+vrg/t/8I/9b/2/7e+0V/69Ze8Z/2H+5/r55mP0j+x/279iv7x/1PWv8f+ffxP92/x3+o/vf/t/1Hxa/8PgX9Q/mf+5/jvUn+UfbD8f/ev2s/u/7PfI/+z/xX7Sf5T0R+Mn+b+WP+Y/cP7BfyP+Y/4T+8/th/fP26+sD7b8ju+D17/ef+b1BfZv6b/nv8L+7P+F9L7+l/L39//kv9J/yn/S/zHwAfzP+i/6P/C/vN/m///9K/7P/w+Lf9v/2v/d/4P7jfQF/Nf7H/yf8z/oP18+l3+k/8f+n/1f7Pe1n9I/1P/f/0X+1+Qr+Y/2L/h/4X/Rf/L/Sf///y/fd///dh+4P//9zf9nP/wHfqttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba1oNc5Af8u+iiT3Z79kdJs9+yOgk6x6tY1n24DTtrbW2ttba21trbW2ttba21trbW2ttba21PLqcynKLfclQVObAl6jRDf0mIKNXlvZ4eIeEITb/VN6LAWAsBYCwFgLAWAsBYCwFgLAV972QZVoiW2UOpbnybZi+4ZIhAnfRjsAbTMRh8akCxBRKYqEk2QU4fTrZKaq9/8wk44o9ERhi4Xs/eJzpgF1/Y7PdBU5sq21trbW2ttba21trbW2ttbaoFoPPMjFKBai9YS4I5ncLBUh8e7aoEgqSCBrPKmYKSBH/xln6FHVLWBd9ae+jz4alPyRvNxU7bzHL93IRuMXgbTDhrEyZxbBZJRdxlEITehDjq4jRl7pOuHVba21trbW2ttba21trbWtTZ/OjNcrxDhv3jzxnP8M32ZKGCYYNixwd4wSp5wgZWW2aTUTNURaiLeP/sPNwaq2n4bp9fzNvv2W4Ppyv04FRai0rKNMBYCwFgLAWAsBYCwFgLAWAsBYB9BFuAqSLITokfSvlyEE60CcldEgoszR2GVRkja1phq+X8Tb2AhM+H0DrdClNGVnV4t2y8+rhHKbp6my2mGnUUx6Jp6FUzYgqc2Vba21trbW2ttba21trbW2qVng3V+dJEixgh/B3VMvVcVyg4DzaXwfGfzGa7Y7mS0qI0k+zICBZS2+YoWmyjKGQH+QbusuzVnWFJDx/HSn/ptRdSIMVNNfjFAtH8Dcw/T/KlLZsMk2jjLU8i4N0BJ0ctT0ipEvdJ1w6rbW2ttba21trbW2tta4pMknwB96k8vROE2VkXBn2qEgFZUVz8RSsT1K6NbXbGgZuHTGvRxBuPheWe+YMuKveo3xvLYITyoCjpINpRV1S94LFXp9WPy9ZC/FpeSlBE3NO02lgCE6CpzZVtrbW2ttba21trbW2ttba1xSZIdU+YxQAub85s3DINv08rswarZxdu0B3ljSoF4MJGZhzD76NgUlZ1K74E9OuUad/y/AFvJwflBtZYU921trbW2ttba21trbW2ttba21trbWuKTI5S+269EPX5KdE2Ne2pfHrXA9tmAde2vvf320uvdA5k5HGrg1iHnTwEzS4wbzWKCNeo7PGC5dMpgpvddSJe6Trh1W2ttba21trbW2ttba21trbW2Cz4358uh7k/Bf/B9PLcb9gjNf/7d0HQHz7fJFhSLtXeU+QngVrTBJuQaY+3TruY0fwF1biL2saASpiXQ/WxxngT0KRQYcbMjtJ6ddolKW9pYirilfzJ1QGHBL7kpuvuT5jbkyTwVmzGLEeoEt/nEFEH07q8JTcQeoDKOSuK4vUDpKbdHXc2BSwSCVaTmlmfC5GFrGaJShVOc1MOVLH8vDrwfST/3Qi+Z8jcyK8nVIiVlW2ttba21tgs+MoWJsbFZiqZ9IZXI9VSGQRQWhLswqJCu7xRcnJkkv3aeuVlLWWa0DRc/ctc2ReJJcLGVFRKDPwuBty2iuZY+XZ8kXrKX9IVuvobUjphutQw8e2xmOtE2++QBYBzcBPt/tIg3WWw70EeGkYK3i8O9c0mGRbazc8KecUVkudDLsvtLXdliIq5PlkS7mdBsDhARL6ILkX1eFXaVx7k1eN9J/gE54soEw6VuAXMGj7u5Ld2K6YfacPTZCKAuuqt3aXCJGKzs3piifJEvdJ1w6rbU0qPA18jE22iCXMStfOo8lgzrMaAJ6TsY0+Rs9uaNHKs3lpVwile+xZQRLEpQXttE+Ob704Ff7KvlxHhf53sa1VlKUzk7s9jpMVRNVv0aanUD1zLeDtl1n6mvSSZWhii76HiqDOOwJACmjmqG8QYLVzDtm/+SRnQZGF+oxgmyX9DwHe2bCX20FJ3RBr775Il7pOuHVbamvX70pUBeA7Mmvh54jJ+TdODCwH95oGKd+G3z/M+vnqiawpDUodxC50D9A2sli/hkJhiFXnsXf47kXeMDP0LefIpAVlDZkQqtVS3T/mYPOwd11bD1hk9n/FKvPRlpHmL4+J6nFn13dZ11eDTy3SX4cHDhNrOzXudlXRYUumO+SU3YK3gColzoBIieMIhoW6sQtB9P/mgPgoQ/nOb5ORCy7A7h/6Utmsng0l/Fs0U89VF8CnT9bUxMgqQu9ei2At/ZLUY5NlWtqEWZU90ZY5awm+TTt03GPBXJUFTmyrbW2ttTatB2w+h51BBLjhwWcCbNAcBArf5g0QS5HCmUhV59AzxlEveDnwDRR3vBdVVZbTiUayZRRigcPx5cPRSugylmXiAMiz77MBn5f49wt0CeFgEB784tXVADShKC7Jo8OuYbzuwwnGBuAiGTuc2ZaQoHPtOEBh/LOwi6m03oeWTguTUuxyDgCwFgLAWAsBYCrh6cEBWWLk/WNKkCxdnGaCXsBBiumMzqHWxhPW48l3W66nNlXtfpLdf2Vuebb+202ttba21trbW2ttba213VtrbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2FonVxzQyr3iqWqlqpaqWqlqpaqWqlqpaqWqlqpaqWqlqpaqWqlqpaou6FnSrMUFwVOVQqKlCJvRYCwFgLAWAsBYCwFgLAWAsBYCwFgLAWAsBWm/VNYynkqCKs38ba21trbW2ttba21trbW2ttba21trbW2ttba21f1w1JL3Ua0wFgLAWAsBYCwFgLAWAsBYCwFgLAWAsBYCwFgTydcQIpbtamX/6CPeBrRPR2/d1psLDS/yWdicF5mOj6TqwoyXwUSlwtdc5DpzcMsxZVtrbW2ttba21trbW2ttba21zil7qNZ8j/YpoXRrSQx6eORsICsQn1XHDZbJDBcosWm0X1JUwrfXSJreNe8sfK+ub38WxMV1gbLZolbw/Qf8X/naDwnjwL6LAWAsBYCwFgLAWAsBYCwFgLD2Cpz+tW3XjNYniOeByPCINBO8r60c6szYZRbWbRSMhyiIgKfqskyijSb4sq21trbW2tr4FSDQf3I1sRGQnT6MOB2uJ9qgO4N3MydBsOhtWw917p4oOe/VqpZ70gYosQOuHZE9iDENCRyN0xYdQzbh+ENtrvoPgwvUTb7I3Hd6CLPIB1ymPzBiSZB84bz8dP3L2qvPVql7pOuHVba21QpLmooxddQjOX5fQDbP44qSIoZQ/gqcz750EPYKnP62GeSkVqwCkK9g9o+22kb6GyZT0KEY1W9NZFsLP0jxBpzOrJ5qEuv7jqSe9kqCpzZVtrbW1+07/wmY14RhH6FlF4kkFYkus+jqHLjgCKYE/JZTdyfuSzNoYDmczdTHJrZOSVLuXTQJOEBMlFvjbDWtOBxGdNlz52URHLxC8kHAQhEmtvJ1xAiluqVtxtI6bfhoovOK4Mq5N4QKoCQsb9b0tUFTmyrbW2tta1fs3ne6BO6amKB6Kq+yn/t5UT1YKIxpOkLGWoKRiaVsax12CbcT5I2QCnBkjkMxLXElyFba5xS+DQk8U5s3myttba21trbW2tr6OzQ18NwYkWhl6u8AolVf4hutXnnQ8hdGVzwkqNwd47xidqPxQSLD2CpzZVtrbW2ttba21trbW2ttba21trbW2ttba3EVIl+JyzrnYa/A9cvu75da4yUcJSbLf1yYhSFpfSWXmEUKe/TZiwH3e9SYJMiAVtrqfkO9rXqOW5qnQAYv865YNJlDAhSkocOfellTBSsHUp0i/uiCOKUIxwQfREOatjBM1f+lklN6Y6R+GwQvFxMzyLvsiwVtkS90nXDqttba21trbW2ttba3EVIl+J0mAEnjzB3g/PP4IpJvn1IMfoltjIJ6un5TOegHkDoXGGDBn6FrotowfdEgXOCdMv6FHYwq0kFCJjHj3JVrM+cTucS75CHm4tkboLe3xujeiwFgLAWAsBYCwFgLAWAsBYE8nXECKXuk64dV7X9t/babW2ttba21trbW2ttba21trbXOKXuWFj/4483DL3SdcOq21trbW2ttba21trbW2ttba21trbGTl6BHylW2Mv4sWF1sj166/tv7b+2/tv7b+2/tv7b+2/tv7b+2/tv7b+2/tv7b+2/tqO8m//1tNsuHVba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttba21trbW2ttbamAAP7/UUAAAAAAAAAAAAAAAEDShswqm1cD8J92JbtIP5hH9qIlqcGSTPOnJOBsKHur+PHx/LtPQXNVztPzh/Pj1VsQG9iY7xhZYjlPxe4/CAhsQCWgYwP8vgl2Uw0VhKeQWfAneFzz3jBCj/deF687AUCcCeE7f5i/vnk7fghjR5bo05DEw3IKe3WIIPDcYqeaajR3V9j1jFUS07S07S07S07S07Skzib4/3Q1v/1Wbxs4YhfbMXGs9dgfQAkcUpnfgrw71kuUIp/oNIN+m5/yKt0GP5ekmyEbjq+Pyha+sp3jVh/o2LVw/XypK7ZYcAKXpSgZiivWoQrf/B+j6HyiPGI/Xjt9vEyf2afOlgAJviNVxpwrQeC7wIuup4gUC75GHDmYniHJtHLd1PVoP4IBnn4SP9ACorLfTkXDA94y6xJ05gKK8UW9ZzK4Zfyf9KnLOHqmd7oSUZ87UmFAAFGX8kOWDXRGcp6YYmBhs0finNHnXFaSnYUiZwKNoe1UA+IV4EvQ7Zk6n9ah4+7itZf0OHx8t+FNQAiXrwapUF8RB8fPOVo7sIbL2ChkGxxnHDh9obFnfFXi6Lm1vt6n2WtMfGYZW8ToYrlmu2yCeM/8+SvhPeoa3y12tCAOTufCivMH5D7j3Fh/Ovd6Yj9LTzHiFIDg07nKLdyKaixallj30j3nw3xP5xLAubCgZzjLJ/z+WCj4V1Tdc/hWtfBtjKNVJ2STZCFmVkWgfuvLPp/O0oTt3NYFEYOQhx/iNABVFKPPi7BqtyrSpFBl8s57v+OTrXQwQ7vNPKb071Y5FYsv8kB6S2yXhd+e4fle/Y7m+RqjVsUnJ3sVRv58NjTDdtrKPX2h714O0RdPlJ/Ija49OXnVCvDVt+VzoLVZzkE2KFWjRv4083BP1fkVNp8xAlA6vlNNhF4nIOTzRSLBCK4eemMm+CaIy3qa3mN8P6NkLE7X309lSm3a5xRST1JRLr8/bvLL3VxCc0SRh+Ja7anIICPd5bL90RBRMPOMh2/Bb8ZoVkvhiW7H/27d54bCKVydKOlpvGmkPaclON2rirx3XVE8fIElofOmXJf20Qs0laYde/3o9qCIDViBnzUeZTJ+PPbvUpKgtu6VN6vsnuWnvHF0OAP1KzGzJ/yebsl9csTQetZTBJpyYtAUi8suUyi9PCrd9hEhEHjoYMQc2jB4rzlvz9obnjgVQbk22Ks8W9FtVzmaM2SxrlNT1BK1kOX21kYNiVDuyzrMEkNlzXhy4D98dkX+QGvtmBlT6nSLcGzv5z3J9LkQCQ0YmcGZ3r5LlN6M3kCfm9q6H4Sf9MtOIhBzQhh2St7YLFun/OnUqWuN32MPRZ09vKWcXPK22+5bF1ADkUmpD6rxGhozrZC3V796PLk2TykqcVKu2sb8fffwTgBF259sqiMwCIPuFWQGYD/3b0ceZdZZhGruSp71ahdInTTGggKGRFwz0ym+6Jf4rAia7j38CwKDgd6UyuYZRfPz+gQJJwX0Li/eENa4m1D+qNbREqpZSxjY8mmlaOme2h+60V15jBkpd9zKKwogAm3iPUzfiM1llJQ7VQn7gzTQ6BxVQtpdhsm6ql2Z6QQSUeSL9YYlnrF1ch0uQwl7TbMIl67Uz4522poWxlOheHqClQC7EAbK0EcQhEH7/KQJZF7YwRq0gTbND2SQChruX81Ydkm7lMSoG3/lOmYbPg8lVCBL0UFo6HfpDhLesrTH5N6DigVGJhaanlctoQLXzgjw8OOxryQKFJnKUF96QklxpP0/WrA59J6S08cZ4HlUtokjMuT2vkxUJ2HtSGT3XR+lI6BKokJB6zfiTeb343Qwn7pS5yCCKz3+1/9bc7qVJZ+YI5S9E3aQQ1sYBnE0C3C0HzslxZNPGNuk2U2JZ5CdUdq03c/LbsWGeqGO/v7X7W/ZKqY4oVRpd6jLhTGYmBlS9F9DZ4CTFxyV7z9CSlEBmjGis4mUjUvfQjdOxEWlzjIsd4yPEXwYaElesCIwa0+6RIGKZoQQcZ2n4cD3n2YCHMXf05LHjxyVCXMJAZxo0iKcwdFOPiPnWLFNf7qP6ETvzLDvb7gNpLRWRvf+5LgghkO1mfgtGD55DzaY6hX9bwSTnvBfdW/ocyUbKHIaRHS5F+xA8ZVRLoWzSr6MienblKwKzgAKsTMACwOpUqGdwA4HNIdSAnM++DOdByLaW1gTWIhX8J1SPnu01PlH7aX6kX9/gULfElvHgr+0C00U7qusFxCHyI6O21HhWJwdWJ/7Uq7QgbNXToRnq1Sw4nbRZaI+YYplrB82UHB8Hkwt6zVkGJdhjI0se9y5xnm8BxbPFtwnpjlDSC6E/+ZBSWU3E4QSsxm9hw14SuuwaR6PmSgEK8ySYw8LOQy9DRXVBTtGqdG8jdEIH0NSlYyW6vGmMCld8lgNgFGQNxaAQW0nUrczmQ2jlDdOpSfHLEWTF6E0SmNhthlx6LHudL1zsqCuaXmBYUAs1+OlA08tOp0X+4/ZGqHs2aYwX5YyqDMAQEMIQ/lb6Fzctsy9B7KguYXZzBEV6WvGW/0UsEsGyIwd0MiAGfjboaEdTmvbZTp9Gqx6foQZMjgkDAKw57n2v9Lt53C6tWyM/nTMoGdtifNip9oDsNVeF8OsoEKOZMVEVCCIii72cY1/+38o6HfR10iTba+RmIxbLzxchQNNwnOo/x4AAVN3w0xfqJ2Ce0+OpS+/nLHIVI8QzMNFJOuU4ZE/tGvGBJinoTKy1JMPl44BJdNjBWo6zx0OY87rBwenKFZvKtNX/tj+5CxlLEjm97y4l1EYKzvJ+aMOqCJgHYAhIIT//zq/3LCsrbJHDNnrrGGvTwl4QN9XbTFFyIUZ/zQX8Ad8FkZLz9RqJ0ytz5AWOucVQRRzeWiigX5khzZONgHhPpAWTaX9qOdHEUAJojg38Qjc1XKq5tvJk4jCIbZ6XGgQlbWjkvPkXDPTYDeb5pwOMj60OuLB0cOr3duF3z06jhDwrDaq7JvG8ZP/VC0fsaw4Zvjk3ipMBdIeRgUmVHj/08Am6mJSrUnKxeBbAx1F5v+ZnXqhOP+pga4Uas74kPg9UXXXyLP6neU+tSw8LH6Ut4bzZeTvq10tzfGYFEUYBbpT2lsYTL/Lh5wKh0g59jAUFlXJEowCis4jJlnu6yllsqqG/hy6sHorWVSp8NeGnpbBgehBphevOPEtNwUSNAhxFUT3bxeK6Z41DrOXxu8EvDGzPs0Nt0AygPVJZrctW6FG4Nk5n16MVYY6H77eKjsFGdbQbFDA+Ky0Hof+V3hqG1AbIiyhFVDrku3wa2AU7f1XxnuAQtXb0iHiuSDnvCOd1w/CLVQGWIvCMWcMJjmt1PEzwvhX4fcyOz2ISMJdlbX8o5Kyd69eWQMOSTKQCZXHc9Uft8VyksMElKZ+IlAZGKXS0VCgCkra1C1oLTRxHhUZZOtXmca6BCXcWVdlauMiLiZNStz4soRwpdeUlZbgABdk8faRSsDlxZb58GgVVe3ALuYmorpc/4xphClc98Gx3NWRVRzKvw98Cos1paZMlqQrVTkXnPStU5Anpv7GWulCZ7fUJMMI7AgV7bFbgUDYx1VNrTQudo/so3NNwtmqjh8mgFTOVpHLRFfK727buXX0Gn6cgNAF8xamVezAGf1M4HTkk1ad/J2AZI9GAd8ubIk6pIAJOXSp+x1+ALqzsw2xhlndy1Xi9L7yCKl1ODEIRRR9esqhtkHEUWsyLDAvK44qdyiB64RWw2YtW1/xyCStHQV2fFJ9+kJ9KC4acZ972G19+9z5QF5zmRR9TniVuuouTHsfcDi5xe0A3TgVctMofFt55QTtUF77NoLoL1WB+I9aBr4hkR0FTgiLLIqPsFfy6lM1oHFIDmUBoRP2UxsgDkaqg9bdaveAqMmgCFKMoXQEvKPorDbA2EDss1VYRvvwBlzHTN61prH/9LkmCURw3tKVbvwXfv264KDfw+HXx/Mwa9fFy3bmv0h3NW9ACKZZCgjnM4MnZ4zh1nO36cda7BTnK4iDzy6vzZ5pb0LQJoaZFPcdYpzQBfFoBUam1bqjQGBD2f/nXITlK9gX+OoUEui2zqWPcnP83AEcotTPRf6DPsViVXQQtmjjCapPLCfsCzBGOeo4EUR7wHlSWF00DfUflg3VzCg6C9vA9kva78CFR/z9KQcFplAsdhldCOv0AcZ+8I8Nzv1U1ZrlcjtwWLqzklSWHsjZlom1GUDn+BfjrkPwZZz0P0c8ZX2YyL43ImAQePj3503aML0S3OXZ35ceToGWiMcN8ERop1766DRBBE29MpRTeu/J2qSXa4AB/c0EXCaoQWOm+EJcJ8+9qZ/3WOqLTPXf+3tUL8+Swe3Cd4b5UCwQLq9prz3yHybSTb9lw4CatpUC8AYqmtvhPy2uL/QNDkX4JAaBoh5DiXEecjvqYFGahSIatZD5qRVOmDNsecUgoj5UXJMRL3H51W3q63YvaN+YUOfWy9p7EBkyyQufSl5WFwHMbSL02hpxb4LT+OFYZhVfhN2vk83DSdGyVAI/U9/aBZL9QP1koqqt2VW2KCTPu8WJZCJqaGD9AaRdyGsRUGPQJEM5rbdG7nvqIUQ4AFmuSA/aLk6TAg3IehDNxSOcTItbDAC2i8+NIuPvIf0CRgztzbgVFNEIfI7HjhRzMpzZdZKHd1oCR+crG+0z1MzjXz9bodF9Imf0UWS+Yl6DLmzC7M309F3yIrPzjiBr0Ly5/pH5ehcr9rpEHY9082EXy1DqZkkgQZBFZR4/0nGBmaTagWjSE3Z+37/8LO/rzmFQTyLOQ8R70ADb09RybW6Qt2yZUFKnzcsnL7Q1c2h2gmKOlhuYK8OYNfwKVS/nCSdr2zHSckhpu2qqZHdax44QkqojLNHZEIOGfdQOodqRdAey/lKdk7Sg8cLen+siT3mKZluFuruC53GMYVdRedMJce5jEa+xfuoG/uizTcmgQTfcCdsjDa74H1pxTewm5/hpsXQX2K+wxlxw/KaoOVwX0JIOqmz9MO42SGPNBtGfWB5zmJ8WGenorxYkQ/6e5/rdpEFf4RtwPw44bGGr8jKBy1p60stP/rmtgCUPDHBzS4Occg526CxhPV0OQO0pYYCZp+Zmovrii93g6xfsNH4Rz74qQnkDmA6QEjyw82IGXDlRuSM7cUe2Z3Zy6RomdoOME5A+dhvZH0xYWEy4e8WZKYON6kHFXwzSGCgkqQ7oMru0Y0BoBF06oHqVy8uX0QO7FIWfSeyVDYPBSqsgBYmBCMOLI/P/n3RD/932w+UUUVy/VK4PgI2j1p4DSi6u0y9YofgAfD8As7N2O9hWrNHUWJWXWVliDznh7bF7b6v0SmdH6KpfzbfkYu1QQ6CTKoL2FpvXgzjqOltVAUZkSyr9128w4EGKDKzZvLVyWecwchVGb0P0/vTLwaCIuLteAV9Lnn5Nls//eALsl5BV4locJknJZQCvOiuswKHjI8Y+SQyq8GM5Rxc6Yk0itLEPgplwFtr6gT8vjRfknzSRrneCbz5IVw1lWasrsUkE+MQ7l+PAmOONkbPhoSvcOD4J/0+206xP2/4BP6RaScPlvfvQENhMZcDH5VoABQvNW+vegsuLG0PvvA4CzFhrTtoXP8mQYV7/OWqSCDd5F0i3TmJnJ3aVH7qSaojS8E6i1rZM9hh0NwIRm2HqYotcbivVegPSaafG2l04Dr1/6UjYDgYySIm0J3ovYU/nRCHyutVZNWEX7CUhF1n0cWPGuqH7hKQfYgdOqYUXQAAHLqH+cKWc/XtS6rRLtTg2Tfq0H8S/WMB1dxhuMWHOrWS1eBx6UmZ/Ew8i2WuSykRpFBUr1/dsLXd3KrcZj2srJT/k+OTbHOZli6aJa/mkjytjMIFcpEPkNGNA8IXsMbXfeGo1kU124f3oN0F8tMiyR1XGUTpPZrf+SJU1W66u1IDH6By5eAR7fPUblBMFz6SiFNlG3jjDSZG2PEydcixYFlS+38+DrIiPJApGlS85VHXS8O//FGK6cbCJpSFyH4CeIKOu21VRaH0tVgB3z7kD3nRCfb9YDAUjXKnax5QukANRsrrfHDr/+HZxtX1rvgrwi9HFHKgYiS5oT7T26LCVR6Vxr0x51pv5IAIfX6PB3wdQO156Cbi5DxUg28PrORaaikYAhrNfoIMZ/N1p0fqr7+GOF/eSrmW96ZzqlDNjfZLHjLc0k0KzAKf5SBPvCGN4Udw/CjWLmEkt7VUIAqmz8tG74akbL3z4lvWQkuZ79lPb+WKQzhhGXk7OwMRkNEJUyqu5cMjIpDhSLfxZ8xiJcJCIoPPahbK1olKlFJ0TYVN9cd5ICCDQtu3r1cozO6JqPmVhj15vNrQhQSl8Sotdb4nnBtuSGSX6jIPt32EYuOh4lTbgcOMok72FEfLqVo1f8tPSDX3SM7vuIFPYd3loaCOD53k0bt71nwg5caZraw0lxAtzuYKbwLSF0F8sGjWGNQ3bWwQ9yzTlILvN1DIJ4CPCKVzbmBhmDioAKkKPhD3AQV7QwSa6WZY71WpFSuASot1BZy7dB0s0wwZoGfQmY2MSJY3fMu8FTjZx5eBcJj5t96S+YRhl0f7nBgn1NBjZUzFWoBqLgomsKctZGdPCousO03WZp13UEDbZMqF6AomhhqY0x+wqMMpSBz0+2n+QiTs0BsgdMWUIukHUboFxWGKOeiTINfp3JSJFerX8jKeWtdy52WSS1ucpIfeWijBFLzEwtRD7vZJe/sBc0cscJcEAKpracoPo7JPZ7lpir3M3GWCPVlz06lLsp8E3YPRraBeD0vu9Fv1U6tsDJursSOb4WLHsLEKNYOyFhxvSpYlcE6gql5yeeJewCkewjVvY77ZiOvG7ktmWiorzFPUTfhNM3ngogNc/HEg47zJVVlPxEPBuWqen7BXGr2hxC7huC6A+CEL9HpDoy/fun93bo9fMsp8sgLq22Jkiud444i/AAlfdu8ubQyuElRhZ+WMuYYhCnrPO+YjxYm8KWAAamnV2Zqer//X+Buopii4q6DfmaZqQMwfNTSI3VO0YtUeDLZ0DJ8ZF+++0nZJ2mxiHCcYVLnR/x3w4+SgrVP8ROjZ+DxG7/0WWUkdOJHGo7b8zcMGrx9/M+LHBBVoRV4Bj38sNv4jakx58L4Q1u+Ucfojj82i6f0WQlmi2KOTpH4h1efEcWtrDl9FjTmnLxI6WcsXr2utfNAbA4nGn+Q3j9vTtqLaA5hK2pu5cSZNGrIi3Uv741oPwkz5LNE5ElqVJrQuijBPNfnctBFjFACk+Rago6mOSWUJusq8izjRJTiqnUQWHVFAdEvSOV/U6EP7mxipPajCvWhqEzWKxlH+lKPe8jLpHNZEtbhxLEh0mA8fyUht7l6gtuhSo9M3zUULp1S1et9F+EO9+kclSSXtBroVv7bH3zQqVIBpv5DPN/gS+ALhAOg9Pq2hs3RZEmsV4Rb01Ks7YBuY0L8l/Cpi5jv1chlJCOgAVk0YocqdRobL2kbK4ja5iqQr9BdkhSDTIZNQiW1N1V5gaPw9hE2WqOCtgUYyn9YT/AxPOAsiTjdEM83+4XdkjO2npgQiUc43UjKF0uZbBEPlxruLV7xoq6XledDcBV/yCPgCZicl02gEZcWNq19RnzBRos/noUX1dd0h28UwkRzWUoVBBLjbXXRiAq5OEtQ+YkLf6JR9FRefYsre3sajabG9zs+KvoGWRnGpRUC2y1OWC7WE+gJaI/LZEWCxU9cv0GQNDmNiKsLup+FDrGGgRrqDiTWNhPqpEfytJFeOSr58BK5qDtWv+hd2jKO0gt+4l+th4eW6yQuEbs6o3OFfkYyprucF1Gn+WI7LAXpGxuCrptfQFAA39HO61trgH7gxwztqZckOq+A+DNrA10hBYMDEMLMqZyWERN6phlP8aFrFuMg/lTL0njHo5c9EfspgCupCyAcHiqApVYTTO5AfjnzIG6vTZ3tLjuj1JT3WC7cHR5tMpN0gQMEqW4tIRU2O8xEqwJ26YK8DSGW/avmJRU2UvYz+Q8TGNw12+mXD+Etym1L2Z25Mqt0+2OG9WKUAWqlmeyRQgqpMcPkoE5AkM9dN+fXTFT00XczvRHz5zdxlZ/PMOJuVh/YLCaxG+kOvzm0Z9WNc3XWMUr+MW83zGYho/eQhnxNTUuIjuEJo2+X1SURNTfpMVeNCTDkaLh+U0QAQF5CTar6niOLTgzUX71qhzyQzQD9+k6IKaxyOI9u/Ytm2PCVeopkVg3ibAllgXiBI71CcIgS2B2NDhqMga4sb2/uQCX/L66pY0aR4Sy0O74Ow6mn9ckF6GybsPA7axagIUyzF6xyiBCAy5D73qaEa2RoWNd3SinmyGX4MrziLINVhkLgLLA6cz3VBo/WW4Fkjn6LcuaQ8QQkJ3ueg4+43fEHehkTGPRF1lbsJ8ZZq3dApCzGdyfeTd2PpVl2ROTlSK2YjZUt1wAl1y9I5/iO5GVy/mk/yK9nJIK32akhtniRfQzdnkRjgg7w4+GloUigkXChoMcbpZQN4+krF5weLOT3kENBKjHiSYuPlrGAWsZESiqTjTs/l1aZkiplZfZtzyzlq27V8ScEe2OHPWJViVTaEztSc4s75+uuR9pO0oheiOhkRU+krK9elkO6f9n4P8fygkFbJ2q81u0gF9AKMVHYHVQD1HCy5piqnH27YANBGmtjbdOF3TNlhFrm2bsCEGVxcSN/8FSUmRfe+QlIm4tUYvstaB+gyhkg5WZWduyRcpzrfeBJV/Bsw3/AVIU2IJ6kaaxHyGIv+M7u0naqVhGabWwYs6LsunwI2Z9qBrVoqEk1qJSCgA6nhBE3gOJy2cYT0ztJ4R58Nhvwe02U3vgyPHj4EucAUNxjh6QBfmPKgaL9qlyiLWQcoyfc2nOgRaaxWleRX9oDGgsQXg22cQre4sTo2uGDECSQi44kd+wnHitTQsfoBl0LSfIHWs6+YEfvi7al8uPZ8T3QREfA9mOfbb7RUA1Typ6TWcBj8Cw2hF7rj9K5v5rrG8oAxmBR+61yPx+GRm3r4ugR27Uvd3c2e7OwxL5/DhaCm6iVtb+2oJJHgwnfk+1F10Y4Op+NqfraPz0lN/hNm+EJyWJjRj/mNSBXjzdkSNW0eHgqJTzGkRTQ68IGBiYdw5dQ993qq9scQ69YNLFpVR6V10YL0zw/wMEfa6y6lyPXDR063yXwndS1EXQAMpoImKSXZOwcjW8TpzK7kBnFXYBH8uJ1mDIbo0NOlt3Zp/ua2RloTEx5EYKAs+CfeARvTBLjyNiaD7AOj44qScMiMNKrwAKWa7WM1tSg28zdUHwEdg+oNQgMfjVCHNkCVo1lNgp3F3WPCRgldCxYDVtCFHWv6ltAJDzBUIddyGOlJboce3B+o5N1etphix5Ya63I4hwdj/DYGISeT9XKQIMO7eKMGfLeQ9SvcDe19b/5lCFJos8YYuJLQZvTzSc/iHTa3FMqkbULFRBuKCjX3zsKc3TVvoU6Bb/f3lOxs6+ZSOTRvaEXge1K+xOuEZ86Fe4MqB/1cLRTDUdDbR5m2m6BVSMcFP4gdD6LlopltPOeI9oDMjQs6wqwvSbCVa3bqYmt23QKh3CTwp2gHCGnpC394L0yl/KKWYvdOYIfTwpz7R8RLgNQN3jHcNJBlaM4BGXrPMjVwYz5qHAvtwMLOuLbo2P8LEQTBkb+qXR6m+yK77Y1u2rehUbJA+C3Dpn8J/UdfchUkEtrO71B7qmOVaFKtypfw/V8m5zZ8a32sYFfiE6Fm9N7Fycn85wct+m/GPtE1Yz+n3q1lxy5J8wywQdOuAp0+Pfij1U8kqIiww/4J+NpbeXl/dRf7YDME2b/+Luftkl2m2Y5Z3L8BhTyNDxwdoYvOQrlAZLCFDco7a1zwBDNiLisZc6BNrA1nwwtAav2c/BVKwb81u+rbsbPhlvZ8Kcnkdx0Ipsv4WCU//qP5ZJUZop7GMcCs5bQ+QDNaIClX19bImHqIrdHdMiWBTD2Z//chlR6BeavmRzhRfYGZHVpQxbCgrefcBDd5b6PqQJXb8npfTB5RaYAwE3lf7BTAr6NJXYM2KLDUJPDNYDl36KFB8XI0H6Pi5b7/EI137x+S1ahObPK0tHXj1BhB/qISn4fIHztTDUnQzRWhvHUdInp0vNpCUz5fXJrp+zm2LxPoi3+IRqWolxQKxWXleUDrRJ1DR3dXG2TdEb8HiY4swYFQezUIvL8ne4n5ICNJGyVtxSEko3muMaRboHOXDVsHye222tdq/L2Ql871b3mjeHT8bzS3fII0mrvSZBkKZU2KTts/Qng39/zsrMwWx4sNZQ+a/4aWfmumF0KhZWmIH5neD19N6U1uy6coyXblmSuH4mqEN1bJGuagRzTOy5R/SMnlXsTXUUXm4ciLOuFSi9Bx31b5AZQ+jeov/xCNS1nyH5ggmART5D7+ZF9OCIzp5mG2fai8l+a0SnQBEO6u70+vaJC9s41Nh5weybt/MOT1v2c8oDNievmxtjq3FmDLxZ9Sn/Fj+BiTcwzpta7V+Xb0PuqEg5Xoe+9kJzRl/OiiUPoFEucB/bgi4IhVWjk8m9bHwFU9j4WGGM+gFpWw77cq6GqYifz0K+v9ebOSyDPsbO5VCHqXs3Prct92u547EyUk0kGzkjWHpRDFCetJ986X07wjaybM3n+udUha2C1KsXDWih+prSC8axnbjCg5/qhFdkIzFciOC/Mw7+JxtP5WIR1n9Dih0HfJ+uTkxb75+1kAPlCzlSLRz2tkDKP8cQom3FFx0goNMydaJnzte2i5AjZnWWDs+vHY+iJ3Xl6LfNG4qEaonGypwDJVpVaFMFVibkcn07na3Ax5cNr15GzQHXpMgyFMnxT+Nt2vD7iZm6hE6FfZ1Megh0NPm1qP64cRlWNw0fEOmoIyAx+lEIuOxxRnRRgqHJVqDlfxFQJys3aIeQ2PGlBjvgLbpKK6CqOVAUU2uftdZDbXnxSLydj/hCbkQc64/Fx54piGdp+N9iLHlwPGnjC+BGl5CYFvsH9ANq/u5Y7ZU3OmMr3nUgUKGAbpMJb2hTwTmZXEDxiXo0OsRU9ChIod4Wo+B8dcqXHyiziOOcuWsPn85Gk3sJwRHQZx6bO/fhUY1F6MuVoqYeAI7qp6w/T2AUXLglKCFHJvs72e3BluJpczPXkJrutHu/PYkBRFwxlSOiRZsEmPZQ4IDtM4ZK4EOl0U94scmE9K6Y386WLri65YrYLyVum5Q+JABo9XLv8fc7QvobqmyflOXJ9NbIxUA/m+guhXqfXdGamVgcKNMqfMS+6CcnmB1D80slc4KAaB11pL46GJY1PJO847aX6wVJOLSHrd5meI293PHYbY3qUNXsFa03T8OHvHKePyfGl+El1cPgw6Nufr6IaMs6sF2CBN/nFbhlm+CxmfJWBbu2xWluR88wZbVG8RKh9xNhm7o0yHkZHmmBznw3wF5Kt4TjWqBJ1ZTHkcpbgTW8L+iMz55n14VqO89I9RPYFLB3K6PhpdC2K5qR/Vsv7LSIirkiYT7eRcTid3ARLT4IB9aZQHaVwNi2uO1rk0c6rxCr80OeUunbBSWZ4Z2uQJU5gBp3CBwLhpKpUn+tH0XPLwogfVOIRjzJBK3x8IdEuBzrTmj8hAbUImHLGWrZabFJe6YA74RRSNOSjt/hQRiX1hlYtHI+X4/CrJpiA8KvlBCwmTpxEgKzIXoNth7UQ7j/JZcEKD7Y6OU3yoJGUo2q3rVdtp34rbv9b7X3Zyz3+JlQCJpSr4JrDXMjYDfX4D2iduuSmIj3v34c/fL6Ur7WN3C7Ec6c5U6aV4d6UL8qe4BilxhqwNPInSwDMvtCi/KO/OqicyZ+mBksXABLx1plyLyzy7pv21VpqsO4UIEDmH39GfHrVhWy5cDNnzR/j0DwWpoRJHFiOJv7olzTdKXyGVjJeogB9icYZlHS+U7hRbhE3eY/W6bM+8aroF9lt+92a1pRq1w6qOyLMXH2VLTB+baK1JF6SzCqtyua4uzaG6fqld69DPdqXTxAPnX6gkpuC8+ZsAknXLOLEQ57cnepf+QWbwTlaYtgSQ9JtxkSN9J/bl7qIS5lREx/OO1mtoFiJWqvtDbCp4nQ4om8y2vcSPOtZQ1e7VVz5+bGrOein1QoLOse+MSMVS6Ruy/Adh8/KPmoIMd/m2Ta7QSkvA3ZsSEgqRu+em3LC5N5JhT6amqDldf7VUkCRpUBQVqLbgjKIMyAsiV9Djqc9DDQh9PxyR1bDNkVTxDNiAoDDM1RwDfdTe/CIUHZfGjGj1cTvDQZFtPif6APugA+fF5GtRse1XF+o9Bp1CP8j/X4mIQa6VIDM3k/7ew2+QLqcONyHE/etmsNHIMbfrqRXL4vENthNwCo/M5GYHe0YvPF9VNhJvFJ7OaqI90f3IE9S3KLudq2VOLXRzoIwF2gbUTqFZ0/fY5Dncm535omzjnrr3/oBueTr4SOgj61aMgGpY580tO1NOmhvptQfi93lrraQoeclRwK0WzIuZhlvtLeJwBJGSvq9X562zGnZtg/Q4NzXnGLbUq6cn37k/tsoz2Zpr74tfp9+FZI6X/kTlx1G3jd8jd9KiUnBxKK2eZzQ3VE5l/3xWqiQMVcLrHIqomfZp0NiHpU3KiEDHcZJuPdRACfWWMOLi85vMUhEXf0uxWXlVv1A6uC8ooWis1iAimfE3ieI8fb4xsiJ8IYkg0LpqoQ0IvbvC1pS1TC/h1zkKptG8ghup7RklPu0ElQbPjQbwWS6YPRoSKd0zJu7J/4KhcNkvBjBoEurY3SNpkDI2/U9UwVrC3fIT6xBjVoAHwvXpQmIcqp3SIvTY23G5enc0j7jasblM2zTcXtD1DKNsVef0SiRRVikkA0BG43jOOriFpQhgtLb7bwoXd01l1pfPpWy84axJZhOSqB5hTWoV5VAS4mkmSJDkf5E5cdRt43SFpAT72kyznRQN9JmpFDpbrKJ2N91lri6LTohs/gk14lfo2tKvyha6qwAL5Ireo7lDjGynvnmuk90RGzETt634iq47mv+vzJsyTCksUXSYYn1dtyXM8T9cvIMcHZ5WMBCQF5jqYAJrjshO6HDF5/R/iLm5XgneZB90eaxw+XXnzUnA2MHJ772IYsfAvYYCmA/guYpi8SpGOz/EdL8Lk2oAJwRgtaWXBxmyZbA+QBjKHZLBhdGzDPx8SB9G+K/WJ/XFsKtxN2AnT1/VmivUQ8th+OGQquVZKTEG9fMbrcKwWBCBPfNzLrDR4ZmPE7cf2/1NN24K31qJ7tzrTiJemGw9nnCG1fGLa8GoZOsBlC+xa1AgCbaTq8myzS6klVxcK/cwnbF2h1O01372yr1idor4F39+jr7icTB2E0MvdSgtFLTjxtV/Ya2lLqDhjjvjnGwdE+OMiZJWCbK0JX9TOSimTzldqm2rwBp6DIhnkBGA34eIn14pmSk9rUeMXldmm78PPNsvM3K2U0nAjp1rBTFPcm+sqxCTdN8WgSUmSbMk+weEfbPtDB39dHgH6Np/kC4rcbauvW7oVmHrXbRR+cFCNEDKXQSmtkqnRgfnOov7zhan1gk2qs57d1Lq1INauJ+fzYNScieyTr+lSesE1d6P+OSrbisNCXXCoH0NZMSHZLxQ3KR+xUG6WDAW8nmiatC1deTfVY/1a8LWuFiVKA7iKSqnGVVfolMfsPAmoeHzmsc8/HAtTyjqvcxsQhLrVqlH45N2MRz1cm+wpbuBwlFID1K785E4Dh5XYjZ2j3mT0RanSyF0wSKq6rNBYzrBUV1+7/A5yY8Ds7hhlYPZDKucFeGy84/8M/WTwB01OyG+pXEjlDqrDAa1XqYzHJSMsI3RqiFB+9C+rkkkIBh2Tts5RYlYqWef+/14IvopedZZ9dEJn1m3VZ0p+S7tppHrYj90APC6q9nTjlGE08Hx/F2Z3Mwy7kX9ydRVTWSM1HubXu2nVQMbGUM9Tr/nlScrHrn1Bn+OYnglseuODf2L0EG1JDm/jgJyTEGV4pwnf0/3J8uWZZEG51c3WwaDyeaSNfXUj+Q4C5Tknne9DZp2rln1/DcjRJW2X3H/9t4/VbFuZ4bC4w5rCU/yTrXKYCOphpg2Cb20l/c1ApFqsgBFGE0ok1qPHPIDy059X8NITbeKQK35ijoKF1JinMlXu5ISq5kI2PpfqQBWlZceMoRjP0By6crtHgwfnZ5+v/AkuRo8/hfkr4CzM/KqTWG80ZLoQHvOsla6X8rTFJQI6866xzq8nsxRaM1QURvxBsXWAxOvF0LhOYmg3KGwbeIy/E38TZrquCW+qi4wyK1sEsVB+LQWhm0NiMou6WZSGOd7pzZT3MTJ77EmwThk6SXQZFkOQjKmvRKB+YyLhSKcxsdk/mQ/ezhLatAXPVSzPhcwS9+gWwlc7NlEQhX45P9y6CMp++qjlOb4IZXRNMq85YtMO9sgs//qNZ9pCq8NBsSBE+yymvyPNY10vALzJm5iulhg/8Us3/oyMevUvw7c7fNaCJDidE85RVApVZZZlPH8Oeeq7PtPz5gtJjTguocKPdTRvN8hSAip4dOgtNFXk+YzIC/ZNXnYukcvmw3h2aQDlJOBWNoYkj0bAwqsaFj7YMef4VHh1Y3c0MWhmhrXJe623rlyqvF9Ygtu1e7INP9GATL2/rXKfwwb9nFKMFXM1CVs/mTF7lOJvLka3swVQF1t4Xe/oPb9S1g3SW9WR2KgcPiHFXzAm7ePpyUH9snqW6900DuSPXJ1AyyZnzfYgxLxc0ZxGcAYZw6LsPC+HLrRWo3N8mtg24IoRkOvsgpwPVO1K5J63/N8ZftsNWtHL4pQ83DdKraUvAkTDrL0vTymkVaGjYyqf3QruRpilBvK7Rb7MIiUCPVkN4+oeQFN+PcWk3bw3FpGOaoMbduhkrifKAxUFd7G4V9vHiCNt6Jf0NZotUPs1RQ0Dlf0m89GTVcnFB95qOGmolb2wq5K/nlv7VZwxK3zB5uR09s9zsHLI7HLkSr2hxdA7VWyA/Zn0iHQ+fVLBVSAX27HhqEtagNf2YHqiuTRzIwVV8lVKyX99nd+oqxgiQC6+/BvB2cZqmLwtponX8QOqpD5qJxD7RwGutr+l/AL3KSSuRUvsRfrIOMMlM24ImSeoEFsqPub9n6i7L/IRrrkTztDRpukS1viveDgy0QgcZsSvqY5ShxJjwKd+ajwBStHkZAbzM1zkVOkFc+CWNKyC1QYJKjJkpwfsQlAFz3uWZcAJyWA/zRQXjmPLmP25eAIAhMU0VqmTfNpX+lI26XNpx/oYCn0ZIV34xxQbTE9wZ/SNGck8mftUQvdqhdpIenWs/cqjwsq/8pE0aFDZLisqvxgqH793yELCO+74YYlHVM9D5xKBuCqd3CnuYX/7A6KjM5Iuw8zVEiO3YwMX7JsvkM+f23P+3FBrz8OTT85TSVR3XkZsbYtHG8YboaAGXNYBBue4QN0h6ns/ChB9Pt9fU4lvgR6RnUocjBOnH8DI4OivSyZ+oixwFvLtpRUOeC32HGNxXEJkb+UbdQ+KFsXnF7+GClbsWsZjatmewfqNHJ6kUWxpaS0onSsxQHnL6hSw2eg9HtUnNrpA5toWCuTX21YcSZBWEn/EMrbpZn47mNpTztBfokYGALMlz2Dzvr3p7GQP9mU17FHq/LHJnuIllE8iRKhfpEouKlw03DOYfnQqizg6B5y+oD8cH7BspYd1S5kVB58aRVSpu+6LayTZ22hjFIfEu9yC+mNKU3Op35r0h46x6HF0gpBZkijPtOdZEoHUK/5omMmoh8nPTZ0qizsCjcXaG3g8zfBMyrOyky1pF0huXjlCzqIIGOCklrabmiFGOBDX4NT1naKJ4sF7/IK2L01wphWO5MIUx9TmJ9s0dCyM5xmJ/x62ibTO3/CkdOieWC/8A07ucxSjhRvFgqlf5xC2YKIHkayfidtzXU/DWEfpYJp+YAtvhf06jpCnTMEvxoCZ3HgGpKLABLYU34VXGVjzEK7ta8Gxr0Oscew63beScpF93TaJ+X4A79rIsHG+Nl+61EpqvVeTuwMUM3i33Gwux8WRKN5IRt2aauu6gIxsD56H51CPJutVhoWUHB42YjzI4nDRZQinxitJPG2VacbEovDUfwQ/TnyCU6BOLBp/FLByuCqLH9klwcLDRWYv28gzjQxOE+tsrlSJR47A8+k0FDlYKGteeidJ5oEGZI8DRKyzh8P5g9gwLv/lf7VYtdGEb7c08rh2lBjD7364op8Tcd7vmqXF1v8EDltITQ7S+Zk5YYlj4k17R9F/rPKhn2E2ROASmU+HAlqo0RF31URWI+nIS8tNOa/ucxPYv+kTgf8BmbuTI92WJ9i8T9dpOxQqGuvQONBC06pWDCOEBFE26viuRvtEuBmaOlDnLMHnPoVGOarLrsWpV9kyKJe/TXXzvo8PQANSP4KTEpvhJUt82c0Krp5+TVHilWovC/mmt3eQTsmBPgKJ1rZJNnVqALfUfZNJqsCmzEpT9UbK+doZ8ZTPqp5rwlZ+ob2rgVu4w7DnHdBfG7h2F6FmElYspXiEGYiiDYjJ43RgZnn9wUYolMeCcAjy8VorrM05o0O0b7ct1sU49a7Ok09Zf1hDpRR9kawq0XY6tO127vE+bdf7xrQC+kfddW6xieC8dAN1N627ufCsS2nI+Vop2eJcyD8784ZIYKNbLIae6kOHz496jYxzhXBjCgJmgFXDnqpUKA9kF5coB5FyhCSTlikNFrURiTqmdSNx4PQQG3RwUo8XMCdmSeLO9mjtSKOiZQ0bQGVR28YaVIWEZ/NXc2Xvp0ClYqqEoe1x4kMimzY4BJPjMa/1VriKBOtoiIrGt39p/qO77wwryH0yGsI00o8M5YioIOwCTxjTuwAMNZrmTFe9Pwe4k40e5pa/9oa0eJRDI9QzjfHzZCmk+1O0GFTXx2eQScAvZWEN/T9cf4Lc4bUZ7WU6Ka5jbAFAsKpwz7cEV0l2kYalAZ4UtHbPfw5x7gZOQi1bUANGE4HaYSyXRsi9HSh71leAlWsxs2gtjF/KiKb7XXPNHf6Xt0D/UzZ+RUe9SjMcPmJraoWAOkyXybOg85U0stlSS9PF6xcWz0ktUAgpWvGEMPnXcpKouo6fkR2DxZQ0sYY2rL5CGxLvHLA7+kZZe0z7zzjEw8RUJChpqUh8ru4IPGuH+7G2BZqF2jS8PnqbU/C6Z968K2YWu2A2UC8BPRIa3QvZKzJti2vmVs6YxC3Fp1xXkipkIqY/3xszdgHbF8pGC4H7S0Mo06Fs1Mzmkfm0NihoHzPdZjNyXVXu1l38igOU4bMHsY7us6zfuQ/oCdRzVlJVSGsUsNptoET7izUGNwsJDVDYUTxZG7PwdBYLRXOjfXSEnDtqIA7uVXxvhROyq3HcmnMkJzJ6cbdF831NyL1FaAOHI05jsOsDwqcQmmrKoZpneY8PfOVv3rWTvQs3G7OrJlFA3MT/MotLqlc3P7SO0zHpl8lmkH4V8C77BHbLzUIVpqAAGLavTMupxd7QMj2YrZTdlj62S3/NM9sIhFhhnWl7qTh2TXeT+VK423cmZ6k+IqkBOqx2+yKRQ9S971MoqGj8ne/W34MLmhQf9si1CnlP0pRthumhRKe/PKwGGd6KPF/PlxbxsZtvJyR/6rlV6QHPLqVUtzwbTuyF+sLC9eQndnJIQu+6LAH1dQWbl3ob3LmyHwWgvDNTL+zlA3Wb31a88aEcpE2JBr60Au0FzEJcX26z1arUpefC9oeXy0AGO8Gv2c3JHrOOeEtN6VqvxcicLnt/EQNPypYXO0gFnNFKwaAqK2qZ3LAIefEqBNXFJHwUiDSRCggfP9gqxvOkjkjl2cqKTiJqAX3kX/x98tksXxjEDnVZqJIs3f/kdrORRjrGJz3K89vislsR3DchbicbIwDE56LxCXIeJqzjfl1A/n229lzmraZf1M+06VVCtsgOr1sDYjctUpLrVrzbOnp94wBoSaLIGEnWQ7Y85oCe15UNr/FRpQlD/Qg6uAvvbjA9MrzNyPK/UxHgEi8brCtq0pEOPaN42MXzGM5arVZbpLKopeXMLbmQbKfzYVkKpXpjR5DCaW4uYdifWKOBILE7uIJSQdvKh5tw2vysQb/10j0JyiOKybcAMVP2rUGu4yYadSlb17y6gj01+bBjcLFGxqe0F7q9QWtweW4FpS4vfSwGOCDLGHJ8MfVPqtTfpa9nVhwLw7VZe5FcYOSxA4P9kxwrSxPnUpjEAsTO5dhvEvlwkTIezqwx5neaZxlnIZhhEQcIs2FbcnbvhRKZlUTpa1/RH1f5JEkcwv/gD2u0WLOALaeYTrdkH97G/FKlIZYHBvPXj9oh4qVmhlfVCHbiPr4X4ZoCyx7E8hcJwXUgZO9cNPQS6oBKEIb/mM9Pug1HvTwTORJH8Ikr5HzU0jhuSJK+x8LP7UO6VUApcUcLwKGGlEmW5xAxR/zfwvBk60v22cfC+2j+/PD/X1u75I5UUgLOX/aAgoap2/zU1QfMn5aHJLXWYMtx7nUbjUyTFsVld6WNMEgvOWSK1wyNlbzgO4ZKGXiEitjlaapNXtUCq92RCK+GhsT4//NsCtBAfIBtEK2f6NTyEYfcUy62sLrGQVD/VNtAV5G2n8DWAuMzihLjrfH1iIFV4JvVEY9uwBw9ndET4KokpiJDKyqLPvq6X32f7KyQOYtUfulFjU+cWY2LhqjRPQvEP+VX/sNrpkHy3shi5TViDRWXpPCdKnG7v/56keh7q1iemi0/pN1gv4neN04sVEnxWaA5bx1MpWnTYrrrUKIDiy+0cEZsfEY2tGSUgsqocSDghw9NjY1TQlO5N0ixbXXIdGIH667pEZVxMla365oiBD2W+F88wDJV8EjMC72jD4Qp5NA7r30el85q8Lz4+45Ol8+dPKwnbGW49TsWySwnfdgNFQodRIgfeY/J7xTvC1CCC+StHJZibFqVH28Bij1tqG4dxtz3g2falZ5/EzX1ZyTRmhHy0+zJth0Q40I8aRW/1ro8HH4nhGlbRWDQOBNHcxZHG7KdNNFSAKBn4XtBMm273eNBsvnSLde6ASdEkaVFohiCA3o2BbU8nTz5JL47gobU5kFRDa+jcwkNC8C52HU9wkBdNl+99gentUb4mz3bvcRARXAkrvEFWQY6jgEizxt8r88zlm8ddSvTLlUmoiMglf6jpY/9pQemp6oUdxAp9HWN+Fqc9p/fKCmC6joK1w3iOXEhxrfja4FM3AB54EUx9VisQXvor5OX/tek0ipFnHvXb6ISI12GhVIvGl46tJ+v5Rb/AV5sHGfRB38iLO7M5Yac3x+f6FMYXM48YjNH7/QiRfz5+Ib6vkvNshZXMK5vlZeuElKKMlit+8mYrf+EyKVigXIYQ/6f0cRbHDxnd9g5Wg7rDBaOTB6GsE+WONAwsunmORwpgCApcUdYMORiyAsW9/AV2OLIJf4Fp4lRh0koEtFC+k1FJNvolELDGn7fHtY3183QwzWjUC7r6yMiGhxUwxG1xCHHLzdDlGtgRKseFLyPDCX+31Eh8AwGxgJku0ywWU7hwf08zlwFwwWTcBVh4KSl2Lofrca5gvfgsvUyGqn3mdrka+vcgUv5G3NSimosCoCXIq5/G124ajlXHPO2uPLEbk5qTCPcjxCAVjUnxQ0/+nYhhJCEx/n/E2TGcsxbNMPjQEUvBlEd1W1rx/SnMmeBmoewq/rdxBfvljQ1ogFyhV/kPLF9DYFZY/DV0876K+PvcuINhWtpXhsa/6gxafvw81H8d2LjXff3AvSR2O+jg13geC8ZoG1YZUaLPGzOQmrfzRU/8SsEGvUgYxhhsnNj80hwJ/qF92YrL/3MidJeIUJO1qUJq+qpFkN3guA25ldP5D5q3bSThlJtFdxZy69CVLOhEa2tvwDxq3SFHiT0B+jh1u6WIGOxCs5BGla0v6iIxmbGrkkpyeTWz2xoEk8YoGmFEi2eQSbFGC+1YZkp+4tPK9LVJ/TxucVxpP51xZ9PmAft9jG7qfYkFzdhw12ajBrX9Nb/TiUlXG/XbXTNgs7dy+oVjGRR7zJq8BOicZEc5r2IvVqx2Z3OPIphvXP2SsXcNI+KN/bpXZny+Iw+5ogDgppyiWRmMaL1WELwsGtcMzw7xrqj/jLTuMXjJTVh2rbUUPlrosaR/a+bKl0jYNe5bxjHcc5KlM6WQMIActEBNkN7mLy7iM/XMXC1lxPseSllu/q6PAKjHerCJOPLihkxHwghGelmBpZ9u2i3BApy8OvKhM6p+OZA+uxvjm26AKmQyBsed+fGFtxvRXF227hdlwYJlCOoeWoQ6ZMA6bbtBvy3KSmYcC2sz2pA3qRX0V0X2nm7eBqS9wDv70NweBuLbjIoTa0z88/rPzEQdIHE+EvgkDCLuTOCH+2yTLmR0yX32l4TX+u4z0NSykZL0u+50+a0LVaf2mwl5UdN8apbFVBBWyH6axeywqKk6vN0ajLHECm416oqjowXfHyHY54f5fYVNIGbKTRe/SUU0FIg1g9/1pzlfobCK5ITDbQjJoN4j+f7VVWhh6XUs4yYxR1BhXmde3XCsA0FrF4JfINk81oP3azSPSvkMVDC48z8NqL/MtRvi5C+QvaSIdWlHgxmnTSIchT1E67Cy6FWLRamnquY2Tzo0Ro+JKnNpLGKrsl162OHfOuAO1P5YN4fKK5pn4vleewmc1tIxu5eN4drNGOvrlbE3CTBctqNp896Q+m5C8Ohi8IGHXVV24ZK6h4oAYhgJCEMzPo2BsRlzdeQXQZR1IE0qYI/mS7oey6p2sfWl2LmlYQ697nRN7Iz3+WD+Nnkg7E1ILr4zfLekcWeIUOiLnPbP41NjzSEDqHDp5ff7eTa59lJyPsiKv4P6C38GhUGds16Tf7llRZdbt1yQ9+7zX+BH1N+nUuVC6jxMuOy409KOw1U+OqtstIYAE/oM+31SeQj7hdzjKt3ff3hMAwLs7xi3GTAYiGoCcTtnhh4Mo4Ypjtjafex8lVe7KBY1pnSRhIs/k17TGy7ShgHzWZfm2V+W/60BAYwLIl3ffg5sKdRzQqQaY97TYYmn+CqalrFrjTQWZwCeWzYvD+RPZatem6yaAqwU0CcuKtShKwBNCttu+DqAEvCILj176p7chm6+HI5nYfxt1Fbh9yCir+0+3FcNne8MyhQKMEuiE23v1wCBZGB8IHitZiAcy9YEQ+vdgJh8dnjIHtErB01Tjrb0mUh3kLKIExJCmDLKgzz6vfeZ3VHgJAMnpEQCDOATXvaRoowsLU5yEFRtBpPQPr/VVOef4jTisaX6NEeDB1v5PRl0yHBrCyNDiyffG8GLr2VdQoMF7DFZjErJaLzTUX49GiYxHgHRVkrOPNu8LSI2UJMrpykoAHFk9ccKBQj811duU94kgEuLsdUw6F/wWsJAJU4TkN7Z3NUHZmpgAKtUzsCAJh27pXvkLOvI0P8VZ6AQnG5Vgx5RAHbHaTMbfMZsv126A5nznH2q7VrHF5+czWpJqoRpytJZdKaq61DgM7ZqH7d3yYaazaYMI8qziYYj3aJ8ZwA6iB/7C+VckZqecZ9af94xh09z3HKyslmp39IAUw/YNdKV/lLcPNEgKl+1fXhXAEDzeDljAmGugDgcfHh6xlSe6NPhGRLRjkVzod9XAMQqUMz6MtV7zGgRF6arkm939T4pBOE8svxnciXupaWRHs+WxcjFvpowDbS8MQLiLup1lt/T6+Kv+tsl26Wxzo+yLluUnBDcsFHQAAAAAAAAAORqudHF7FEBlr3Jco7i569NZwHfcU/310d820mHDzOmV1QAAAH6ETG/w3tUjL4wP81fvzJKJMEPbur0X4j8AnrxChwLiJbzgOwAAAATxna+I4M2dCzan7UewwEDtuIGi81EABJzdtFhxwd3hAACsPwKRFebjdet9qlnTQYg3zF8A9p3+nfMkmpzyQb2cNVpJzLRDwLa5WvUzAoIfJbdH2G00uP4G+w06O6azCaGdjf7/05myqDQvtEEKOE1lnroi3yXV+dZTUMgN08JAp06PJ7piF/JyxyVUPbAzZ3RIS/lyYYYX9Wx3BUOzkegpCCCzFzoM0O58YKyiraJOgb4iU8sW4l9n/z2RkK5X1YjojMPARFbLt3AghDJh1NbqDByWxuRyKNxBHdHLr4m+znxiPxfKgYacNcLif1q1yZiku8PvXVoW/hA8lqmkB3cIZS0wirljMW1tdzj8lhN/AYvZAZB1Wjji95xGgyVH/3I/a1z2WMFBM7PSqx/ei0x/x08Zri4E2I8NtAPlVFC/zLaP8Tm3kQDe6u1U6pnkEXOPwc+1nQHSSgECDcZ1lJ5AKcfXF54iwO7VxKrYioTSaf3UZcdzRHAAKoZgllL03mTtjoMao150Qe2PS8Lxulsum5s8jc4GAzBLs6VrtYTaMzR61q1rgS7Mt6T+ztseU1SghM4sq86ZTGxASCpcpspCXTnqEujQ2is5Tx3LVEbfh151ja5ZjBKu5pQabREEhJeq6uzDA17WXk24GbAjlKvwhxGsfCrnO4IquqEHIXgnvuU1ckN/gtIhNAVrJOQroM2yUa3hgfdLgXDASukG8UAFxn07aqVsCr1OZopQXVwpIEQpc1dJP6+y/gPYQF0ozyZJ4oP2XGYrxwn18HIoOJUes4iRWIM8aS+2dW4BaSDv+IrbUxdkMQ/8wTAoTDJ52cvSaPkxxleEwhaShYYRrlfQL7thdobXEAhhAMAI3h5jdNoZAGZD4x3Vuw2MqEJXI2B0pwj10iY8vuwtdy5u+MMhYBVNt7G7IztcDVjHd5aWxETtSwWwEHa8ytua6I+NscDqGkAzIzXNwsFVsGEhvw582VRVikqeurcXh33p9X+dSuBYbnhoa3qNgwgqMXQh7b5L3Zwx1hO2cqoig6m7x9dgvRc2PLdxo9Hg2rpWXlOXXE3RxLuJuICeI6rcwnt3Q0cdmGBK9xne2sKMHNapqvO6Hv7H7RciIX2I6x4xyrFJzOcOwvZ+F0NeJucQOcTIc65irM5em1Ery1yuGxdiR7/sTRQP5X1j90ioADxdeHSe2flWVN5mlmUwKhEE35a2V4aKvzk3l9IF19xw1wAYg1DXl5zT+TDRqCnvGyTqHivKk/MPDePz51e78LalZBUwsl2kchproyr/zVRkiqsVx2Np/XLVAjvEOtrAqP+5AB3Vd+GnSLbIdpqN8gom3ejeLkMAe/1c8SL7MDP9O0Z/UkTmKvNY3ifSemESeMqQlBgc26LTrnDPRpakFLBfzhoD7ZM0ZNrS0xnTs9Jzesy2HOjnDX9UiX7NrsWXXTXsnnCJsavYFuAt3JVckzYhZMND5Jj3OW76ZP98e9yq/hunBcrG1HeQ4pmUiAWbSJw8/QW3YTm0BLQlCX3qI/xfcGg7UpY06KKTL7yRQXx9vWsTsdAqh3vmSrn1CkjoGu5UojiSab8aSjQuJt0y15Y4ZHqClv4wAN5rL6gv8qqtu9GlEI2JaiywWIVsIUf++xUKf9NHk3sUi5057SiqmdPAoWJjHKumtQAAQcxS8vxHgErFcG+5POGXtzZexGC2sa75HT7qvnIn6Jv8ZaxWmzY/DBKwWOIo/ex3HYN3xulrUWhZJ3mpAk57TUSyqyS4Ms96WqA6Jo5xevk9yuY3lLBt1138O+gKgZRlhYGcCTLT6TLR0/BS90Y6aLPFmeFUAQtmrxVUnCGs/jChDCh8MMZaOomjCQetJNPO3jSJXqF6p2feIw7S76ZKVy1CTbbA3fZaBcP9OpnRW5xpuq01dy+NNoZS2vsxmRhuAGVD97EB6mwvxh9yQaTF7NaqXm0RIrTpofA90/oSDdhKYTapMk3xa2jrWVOQ2gp4ugJu6AN8+E2UVAKJ+PywQEU3yVqk7U27P6+VD9D69iHnKq//2qs3QHcYncoYESbwdH4kd1flXpH+JaOC2wxoDpwMMuFelMiqk7Z+GxG4E2m+JnMMY9FcvyTwfMxfMK3PUhYfmwV0xKSz/J/+6IXJXKc54YD+qkRPRcylTu4EKDOTqQSNXrovGsfajYeDsd72Ng2wNSIvf4RKbDtFLpzYxqnLOH1XVTTjaw7l4/mQZy8CkaMhESRKOPZljpZuekezft6trGEDIf77YfCbQr0s0HgMFh8DImOyocPVvO3isDzbWMlf1PZcxfbjd48fFVumshDlkX8Ava6L+XiAfCBXQW+TiqXQqRh7yqQjCyWAkn1rPm8XqQt3UUsRsed/rZGhC0x4qEsTUI86GPLFZVUIwjgQ87O4zun36h9+W3OASb/ysRvXFvLKELNVNDVrgKCcHcw/BINplmx8ERt8Y4f2vbVubEpxw8f9eM9gL6wDCOmTW5Bt72ClwEcgwWC9vl0fscjF8TwLx65buei2gdWQoYW0oBb/WXzhbx/b4bmer2oIrlNnpuuLnU+5lng5PHWtKWtYtj1gdEN98bybGfX+hV3wvPIUb3B5rMFiIXg6ns3947xCnE9boZYZU5+148Optbn/SxY6j9fbVN+K1aflC+Ix65ufPdP0euxsomyK1J+9uiuFpnfedTP2/R9w9V5SzyOorST8reRfCf+pPw3H8FWtr7wz5hOutEzSkbJ/1cxvkwB5TYkLq3vpKhp3LKJ4Tpi+AZS78xOJvudjSqQRuFLdnOjF0rZlgdSv8DNBaTyqwrZjmJZOX14WP2iRQrQxaGmbcGiULLo9fj06yQxilmcxdy62d/tZvnpIIiEyHEQN2EWkI7/EXpSf0lV4IuThNdKMcfWh6HI6LftWP+WGfXIj7HAqJPBmckDKJx3i99+iMgGSVaV1NI6fgTBUl8NkJfaz0y6PXYsbJdFb2aTTKKigmJtXKInoMsgR494dQGZ4h4EkoMKcz4XhJ++dNtW2tghk24yCcISKgUlJrW/NJRSA/5uqwND7d0ut9YSPrX4Yp4enYtxVme7FOrTYWbMuT0SGLPR5Oc57+llAwW68vLgGFBc3slMgwZq/b7ZhDL2V2ZaEVLPfY4AiI1osV8Ghu5L4rbhznKkwCET7Vs0EF8eAJx2YePMboUwoHCAi/63ir9Vc/1NA/dYo4/RedmjlH67ccnSb8qNYBViqGN1NgrnDjAfEbimQuS1+wm5D2IkcYQcm3XXr1PJ7S1yRo1y4AFFOMw/qrPLMCwpg4kx7GIqQ42grVQLr7pgj/9AHYbHMUUPofkJ2DVf5mzPIKQ62X1hiUJ9Tb/NspX92ZoNn4SfntTZzxaeUbwfNghs6vOGKLNJy4KOneLCy4UhSlOmMj30BiVJ8qf7SxspYFY4ALD9mczQMB16pY9z/MkfnAPI1sGqnV5pTOBxdiMtRLKkKgn5rCENQGpfkkiGwguH4xJN85qW2VC1wdBtohHtTHSlQYzQ9e7PdGM606AUsy2Oox5/hijnbLvXhfroXvR79DToOa6g3V8/BtxuD8KRGQWhfVl4PBA2CFHhwFq/cgi3Y/ZzLqssKhUKfKIs3IEWm3tUfjgnja8Kbump+QT5Da1l7/DTdFq/RUFtTt84W4zKAn61WIO3LwtHIdXp3W/36MKWRIiEv8NKClJTaIYoNxlQsTGyzM8ECTvp/SD3thSjUYrKplvvbjAvViOUPUI5DncllvewJDLhe75aqeJKVCUeCHDPbOuzpTOOgheHj9uWs9LAhTwNVTFD6h1+eYTxjhgTdQSmtrKd0MAVYhu1cZYp9H1Ii41yrSnMFA4JdxzwiLO3/Wwo3GrSDhQYfv6Dk+n3da371T9VwKp4/+UR9VUNZ+FAMJ3iQtT+LoY/vyJif0mlScCbVJ2H8/AJ9rohpfrSP2bLEqu6oII06Hx3zl0OZMOzR6mc6jVNVbujf8Vs7B7DwMf5IbEHjxTaJAzh3dl+ND11jty9foEE1mWdHzKqSss5L0EE86aory6h9jjbTDodlwenu2A1j/dZh3dvatjwA5bCkM6F9gs1xlw7UWQPWHt9NzesIJPzL+qlNGaeJyAcjCASyUzO5JmkYV360taWAlawVBneXSeReDGdzuMolySvo4lb3nkYZYQFOz3a9qSEgeElT6L4tsqOZlJkKQiQG9W2w5BKwgD5AcwHE7sWuC27Dbi/Ym0jywxQTWkVWoc09BmCsYYTXSe9sD6Ip+OQv8saiJGjntB/qlAJH6Vo4tWdm7+VSHYhnR6uV/68PQ+/kW4BmyQs5SlA/v/t8rdmO0Sab6CaFBk2Aa5bkSp2wN9yyboVvOM3dTswDqv0+qzJj8JkwEBmOhY70gD2AG0OVQOvW+OggWjrCEmLOUzUDzovlg5ss6LyIeUr+ZyusR5Mh4uL2+JgMns2YFItr6kTsCZfQYhavz8M00lU+dLqsLWIX7Za+d+0IG21JayPnLgCcfqOfuVbMEVyjIqhYmvWpKb4fSf+AAAAE181L+XHPBM+dp5LAraqa1o7jNojlCoEvtz61IaqJZ1oo+DipQCy6lLMhxxwbetZ6g5hg/+6Pk9eqGxRTQesAR25K284Y7zv0CwAWHnqNGpr5Gzfv7YGl0wmEQEypPjrupTw1U/MQRpg8wjME/XcdAMEVWEvPs4kXjwsBqh5IQWRZEie1m1dklBuvJ3xXvGZO3x2+NUxVZ9qbMKjueN+lnf1Vj8YeLoWbauRPxMNTcedEKd32TjTwgWShNS1z6Kn7RnQRVxbRjb3MCZ7Aje8nFVcV0eibpwfynuIpbBenHlKPLIeJQsuYbe33DB5GqKDdfLjIwM6uasmh0C/N15/urx5b7MUvrcxGiGID1Hm29RakipFEEcZxpzg6IcfWZ1o7PliuMs2oa/AbGGA1b5hc8AtMdXPxGgPuSewZv/G1/FocAKaihT/FEPiZmlNEbS2HIMzblmjMa/1uH/6DkKAtBfhnbT9Foq/+HUcgLaF0DphMc8qtY0HyedBGT8+LWwoMmtMf3aggrQVxWd1jHx7uIAhnkJnZp+MvYAke9a6PTZI1bsfwKEgwlicD/MiBSZVzKWEqWufRU/aM6CKuJa39760TnCB4EDbzbbHhGOzepvjPZ3ZIHexfw+ia9JimSWruTJCG1HLVgi2B63OqXVAo8lbkZaKQWfLxz/u7fhH/WteSwHpkF9jCbf7Ry1v1zHAaxxGiLB90FNQF0BKH/IEPcBClrgyR8LxNBL5GRMOgQUA2O4ynPsLpAWXyi7zy+8h+cryFybRYriar9hhXQ7r9aiCNsEvbsq4O/QkYdrxbt/sl0iLyt/2T2SRnpmDHYPNyBGCPBb2BBbgqpnYgRBTJb5+7ntmsqnze1iKpvpYBvUfWa5OB9Y6r7snWi6KvexGGye33SlHtQNMgFfktuWPb9/ge9QUJrjYw6Rvmi5xNxrzhCcukHsq3yK0Za43u+pXpmPIn78+m7UC+1dOY8miYG+SRflHx4+Qm2nVls3w9b77obkG4DarAepqSyxfbo7DEQCzcjjA7NGgUSiL6Y0ZPSvG5OuwGUSC6dq4izf+6Bs9+SaWjhXn5rFgyV0hCKveNXVYP5/JLaeZMbHh2S0TNCXOmms70e+YivVgSpPO/vLrVLiR8/eCYn6bWJurBzBK4XCqWjavuhV53a9Hay12tasIbVabuPGKLfTsLCgqAT4Jd5w9EMkCx68wwFVkdaUWfcDxYX4bBlHYaXzY4jke1bI3APgaH3JjsdjjdHH4cs3Vq2vKchOHB/V2gsARz8BHcHTUW9ryhkrh8V+M2F4RVJyyNc+6S1YpqSaWrWRoMYSzsgDsdjFZ/Edxo1ZtRearbR7UpQPIAaNJIc+CZl5vfGNm2rb2kWSQPXJX+BlJ27Tjhzw9B4DSgz3jEnlZcRHgHaMsCO9uAUtNcZEcHGPQBLRm7Xl5/U0mA0FdlnrLlG3Py8gynUYOlX/i3BrxFGG0sOljYb1Eaw9xW+ujf//mRh+rE9GtAmvQsekbLDmVxeYuWXZ4+hsdRP0WO3yeu9g9XDkJMfXiShAxERV0qasaY6i8NlRBmObNzyM3KR3VmhGmDO33nY+c8zy9OfdX1PHqyGL1hLs0pZaY8pW2aJLeapuCnV0GswEEPki2HOiX/I6oiWI/1Nufanh60dsMFlTJTTXmq5F02TVbB3PHhfZb7o/NGqTj0Gm3f74kQ0e0AVfe0fhfQ2kMAXb5ZIDUETYT010h1PR0Hs04v6X9ONDPpNKTQeH0BCZSPZVcPX621i75k4gvi5+gye8WnMgrPeRik+lPokr4kQDFfGWjS1Qeq6fN8En4uG5A2t0LoC5nAK8pzUBpogAA6HcgnQEkI5McX8meOm0p7r9MkQdVRtNzOEDbJkLdlgYXqxXl42oL2B8uFGaoy4cR6cdhTOPwrtkqkVnDksYzRwy+LJlKf6sD93eZqueyd5bcvg1JJOrtPnb1SoZOl1hxd56KG2HsbxqYrWb8n6SBGA1kI3hHCrfIYr8CE6NC2p2I2fZgx4uX6aJsNof1RjrQCgVFIFfd80e4KzayWYTBPpEKzYDauBr017hPCh2fS0Lw69EcMNCHL1LqxBUeaxrciq/4qXwJhO13AqIUQAYe4jD64V5sNphVE6VjaE9hId+vMXxNr3xmKT/fBosG9Lw2XE/naXp5GKrwHCAWzRocMe/Drt5+fZ1CtiZ9Jr3UwiNYbBRP9H3umw/wp2dvXU7TLXMHArtXo80u3OKLc+Qbz08e+GN1TtZWfegUSUdq9g3+RndvsLAHNXjRmRmdVNOjQ7ovaTLa4RZj55OW+ty8lbd3u93hyJO050+HpR69jeGg3w5o9ZccxbO7MpRW2fiaEaw2bZOj3/+NMbLvzQKX4OinWmRWQeNCy+LkrkTBmAa8f67QnHyodw/ZjwfaOCFkWRQhet/Tt6uYuli72+C8GvoYBNR8WwAAAABCMa2l0Yi59zpRobrcPYAAUtoe35LypRWgNcrHclqFzOMbqwax3YjWMvxVJkw66xYNzDL9URUbQAAYcdfXjU8Q78eJ8dmJMq2f4xWsTCD3GSAAAAAAAAAAAAAAAAAAAA=","how":[["논문 읽기","논문을 고르고 시작 누르기"],["다른 일","하는 일을 적고 엔터"]]},{"name":"타이머 묻기","tag":"추가","art":"data:image/webp;base64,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","how":[["뜨는 때","타이머 없이 10초 넘게 글을 쓸 때"],["끄기","상태 표시줄의 타이머 → 타이머 없이 쓰면 묻기"]]},{"name":"잔디와 그래프","tag":"추가","art":"data:image/webp;base64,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","how":[["잔디","리뷰한 논문, 집중한 시간, 만든 노트"],["그래프","날마다 쓴 글자 수와 집중한 시간"]]},{"name":"수식 형광펜","tag":"수정","art":"data:image/webp;base64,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","how":[["고친 것","형광펜이 수식에서 끊기던 문제"]]},{"name":"머메이드 그림","tag":"수정","art":"data:image/webp;base64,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","how":[["고친 것","작은 그림이 왼쪽으로 쏠리던 문제"]]},{"name":"패치노트 창","tag":"수정","art":"update","how":[["고친 것","다음 버튼이 창 맨 아래에 붙던 문제"]]}]},
  {"version":"1.0.1","date":"2026-12-24","notes":["추가: 새 버전 알림"],"pages":[{"name":"새 버전 알림","tag":"추가","art":"data:image/webp;base64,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","how":[["설치","알림의 업데이트 누르기"],["알림 끄기","설정 → Review Anything → 새 버전 알림"]]}]},
  {"version":"1.0.0","date":"2026-12-24","notes":["첫 버전"]},
];      // 최신이 맨 앞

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
/* ---------- 사용법 창: 왼쪽 기능 이름, 오른쪽에서 그 기능이 움직이는 모습 ----------
 * 그림은 전부 DOM + src/host.css 의 애니메이션. 움직임 줄이기를 켠 사람에게는 끝난 모습만 보임. */
function h(sel, ...kids) {
  const [tag, ...cls] = sel.split(".");
  const el = document.createElement(tag || "div");
  if (cls.length) el.className = cls.map((c) => "ra-" + c).join(" ");
  el.append(...kids);
  return el;
}
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) el.setAttribute(k === "cls" ? "class" : k, attrs[k]);
  el.append(...kids);
  return el;
}
const cursor = (name) => svg("svg", { cls: "ra-cursor ra-cursor-" + name, viewBox: "0 0 16 20", width: 16, height: 20 },
  svg("path", { d: "M1.5 1.2v14.6l3.8-3.5 2.5 5.9 2.6-1.1-2.5-5.8h5.2z" }));
const lines = (...w) => w.map((x) => { const l = h(".line"); l.style.width = x + "%"; return l; });
// 어텐션 지도 한 장 (캡션, 열 그림에 씀)
function heatmap(n) {
  const box = h(".heat");
  box.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const cell = h(".heat-cell");
    cell.style.opacity = c > r ? 0.05 : Math.max(0.14, 0.95 - Math.abs(r - c) * 0.27 + (c === 1 ? 0.3 : 0));
    box.append(cell);
  }
  return box;
}

const SCENES = {
  paper() {
    const card = (title, year, cls = "") => h(".card" + cls, h(".cover", h(".cover-title", title), ...lines(46, 88, 84, 70)), h(".card-title", title), h(".card-year", year));
    const col = (name, tone, ...cards) => h(".col", h(".pill." + tone, name), ...cards);
    return h(".scene.s-paper",
      h(".url", h("span.url-text", "arxiv.org/abs/1706.03762")),
      h(".board",
        col("예정", "gray"),
        col("읽는 중", "brown"),
        col("리뷰", "orange", card("Vision Transformer", "2021")),
        card("Attention Is All You Need", "2017", ".mover")));
  },
  // 시작하면 선글라스를 쓰고, 시간이 올라가고, 오늘 칸이 칠해짐
  home() {
    const c = COVER.cast.find((x) => x.name === "bacon"), face = img("face", c.src), shades = h(".shades", img("shades-img", COVER.shades));
    Object.assign(face.style, { width: c.w + "em", left: c.x + "em", top: c.y + "em" });
    Object.assign(shades.style, { width: c.g + "em", transform: `translate(-50%, -50%) rotate(${c.r}deg)` });
    const me = h(".me", h(".eyes", face, shades)), grass = h(".grass"), COLS = 23;
    me.style.background = c.bg;
    for (let i = 0; i < COLS * 7 - 2; i++) {
      const cell = h("span.g" + (i === COLS * 7 - 3 ? ".g-today" : "")), v = Math.sin(i * 12.9898) * 43758.5453, r = v - Math.floor(v);      // 늘 같은 무늬
      if (i < COLS * 7 - 3) cell.style.opacity = r < 0.42 - i / 700 ? 0 : [0.32, 0.55, 0.78, 1][Math.floor(r * 97) % 4];
      grass.append(h("span.g-box", cell));
    }
    const stat = (k, v) => h(".stat", h("b", v), h("span", k));
    return h(".scene.s-home", h(".page",
      h(".who", me, h(".who-text", h(".who-name", "이름"), h(".who-stats", stat("리뷰한 논문", "12편"), stat("이번 주 집중", "6시간 20분"), stat("연속", "9일")))),
      h(".timer", h(".timer-text", h(".clock"), h(".timer-paper", "Attention Is All You Need")), h(".start", "시작")),
      grass), cursor("home"));
  },
  graph() {
    const dot = (x, y, r, cls = "") => svg("circle", { cx: x, cy: y, r, cls: "ra-dot " + cls });
    const edge = (a, b) => svg("path", { d: `M${a}L${b}`, cls: "ra-edge", pathLength: 1 });
    const A = "150,128", B = "356,158";
    return h(".scene.s-graph", h(".page", svg("svg", { viewBox: "0 0 500 290", cls: "ra-graph" },
      svg("g", { cls: "ra-region ra-blue" }, svg("path", { d: "M62 78C82 34 146 44 190 54s66 38 62 78-10 88-62 98-104 2-126-36-20-72-2-116z" }), svg("text", { x: 84, y: 34 }, "Vision Transformer")),
      svg("g", { cls: "ra-region ra-orange" }, svg("path", { d: "M300 92c34-32 92-26 122 4s32 84 10 122-78 42-116 22-46-46-44-80 6-48 28-68z" }), svg("text", { x: 316, y: 58 }, "Positional Embedding")),
      edge(A, "96,92"), edge(A, "92,176"), edge(A, "160,204"), edge(A, "206,84"), edge(A, "214,164"),
      edge(B, "310,116"), edge(B, "404,112"), edge(B, "410,204"), edge(B, "324,214"),
      dot(96, 92, 5), dot(92, 176, 6), dot(160, 204, 5), dot(206, 84, 5), dot(214, 164, 6), dot(310, 116, 5), dot(404, 112, 6), dot(410, 204, 5), dot(324, 214, 5),
      dot(150, 128, 10, "ra-hub-blue"), dot(356, 158, 10, "ra-hub-orange"))));
  },
  columns() {
    return h(".scene.s-columns", h(".page",
      h(".page-title", "Self-Attention"),
      h(".split", h(".split-left", ...lines(100, 94, 98, 62), h(".gap"), ...lines(96, 100, 48)), h(".split-bar"), h(".split-right", heatmap(6)))), cursor("columns"));
  },
  table() {
    const row = (tag, a, b, c) => h("tr", h(tag + ".c1", a), h(tag, b), h(tag, c));
    return h(".scene.s-table", h(".page", h(".page-title", "ImageNet 결과"),
      h(".table-wrap", h("table.table", h("tbody", row("th", "모델", "정확도", "사전학습"), row("td", "ViT-L/16", "85.3", "JFT-300M"), row("td", "DeiT-B", "83.4", "없음"), row("td", "ResNet-50", "76.1", "없음"))), h(".guide-line")), h(".gap"), h(".gap"), h(".gap"), ...lines(100, 94, 61)), cursor("table"));
  },
  caption() {
    return h(".scene.s-caption", h(".page", ...lines(100, 72), h(".figure", heatmap(7), h(".caption", "< 앞 단어만 보는 어텐션 >"))), h(".ctx", h("div", "이미지 복사"), h(".ctx-on", "캡션 넣기"), h("div", "이미지 저장")), cursor("caption"));
  },
  toolbar() {
    const btn = (icon, cls = "") => { const b = h(".tb" + cls); setIcon(b, icon); return b; };
    return h(".scene.s-toolbar", h(".page",
      h(".bar", btn("heading"), h(".bar-sep"), btn("bold", ".tb-bold"), btn("italic"), btn("highlighter", ".tb-mark"), h(".bar-sep"), btn("list"), btn("table"), btn("columns-2"), btn("sigma")),
      h(".sentence", "트랜스포머는 ", h("span.w-bold", "순환 없이"), " ", h("span.w-mark", "어텐션만으로"), " 문장을 읽는다."), ...lines(97, 92, 95, 58), h(".gap"), ...lines(94, 98, 90, 36)), cursor("toolbar"));
  },
  explorer() {
    const row = (name, cls) => h(".file" + cls, name);
    return h(".scene.s-explorer", h(".tree", h(".folder", "논문"), h(".files", row("Universal Transformers", ".f1"), row("ConvPE", ".f2"), row("YaRN", ".f3"), row("오늘 읽을 논문", ".f4"))), cursor("explorer"));
  },
};

// "⌘P → …" 의 ⌘P 를 키 모양으로
const keyed = (s) => s.startsWith(KEY) ? [h("span.key", KEY), s.slice(KEY.length)] : [s];

// at: 처음에 보여 줄 기능. "setup" 이면 바로 시작 설정
/* ---------- 표지: 네 사람이 한 명씩 선글라스를 쓰고, 끝에 넷이 나란히 섬 ----------
 * 스타일의 기본값이 끝난 모습이고 애니메이션은 거기로 가는 길. 건너뛰면 finish() 만 함. */
const COVER = {"logo":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9Ii0yIC0xMyA1MTUgMjI4IiByb2xlPSJpbWciIGFyaWEtbGFiZWw9IlJldmlldyBBbnl0aGluZyI+PHBhdGggZmlsbD0iI2YzZjNmMyIgZD0iTTAuMCA4NC40TDAuMCAwLjBMNDIuOSAwLjBRNzMuMyAwLjAgNzMuMyAyNS4zUTczLjMgNTAuNiA0MC4wIDUwLjZMMjEuMiA1MC42TDIxLjIgODQuNEwwLjAgODQuNFpNNTEuNCA4NC40TDI2LjUgNDQuOUw0OS43IDQ0LjlMNzUuMiA4NC40TDUxLjQgODQuNFpNMjEuMiAzNC4zTDQxLjMgMzQuM1E0Ni42IDM0LjMgNDkuNSAzMi4wUTUyLjQgMjkuNyA1Mi40IDI1LjNRNTIuNCAyMC45IDQ5LjQgMTguNlE0Ni41IDE2LjIgNDAuOSAxNi4yTDIxLjIgMTYuMkwyMS4yIDM0LjNaTTEwOS42IDg2LjBRMTAwLjIgODYuMCA5Mi41IDgxLjlRODQuNyA3Ny44IDgwLjEgNzAuM1E3NS40IDYyLjkgNzUuNCA1Mi42UTc1LjQgNDIuNSA3OS45IDM1LjFRODQuNSAyNy43IDkyLjIgMjMuNlE5OS45IDE5LjUgMTA5LjYgMTkuNVExMTQuOSAxOS41IDEyMC40IDIxLjFRMTI1LjkgMjIuNyAxMzAuNSAyNi43UTEzNS4xIDMwLjggMTM4LjAgMzguMVExNDAuOCA0NS40IDE0MC44IDU2LjdMODguNiA1Ni43TDg4LjYgNDUuOUwxMjIuNCA0NS45TDEyMC45IDQ4LjhRMTIwLjQgNDMuMyAxMTguOCAzOS45UTExNy4xIDM2LjUgMTE0LjYgMzUuMFExMTIuMSAzMy40IDEwOS4wIDMzLjRRMTA0LjcgMzMuNCAxMDIuMCAzNS45UTk5LjMgMzguNCA5OC4wIDQyLjhROTYuNyA0Ny4yIDk2LjcgNTIuN1E5Ni43IDYxLjEgOTkuNyA2Ni4yUTEwMi43IDcxLjIgMTA5LjQgNzEuMlExMTMuNSA3MS4yIDExNi42IDY5LjFRMTE5LjYgNjYuOSAxMjEuNCA2Mi4zTDEzOS43IDY2LjZRMTM3LjQgNzMuNSAxMzIuNyA3Ny44UTEyNy45IDgyLjEgMTIxLjggODQuMFExMTUuNyA4Ni4wIDEwOS42IDg2LjBaTTE2My43IDg0LjRMMTM5LjcgMjEuMUwxNjIuNyAyMS4xTDE3Ni41IDY5LjJMMTc1LjAgNjkuMkwxODguOCAyMS4xTDIxMS44IDIxLjFMMTg3LjkgODQuNEwxNjMuNyA4NC40Wk0yMTYuMCA4NC40TDIxNi4wIDIxLjFMMjM2LjYgMjEuMUwyMzYuNiA4NC40TDIxNi4wIDg0LjRaTTIyNi4zIDE0LjhRMjIwLjMgMTQuOCAyMTYuOSAxMS4zUTIxMy40IDcuOSAyMTMuNCAxLjlRMjEzLjQgLTQuMSAyMTYuOSAtNy42UTIyMC4zIC0xMS4wIDIyNi4zIC0xMS4wUTIzMi4zIC0xMS4wIDIzNS44IC03LjZRMjM5LjIgLTQuMSAyMzkuMiAxLjlRMjM5LjIgNy45IDIzNS44IDExLjNRMjMyLjMgMTQuOCAyMjYuMyAxNC44Wk0yNzcuNSA4Ni4wUTI2OC4xIDg2LjAgMjYwLjQgODEuOVEyNTIuNiA3Ny44IDI0OC4wIDcwLjNRMjQzLjMgNjIuOSAyNDMuMyA1Mi42UTI0My4zIDQyLjUgMjQ3LjggMzUuMVEyNTIuNCAyNy43IDI2MC4xIDIzLjZRMjY3LjggMTkuNSAyNzcuNSAxOS41UTI4Mi44IDE5LjUgMjg4LjMgMjEuMVEyOTMuOCAyMi43IDI5OC40IDI2LjdRMzAzLjAgMzAuOCAzMDUuOSAzOC4xUTMwOC43IDQ1LjQgMzA4LjcgNTYuN0wyNTYuNSA1Ni43TDI1Ni41IDQ1LjlMMjkwLjMgNDUuOUwyODguOCA0OC44UTI4OC4zIDQzLjMgMjg2LjcgMzkuOVEyODUuMCAzNi41IDI4Mi41IDM1LjBRMjgwLjAgMzMuNCAyNzYuOSAzMy40UTI3Mi42IDMzLjQgMjY5LjkgMzUuOVEyNjcuMiAzOC40IDI2NS45IDQyLjhRMjY0LjYgNDcuMiAyNjQuNiA1Mi43UTI2NC42IDYxLjEgMjY3LjYgNjYuMlEyNzAuNiA3MS4yIDI3Ny4zIDcxLjJRMjgxLjQgNzEuMiAyODQuNSA2OS4xUTI4Ny41IDY2LjkgMjg5LjMgNjIuM0wzMDcuNiA2Ni42UTMwNS4zIDczLjUgMzAwLjYgNzcuOFEyOTUuOCA4Mi4xIDI4OS43IDg0LjBRMjgzLjYgODYuMCAyNzcuNSA4Ni4wWk0zMjQuNiA4NC40TDMxMC4wIDIxLjFMMzMxLjIgMjEuMUwzMzkuNiA3MS43TDMzOC4yIDcxLjdMMzQ5LjMgMjEuMUwzNzYuNyAyMS4xTDM4Ny42IDcxLjdMMzg1LjkgNzEuN0wzOTQuNyAyMS4xTDQxNC41IDIxLjFMMzk5LjkgODQuNEwzNzEuNSA4NC40TDM2MC42IDI3LjhMMzY0LjEgMjcuOEwzNTMuMCA4NC40TDMyNC42IDg0LjRaTS0wLjUgMTg4LjZMMzAuNiAxMDQuMkw1OC42IDEwNC4yTDg5LjUgMTg4LjZMNjYuNyAxODguNkw0NC41IDExOC4yTDIyLjMgMTg4LjZMLTAuNSAxODguNlpNMjEuOCAxNjcuM0wyMS44IDE1MC41TDY3LjAgMTUwLjVMNjcuMCAxNjcuM0wyMS44IDE2Ny4zWk05My4wIDE4OC42TDkzLjAgMTI1LjNMMTEzLjAgMTI1LjNMMTEzLjAgMTQwLjBMMTEyLjUgMTM3LjNRMTE1LjYgMTMwLjggMTIwLjcgMTI3LjJRMTI1LjkgMTIzLjcgMTMzLjMgMTIzLjdRMTQwLjkgMTIzLjcgMTQ1LjYgMTI3LjJRMTUwLjIgMTMwLjcgMTUyLjMgMTM2LjdRMTU0LjUgMTQyLjggMTU0LjUgMTUwLjVMMTU0LjUgMTg4LjZMMTMzLjkgMTg4LjZMMTMzLjkgMTUxLjhRMTMzLjkgMTQ1LjQgMTMyLjEgMTQyLjFRMTMwLjMgMTM4LjkgMTI1LjUgMTM4LjlRMTE5LjYgMTM4LjkgMTE2LjYgMTQ0LjNRMTEzLjYgMTQ5LjcgMTEzLjYgMTYxLjJMMTEzLjYgMTg4LjZMOTMuMCAxODguNlpNMTY4LjEgMjExLjRMMTY4LjEgMTk2LjhMMTc5LjMgMTk2LjhRMTgwLjYgMTk2LjggMTgxLjIgMTk2LjNRMTgxLjggMTk1LjggMTgyLjQgMTk0LjVMMTg1LjEgMTg3LjNMMTg0LjEgMTk0LjRMMTU1LjcgMTI1LjNMMTc4LjYgMTI1LjNMMTkzLjQgMTczLjVMMTkxLjkgMTczLjRMMjA2LjYgMTI1LjNMMjI5LjYgMTI1LjNMMjAwLjUgMTk5LjZRMTk3LjggMjA2LjUgMTkzLjIgMjA5LjBRMTg4LjYgMjExLjQgMTgyLjEgMjExLjRMMTY4LjEgMjExLjRaTTI1NC4xIDE4OC42UTI0NS43IDE4OC42IDI0MS42IDE4NC43UTIzNy40IDE4MC45IDIzNy40IDE3My40TDIzNy40IDEzOS45TDIyOC44IDEzOS45TDIyOC44IDEyNS4zTDIzNy40IDEyNS4zTDIzNy40IDExMy4yTDI1OC4wIDEwOC4xTDI1OC4wIDEyNS4zTDI2OS4zIDEyNS4zTDI2OS4zIDEzOS45TDI1OC4wIDEzOS45TDI1OC4wIDE3MC42UTI1OC4wIDE3Mi42IDI1OC41IDE3My4zUTI1OS4xIDE3My45IDI2MC45IDE3My45TDI3MC42IDE3My45TDI3MC42IDE4OC42TDI1NC4xIDE4OC42Wk0yNzcuNiAxODguNkwyNzcuNiAxMDAuN0wyOTguMiAxMDAuN0wyOTguMiAxNDAuMUwyOTcuMSAxMzcuNVEzMDAuMSAxMzAuOCAzMDUuMyAxMjcuMlEzMTAuNSAxMjMuNyAzMTcuOSAxMjMuN1EzMjUuNSAxMjMuNyAzMzAuMiAxMjcuMlEzMzQuOSAxMzAuNyAzMzcuMCAxMzYuN1EzMzkuMSAxNDIuOCAzMzkuMSAxNTAuNUwzMzkuMSAxODguNkwzMTguNiAxODguNkwzMTguNiAxNTMuMFEzMTguNiAxNDUuNCAzMTYuOSAxNDIuMVEzMTUuMiAxMzguOSAzMTAuNCAxMzguOVEzMDQuMSAxMzguOSAzMDEuMSAxNDMuOFEyOTguMiAxNDguOCAyOTguMiAxNTguN0wyOTguMiAxODguNkwyNzcuNiAxODguNlpNMzQ3LjkgMTg4LjZMMzQ3LjkgMTI1LjNMMzY4LjUgMTI1LjNMMzY4LjUgMTg4LjZMMzQ3LjkgMTg4LjZaTTM1OC4yIDExOC45UTM1Mi4yIDExOC45IDM0OC44IDExNS41UTM0NS4zIDExMi4wIDM0NS4zIDEwNi4xUTM0NS4zIDEwMC4xIDM0OC44IDk2LjZRMzUyLjIgOTMuMiAzNTguMiA5My4yUTM2NC4yIDkzLjIgMzY3LjcgOTYuNlEzNzEuMSAxMDAuMSAzNzEuMSAxMDYuMVEzNzEuMSAxMTIuMCAzNjcuNyAxMTUuNVEzNjQuMiAxMTguOSAzNTguMiAxMTguOVpNMzc5LjIgMTg4LjZMMzc5LjIgMTI1LjNMMzk5LjEgMTI1LjNMMzk5LjEgMTQwLjBMMzk4LjcgMTM3LjNRNDAxLjcgMTMwLjggNDA2LjkgMTI3LjJRNDEyLjEgMTIzLjcgNDE5LjUgMTIzLjdRNDI3LjEgMTIzLjcgNDMxLjggMTI3LjJRNDM2LjQgMTMwLjcgNDM4LjUgMTM2LjdRNDQwLjYgMTQyLjggNDQwLjYgMTUwLjVMNDQwLjYgMTg4LjZMNDIwLjEgMTg4LjZMNDIwLjEgMTUxLjhRNDIwLjEgMTQ1LjQgNDE4LjMgMTQyLjFRNDE2LjQgMTM4LjkgNDExLjcgMTM4LjlRNDA1LjggMTM4LjkgNDAyLjggMTQ0LjNRMzk5LjcgMTQ5LjcgMzk5LjcgMTYxLjJMMzk5LjcgMTg4LjZMMzc5LjIgMTg4LjZaTTQ3Ni44IDIxMy4wUTQ2MS4wIDIxMy4wIDQ1My4zIDIwOC45UTQ0NS42IDIwNC44IDQ0NS42IDE5Ni4zUTQ0NS42IDE5MC45IDQ0OC40IDE4Ny44UTQ1MS4xIDE4NC44IDQ1NS4yIDE4My41UTQ1My4wIDE4MS45IDQ1MS44IDE3OS42UTQ1MC42IDE3Ny4yIDQ1MC42IDE3NC41UTQ1MC42IDE3MC45IDQ1Mi45IDE2OC4xUTQ1NS4yIDE2NS40IDQ1OS41IDE2NC4xUTQ1NC45IDE2MS4yIDQ1Mi4zIDE1Ni42UTQ0OS43IDE1Mi4wIDQ0OS43IDE0Ni4zUTQ0OS43IDEzOS41IDQ1My4yIDEzNC40UTQ1Ni44IDEyOS40IDQ2My4xIDEyNi41UTQ2OS40IDEyMy43IDQ3Ny42IDEyMy43UTQ4NS45IDEyMy43IDQ5Mi4yIDEyNi41UTQ5OC41IDEyOS40IDUwMi4wIDEzNC41UTUwNS42IDEzOS42IDUwNS42IDE0Ni4zUTUwNS42IDE1My4wIDUwMi4xIDE1OC4xUTQ5OC41IDE2My4xIDQ5Mi4yIDE2Ni4wUTQ4NS45IDE2OC44IDQ3Ny42IDE2OC44TDQ3My44IDE2OC44UTQ2OC43IDE2OC44IDQ2OC43IDE3MS40UTQ2OC43IDE3NC4wIDQ3My45IDE3NC4wTDQ4Ni44IDE3NC4wUTQ5Mi45IDE3NC4wIDQ5Ny40IDE3NS41UTUwMS45IDE3Ni45IDUwNC45IDE3OS42UTUwNy45IDE4Mi4zIDUwOS40IDE4NS45UTUxMC45IDE4OS40IDUxMC45IDE5My42UTUxMC45IDIwMy40IDUwMi45IDIwOC4yUTQ5NC45IDIxMy4wIDQ3OC41IDIxMy4wTDQ3Ni44IDIxMy4wWk00NzcuNCAyMDAuNUw0NzguOSAyMDAuNVE0OTAuMiAyMDAuNSA0OTAuMiAxOTMuOFE0OTAuMiAxOTEuMiA0ODguMiAxODkuNVE0ODYuMiAxODcuNyA0ODAuOCAxODcuN0w0NzMuNiAxODcuN1E0NzAuOCAxODcuNyA0NjguMyAxODkuMlE0NjUuOCAxOTAuNyA0NjUuOCAxOTQuMVE0NjUuOCAxOTcuMyA0NjguNiAxOTguOVE0NzEuNCAyMDAuNSA0NzcuNCAyMDAuNVpNNDc3LjYgMTU2LjNRNDgxLjggMTU2LjMgNDg0LjEgMTUzLjZRNDg2LjQgMTUxLjAgNDg2LjQgMTQ2LjNRNDg2LjQgMTQxLjYgNDg0LjEgMTM5LjBRNDgxLjggMTM2LjMgNDc3LjYgMTM2LjNRNDczLjUgMTM2LjMgNDcxLjIgMTM5LjBRNDY4LjggMTQxLjYgNDY4LjggMTQ2LjNRNDY4LjggMTUxLjAgNDcxLjIgMTUzLjZRNDczLjUgMTU2LjMgNDc3LjYgMTU2LjNaTTQ4Ni42IDEzMy44TDQ4Ni42IDEyNy4zUTQ4Ni42IDExOS45IDQ5MC43IDExNi4xUTQ5NC45IDExMi4zIDUwMy4zIDExMi4zTDUwOC44IDExMi4zTDUwOC44IDEyNi45TDUwMS40IDEyNi45UTQ5OS42IDEyNi45IDQ5OS4wIDEyNy42UTQ5OC41IDEyOC4yIDQ5OC41IDEzMC4yTDQ5OC41IDEzMy44TDQ4Ni42IDEzMy44WiIvPjwvc3ZnPgo=","shades":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiA2IiBzaGFwZS1yZW5kZXJpbmc9ImNyaXNwRWRnZXMiPjxwYXRoIGZpbGw9IiMwYzBjMGUiIGQ9Ik0wIDBoMXYxaC0xek0xIDBoMXYxaC0xek0yIDBoMXYxaC0xek0zIDBoMXYxaC0xek00IDBoMXYxaC0xek01IDBoMXYxaC0xek02IDBoMXYxaC0xek03IDBoMXYxaC0xek04IDBoMXYxaC0xek05IDBoMXYxaC0xek0xMCAwaDF2MWgtMXpNMTEgMGgxdjFoLTF6TTEyIDBoMXYxaC0xek0xMyAwaDF2MWgtMXpNMTQgMGgxdjFoLTF6TTE1IDBoMXYxaC0xek0xNiAwaDF2MWgtMXpNMTcgMGgxdjFoLTF6TTE4IDBoMXYxaC0xek0xOSAwaDF2MWgtMXpNMjAgMGgxdjFoLTF6TTIxIDBoMXYxaC0xek0yMiAwaDF2MWgtMXpNMjMgMGgxdjFoLTF6TTI0IDBoMXYxaC0xek0yNSAwaDF2MWgtMXpNMjYgMGgxdjFoLTF6TTI3IDBoMXYxaC0xek0yOCAwaDF2MWgtMXpNMjkgMGgxdjFoLTF6TTMwIDBoMXYxaC0xek0zMSAwaDF2MWgtMXpNMCAxaDF2MWgtMXpNMSAxaDF2MWgtMXpNMiAxaDF2MWgtMXpNMyAxaDF2MWgtMXpNNCAxaDF2MWgtMXpNNSAxaDF2MWgtMXpNNiAxaDF2MWgtMXpNNyAxaDF2MWgtMXpNOCAxaDF2MWgtMXpNOSAxaDF2MWgtMXpNMTAgMWgxdjFoLTF6TTExIDFoMXYxaC0xek0xMiAxaDF2MWgtMXpNMTMgMWgxdjFoLTF6TTE0IDFoMXYxaC0xek0xNSAxaDF2MWgtMXpNMTYgMWgxdjFoLTF6TTE3IDFoMXYxaC0xek0xOCAxaDF2MWgtMXpNMTkgMWgxdjFoLTF6TTIwIDFoMXYxaC0xek0yMSAxaDF2MWgtMXpNMjIgMWgxdjFoLTF6TTIzIDFoMXYxaC0xek0yNCAxaDF2MWgtMXpNMjUgMWgxdjFoLTF6TTI2IDFoMXYxaC0xek0yNyAxaDF2MWgtMXpNMjggMWgxdjFoLTF6TTI5IDFoMXYxaC0xek0zMCAxaDF2MWgtMXpNMzEgMWgxdjFoLTF6TTIgMmgxdjFoLTF6TTMgMmgxdjFoLTF6TTQgMmgxdjFoLTF6TTUgMmgxdjFoLTF6TTYgMmgxdjFoLTF6TTcgMmgxdjFoLTF6TTggMmgxdjFoLTF6TTkgMmgxdjFoLTF6TTEwIDJoMXYxaC0xek0xMSAyaDF2MWgtMXpNMTIgMmgxdjFoLTF6TTEzIDJoMXYxaC0xek0xOCAyaDF2MWgtMXpNMTkgMmgxdjFoLTF6TTIwIDJoMXYxaC0xek0yMSAyaDF2MWgtMXpNMjIgMmgxdjFoLTF6TTIzIDJoMXYxaC0xek0yNCAyaDF2MWgtMXpNMjUgMmgxdjFoLTF6TTI2IDJoMXYxaC0xek0yNyAyaDF2MWgtMXpNMjggMmgxdjFoLTF6TTI5IDJoMXYxaC0xek0zIDNoMXYxaC0xek00IDNoMXYxaC0xek01IDNoMXYxaC0xek02IDNoMXYxaC0xek03IDNoMXYxaC0xek04IDNoMXYxaC0xek05IDNoMXYxaC0xek0xMCAzaDF2MWgtMXpNMTEgM2gxdjFoLTF6TTEyIDNoMXYxaC0xek0xOSAzaDF2MWgtMXpNMjAgM2gxdjFoLTF6TTIxIDNoMXYxaC0xek0yMiAzaDF2MWgtMXpNMjMgM2gxdjFoLTF6TTI0IDNoMXYxaC0xek0yNSAzaDF2MWgtMXpNMjYgM2gxdjFoLTF6TTI3IDNoMXYxaC0xek0yOCAzaDF2MWgtMXpNNCA0aDF2MWgtMXpNNSA0aDF2MWgtMXpNNiA0aDF2MWgtMXpNNyA0aDF2MWgtMXpNOCA0aDF2MWgtMXpNOSA0aDF2MWgtMXpNMTAgNGgxdjFoLTF6TTExIDRoMXYxaC0xek0yMCA0aDF2MWgtMXpNMjEgNGgxdjFoLTF6TTIyIDRoMXYxaC0xek0yMyA0aDF2MWgtMXpNMjQgNGgxdjFoLTF6TTI1IDRoMXYxaC0xek0yNiA0aDF2MWgtMXpNMjcgNGgxdjFoLTF6TTUgNWgxdjFoLTF6TTYgNWgxdjFoLTF6TTcgNWgxdjFoLTF6TTggNWgxdjFoLTF6TTkgNWgxdjFoLTF6TTEwIDVoMXYxaC0xek0yMSA1aDF2MWgtMXpNMjIgNWgxdjFoLTF6TTIzIDVoMXYxaC0xek0yNCA1aDF2MWgtMXpNMjUgNWgxdjFoLTF6TTI2IDVoMXYxaC0xeiIvPjxwYXRoIGZpbGw9IiNmZmYiIGQ9Ik00IDJoMXYxaC0xek02IDJoMXYxaC0xek0yMCAyaDF2MWgtMXpNMjIgMmgxdjFoLTF6TTUgM2gxdjFoLTF6TTcgM2gxdjFoLTF6TTIxIDNoMXYxaC0xek0yMyAzaDF2MWgtMXpNNiA0aDF2MWgtMXpNOCA0aDF2MWgtMXpNMjIgNGgxdjFoLTF6TTI0IDRoMXYxaC0xeiIvPjwvc3ZnPgo=","cast":[{"name":"hippocrates","bg":"#ffc92e","w":63.69,"x":-31.7,"y":-13.48,"g":17.16,"r":-3.6,"src":"data:image/webp;base64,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"},{"name":"galileo","bg":"#ef5b3f","w":45.31,"x":-22.62,"y":-12.52,"g":16.5,"r":1.5,"src":"data:image/webp;base64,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"},{"name":"descartes","bg":"#2270ad","w":40.18,"x":-26.21,"y":-12.61,"g":15.98,"r":-1,"src":"data:image/webp;base64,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"},{"name":"bacon","bg":"#8fc9a5","w":52.06,"x":-23.65,"y":-17.55,"g":13.5,"r":1.4,"src":"data:image/webp;base64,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"}]};
const img = (cls, src) => { const el = h("img." + cls); el.src = src; el.alt = ""; el.draggable = false; return el; };
function drawCast() {
  return h(".cast", ...COVER.cast.map((c, i) => {
    const face = img("face", c.src), shades = h(".shades", img("shades-img", COVER.shades));
    Object.assign(face.style, { width: c.w + "em", left: c.x + "em", top: c.y + "em" });
    Object.assign(shades.style, { width: c.g + "em", transform: `translate(-50%, -50%) rotate(${c.r}deg)` });
    const panel = h(".panel.panel-" + i, h(".person", face, shades));
    panel.style.background = c.bg;
    return panel;
  }));
}
function drawCover(start) {
  const cast = drawCast();
  const logo = img("cover-logo", COVER.logo), go = h("button.cover-go", "시작"), skip = h("button.cover-skip", "건너뛰기");
  logo.alt = "Review Anything";
  go.type = skip.type = "button";
  const cover = h(".poster", cast, h(".band", h(".band-in", logo, go)), skip);
  const runs = () => cover.getAnimations?.({ subtree: true }) ?? [];
  const finish = () => runs().forEach((a) => a.finish());
  cast.addEventListener("click", finish);
  skip.addEventListener("click", finish);
  go.addEventListener("click", start);
  // 화면에 붙은 다음에 부름
  cover.play = async () => {
    skip.focus({ preventScroll: true });
    try { await Promise.all(runs().map((a) => a.finished)); } catch { return; }
    if (!cover.isConnected) return;
    skip.remove();
    go.focus({ preventScroll: true });
  };
  return cover;
}

/* ---------- 한 장씩 넘겨 보는 틀: 왼쪽 이름, 오른쪽 그림, 아래 쓰는 법 ----------
 * step = { id, name, how: [[할 일, 방법]], draw(), tag?, head? } */
class Pages extends Modal {
  drawPages(steps, at) {
    this.steps = steps;
    this.nav = h("nav.nav");
    this.stage = h(".stage");
    this.how = h("dl.how");
    this.next = h("button.go"); this.next.type = "button";
    this.next.addEventListener("click", () => this.go());
    this.tabs = this.steps.map((s, i) => {
      const b = h("button.tab" + (s.id === "setup" ? ".tab-setup" : ""), h("span.tab-name", s.name), ...(s.tag ? [tagChip(s.tag)] : []));
      b.type = "button";
      b.addEventListener("click", () => this.show(i));
      if (s.head) this.nav.append(s.head);
      this.nav.append(b);
      return b;
    });
    const logo = h(".logo");
    logo.style.maskImage = logo.style.webkitMaskImage = `url("${COVER.logo}")`;
    this.contentEl.append(h(".guide", h(".side", logo, this.nav), h(".pane", this.stage, h(".under", this.how, this.next))));
    // ← → 로도 넘김
    this.contentEl.addEventListener("keydown", (e) => {
      const to = this.i + (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0);
      if (to !== this.i && this.steps[to]) { e.preventDefault(); this.show(to); }
    });
    this.show(Math.max(0, this.steps.findIndex((s) => s.id === at)));
    this.next.focus({ preventScroll: true });
  }
  show(i) {
    const s = this.steps[i];
    this.i = i;
    this.tabs.forEach((t, k) => { t.classList.toggle("ra-on", k === i); t.setAttribute("aria-current", k === i ? "step" : "false"); });
    const scene = s.draw();
    scene.classList.add("ra-enter");
    this.stage.replaceChildren(scene);
    this.stage.style.background = COVER.cast[i % COVER.cast.length].bg;
    this.tabs[i].scrollIntoView?.({ block: "nearest", inline: "center" });
    this.how.replaceChildren(...s.how.flatMap(([what, way]) => [h("dt", what), h("dd", ...keyed(way))]));
    this.next.textContent = i < this.steps.length - 1 ? "다음" : s.id === "setup" ? "적용하고 시작" : "닫기";
  }
  async go() {
    if (this.i < this.steps.length - 1) { this.show(this.i + 1); return; }
    this.next.disabled = true;
    await this.finish?.();
    this.close();
  }
  onClose() { this.contentEl.empty(); }
}
const tagChip = (tag) => h("span.tag.tag-" + ({ 추가: "add", 변경: "change", 수정: "fix" }[tag] || "change"), tag);

class GuideModal extends Pages {
  constructor(plugin, todo, at) { super(plugin.app); this.plugin = plugin; this.todo = todo; this.at = at; this.skip = new Set(); }
  onOpen() {
    this.modalEl.classList.add("ra-modal");
    this.titleEl.setText("Review Anything");
    if (this.at !== "cover") { this.drawGuide(); return; }
    this.modalEl.classList.add("ra-modal-cover");
    const cover = drawCover(() => { this.modalEl.classList.remove("ra-modal-cover"); this.contentEl.empty(); this.drawGuide(); });
    this.contentEl.append(cover);
    cover.play();
  }
  drawGuide() {
    const steps = FEATURES.map(([id, name, , how]) => ({ id, name, how, draw: SCENES[id] }));
    if (this.todo.length) steps.push({ id: "setup", name: "시작 설정", how: [["기존 파일", "덮어쓰지 않음"]], draw: () => this.drawSetup() });
    this.drawPages(steps, this.at);
  }
  async finish() {
    if (this.steps[this.i].id === "setup") await this.plugin.apply(this.todo.filter((t) => !this.skip.has(t)));
  }
  drawSetup() {
    const box = h(".page");
    for (const t of this.todo) {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = !this.skip.has(t);
      input.addEventListener("change", () => { if (input.checked) this.skip.delete(t); else this.skip.add(t); });
      box.append(h("label.check", input, h("span", t.label), ...(t.key ? [h("span.key", t.key)] : [])));
    }
    return h(".scene.s-setup", box);
  }
}

/* ---------- 업데이트 창의 바뀐 점 목록 ---------- */
const day = (s) => { const [, m, d] = /^\d{4}-(\d\d)-(\d\d)$/.exec(s || "") || []; return m ? `${+m}월 ${+d}일` : ""; };
function drawNotes(c, log) {
  const box = h(".log");
  for (const e of log) {
    box.append(h(".log-entry",
      h(".log-side", h(".log-version", h("span", String(e.version))), h(".log-date", day(e.date))),
      h("dl.log-body", ...e.notes.flatMap((n, i) => {
        const [tag, text] = core.note(n), same = i > 0 && core.note(e.notes[i - 1])[0] === tag;
        const name = h("dt", ...(same || !tag ? [] : [tagChip(tag)]));
        return tag ? [name, h("dd", text)] : [h("dd.wide", text)];
      }))));
  }
  c.append(box);
}

/* ---------- 패치노트 창: 바뀐 것마다 한 장. 내용은 docs/patch.md 에서 옴 ---------- */
const castScene = (cls) => h(".scene.s-cast" + cls, drawCast());
function drawArt(art) {
  if (/^data:image\//.test(art)) return h(".scene.s-shot", img("shot", art));
  if (art === "update") return castScene(".loop");
  return SCENES[art] ? SCENES[art]() : castScene("");
}
class NotesModal extends Pages {
  constructor(app, log) { super(app); this.log = log; }
  onOpen() {
    this.modalEl.classList.add("ra-modal");
    this.titleEl.setText("Review Anything 패치노트");
    this.drawPages(this.log.flatMap((e) => (e.pages || e.notes.map((n) => { const [tag, name] = core.note(n); return { name, tag, how: [] }; }))
      .map((p, i) => ({ id: e.version + "/" + i, name: p.name, tag: p.tag, how: p.how, draw: () => drawArt(p.art || ""),
        head: i ? null : h(".ver", h("b", String(e.version)), h("span", day(e.date))) }))));
  }
}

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
