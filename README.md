<h1><img src="docs/cover.webp" width="100%" alt="Review Anything"></h1>

옵시디언 논문 리뷰 세팅

<h2 id="install"><img src="docs/readme/install.webp" width="100%" alt="설치"></h2>

옵시디언 1.14 이상이 필요합니다.

### 윈도우 명령어

시작 → **PowerShell**을 열고 붙여넣기

```powershell
irm https://raw.githubusercontent.com/jeehoo0507/review-anything/main/install.ps1 | iex
```

옵시디언이 없으면 설치하고, 문서 폴더에 `Review Anything` 보관함과 글꼴까지 넣은 뒤 엽니다. 창이 뜨면 **작성자를 신뢰하고 플러그인 사용하기**를 누르세요.

<details>
<summary>쓰던 보관함에 넣기</summary>

옵시디언을 끄고, 마지막 경로를 내 보관함으로 바꿔서 실행합니다. 노트와 설정은 그대로 둡니다.

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/jeehoo0507/review-anything/main/install.ps1))) -Vault "C:\내 보관함"
```

</details>

### 새 보관함

1. [ZIP 받기](https://github.com/jeehoo0507/review-anything/archive/refs/heads/main.zip), 압축 풀기
2. [옵시디언](https://obsidian.md/download) → **보관함 폴더 열기** → 압축 푼 폴더 선택
3. **작성자를 신뢰하고 플러그인 사용하기** 누르기

### 쓰던 보관함

1. [ZIP](https://github.com/jeehoo0507/review-anything/archive/refs/heads/main.zip) 안의 `.obsidian/plugins/review-anything` 폴더를 내 보관함의 `.obsidian/plugins/`에 복사
2. 옵시디언 재시작 → 설정 → 커뮤니티 플러그인 → **Review Anything** 켜기
3. **시작 설정**에서 필요한 것만 체크 → **적용하고 시작** (기존 파일은 그대로 둡니다)

`.obsidian` 폴더가 안 보이면 맥은 `⌘⇧.`을 누르고, 윈도우는 보기 → 표시 → 숨긴 항목을 켭니다.

<details>
<summary>맥 터미널로 복사</summary>

```bash
cd "$HOME/Documents/내 보관함" &&
mkdir -p .obsidian/plugins/review-anything &&
cd .obsidian/plugins/review-anything &&
for f in main.js manifest.json styles.css; do
  curl -fsSLO "https://raw.githubusercontent.com/jeehoo0507/review-anything/main/.obsidian/plugins/review-anything/$f"
done
```

</details>

### 글꼴 (카카오 큰글씨)

1. 받기: [Regular](https://github.com/kakao/kakao-font/raw/main/Kakao-Big-Sans/fonts/KakaoBigSans-Regular.ttf), [Bold](https://github.com/kakao/kakao-font/raw/main/Kakao-Big-Sans/fonts/KakaoBigSans-Bold.ttf), [ExtraBold](https://github.com/kakao/kakao-font/raw/main/Kakao-Big-Sans/fonts/KakaoBigSans-ExtraBold.ttf)
2. 설치: 맥은 파일 더블클릭 → **설치**, 윈도우는 파일 오른쪽 클릭 → **설치**
3. 옵시디언을 완전히 껐다 켜기 (맥 `⌘Q`)

안 바뀌면
- 설정 → Review Anything → **글꼴과 본문** 켜기
- 설정 → 테마 → **인터페이스 폰트**, **텍스트 폰트**에 고른 글꼴 지우기

<h2 id="features"><img src="docs/readme/features.webp" width="100%" alt="기능"></h2>

설정 → Review Anything에서 기능을 하나씩 끌 수 있습니다.

<img src="docs/readme/paper.webp" width="100%" alt="논문 카드가 예정, 읽는 중, 리뷰로 옮겨 가는 화면">

**논문**: `⌘P` (윈도우 `Ctrl+P`) → 논문: arXiv로 새 노트 → 링크 붙여넣기

<img src="docs/readme/home.webp" width="100%" alt="시작을 누르면 시간이 올라가고 오늘 잔디가 칠해지는 화면">

**홈**: 파일 목록 맨 위의 홈. 프로필, 집중 타이머, 잔디, 쓴 글 그래프

<table>
<tr>
<td width="50%" valign="top"><img src="docs/readme/graph.webp" width="100%" alt="칼럼 그래프"><br><b>칼럼 그래프</b><br>한 칼럼에 링크한 논문을 같은 영역으로 표시</td>
<td width="50%" valign="top"><img src="docs/readme/columns.webp" width="100%" alt="나란히 놓는 열"><br><b>나란히 놓는 열</b><br>도구 모음의 열 버튼으로 나누고, 사이를 끌어 폭 조절</td>
</tr>
<tr>
<td valign="top"><img src="docs/readme/table.webp" width="100%" alt="표 크기"><br><b>표 크기</b><br>선을 끌어 조절, 두 번 클릭하면 원래 크기</td>
<td valign="top"><img src="docs/readme/caption.webp" width="100%" alt="그림 캡션"><br><b>그림 캡션</b><br>그림 오른쪽 클릭 → 캡션 넣기</td>
</tr>
<tr>
<td valign="top"><img src="docs/readme/toolbar.webp" width="100%" alt="도구 모음"><br><b>도구 모음</b><br>편집기 위에서 서식 넣기</td>
<td valign="top"><img src="docs/readme/explorer.webp" width="100%" alt="파일 순서"><br><b>파일 순서</b><br>파일 목록에서 끌어서 순서 바꾸기</td>
</tr>
</table>

<h2 id="update"><img src="docs/readme/update.webp" width="100%" alt="업데이트"></h2>

설정 → Review Anything → **업데이트 확인**

새 버전이 나오면 알림이 뜨고, 업데이트를 눌러야 설치됩니다.

버전별로 바뀐 점: [패치노트](https://github.com/jeehoo0507/review-anything/releases)

<h2 id="folders"><img src="docs/readme/folders.webp" width="100%" alt="폴더"></h2>

| 위치 | 내용 |
|---|---|
| `논문/A. 예정` | 읽을 논문 |
| `논문/B. 읽는 중` | 읽고 있는 논문 |
| `논문/C. 리뷰` | 리뷰를 마친 논문 |
| `논문/논문 목록` | 전체 논문을 보는 보드 |
| `논문/Review Temp` | 새 논문 노트의 양식 |
| `칼럼` | 여러 논문을 묶어 쓴 글 |
| `Attachments` | 그림과 논문 표지 |

노트 위의 **읽기 시작**, **리뷰 완료** 버튼을 누르면 노트가 다음 폴더로 이동합니다.
