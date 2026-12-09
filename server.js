// 로컬 실행용 서버: public/ 폴더를 보여 주고 /api/ai를 api/ai.js로 넘긴다.
// 실행: npm run dev  ->  http://localhost:3000
const http = require("http");
const fs = require("fs");
const path = require("path");
const ai = require("./api/ai.js");
const log = require("./api/log.js");
const telegram = require("./api/telegram.js");
const telegramSchedule = require("./api/telegram-schedule.js");
const coverImage = require("./api/cover-image.js");
const health = require("./api/health.js");
const telegramWebhook = require("./api/telegram-webhook.js");
const telegramConnect = require("./api/telegram-connect.js");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/ai") return ai(req, res);
    if (url.pathname === "/api/log") return log(req, res);
    if (url.pathname === "/api/telegram") return telegram(req, res);
    if (url.pathname === "/api/telegram-schedule") return telegramSchedule(req, res);
    if (url.pathname === "/api/cover-image") return coverImage(req, res);
    if (url.pathname === "/api/health") return health(req, res);
    if (url.pathname === "/api/telegram-webhook") return telegramWebhook(req, res);
    if (url.pathname === "/api/telegram-connect") return telegramConnect(req, res);
    const rel = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) { res.statusCode = 403; return res.end("forbidden"); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.statusCode = 404; return res.end("not found"); }
      res.setHeader("content-type", TYPES[path.extname(file)] || "application/octet-stream");
      res.end(buf);
    });
  })
  .listen(PORT, () => {
    console.log(`Docdall 편집실: http://localhost:${PORT}`);
    console.log(process.env.ANTHROPIC_API_KEY ? "API 키: 설정됨" : "API 키: 없음 (.env에 ANTHROPIC_API_KEY를 넣어야 AI가 작동합니다)");
    console.log(process.env.DOCDALL_INVITE ? "초대 코드: 사용 중" : "초대 코드: 꺼짐 (로컬 개발용)");
  });
