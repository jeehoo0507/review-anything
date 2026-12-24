/* docs/patch.md(다음 버전 패치노트 양식) 읽기. "## 이름" 하나가 창에서 한 장 */
export const TAGS = ["추가", "변경", "수정"];
export const SHOTS = /\.(webp|png|jpe?g)$/i;
export const BLANK = `<!--
## 하나가 패치노트 한 장. 바뀐 것마다 아래 칸을 복사해서 채움. 이름이 빈 칸은 무시하고, 올리고 나면 자동으로 비워짐

이름   왼쪽 목록에 뜨는 글자. 짧게
종류   ${TAGS.join(", ")} 중 하나
그림   docs/patch 폴더에 넣은 파일 이름 (guide.webp)
       또는 움직이는 그림: paper, graph, columns, table, caption, toolbar, explorer, update
       비우면 네 사람 그림
설명   - 할 일: 방법. 두 줄까지

예)
## 표 왼쪽 선
종류: 추가
그림: table
- 크기 바꾸기: 맨 왼쪽 선을 끌기
- 원래대로: 선을 두 번 클릭
-->

## 
종류: 추가
그림: 
- : 
- : 

## 
종류: 수정
그림: 
- : 
- : 
`;

export function readPatch(md, scenes) {
  const pages = [];
  for (const block of md.replace(/<!--[\s\S]*?-->/g, "").split(/^## ?/m).slice(1)) {
    const [name, ...rest] = block.split("\n").map((l) => l.trim());
    if (!name) continue;
    const no = (why) => { throw new Error(`"${name}" ${why}`); };
    const page = { name, tag: "", art: "", how: [] };
    for (const l of rest.filter(Boolean)) {
      const field = /^(종류|그림)\s*:\s*(.*)$/.exec(l), how = /^-\s*([^:]*?)\s*:\s*(.*)$/.exec(l);
      if (field) page[field[1] === "종류" ? "tag" : "art"] = field[2];
      else if (how && how[1] && how[2]) page.how.push([how[1], how[2]]);
      else if (!how || how[1] || how[2]) no("설명은 - 할 일: 방법 모양이어야 해요: " + l);
    }
    if (!TAGS.includes(page.tag)) no(`종류는 ${TAGS.join(", ")} 중 하나여야 해요`);
    if (page.art && !SHOTS.test(page.art) && !scenes.includes(page.art)) no("그런 그림이 없어요: " + page.art);
    if (/[\\/]/.test(page.art)) no("그림은 파일 이름만 적어 주세요: " + page.art);
    if (page.how.length > 2) no("설명은 두 줄까지예요");
    pages.push(page);
  }
  return pages;
}
