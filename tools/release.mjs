#!/usr/bin/env node
/* 깃헙 릴리스에 패치노트 올리기. sync.mjs --push 가 버전을 올릴 때 저절로 부름
 *
 *   node tools/release.mjs 1.1.0 --show    글만 보기
 *   node tools/release.mjs 1.1.0           올리기 (gh 로그인이 필요함). 이미 있으면 글만 바꿈
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SHOTS, TAGS } from "./patch.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), SLUG = "jeehoo0507/review-anything";
const run = (cmd, ...a) => execFileSync(cmd, a, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// 패치노트 창의 한 장 = 표의 한 칸. 그림은 그 버전에 묶인 주소라 나중에 안 바뀜
export function body({ version, pages, notes }, has = (f) => fs.existsSync(path.join(REPO, f))) {
  if (!pages) return notes.map((n) => "- " + n).join("\n") + "\n";
  const picture = ({ art }) => { const f = SHOTS.test(art) ? "docs/patch/" + art : `docs/readme/${art}.webp`; return art && art !== "update" && has(f) ? f : null; };
  const cell = (p) => {
    const how = p.how.map(([k, v]) => (k === "고친 것" ? v : `${k}: ${v}`)).join("<br>"), f = picture(p);
    return `<td width="50%" valign="top">${f ? `<img src="https://raw.githubusercontent.com/${SLUG}/${version}/${f}" width="100%" alt="${p.name}"><br>` : ""}<b>${p.name}</b>${how && "<br>" + how}</td>`;
  };
  return TAGS.map((tag) => [tag, pages.filter((p) => p.tag === tag)]).filter(([, list]) => list.length).map(([tag, list]) => {
    const rows = [];
    for (let i = 0; i < list.length; i += 2) rows.push(`<tr>\n${list.slice(i, i + 2).map(cell).join("\n")}\n</tr>`);
    return `## ${tag}\n\n<table>\n${rows.join("\n")}\n</table>\n`;
  }).join("\n") + "\n업데이트: 옵시디언 설정 → Review Anything → 업데이트 확인\n";
}

export function publish(entry, sha) {
  const args = ["--repo", SLUG, "--title", "Review Anything " + entry.version, "--notes", body(entry)];
  let had = true;
  try { run("gh", "release", "view", entry.version, "--repo", SLUG); } catch { had = false; }
  return had ? run("gh", "release", "edit", entry.version, ...args) : run("gh", "release", "create", entry.version, "--target", sha, ...args);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, show] = process.argv.slice(2), entry = JSON.parse(fs.readFileSync(path.join(REPO, "src/changelog.json"), "utf8")).find((e) => e.version === version);
  if (!entry) { console.error("그런 버전이 없어요: " + version); process.exit(1); }
  // 그 버전 번호로 올린 커밋
  const sha = run("git", "log", "--reverse", "--format=%H", "-S", `"version": "${version}"`, "--", "src/manifest.json").split("\n")[0];
  if (show) console.log(sha + "\n\n" + body(entry)); else console.log(publish(entry, sha));
}
