# Web Demo Video

웹 화면을 직접 조작해 **챕터와 한국어 자막이 있는 MP4**를 만들고, 브라우저에서 검토 의견을 받는 에이전트 스킬입니다. 기본 영상은 1920×1080, 30fps, 무음 H.264입니다. 자막과 클릭 표시가 영상에 들어갑니다.

## Codex에 설치

Node.js 22.20 이상과 Git을 준비하세요. 같은 이름의 스킬을 직접 수정해 사용 중이라면 먼저 백업하세요.

```sh
npx skills add gyshim/web-demo-video --skill web-demo-video -g -a codex
```

모든 프로젝트에서 사용할 수 있도록 사용자 계정에 설치합니다. 현재 프로젝트에서만 쓰려면 프로젝트 폴더에서 `-g`를 빼고 실행하세요. 다른 에이전트를 고르려면 `-a codex`를 생략하세요.

설치 후 `npx skills list -g -a codex`로 확인하고 Codex에서 새 대화를 열어 보세요. ZIP으로 받았다면 압축을 풀고 이 README가 있는 폴더에서 `npx skills add . --skill web-demo-video -g -a codex --copy`를 실행해도 됩니다.

## 실행 준비

| 작업 | 필요한 도구 |
| --- | --- |
| 기존 챕터 영상으로 검토 페이지 만들기 | Node.js, FFmpeg |
| 새 영상 녹화 | 위 도구와 libx264 인코더, Playwright, Chromium |
| 챕터 삭제 및 재인코딩 | Node.js, libx264가 포함된 FFmpeg |
| 완성된 검토 페이지 열기 | 브라우저와 연결된 MP4 파일 |

스킬 설치와 실행 도구 설치는 별개입니다. `ffmpeg -version`으로 FFmpeg를 확인하세요. 새 녹화가 필요하면 녹화 계획을 둘 별도 작업 폴더에서 다음을 실행하세요.

```sh
npm install --save-dev playwright
npx playwright install chromium
```

## Codex에서 사용하는 방법

### 1. 녹화할 화면과 동작을 알려 주세요

접속 주소, 보여 줄 기능, 자막 언어를 적으세요. 로그인이나 데이터 변경이 필요하다면 테스트 환경과 허용한 동작을 함께 알려 주세요.

> $web-demo-video 로컬 데모 사이트 http://localhost:3000 에서 검색과 필터 적용 과정을 두 챕터로 녹화해 줘. 한국어 자막을 넣고 MP4, 자막 JSON, 검토용 HTML을 만들어 줘.

이미 챕터가 있는 MP4가 있다면 녹화 단계는 건너뛰세요. 자막 JSON이 없어도 장면 검토는 가능합니다.

> $web-demo-video demo.mp4에 들어 있는 챕터와 demo.json의 자막을 사용해서 검토 페이지를 만들어 줘. 결과는 영상과 같은 폴더에 review.html로 저장해 줘.

### 2. 검토자에게 전달하세요

`demo.mp4`와 `review.html`을 같은 폴더에서 만들었다면 두 파일을 함께 압축해 보내세요. 검토자는 압축을 푼 뒤 브라우저로 HTML을 열면 됩니다. 자막을 HTML에 포함했다면 JSON은 따로 보낼 필요가 없습니다.

| 원하는 작업 | 검토 페이지에서 할 일 |
| --- | --- |
| 챕터 전체 삭제 요청 | 구간 이름을 눌러 확인한 후 해당 구간에 체크 |
| 특정 시점 수정 | 영상을 멈추고 플레이어의 **수정**을 눌러 메모 작성 |
| 자막 수정·삭제 | **자막 보기**에서 해당 자막 선택 |
| 새 자막 요청 | 원하는 장면에서 **자막 추가** 선택 |
| 의견 전달 | **편집 요청 복사**를 누른 뒤 작업자에게 붙여넣기 |

**초기화**를 확인하면 같은 검토 페이지의 모든 영상에서 삭제 표시와 작성 중인 메모, 자막 요청이 지워집니다.

### 3. 검토가 끝나면 같은 원본으로 다시 편집하세요

> $web-demo-video 아래에 붙여넣은 편집 요청을 검토한 demo.mp4에 적용해 줘. 체크한 챕터만 삭제하고, 메모와 자막 요청은 원본 시간 기준으로 반영해 줘. 원본은 보존하고 편집본과 새 검토 페이지를 만들어 줘.

챕터 삭제 도구는 선택한 구간만 잘라 냅니다. 자막은 영상에 직접 입혀져 있어 문구를 바꾸려면 해당 장면을 다시 녹화하거나 편집해야 합니다. 편집본에는 새 시간과 파일 해시에 맞는 자막 JSON을 사용하세요.

## 직접 실행해 보기

<details>
<summary>별도 웹 서버 없이 두 챕터로 된 예제 만들기</summary>

저장소를 내려받아 README가 있는 폴더에서 실행합니다. 위의 실행 도구를 준비한 뒤 다음 코드를 `plan.mjs`로 저장하세요.

```js
export default {
  url: 'data:text/html;charset=utf-8,' + encodeURIComponent(
    '<button style="margin:15vh;font-size:36px" onclick="document.body.style.backgroundColor=\'lavender\'">배경 바꾸기</button>'
  ),
  title: '기본 화면',
  async record({ page, caption, hold, click, chapter }) {
    await caption('버튼을 눌러 화면 배경을 바꿀 수 있습니다.');
    await hold(1600);
    await click(page.getByRole('button', { name: '배경 바꾸기' }));
    chapter('변경 결과');
    await caption('선택한 색상이 바로 적용됩니다.');
    await hold(1800);
  }
};
```

```sh
node skills/web-demo-video/scripts/record-demo.mjs plan.mjs demo.mp4 --captions demo.json
node skills/web-demo-video/scripts/make-checklist.mjs --output review.html --captions demo.json -- demo.mp4
```

브라우저로 `review.html`을 열어 두 챕터와 자막을 확인하세요. 다시 실행할 때는 기존 파일을 덮어쓰지 않도록 출력 이름을 바꾸세요. FFmpeg가 PATH에 없다면 각 명령의 스크립트 이름 바로 뒤에 `--ffmpeg "실행 파일 경로"`를 넣으세요.

</details>

## 자주 생기는 문제

| 증상 | 확인할 내용 |
| --- | --- |
| 스킬을 찾지 못함 | `node -v`와 설치 목록을 확인하고 새 대화를 열어 보세요. 프로젝트 설치 목록은 `npx skills list -a codex`로 봅니다. |
| Playwright 또는 Chromium을 찾지 못함 | `plan.mjs`가 있는 프로젝트에서 Playwright와 Chromium을 설치하세요. |
| 챕터가 없다는 오류 | 원본 MP4에 제목과 시간이 있는 챕터가 필요합니다. 실제 구간을 확인한 뒤 챕터를 넣어 주세요. |
| 검토 HTML에서 영상이 열리지 않음 | 압축을 풀었는지, 영상 파일명과 HTML 기준 상대 경로가 그대로인지 확인하세요. |
| 자막 JSON이 맞지 않음 | 생성에 사용한 MP4와 파일명, SHA-256 해시가 같은지 확인하세요. |


## 데이터와 실행 권한

- 녹화 계획 파일은 사용자 권한으로 실행되는 JavaScript입니다. 출처와 코드를 확인하고 테스트 계정과 예시 데이터를 사용하세요. 페이지에 입력한 값과 녹화 자막은 해당 사이트의 스크립트가 읽을 수 있습니다.
- 검토 페이지에 파일명, 상대 경로, 챕터 및 제공한 자막이 포함됩니다. 편집 메모는 브라우저 로컬 저장소에 남을 수 있습니다. 공용 기기에서는 의견을 복사한 뒤 **초기화**하세요.
- 작업이 중단되면 운영체제의 임시 폴더에 이번 작업의 `web-demo-record-*` 또는 `web-demo-edit-*` 파일이 남았는지 확인하세요.
- 설치 도구의 익명 사용 통계와 보안 검사 요청은 환경 변수 `DISABLE_TELEMETRY=1`로 끌 수 있습니다. [skills CLI 안내](https://github.com/vercel-labs/skills#telemetry)

## 참고 자료

[스킬 설명](skills/web-demo-video/SKILL.md) · [녹화 계획 예제와 실행 옵션](skills/web-demo-video/references/recording.md)

## 폰트와 라이선스

[Pretendard Variable 1.3.9](https://github.com/orioncactus/pretendard/releases/tag/v1.3.9)의 원본 WOFF2 파일을 포함합니다. Copyright (c) 2021, Kil Hyung-jin. 예약된 글꼴 이름은 Pretendard입니다.

- [SIL OFL 1.1 제2항](https://openfontlicense.org/open-font-license-official-text/)에 따라 폰트를 스킬과 함께 배포할 때 [저작권 표시와 라이선스 전문](skills/web-demo-video/assets/fonts/OFL.txt)을 유지하세요. 폰트 자체를 단독으로 판매할 수 없습니다.
- 폰트를 수정할 때는 예약된 이름 사용 제한을 확인하세요. OFL은 폰트에 적용되며, 이 저장소의 스크립트나 영상 전체에 적용되는 라이선스가 아닙니다.
- 생성된 검토 HTML 하단의 **Pretendard 폰트 저작권 및 라이선스**에서 전문을 볼 수 있습니다. 영상에 자막을 그려 넣은 MP4 자체에는 폰트 파일이 들어가지 않습니다.
