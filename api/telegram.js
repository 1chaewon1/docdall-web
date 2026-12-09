// POST /api/telegram { message }
// Telegram Bot API 비밀값은 서버 환경변수에만 둔다.
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const { sendTelegram } = require("../lib/telegram");
const { findByBook } = require("../lib/telegram-connections");

const overLimit = makeLimiter(Number(process.env.DOCDALL_TELEGRAM_RATE_PER_HOUR || 30));

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  const denied = checkAccess(req);
  if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });

  let body;
  try { body = await readBody(req, 12000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const role = body.role === "fan" ? "fan" : "editor";
  if (!message || message.length > 4000) return send(res, 400, { code: "bad_message" });

  try {
    const connection = body.sid && body.bookId ? await findByBook(String(body.sid), String(body.bookId), role) : null;
    if (body.sid && body.bookId && (!connection || connection.status !== "connected" || !connection.chat_id)) return send(res, 409, { code: "telegram_not_connected" });
    const r = await sendTelegram(message, role, connection && connection.chat_id);
    if (!r.ok) return send(res, r.code === "telegram_not_configured" ? 503 : 502, { code: r.code });
    return send(res, 200, r);
  } catch (e) {
    console.error("Telegram handler error", e && e.message);
    return send(res, 502, { code: "telegram_network_error" });
  }
};
