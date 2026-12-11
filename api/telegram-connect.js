// POST /api/telegram-connect { sid, bookId, role }                -> 역할별 연결 코드 발급(15분)
// GET  /api/telegram-connect?sid=...&bookId=...                    -> 연결 상태 + 텔레그램 최근 대화 + 웹에 반영할 일정 변경
// POST /api/telegram-connect { sid, bookId, action:"ack", ids:[] } -> 웹이 일정 변경을 반영했음을 표시
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const store = require("../lib/telegram-connections");
const CONSENT = require("../public/telegram-consent.js");

const overLimit = makeLimiter(Number(process.env.DOCDALL_TELEGRAM_RATE_PER_HOUR || 120));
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
  if (!store.valid()) return send(res, 503, { code: "connection_store_not_configured" });
  try {
    if (req.method === "GET") {
      const url = new URL(req.url, "http://localhost");
      const sid = url.searchParams.get("sid"), bookId = url.searchParams.get("bookId");
      if (!validIds(sid, bookId)) return send(res, 400, { code: "bad_request" });
      const st = await store.status(sid, bookId);
      const withBotUrl = info => info && info.connectionCode ? Object.assign({}, info, { botUrl: botUrl(info.connectionCode) }) : info;
      const withRoleUrls = Object.assign({}, st, { editor: withBotUrl(st.editor), fanInfo: withBotUrl(st.fanInfo) });
      if (st.status !== "connected") return send(res, 200, withRoleUrls);
      const [messages, shifts] = await Promise.all([store.recentMessages(sid, bookId, 20), store.shifts(sid, bookId, "confirmed")]);
      return send(res, 200, Object.assign(withRoleUrls, { messages, shifts }));
    }
    if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
    let body; try { body = await readBody(req, 8000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
    if (!validIds(body.sid, body.bookId)) return send(res, 400, { code: "bad_request" });
    if (body.action === "ack") {
      const applied = await store.setShiftStatus(body.sid, body.bookId, body.ids, "confirmed", "applied");
      return send(res, 200, { ok: true, applied });
    }
    // 연결 시점의 별도 동의: 현재 동의 문구 버전과 같을 때만 코드를 발급한다
    if (body.telegramConsent !== CONSENT.VERSION) return send(res, 400, { code: "telegram_consent_required", version: CONSENT.VERSION });
    // role이 없던 기존 웹 클라이언트는 편집자 연결로 호환한다. 새 화면은 항상 역할을 명시한다.
    const role = body.role === "fan" ? "fan" : "editor";
    const result = await store.createConnection({ sessionId: body.sid, bookId: body.bookId, role, legacyPair: !Object.prototype.hasOwnProperty.call(body, "role"), consentVersion: CONSENT.VERSION });
    if (!result.ok) return send(res, result.code === "consent_required" ? 409 : 503, { code: result.code });
    return send(res, 200, Object.assign(result, { botUrl: botUrl(result.connectionCode) }));
  } catch (e) {
    console.error("telegram connect error", e && e.message);
    return send(res, 503, { code: "connection_store_failed" });
  }
};
