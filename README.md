# 닥달(Docdall) 편집실 — 웹 버전

책을 처음 쓰는 사람이 AI 편집자의 질문을 따라 출간 기획서와 목차를 완성하는 웹 서비스.
실서비스: https://docdall-web.vercel.app (초대 코드 필요)

---

## 성규님 배포 가이드

### 한 줄 요약
**이 저장소의 `main` 브랜치에 올리면 실서비스에 자동 배포됩니다.** Vercel에 따로 로그인하거나 명령을 칠 필요가 없습니다.

### 0. 처음 한 번만
1. GitHub 알림(또는 메일)에서 `1chaewon1/docdall-web` **협업 초대를 수락**합니다.
2. 저장소를 내려받습니다.
   ```bash
   git clone https://github.com/1chaewon1/docdall-web.git
   cd docdall-web
   ```
   2026-12-09 이전에 받아 두셨다면 이력이 바뀌었으니 **지우고 새로 받아 주세요.**

### 1. 고치고 배포하기
```bash
git pull                                  # 최신 상태로 맞추기
# ... public/index.html 등 수정 ...
git add .
git commit -m "무엇을 고쳤는지"
git push                                  # main에 올리면 1~2분 뒤 실서비스 반영
```
- 반영 확인: https://docdall-web.vercel.app 를 새로고침(캐시가 남으면 Ctrl+Shift+R).
- 실서비스를 바로 바꾸기 부담스러우면 브랜치로 올리세요: `git checkout -b 작업이름` → `git push -u origin 작업이름`. 미리보기 주소가 따로 생기고, 확인 후 GitHub에서 Pull Request로 `main`에 합치면 반영됩니다.
  - 단, 비밀 키가 실서비스에만 등록돼 있어 **미리보기에서는 AI 호출이 안 됩니다**(화면 확인용).

### 2. 배포가 됐는지 모를 때
- GitHub 저장소 첫 화면에서 커밋 옆 표시를 보세요: ✓ 성공, ✗ 실패, 노란 점 진행 중.
- 배포 로그는 채원님 Vercel 대시보드에서만 보입니다. 실패하면 채원님께 커밋 메시지를 알려 주세요.
- **아직 확인 안 된 점:** Vercel 무료 플랜은 비공개 저장소에서 주인 아닌 사람의 커밋을 막습니다. 그래서 저장소를 공개로 바꿨는데, 성규님 커밋이 실제로 배포되는지는 **처음 올릴 때 확인**이 필요합니다. 막히면(✗, BLOCKED) 채원님께 알려 주세요.

### 3. 올리기 전에 내 컴퓨터에서 돌려 보기 (선택)
Node.js 최신 LTS 필요(24에서 동작 확인). 외부 패키지가 없어 `npm install`은 필요 없습니다.
```bash
cp .env.example .env     # .env를 열어 ANTHROPIC_API_KEY에 본인 키 입력
npm run dev              # http://localhost:3000
```
- `DOCDALL_INVITE`를 비우면 로컬에서는 초대 코드 없이 열립니다.
- `SUPABASE_*`를 비우면 기록을 저장하지 않습니다(연구 데이터에 시험 기록이 섞이지 않음).

### 꼭 지킬 것
- **이 저장소는 공개입니다.** API 키·Supabase 키·초대 코드를 코드나 커밋에 절대 넣지 마세요. `.env`는 자동으로 제외됩니다.
- 실서비스에서 시험하면 그 기록이 **연구용 Supabase에 그대로 쌓입니다.** 시험은 로컬(3번)이나 미리보기에서 하세요.
- 커밋에 개인 메일이 남지 않게 하려면 GitHub 설정 → Emails → "Keep my email addresses private"를 켜고, 그 주소로 `git config user.email`을 맞추세요.

---

## 참고

### 파일 구성
| 경로 | 역할 |
|------|------|
| `public/index.html` | 화면 전체 (HTML·CSS·JS 한 파일) |
| `api/ai.js` | Vercel 서버 함수 `/api/ai` — 초대 코드 확인 후 Claude API 호출 |
| `api/log.js` | Vercel 서버 함수 `/api/log` — 동의한 참여자 기록을 Supabase에 저장 |
| `lib/guard.js` | 두 함수가 함께 쓰는 초대 코드 검사·횟수 제한 |
| `server.js` | 로컬 실행용 서버 (Vercel에서는 쓰지 않음) |
| `supabase/*.sql` | 기록 저장소 표·권한·30일 자동 삭제 설정 |
| `.env.example` | 필요한 환경변수 목록 (값은 비어 있음) |

### 환경변수
| 이름 | 필수 | 설명 |
|------|------|------|
| `ANTHROPIC_API_KEY` | 필수 | Claude API 키 |
| `DOCDALL_INVITE` | 배포 시 필수 | 초대 코드. 비어 있으면 배포본은 요청을 거절 |
| `DOCDALL_MODEL` | 선택 | 판정·질문 단계 모델 (기본 claude-haiku-5-5) |
| `DOCDALL_MODEL_WRITE` | 선택 | 독자·구성·문체 등 작성 단계 모델 (기본 claude-sonnet-5-5) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | 선택 | 비우면 기록 저장 안 함 |
| `DOCDALL_RATE_PER_HOUR` 등 | 선택 | 횟수·길이 제한 (`.env.example` 참고) |

### 본인 Vercel 계정에 따로 배포하고 싶을 때
채원님 프로젝트와 별개로 주소를 하나 더 만드는 방법입니다. AI 비용은 본인 키로 나갑니다.
1. Vercel 가입 → 대시보드 **Add New → Project** → 이 저장소(공개) 가져오기, 또는 CLI(`npm i -g vercel` → `vercel login` → 저장소 폴더에서 `vercel`)
2. 환경변수 `ANTHROPIC_API_KEY`, `DOCDALL_INVITE` 등록 (Supabase는 선택)
3. 배포 후 나온 주소에서 초대 코드 입력
