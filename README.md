# 닥달(Docdall) 편집실 — 웹 버전

책을 처음 쓰는 사람이 AI 편집자의 질문을 따라 출간 기획서와 목차를 완성하는 웹 서비스.
실서비스: https://docdall-web.vercel.app (초대 코드 필요)

## 파일 구성

| 경로 | 역할 |
|------|------|
| `public/index.html` | 화면 전체 (HTML·CSS·JS 한 파일) |
| `api/ai.js` | Vercel 서버 함수 `/api/ai` — 초대 코드 확인 후 Claude API 호출 |
| `api/log.js` | Vercel 서버 함수 `/api/log` — 동의한 참여자 기록을 Supabase에 저장 |
| `lib/guard.js` | 두 함수가 함께 쓰는 초대 코드 검사·횟수 제한 |
| `server.js` | 로컬 실행용 서버 (Vercel에서는 쓰지 않음) |
| `supabase/*.sql` | 기록 저장소 표·권한·30일 자동 삭제 설정 |
| `.env.example` | 필요한 환경변수 목록 (값은 비어 있음) |

외부 패키지가 없어서 `npm install`이 필요 없습니다.

---

## 1. 배포하는 법 (기본: 이 저장소에 올리면 자동 배포)

이 저장소는 채원님 Vercel 프로젝트 `docdall-web`에 연결돼 있습니다.

- **`main` 브랜치에 올리면 → 실서비스(docdall-web.vercel.app)에 자동 배포**됩니다.
- **다른 브랜치에 올리면 → 미리보기 주소**가 따로 생깁니다. 실서비스는 그대로입니다.

권장 흐름:

```bash
git clone https://github.com/1chaewon1/docdall-web.git
cd docdall-web
git checkout -b 작업이름          # 새 브랜치에서 작업
# ... 수정 ...
git add . && git commit -m "무엇을 고쳤는지"
git push -u origin 작업이름
```

GitHub에서 Pull Request를 열고 확인한 뒤 `main`에 합치면 실서비스에 반영됩니다.
배포 결과·로그는 채원님 Vercel 대시보드에서 볼 수 있습니다(성규님 계정에서는 안 보임).

### 알아 둘 점
- Vercel 무료(Hobby) 플랜은 **비공개 저장소**에서 프로젝트 주인(GitHub `1chaewon1`)이 아닌 사람의 커밋을 배포하지 않습니다(2026-12-09 비공개일 때 실제로 BLOCKED 확인). 그래서 이 저장소를 **공개로 전환**했습니다(2026-12-09). Vercel 문서상 이 제한은 비공개 저장소에만 적용되므로 성규님 커밋도 자동 배포될 것으로 보지만, **성규님이 처음 올릴 때 실제로 배포되는지 확인이 필요합니다.**
- 저장소가 공개라서 코드는 누구나 볼 수 있습니다. **비밀 키·초대 코드는 절대 코드에 넣지 말고** Vercel 환경변수에만 두세요.
- 미리보기 주소는 Vercel 로그인을 요구할 수 있습니다(확인 안 됨).
- 비밀 키가 지금 **실서비스(Production)에만** 등록돼 있어서, 미리보기에서는 AI 호출이 `server_not_configured` 오류로 막힙니다. 미리보기에서도 쓰려면 채원님이 Vercel 환경변수를 Preview에도 추가해야 합니다.

---

## 2. 내 컴퓨터에서 먼저 돌려 보기

Node.js 최신 LTS가 필요합니다 (24에서 동작 확인).

```bash
cp .env.example .env     # .env를 열어 ANTHROPIC_API_KEY만 채워도 됨
npm run dev              # http://localhost:3000
```

- `.env`는 git에 올라가지 않습니다. **키를 코드나 채팅에 붙여 넣지 마세요.**
- `DOCDALL_INVITE`를 비워 두면 로컬에서는 초대 코드 없이 열립니다.
- `SUPABASE_*`를 비워 두면 기록을 저장하지 않습니다.

---

## 3. 성규님 Vercel 계정에 따로 배포하고 싶을 때

채원님 프로젝트와 별개로 내 주소를 하나 더 만드는 방법입니다. AI 비용은 본인 키로 나갑니다.

1. https://vercel.com 가입 후 Vercel CLI 설치: `npm i -g vercel` → `vercel login`
2. 저장소를 받은 폴더에서 `vercel` 실행 → 새 프로젝트로 만들기 선택
   (저장소 주인이 아니라 대시보드의 GitHub 가져오기는 안 될 수 있어서 CLI를 권장)
3. 환경변수 등록 (값은 물어볼 때 입력):
   ```bash
   vercel env add ANTHROPIC_API_KEY production
   vercel env add DOCDALL_INVITE production   # 배포 시 필수. 비우면 서버가 요청을 거절함
   ```
   선택: `DOCDALL_MODEL`, `DOCDALL_MODEL_WRITE`, 기록을 남기려면 `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`
4. `vercel deploy --prod` → 나온 주소에 접속해 초대 코드 입력

기록 저장까지 쓰려면 Supabase 프로젝트를 만들고 SQL Editor에서
`supabase/schema.sql` → `supabase/retention.sql` 순서로 실행합니다.
(403 오류가 나면 `supabase/grants.sql` 실행)

---

## 환경변수 요약

| 이름 | 필수 | 설명 |
|------|------|------|
| `ANTHROPIC_API_KEY` | 필수 | Claude API 키 |
| `DOCDALL_INVITE` | 배포 시 필수 | 초대 코드. 비어 있으면 배포본은 요청을 거절 |
| `DOCDALL_MODEL` | 선택 | 판정·질문 단계 모델 (기본 claude-haiku-5-5) |
| `DOCDALL_MODEL_WRITE` | 선택 | 독자·구성·문체 등 작성 단계 모델 (기본 claude-sonnet-5-5) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | 선택 | 비우면 기록 저장 안 함 |
| `DOCDALL_RATE_PER_HOUR` 등 | 선택 | 횟수·길이 제한 (`.env.example` 참고) |
