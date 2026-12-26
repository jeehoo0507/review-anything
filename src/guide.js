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
const COVER = /*@COVER*/;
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
