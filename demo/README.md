# Docdall 시연 영상

- **[docdall-demo-v2.mp4](docdall-demo-v2.mp4)**: 1분 45초, 1920×1080, 소리 없음 (2026-12-11 배포본을 녹화)

편집실 첫 화면부터 이야기 찾기, 독자 만나기, 구성·문체·목차·가제, 기획서, 일정, 집필, 출간 화면까지 차례로 보여 줍니다.
AI를 기다리는 시간은 잘라 냈고, 출간 화면은 나머지 장을 "완료"로 표시한 뒤 열었습니다. 영상 속 작가와 원고는 시연용으로 지어낸 내용입니다.

## 다시 만들기

Node 20.11 이상이 필요합니다. Windows에서만 확인했습니다.

```bash
cd demo
npm install
npx playwright install chromium
npm run setup    # 창이 열리면 초대 코드를 넣고 동의 (처음 한 번)
npm run record   # 배포본을 자동 조작하며 녹화 (약 5분) → raw/
npm run edit     # 확대·자막·컷 편집 → docdall-demo.mp4
```

- AI 답이 매번 달라서 다시 찍으면 독자나 제목이 바뀔 수 있습니다.
- 녹화할 때마다 배포 서버에 테스트 기록이 남습니다. 작가 번호는 `test-sids.txt`에 적힙니다.
- 자막 문구는 `edit.mjs`의 `CAPTIONS`에서 고칩니다.
- `profile/`에는 초대 코드가 저장되므로 올리지 마세요. `.gitignore`에 넣어 두었습니다.
