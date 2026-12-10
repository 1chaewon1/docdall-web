# Docdall 최종 앱 안내

최종 앱은 이 폴더의 `public/index.html`입니다. 로컬에서 실행할 때는 이 폴더에서 `npm run dev`를 실행하고 `http://localhost:3000/`을 엽니다.

## 처음 실행할 때

1. 첫 화면의 시험 참여 안내를 확인합니다.
2. 받은 초대코드가 있으면 `초대 코드(받으셨다면)` 칸에 입력합니다.
3. `동의하고 시작하기`를 누릅니다.
4. 편집자와 대화하며 기획서를 작성합니다.

## 주요 흐름

`시작하기 → 기획 대화 → 일정 → 집필 → 출판 준비`

목차는 `챕터 > 소제목` 구조이며, 소제목마다 별도의 원고와 일정 상태를 가집니다.

집필 화면에서는 원고를 저장한 뒤 AI 편집자 피드백과 책의 타겟 독자 페르소나 피드백을 받을 수 있습니다. 두 역할은 웹 화면과 Telegram에서 같은 인격 설정을 사용합니다.

## 환경 설정

비밀값은 이 파일이나 `public` 폴더에 넣지 않습니다. 로컬에서는 `.env` 파일을 사용하고, 배포에서는 Vercel 환경 변수에 등록합니다. 예시는 `.env.example`을 참고합니다.

- `ANTHROPIC_API_KEY`: 기획서 대화·목차·피드백용 AI 연결
- `DOCDALL_INVITE`: 배포 앱 초대코드 검사
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`: 동의한 참여자의 기록 저장
- `TELEGRAM_BOT_TOKEN`: 모든 작가가 함께 쓰는 봇 하나의 토큰
- `TELEGRAM_BOT_USERNAME`: 연결 버튼이 열 Telegram 봇 사용자 이름 (`mekhander_tt_hermes_bot`)
- `TELEGRAM_WEBHOOK_SECRET`: 텔레그램이 보내는 요청인지 확인하는 비밀값 (배포본은 필수)
- `CRON_SECRET`: 매일 알림 호출 보호. Vercel cron이 이 값을 자동으로 붙여 보낸다 (`DOCDALL_CRON_SECRET`도 인식)
- `GEMINI_API_KEY`: Gemini AI 표지 이미지 생성
- `DOCDALL_AI_TIMEOUT_MS`, `DOCDALL_EXTERNAL_TIMEOUT_MS`: AI·외부 서비스 대기 시간(밀리초)

## 테스트 순서

1. 기획서 대화를 시작하고 답변이 다음 질문으로 넘어가는지 확인합니다.
2. 목차가 챕터와 소제목으로 표시되는지 확인합니다.
3. 소제목별 소요 일수를 입력하고 날짜가 자동 계산되는지 확인합니다.
4. 집필 화면에서 소제목을 바꿔도 원고가 섞이지 않는지 확인합니다.
5. 일정 조정에서 전체 일정 이동과 원래 일정 유지가 모두 작동하는지 확인합니다.
6. 모든 집필 단위를 완료 처리한 뒤 출판 제작 화면이 나타나는지 확인합니다.
7. 일반 PDF, Amazon용 PDF, EPUB 선택과 내보내기를 확인합니다.
8. 일정 탭에서 Telegram 연결 코드를 만들고 봇의 `/start 연결코드`와 연결 승인을 확인합니다. (연구 참여에 동의한 작가만 연결할 수 있습니다.)
9. 연결된 작가에게만 편집자 알림과 독자 페르소나 알림이 가는지 확인합니다.
10. 텔레그램 계정 두 개로 각각 다른 책을 연결해, 서로의 알림·대화가 섞이지 않는지 확인합니다.

### 텔레그램 동작 방식

- 봇은 하나이고 웹훅 주소도 `/api/telegram-webhook` 하나입니다. 누구의 책인지는 텔레그램 대화방 번호(`chat_id`)로 `telegram_connections` 표를 찾아 정합니다.
- 연결: 웹에서 코드 발급(15분) → 봇에 `/start 코드` → ‘연결 승인’ 버튼 → 같은 대화방에 편집자·독자 두 역할이 함께 연결됩니다.
- 대화: 기본은 편집자. `/fan`은 책의 핵심 독자, `/editor`는 편집자로 전환합니다. 여러 책을 같은 Telegram 대화방에 연결했다면 `/books`에서 대화할 책을 먼저 고릅니다. 각 책은 편집자·독자 연결을 따로 가지며, 두 역할의 인격 정의는 `public/personas.js` 한 곳에서 웹 피드백과 함께 씁니다. AI는 앱과 같은 Anthropic Claude(`DOCDALL_MODEL`)를 씁니다.
- 일정: 편집자에게 “3일 미뤄 줘”라고 하면 “확인”을 받은 뒤에만 바뀝니다. 확인된 변경은 `telegram_events` 표에 저장되고, 작가가 웹을 열면 일정에 반영됩니다(웹이 서버 저장본을 덮어써도 사라지지 않습니다).
- 기록: 텔레그램 대화는 `telegram_events`에 책별로 저장됩니다. 참여자가 기록 삭제를 누르면 연결·대화 기록도 함께 지워집니다.
- 알림: 매일 한국 시간 오전 9시(`vercel.json`) 연결된 책마다 그 책의 대화방으로만 보냅니다.

코드 수정 후에는 이 폴더에서 두 가지를 실행합니다.

- `npm run check`: 화면과 서버 파일의 문법·필수 기능 표시 확인
- `npm test`: 가짜 Supabase·텔레그램·Claude로 연결·승인·대화·역할 전환·일정 변경·알림·작가 간 격리를 자동 시험합니다. 실제 텔레그램 계정으로 하는 시험을 대신하지는 않습니다.

## 배포 앱에서 AI가 응답하지 않을 때

초대코드가 맞아도 AI 답변이 오지 않으면 Vercel 프로젝트의 환경 변수에서 `ANTHROPIC_API_KEY`가 설정되어 있는지 먼저 확인합니다. 설정을 바꾼 뒤에는 새 배포가 필요합니다. 키 자체를 화면·채팅·GitHub에 올리면 안 됩니다.

확인 순서는 `ANTHROPIC_API_KEY` → `DOCDALL_INVITE` → 배포 상태 → 다시 대화 테스트입니다. AI 연결이 없을 때 앱은 45초 뒤 재시도 안내를 표시합니다.

초대코드가 있는 상태에서 `/api/health`를 열면 키 값 자체는 노출하지 않고 AI·Supabase·텔레그램·표지 이미지 연결 여부만 확인할 수 있습니다.

## Vercel에 배포할 때

이 저장소는 앱 파일이 저장소 최상위에 있으므로 Vercel 프로젝트의 Root Directory는 비워 두거나 저장소 루트(`/`)로 둡니다. 별도 Build Command는 필요하지 않습니다.

환경변수에는 최소한 `ANTHROPIC_API_KEY`, `DOCDALL_INVITE`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`을 넣습니다. 받는 사람은 항상 `telegram_connections`의 작가별 `chat_id`로 정하며, 고정 대화방은 쓰지 않습니다.

Supabase에는 `supabase/schema.sql` 전체를 실행해 `telegram_connections`와 `telegram_events` 표를 만듭니다(여러 번 실행해도 안전).

배포 후 하나의 웹훅 주소만 등록합니다. 토큰과 비밀값은 터미널 환경변수로만 다루고 채팅·코드에 붙여 넣지 않습니다.

- `https://배포주소/api/telegram-webhook`
- 등록: Telegram Bot API `setWebhook`에 `url`과 `secret_token`(= `TELEGRAM_WEBHOOK_SECRET` 값)을 함께 보냅니다.

텔레그램 봇에 웹훅을 등록한 뒤 `/api/health`에서 연결 설정 여부를 확인하고, 테스트 알림과 답장을 순서대로 시험합니다.

## 주의사항

- `prototypes` 폴더는 최종 앱 작업 대상이 아닙니다.
- API 키·초대코드·Supabase 키를 채팅이나 GitHub에 올리지 않습니다.
- PDF는 브라우저 인쇄 대화상자에서 PDF 저장을 선택합니다.
- Amazon용 PDF는 현재 6×9인치 판형을 지원하는 초기 버전입니다. 실제 판매 전에는 Amazon의 최신 규격을 별도로 확인해야 합니다.
