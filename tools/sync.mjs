#!/usr/bin/env node
/* 내 볼트의 플러그인과 스니펫 → Review Anything 플러그인 하나로 묶기
 *
 *   node tools/sync.mjs           묶기 + 검사만
 *   node tools/sync.mjs --push    검사까지 통과하면 커밋하고 깃헙에 올림. 버전 번호가 자동으로 오름
 *       패치노트는 docs/patch.md 에 적은 것(## 하나가 창에서 한 장). 플러그인은 그대로고 다른 파일만 바꿨으면 --push "바뀐 점"
 *
 *   node tools/sync.mjs --push --minor    새 기능이 들어갈 때. 가운데 숫자를 올림 (1.0.1 → 1.1.0)
 *
 *   node tools/sync.mjs --beta    내 보관함에서 바로 쓰는 베타 묶음. 저장소와 깃헙은 안 건드림 (tools/beta.mjs)
 *       docs/patch.md 에 적어 둔 것도 다음 버전 패치노트로 들어가서 올리기 전에 볼 수 있음. 올릴 때처럼 --minor 를 붙이면 가운데 숫자
 *
 *   node tools/sync.mjs --push --keep "바뀐 점"    버전 번호와 패치노트는 그대로 두고 올림
 *
 * 볼트는 읽기만 함 (--beta 만 plugins/review-anything 에 씀). 볼트 위치와 플러그인 이름 앞부분은 tools/local.json 에 적음 (깃헙에 안 올라감)
 *   { "vault": "~/경로/보관함", "prefix": "플러그인 이름 앞부분" }
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BLANK, SHOTS, readPatch } from "./patch.mjs";
import * as beta from "./beta.mjs";
import { publish } from "./release.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL = path.join(REPO, "tools/local.json");
if (!fs.existsSync(LOCAL)) { console.error("중단: tools/local.json 이 없어요. 형식은 이 파일 맨 위에 있어요"); process.exit(1); }
const { vault, prefix: PREFIX, beta: MINE } = JSON.parse(fs.readFileSync(LOCAL, "utf8")), VAULT = vault.replace(/^~/, os.homedir()), NAME = path.basename(VAULT);
const SRC = path.join(VAULT, ".obsidian"), DST = path.join(REPO, ".obsidian"), OUT = path.join(DST, "plugins/review-anything");

// 넣는 기능: 플러그인 이름에서 앞부분을 뺀 것. 여기 없는 플러그인(웹 게시, 터미널, 웹 로그인, 제목 글자, 이미지 드래그)은 안 올라감
const MODULES = { paper: "paper-stage", graph: "graph-columns", columns: "columns", table: "table-size",
  caption: "caption", toolbar: "toolbar", explorer: "explorer-order", home: "home" };
// 순서 = 옵시디언이 스니펫을 읽는 순서 (이름순)
const DESIGN = [
  ["bases-notion", "보드와 갤러리", "논문 보드와 갤러리 카드 모양"],
  ["callout", "콜아웃", "둥근 상자와 아이콘"],
  ["dark", "다크 모드", "바탕을 거의 검게"],
  ["fold", "제목 접기", "접기 화살표 항상 표시"],
  ["fonts", "글꼴과 본문", "카카오 큰글씨(따로 설치해야 함), 줄간격"],
  ["image-center", "그림 가운데", "본문 그림 가운데 정렬"],
  ["page-view", "본문 폭", "A4에서 여백을 뺀 폭"],
];
const NOTES = ["논문/논문 목록.base", "논문/Review Temp.md"];
const FOLDERS = ["논문/A. 예정", "논문/B. 읽는 중", "논문/C. 리뷰", "칼럼", "Attachments/표지"];
const FILES = ["main.js", "manifest.json", "styles.css"];

const die = (m) => { console.error("중단: " + m); process.exit(1); };
const git = (...a) => execFileSync("git", ["-C", REPO, "-c", "core.quotePath=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (f) => fs.readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const write = (to, s) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, s); };
const pretty = (o) => JSON.stringify(o, null, 2) + "\n";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);   // src/host.js 의 core.hash 와 같음

const keep = process.argv.includes("--keep"), minor = process.argv.includes("--minor"), args = process.argv.slice(2).filter((a) => a !== "--keep" && a !== "--minor"), push = args[0] === "--push", BETA = args[0] === "--beta", PATCH = path.join(REPO, "docs/patch.md");
if (keep && args.length < 2) die('--keep 은 --push --keep "바뀐 점" 으로 써 주세요');
if (minor && (keep || !(push || BETA))) die("--minor 는 --push 나 --beta 와 같이 써 주세요");
if (args.length && !push && !BETA) die("모르는 옵션: " + args[0]);
if (BETA && (args.length > 1 || !MINE)) die("--beta 는 혼자 쓰고, tools/local.json 에 beta 가 있어야 해요");
if (!fs.existsSync(PATCH)) write(PATCH, BLANK);
let notes = args.slice(1).map((s) => s.trim()).filter(Boolean), pages = null;
const typed = notes.length > 0;
if (!typed) {
  try { pages = readPatch(read(PATCH), [...Object.keys(MODULES), "update"]); } catch (e) { die("docs/patch.md: " + e.message); }
  for (const { art } of pages) if (SHOTS.test(art)) {
    const f = path.join(REPO, "docs/patch", art);
    if (!fs.existsSync(f)) die("docs/patch 폴더에 그림이 없어요: " + art);
    if (fs.statSync(f).size > 200 * 1024) die("그림은 200KB까지예요: " + art);
  }
  notes = pages.map((p) => `${p.tag}: ${p.name}`);   // 목록 창과 1.0.0 은 이 줄만 씀
}
const note = notes.join(", ");
if (push && !note) die("docs/patch.md 에 바뀐 점을 적어 주세요");
if (!fs.existsSync(SRC)) die("볼트가 없어요: " + VAULT);

/* ---------- 기능 코드 다듬기 ---------- */
// 정확히 한 번 나와야 함. 원본이 바뀌어서 못 찾으면 멈춤 (빠졌어야 할 코드가 조용히 올라가지 않게)
function cut(src, from, to, put = "") {
  const a = src.indexOf(from), b = a < 0 ? -1 : src.indexOf(to, a + from.length);
  if (a < 0 || b < 0 || src.indexOf(from, a + 1) >= 0) die("원본 코드가 바뀌어서 못 다듬어요: " + from.slice(0, 60));
  return src.slice(0, a) + put + src.slice(b);
}
const swap = (src, from, put) => cut(src, from, "", put);

const TRIM = {
  // 번역본 PDF 열기는 개인 폴더용이라 뺌
  paper(s) {
    s = swap(s, ", 번역본 PDF 열기", "");
    s = cut(s, '  const DEFAULT_PDF_DIR = ', "\n  /* --- 1. 단계 --- */");
    s = cut(s, "  /* --- 3. 번역본 PDF --- */\n  // 맞추기 열쇠", "  /* --- 4. 표지 --- */");
    s = swap(s, " DEFAULT_PDF_DIR,", "");
    s = swap(s, ", pdfKey, matchPdf, aliasesOf }", " }");
    s = swap(s, "공유 플러그인의 링크 미리보기 배너와 같은 방식. tests/cover-check.html 에서 실제 PDF 로 확인.", "");
    s = cut(s, "class PaperSettings extends", "class PaperStage extends");
    s = cut(s, "    this.data = Object.assign({ pdfDir", '\n    this.addCommand({ id: "next"');
    s = cut(s, '    this.addCommand({ id: "pdf"', '    this.addCommand({ id: "cover"');
    s = swap(s, '["_mlstageBtn", "_mlpdfBtn"]', '["_mlstageBtn"]');
    s = swap(s, "단계 버튼(A·B), 번역본 버튼(맞는 PDF 있을 때).", "단계 버튼(A·B).");
    s = cut(s, "      const pdf = stage >= 0 ? this.pdfFor(f) : null;", "    }\n  }\n\n  /* --- 1. 단계 이동 --- */");
    s = cut(s, "  /* --- 3. 번역본 PDF --- */\n  pdfDir()", "  /* --- 4. 표지 (베이스 카드 그림) --- */");
    s = swap(s, "  // 번역본 PDF(내 컴퓨터) 먼저, 없으면 arXiv 원문\n", "  // arXiv 원문\n");
    s = cut(s, "    const local = this.pdfFor(file);", '    const id = core.arxivId(String(this.app.metadataCache.getFileCache(file)?.frontmatter?.["paper link"]');
    s = swap(s, "표지로 쓸 PDF 가 없어요 (번역본·arXiv 링크)", "표지로 쓸 arXiv 링크가 없어요");
    s = cut(s, "  async openPdf(full)", "}\n\nmodule.exports = PaperStage;");
    if (/번역본|pdfFor|pdfDir|pdfIndex|openPdf|child_process|ChatGPT|require\("(?!obsidian")/.test(s)) die("번역본 코드가 남아 있어요");
    return s;
  },
  // 다른 창과 같은 말투로
  caption: (s) => [
    ["숫자만 쓰면 그림 폭으로 읽혀. 글자를 같이 써 줘.", "숫자만 쓰면 그림 폭으로 읽혀요. 글자도 같이 써 주세요."],
    ["그 사이에 글이 바뀌어서 캡션을 못 넣었어. 다시 해 줘.", "그 사이에 글이 바뀌어서 캡션을 못 넣었어요. 다시 해 주세요."],
    ["커서 줄에 그림이 없어.", "커서 줄에 그림이 없어요"],
    ["설명 (비우면 캡션을 지워)", "설명 (비우면 캡션이 지워져요)"],
  ].reduce((t, [a, b]) => swap(t, a, b), s),
  // 윈도우에서는 ⌘ 대신 Ctrl
  toolbar(s) {
    s = swap(s, 'setIcon, setTooltip } = require("obsidian");', 'setIcon, setTooltip, Platform } = require("obsidian");\nconst MOD = Platform?.isMacOS === false ? "Ctrl+" : "⌘";');
    for (const [name, key] of [["굵게", "B"], ["기울임", "I"], ["밑줄", "U"]]) s = swap(s, `"${name} (⌘${key})"`, `\`${name} (\${MOD}${key})\``);
    return swap(s, "(2열·3열)", "(2열, 3열)");
  },
  // 개인용으로 표시한 부분을 빼고, 쓴 글은 토큰 대신 글자 수로 셈 (업데이트가 파일 3개만 받아서 토크나이저를 못 보냄)
  home(s) {
    const open = "/*<나만*/", close = "/*나만>*/", part = /\/\*<나만\*\/[\s\S]*?\/\*나만>\*\//g;
    if (s.split(open).length < 2 || s.split(open).length !== s.split(close).length) die("홈: 개인용 표시의 짝이 안 맞아요");
    s = s.replace(part, "");
    if (s.includes("나만*") || s.includes("*나만")) die("홈: 개인용 표시가 남아 있어요");
    s = cut(s, "  // Qwen3.5 토크나이저.", "  // 토큰 수를 적음.", '  // 빈칸을 뺀 글자 수\n  function letters(text) { return [...text.replace(/\\s/g, "")].length; }\n');
    s = swap(s, "clean, tokenizer, snap,", "clean, letters, snap,");
    s = swap(s, '" 토큰"', '"자"');
    s = cut(s, "  // 토크나이저(3MB)는", "  // 노트 하나의 토큰을 셈.");
    s = swap(s, "n = text ? (await this.tokenizer())(text) : 0;", "n = core.letters(text);");
    s = swap(s, " window.clearTimeout(this.idleTimer);", "");
    s = swap(s, "return this.app.vault.adapter.getResourcePath(`${this.manifest.dir}/cast/${f}`);", 'return f === "shades.svg" ? COVER.shades : COVER.cast.find((c) => c.name + ".webp" === f).src;');
    s = s.replaceAll("토큰", "글자");
    if (/tokenizer|merges|토크나이저|manifest\.dir/.test(s)) die("홈: 토크나이저 코드가 남아 있어요");
    return s;
  },
};
// 옛 이름 → 새 이름 (명령 이름 앞부분도 같이 바뀌어야 도구 모음이 열 기능을 찾음)
const renameAll = (s) => Object.entries(MODULES).reduce((t, [id, old]) => t.replaceAll(PREFIX + "-" + old, "review-anything-" + id), s)
  .replace(new RegExp(NAME + " (?=[A-Z])", "g"), "").replace(new RegExp("\\b" + NAME, "g"), "Ra").replaceAll(` (${PREFIX}-share)`, "").replaceAll(`(${PREFIX}-share)`, "")
  .replaceAll(`"${PREFIX}-paper`, '"review-anything-paper')
  .replace(/^ \* 동작 명세: SPEC\.md.*\n/gm, "").replace(/ 명세: SPEC\.md/g, "");      // 저장소에 없는 문서

// 베타는 개인 기능까지, 옛 플러그인이 켜지던 순서대로. 개인 기능의 코드는 안 고침
const own = BETA ? MINE.own : {};
const PARTS = BETA ? Object.fromEntries(MINE.order.map((id) => [id, MODULES[id] ?? own[id][0]])) : MODULES;
if (BETA && Object.keys(PARTS).length !== Object.keys(MODULES).length + Object.keys(own).length) die("tools/local.json: beta.order 에 빠진 기능이 있어요");
const asIs = (id) => own[id] || (BETA && id === "home");           // 이름도 그대로: 열어 둔 홈 탭과 이 기기의 기록이 이어짐
const whole = (id) => asIs(id) || (BETA && id === "paper");      // 빼는 것 없이 전부
const modules = {}, css = [], info = {};
for (const [id, old] of Object.entries(PARTS)) {
  const d = path.join(SRC, "plugins", PREFIX + "-" + old);
  const name = asIs(id) ? (x) => x : renameAll;
  modules[id] = name(((!whole(id) && TRIM[id]) || ((x) => x))(read(path.join(d, "main.js")))).trim();
  if (fs.existsSync(path.join(d, "styles.css"))) css.push(name(read(path.join(d, "styles.css"))).trim());
  if (BETA) { const m = json(path.join(d, "manifest.json")); info[id] = ` dir: ${JSON.stringify(m.id)}, version: ${JSON.stringify(m.version)}, desktop: ${!!m.isDesktopOnly},`; }
}

/* ---------- 디자인 ---------- */
const HIDE = '/* ---------- 첨부 폴더(Attachments) 파일 목록에서 숨기기 ---------- */';
const CAP = "/* 이미지 캡션: 카카오테크처럼";
const captionCss = (() => { const s = read(path.join(SRC, "snippets/fonts.css")), a = s.indexOf(CAP), b = s.indexOf(HIDE); if (a < 0 || b < a) die("캡션 CSS 를 못 찾아요"); return renameAll(s.slice(a, b)).trim(); })();
const design = (BETA ? [] : DESIGN).map(([id, name, desc]) => {
  let s = read(path.join(SRC, "snippets", id + ".css"));
  if (id === "fonts") {
    s = cut(s, CAP, HIDE);              // 캡션 모양은 캡션 기능에 붙임 → 글꼴을 꺼도 캡션은 보이게
    s = cut(s, HIDE, "/* ---------- 제목 영역 / 본문 영역 구분");
    s = swap(s, `/* 이미지 이동·정렬·감싸기·크기는 ${NAME} Image Drag 플러그인이 담당 */\n`, "");
  }
  return { id, name, desc, on: true, css: renameAll(s).trim() };
});
if (!BETA) design.push({ id: "hide-attachments", name: "Attachments 폴더 숨기기", desc: "파일 목록에서만 숨김. 파일은 그대로", on: false,
  css: '.nav-folder:has(> .nav-folder-title[data-path="Attachments"]),\n.tree-item:has(> .tree-item-self[data-path="Attachments"]) { display: none; }' });
// 볼트에서 켜 둔 스니펫이 늘었는데 여기 안 적었으면 알려 줌
const extra = (json(path.join(SRC, "appearance.json")).enabledCssSnippets || []).filter((x) => !DESIGN.some(([id]) => id === x));
if (extra.length) console.warn("알림: 아직 안 묶는 스니펫이 있어요: " + extra.join(", "));

/* ---------- 템플릿 ---------- */
const starter = {};
for (const f of NOTES) {
  const s = read(path.join(VAULT, f));
  // 실수로 쓴 내용이 올라가지 않게: 빈 속성과 제목만 허락
  if (f.endsWith(".md") && s.split("\n").some((l) => l.trim() && !/^(---|#{1,6} .*|[^:]+:\s*)$/.test(l.trim()))) die("템플릿에 내용이 들어 있어요: " + f);
  starter[f] = s;
}

/* ---------- 쓰기 ---------- */
const changelog = json(path.join(REPO, "src/changelog.json"));
const fill = (s, k, v) => { if (s.split(k).length !== 2) die("src/host.js 에 자리가 없어요: " + k); return s.replace(k, () => v); };
const MARK = "/*@LOG*/";
const hostJs = read(path.join(REPO, "src/host.js"));
let main = fill(BETA ? beta.host(hostJs, Object.entries(own).map(([id, [, name, desc]]) => [id, name, desc]), { cut, swap }) : hostJs, "/*@GUIDE*/", read(path.join(REPO, "src/guide.js")).trim());
// 표지 그림: 업데이트가 파일 3개만 받으므로 main.js 안에 넣음
const art = (f, type) => `data:${type};base64,` + fs.readFileSync(path.join(REPO, "docs/cast", f)).toString("base64");
main = fill(main, "/*@COVER*/", JSON.stringify({
  logo: "data:image/svg+xml;base64," + fs.readFileSync(path.join(REPO, "src/logo.svg")).toString("base64"),
  shades: art("shades.svg", "image/svg+xml"),
  cast: json(path.join(REPO, "docs/cast/cast.json")).map(({ name, bg, w, x, y, g, r }) => ({ name, bg, w, x, y, g, r, src: art(name + ".webp", "image/webp") })),
}));
main = fill(main, "/*@MODULES*/", "\n" + Object.entries(modules).map(([id, s]) =>
  `\n/* ==================== 기능: ${id} ==================== */\n${id}: { from: ${hash(PREFIX + "-" + PARTS[id])},${info[id] ?? ""}${id === "caption" && !BETA ? " css: String.raw`\n" + captionCss + "\n`," : ""} code(module, exports, require) {\n${s}\n} },\n`).join(""));
main = fill(main, "/*@DESIGN*/", "\n" + design.map((d) =>
  `{ id: ${JSON.stringify(d.id)}, name: ${JSON.stringify(d.name)}, desc: ${JSON.stringify(d.desc)}, on: ${d.on}, css: String.raw\`\n${/[`]|\$\{/.test(d.css) ? die("CSS 에 ` 나 ${ 가 있어요: " + d.id) : d.css}\n\` },\n`).join(""));
main = fill(main, "/*@STARTER*/", "\n" + Object.entries(starter).map(([f, s]) => `  ${JSON.stringify(f)}: ${JSON.stringify(s)},\n`).join(""));
main = fill(main, "/*@CHANGELOG*/", MARK);
const styles = [read(path.join(REPO, "src/host.css")).trim(), ...css].join("\n\n") + "\n";
// 화면 사진은 최근 3개 버전 것만 넣음. 그보다 오래된 장은 네 사람 그림으로 바뀜 (파일이 계속 커지지 않게)
const shot = (f) => `data:image/${path.extname(f).slice(1).toLowerCase().replace("jpg", "jpeg")};base64,` + fs.readFileSync(path.join(REPO, "docs/patch", f)).toString("base64");
const withArt = (e, i) => e.pages ? { ...e, pages: e.pages.map((p) => SHOTS.test(p.art) ? { ...p, art: i < 3 ? shot(p.art) : "" } : p) } : e;
const withLog = (log) => main.replace(MARK, () => "\n" + log.map((e, i) => "  " + JSON.stringify(withArt(e, i)) + ",\n").join(""));

const nextPublic = (v) => minor ? v.replace(/\d+\.\d+$/, (s) => `${parseInt(s) + 1}.0`) : v.replace(/\d+$/, (n) => +n + 1);

/* ---------- 베타: 시험을 통과한 것만 보관함에 씀 ---------- */
if (BETA) {
  const to = path.join(SRC, "plugins/review-anything"), had = (f) => fs.existsSync(path.join(to, f)) ? read(path.join(to, f)) : "";
  const manifest = json(path.join(REPO, "src/manifest.json")), now = had("manifest.json") && JSON.parse(had("manifest.json")).version;
  if (pages?.length) changelog.unshift({ version: nextPublic(manifest.version), date: new Date().toLocaleDateString("sv"), notes, pages });
  const out = { "main.js": withLog(changelog), "styles.css": styles };
  manifest.version = beta.nextVersion(now, manifest.version, FILES.filter((f) => out[f]).every((f) => had(f) === out[f]));
  out["manifest.json"] = pretty(manifest);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "review-anything-beta-"));
  try {
    for (const f of FILES) write(path.join(tmp, "plugin", f), out[f]);
    const tests = [path.join(REPO, "tools/beta.test.js")];
    for (const [id, old] of Object.entries(PARTS)) {
      const d = path.join(SRC, "plugins", PREFIX + "-" + old);
      if (!fs.existsSync(path.join(d, "tests"))) continue;
      fs.cpSync(d, path.join(tmp, id), { recursive: true, filter: (f) => !/data\.json$|\/banners$/.test(f) });
      write(path.join(tmp, id, "main.js"), modules[id]);
      for (const f of fs.readdirSync(path.join(d, "tests"))) if (f.endsWith(".test.js")) tests.push(path.join(tmp, id, "tests", f));
    }
    const t = spawnSync(process.execPath, ["--test", ...tests], { encoding: "utf8", env: { ...process.env, RA_BETA: path.join(tmp, "plugin"), RA_PARTS: JSON.stringify(PARTS), RA_PREFIX: PREFIX } });
    if (t.status !== 0) { console.error(t.stdout.split(/^(?=# Subtest)/m).filter((x) => /^\s*not ok/m.test(x)).join("").slice(0, 5000) + t.stderr.slice(-1000)); die("테스트 실패. 보관함은 그대로예요"); }
    console.log("테스트 통과 " + /pass (\d+)/.exec(t.stdout)?.[1] + "개");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const dest = process.env.RA_OUT || to;
  for (const f of ["styles.css", "main.js", "manifest.json"]) write(path.join(dest, f), out[f]);
  console.log(`베타 ${now === manifest.version ? "그대로" : "만듦"}: ${manifest.version}\n옵시디언을 다시 불러오면 적용돼요`);
  process.exit(0);
}

// 버전: 깃헙에 올라가 있는 것과 내용이 다르면 끝자리 +1
const manifest = json(path.join(REPO, "src/manifest.json"));
let last = null;
if (push) git("fetch", "-q", "origin");
try { last = JSON.parse(git("show", "origin/main:release.json")); } catch { /* 아직 안 올림 */ }
const same = last && last.files["main.js"] === sha(withLog(changelog)) && last.files["styles.css"] === sha(styles);
const bump = push && last && !same && !keep;
if (bump) {
  manifest.version = nextPublic(last.version);
  changelog.unshift({ version: manifest.version, date: new Date().toLocaleDateString("sv"), notes, ...(pages && { pages }) });
}
if (push && last && same) console.log("플러그인은 그대로라 버전과 패치노트는 안 바뀜");
main = withLog(changelog);

fs.rmSync(DST, { recursive: true, force: true });
const out = { "main.js": main, "manifest.json": pretty(manifest), "styles.css": styles };
for (const f of FILES) write(path.join(OUT, f), out[f]);
write(path.join(DST, "community-plugins.json"), pretty(["review-anything"]));
const pick = (f, drop = []) => { const o = json(path.join(SRC, f)); for (const k of drop) delete o[k]; return pretty(o); };
write(path.join(DST, "app.json"), pick("app.json", ["promptDelete"]));               // 지울 때 묻는 건 기본값대로
write(path.join(DST, "appearance.json"), pick("appearance.json", ["enabledCssSnippets"]));
for (const f of ["core-plugins.json", "hotkeys.json", "types.json"]) write(path.join(DST, f), pick(f));
for (const f of NOTES) write(path.join(REPO, f), starter[f]);
for (const d of FOLDERS) write(path.join(REPO, d, ".gitkeep"), "");
const rel = path.join(REPO, "release.json");
write(rel, pretty({ version: manifest.version, note: changelog[0].notes.join(", "), changelog: changelog.slice(0, 30).map(({ version, date, notes }) => ({ version, date, notes })), files: Object.fromEntries(FILES.map((f) => [f, sha(out[f])])) }));

/* ---------- 테스트: 볼트 원본의 테스트를, 묶으면서 다듬은 코드에 대고 돌림 ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "review-anything-"));
try {
  const tests = [path.join(REPO, "tools/plugin.test.js")];
  for (const [id, old] of Object.entries(MODULES)) {
    write(path.join(tmp, id, "main.js"), modules[id]);
    const d = path.join(SRC, "plugins", PREFIX + "-" + old, "tests");
    if (fs.existsSync(d)) for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".test.js"))) { const to = path.join(tmp, id, "tests", f); write(to, read(path.join(d, f))); tests.push(to); }
  }
  const t = spawnSync(process.execPath, ["--test", `--test-skip-pattern=/^(PDF 맞추기|별칭:|토큰 수:${(MINE?.never || []).map((x) => "|" + x).join("")})/`, ...tests], { encoding: "utf8", env: { ...process.env, RA_OLD: PREFIX + "-" + MODULES.columns } });
  if (t.status !== 0) { console.error(t.stdout.split(/^(?=# Subtest)/m).filter((x) => /^\s*not ok/m.test(x)).join("").slice(0, 5000) + t.stderr.slice(-1000)); die("테스트 실패"); }
  console.log("테스트 통과 " + /pass (\d+)/.exec(t.stdout)?.[1] + "개");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

/* ---------- 비밀 검사: 올라갈 파일 전부 ---------- */
const secrets = [os.userInfo().username], never = (MINE?.never || []).map((x) => x.toLowerCase());      // never: 나만 쓰는 기능의 이름
for (const id of fs.readdirSync(path.join(SRC, "plugins"))) {
  const f = path.join(SRC, "plugins", id, "data.json");
  if (fs.existsSync(f) && id === PREFIX + "-home") secrets.push(...["name", "bio"].map((k) => json(f).profile?.[k]).filter((x) => x?.length > 1));
  if (fs.existsSync(f)) for (const [k, v] of Object.entries(json(f))) if (/token|secret|password|key$/i.test(k) && typeof v === "string" && v.length > 7) secrets.push(v);
}
const list = git("ls-files", "-co", "--exclude-standard", "-z").split("\0").filter((f) => f && fs.existsSync(path.join(REPO, f)));
const mdOk = new Set(["README.md", ...NOTES]);
for (const f of list) {
  if (/(^|\/)data\.json$|workspace.*\.json$/.test(f)) die("올리면 안 되는 파일: " + f);
  if (/\.(md|pdf|png|jpe?g|webp)$/i.test(f) && !mdOk.has(f.normalize("NFC")) && !f.startsWith("docs/")) die("노트나 그림이 섞였어요: " + f);
  const s = read(path.join(REPO, f));
  if ([NAME, PREFIX].some((x) => (f + s).toLowerCase().includes(x.toLowerCase()))) die("보관함 이름이 들어 있어요: " + f);
  if (never.some((x) => (f + s).toLowerCase().includes(x))) die("나만 쓰는 기능이 섞였어요: " + f);
  if (secrets.some((x) => s.includes(x))) die("개인 정보나 토큰이 들어 있어요: " + f);
  if (/gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|\/Users\/[a-z]/.test(s)) die("비밀처럼 보이는 글자가 있어요: " + f);
}
console.log(`비밀 검사 통과 (파일 ${list.length}개)`);

/* ---------- 올리기 ---------- */
if (!push) { console.log("다음 패치노트" + (notes.length ? "\n  " + notes.join("\n  ") : ": 비어 있음 (docs/patch.md)")); console.log(git("status", "--short").trim() || "바뀐 것 없음"); process.exit(0); }
if (bump) { write(path.join(REPO, "src/manifest.json"), pretty(manifest)); write(path.join(REPO, "src/changelog.json"), pretty(changelog)); if (!typed) write(PATCH, BLANK); }   // 검사를 다 통과한 뒤에만 기록
git("add", "-A");
if (git("status", "--porcelain").trim()) git("commit", "-q", "-m", bump ? `Review Anything ${manifest.version}` : note, ...(process.env.RA_TRAILER ? ["-m", process.env.RA_TRAILER] : []));
git("push", "-q", "origin", "HEAD:main");
console.log(`깃헙에 올림: ${manifest.version} ${note}`);
if (bump) {
  try { console.log("깃헙 패치노트: " + publish(changelog[0], git("rev-parse", "HEAD").trim())); }
  catch (e) { console.error(`깃헙 패치노트는 못 만들었어요. node tools/release.mjs ${manifest.version} 로 다시 해 주세요\n` + (e.stderr || e.message)); }
}
