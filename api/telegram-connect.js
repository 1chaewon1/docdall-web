// POST /api/telegram-connect { sid, bookId, role } -> 개인 연결 코드 생성
// GET  /api/telegram-connect?sid=...&bookId=... -> 연결 상태 확인
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const { createConnection, status } = require("../lib/telegram-connections");

const overLimit = makeLimiter(Number(process.env.DOCDALL_TELEGRAM_RATE_PER_HOUR || 30));
const SID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const BOOK_RE = /^[A-Za-z0-9_-]{1,40}$/;
function botUrl(code) {
  const username = String(process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "").trim();
  return username ? `https://t.me/${username}?start=${encodeURIComponent(code)}` : "";
}
function validIds(sid, bookId) { return typeof sid === "string" && SID_RE.test(sid) && typeof bookId === "string" && BOOK_RE.test(bookId); }

module.exports = async function handler(req, res) {
  const denied = checkAccess(req); if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });
  const url = new URL(req.url, "http://localhost");
  const sidValue = req.method === "GET" ? url.searchParams.get("sid") : null;
  const bookValue = req.method === "GET" ? url.searchParams.get("bookId") : null;
  if (req.method === "GET") {
    if (!validIds(sidValue, bookValue)) return send(res, 400, { code: "bad_request" });
    try { return send(res, 200, await status(sidValue, bookValue)); } catch (e) { return send(res, 503, { code: "connection_store_failed" }); }
  }
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  let body; try { body = await readBody(req, 8000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  if (!validIds(body.sid, body.bookId)) return send(res, 400, { code: "bad_request" });
  try {
    const result = await createConnection({ sessionId: body.sid, bookId: body.bookId, role: body.role });
    if (!result.ok) return send(res, 503, { code: result.code });
    return send(res, 200, Object.assign(result, { botUrl: botUrl(result.connectionCode) }));
  } catch (e) { console.error("telegram connect error", e && e.message); return send(res, 503, { code: "connection_store_failed" }); }
};
