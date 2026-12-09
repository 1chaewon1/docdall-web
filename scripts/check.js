const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const htmlPath = path.join(root, "public", "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const required = [
  ["챕터·소제목 구조", "normalizeSection"],
  ["소제목별 일정", "scheduleCard"],
  ["일정 지연 조정", "previewScheduleAdjust"],
  ["텔레그램 알림", "/api/telegram"],
  ["탭 네비게이션", "APP_TABS"],
  ["AI 편집자·독자 피드백", "AI 피드백"],
  ["편집자·팬 알림", "telegramFanMessage"],
  ["편집자·독자 공통 인격", "DOCDALL_PERSONAS"],
  ["텔레그램 일정 변경 반영", "DOCDALL_SCHEDULE.shift"],
  ["텔레그램 연결 시점 동의", "askTelegramConsent"],
  ["작가 코드 이어쓰기", "resumeWithCode"],
  ["출판 제작", "exportBookForPrint"],
  ["EPUB 내보내기", "exportBookAsEpub"],
  ["표지 제작", "cover-studio"],
  ["Amazon 판형", "amazon"],
];
const missing = required.filter(([, marker]) => !html.includes(marker));
if (missing.length) {
  console.error("필수 기능 표시가 없습니다:", missing.map(([name]) => name).join(", "));
  process.exit(1);
}

const temp = path.join(os.tmpdir(), `docdall-check-${process.pid}.js`);
try {
  const scripts = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  fs.writeFileSync(temp, scripts.join("\n"), "utf8");
  const targets = [temp, "server.js", "api/ai.js", "api/log.js", "api/telegram.js", "api/telegram-connect.js", "api/telegram-schedule.js", "api/telegram-webhook.js", "api/cover-image.js", "api/health.js", "lib/claude.js", "lib/telegram.js", "lib/telegram-connections.js", "public/personas.js", "public/schedule.js", "public/telegram-consent.js"];
  for (const target of targets) {
    const result = spawnSync(process.execPath, ["--check", target], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) {
      process.stderr.write(result.stderr || result.stdout || `문법 오류: ${target}\n`);
      process.exit(1);
    }
  }
  console.log(`Docdall 점검 완료: 화면·서버 파일 ${targets.length}개 확인`);
} finally {
  try { fs.unlinkSync(temp); } catch (e) {}
}
