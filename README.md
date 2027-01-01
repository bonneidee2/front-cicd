# front-cicd

Vite + React + TypeScript 프로젝트에 GitHub Actions CI/CD를 연습하는 저장소입니다.
화면은 가상의 인증서 서비스 **SimplePass**를 소개하는 데모 랜딩 페이지입니다. 이름, 수치, 기관, 연락처는 모두 가상의 데이터입니다.

- 배포 주소: https://bonneidee2.github.io/front-cicd/
- CI (`.github/workflows/ci.yml`): PR을 열거나 PR 브랜치에 push할 때 `lint`와 `build`를 실행합니다 (Actions 탭에서 수동 실행도 가능)
- CD (`.github/workflows/deploy.yml`): main에 push하면 빌드해서 GitHub Pages에 배포합니다

## 우리 약속판 (`/planner/`)

아이와 어른이 계획을 같이 세우고, 실천 여부는 아이가 직접 확인하는 앱입니다. 홈 화면에 추가하면 앱처럼 열리고 오프라인에서도 동작합니다.

- 주소(main 배포 후): https://bonneidee2.github.io/front-cicd/planner/
- 아이와, 엄마나 아빠 중 한 명 이상이 약속 도장을 찍어야 오늘 할 일이 열리고, 계획을 바꾸면 도장을 다시 찍습니다.
- 숙제는 학원/학교와 과목을 고른 뒤 글을 통째로 붙여 넣습니다. 정해진 규칙(`src/planner/parseHomework.ts`, AI 아님)으로 내용과 마감일을 나누고, 저장 전에 고칠 수 있습니다. `[교재 이름]`은 제목, `💡` 줄은 체크하지 않는 안내가 되고, `풀기+단어뜻`은 둘로 나눕니다.
- 아이는 숙제 내용을 하나씩 체크합니다. 체크한 날짜가 남고, 숙제에는 약속 도장이 필요 없습니다.
- 기본은 그 기기의 브라우저(localStorage)에만 저장합니다. Firebase 주소를 넣으면 가족 코드로 여러 기기를 연결할 수 있습니다.
- 연결하면 아이 기기만 할 일을 확인할 수 있고, 엄마·아빠 기기는 보기만 합니다. 약속 도장은 각자 자기 기기에서 찍습니다.
- 화면은 스터디 플래너 모양입니다 (모눈종이, 남색 잉크, 형광펜 세 가지 색). 색과 글꼴은 `src/planner/planner.css` 맨 위에 있습니다.
- 코드: `planner/index.html`, `src/planner/`, `public/planner/` (매니페스트, 아이콘, 서비스 워커)

### 기기 연결 켜기 (Firebase Realtime Database)

1. Firebase 콘솔에서 프로젝트를 만들고 Realtime Database를 **잠금 모드**로 만듭니다.
2. 규칙 탭에 `database.rules.json` 내용을 그대로 붙여 넣고 게시합니다.
3. 데이터베이스 주소를 `src/planner/config.ts`의 `DATABASE_URL`에 넣습니다. 비어 있으면 연결 메뉴가 숨겨집니다.

로그인 대신 추측할 수 없는 20자리 가족 코드로 접근합니다. 코드를 아는 사람은 그 가족의 계획을 읽고 고칠 수 있습니다. 아이/엄마/아빠 구분은 화면에서만 적용되며 서버가 강제하지 않습니다.

## 룬버스트 (`/game/`)

하늘에 뜬 유적 섬에서 수정 괴물 무리를 물리치는 3D 탑다운 액션 게임입니다. 이름, 캐릭터, 맵, 소리는 모두 이 저장소에서 새로 만든 것이고, 모델과 효과음은 파일 없이 코드로 생성합니다.

- 주소(main 배포 후): https://bonneidee2.github.io/front-cicd/game/
- 영웅 여섯(불, 얼음, 번개, 꽃, 바람, 북), 웨이브 10개와 보스, 웨이브 사이 룬 강화, 무한 모드가 있습니다. 최고 점수는 그 기기의 브라우저에만 저장합니다.
- PC: WASD 이동, 마우스 조준과 클릭 공격, 스페이스 구르기, E나 오른쪽 클릭 필살기. 터치: 왼쪽 스틱 이동, 오른쪽 스틱 공격(누르기만 하면 자동 조준). 이동과 조준이 따로라서 달리면서 뒤로 쏠 수 있고, 오른쪽 스틱은 튕기고 바로 떼도 한 발 나갑니다.
- 적을 쓰러뜨리면 가끔 무기를 떨어뜨립니다. 별이 1~4개이고, 같은 무기를 모으면 별이 늘어납니다. 남는 무기는 강화 조각이 되어 +1씩 강화되고, +3마다 각성합니다 (`data.ts`의 `WEAPONS`, `game.ts`의 '무기').
- 둘이 하기: PC 한 대에서 같이 하거나(2P는 방향키, Enter, 오른쪽 Shift, / 또는 게임패드), 방 코드로 각자 기기에서 합니다. 한 명이 쓰러지면 친구가 곁에 서서 일으킵니다.
- 각자 기기로 하려면 `database.rules.json`의 `rooms` 규칙이 Firebase에 게시되어 있어야 합니다. 먼저 WebRTC로 두 기기를 직접 잇고(서로의 IP가 상대 기기에 전달됩니다), 6초 안에 안 되면 Firebase를 거쳐 주고받습니다. 거쳐 갈 때는 한 시간에 약 250MB를 내려받으므로 무료 한도(월 10GB)를 약속판과 나눠 쓴다는 점에 주의하세요.
- 방을 만든 기기가 전투를 계산하고, 들어온 기기는 조작을 보내고 상태와 이펙트를 받아 그립니다 (`net.ts`, `game.ts`의 '각자 기기로 함께하기').
- 영웅, 강화, 적, 난이도 수치는 `src/game/data.ts`에 모여 있습니다.
- `game.ts` 전투, `fx.ts` 이펙트, `models.ts` 캐릭터, `world.ts` 맵, `post.ts` 화면 보정과 자동 화질 조절, `audio.ts` 소리.

## 로컬 실행

```bash
npm ci
npm run dev      # 개발 서버
npm run lint     # oxlint
npm run build    # 타입체크 + 프로덕션 빌드 (dist/)
npm run preview  # 빌드 결과 미리보기 (/front-cicd/ 경로로 열림)
```

Node 버전은 `.nvmrc`(24)를 따릅니다.

## 구조

- `src/content.ts`: 화면에 나오는 문구와 데이터
- `src/App.tsx`: 섹션 컴포넌트 (헤더, 히어로, 특징, 통계, 이용 기관, 서비스, 용도별 안내, CTA, 푸터, QR 모달)
- `src/App.css`, `src/index.css`: 스타일 (라이트/다크 모드, 모바일 대응)

## 주의

GitHub Pages는 `/front-cicd/` 하위 경로로 서비스되므로 `vite.config.ts`에 `base: '/front-cicd/'`가 설정되어 있습니다.
`public/`에 있는 파일을 코드에서 참조할 때는 `/file` 대신 `` `${import.meta.env.BASE_URL}file` ``을 써야 합니다.
