// POST /api/telegram { sid, bookId, role, message } -> 이 책에 연결된 대화방으로 테스트 알림
// sid·bookId가 없거나 연결이 없으면 보내지 않는다(고정 대화방으로 보내는 예전 방식은 없앴다).
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const { sendTelegram } = require("../lib/telegram");
const store = require("../lib/telegram-connections");

const overLimit = makeLimiter(Number(process.env.DOCDALL_TELEGRAM_RATE_PER_HOUR || 120));
const SID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const BOOK_RE = /^[A-Za-z0-9_-]{1,40}$/;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  const denied = checkAccess(req); if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });
  let body; try { body = await readBody(req, 12000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const role = body.role === "fan" ? "fan" : "editor";
  if (!message || message.length > 4000) return send(res, 400, { code: "bad_message" });
  if (typeof body.sid !== "string" || !SID_RE.test(body.sid) || typeof body.bookId !== "string" || !BOOK_RE.test(body.bookId)) return send(res, 400, { code: "bad_request" });
  if (!store.valid()) return send(res, 503, { code: "connection_store_not_configured" });
  try {
    const conn = await store.findConnected(body.sid, body.bookId, role) || (role === "fan" ? await store.findConnected(body.sid, body.bookId, "editor") : null);
    if (!conn) return send(res, 409, { code: "telegram_not_connected" });
    const r = await sendTelegram(conn.chat_id, message);
    if (!r.ok) return send(res, r.code === "telegram_not_configured" ? 503 : 502, { code: r.code });
    return send(res, 200, { ok: true });
  } catch (e) {
    console.error("telegram handler error", e && e.message);
    return send(res, 502, { code: "telegram_network_error" });
  }
};
