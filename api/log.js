// POST /api/log  연구용 기록을 Supabase에 저장한다. 화면이 동의를 받은 뒤에만 부른다.
//   { sid, kind: "consent" }                                   참여 동의(세션 만들기)
//   { sid, kind: "event", bookId, type, data }                 짧은 사건 기록(오류 등)
//   { sid, kind: "snapshot", bookId, state }                   책 한 권의 현재 전체 상태(대화·기획서 전문 포함)를 덮어쓴다
//   { sid, kind: "restore" }                                   이어쓰기: 이 작가 코드로 저장된 책들을 돌려준다
//   { sid, kind: "delete" }                                    이 참여자의 기록을 모두 지운다
// Supabase 비밀 키(SUPABASE_SERVICE_KEY)는 이 서버 함수에서만 쓴다. 화면 코드에는 절대 두지 않는다.
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");

const BASE = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_SERVICE_KEY || "";
const overLimit = makeLimiter(Number(process.env.DOCDALL_LOG_RATE_PER_HOUR || 1500));
const overRestoreLimit = makeLimiter(Number(process.env.DOCDALL_RESTORE_RATE_PER_HOUR || 40)); // 작가 코드 추측 대입을 막는 별도 제한
const MAX_BODY = 1300000;     // 요청 전체(바이트). 한글은 한 글자가 3바이트라 상태 글자 수 한도보다 넉넉히 둔다
const MAX_STATE = 400000;     // 책 상태 JSON 글자 수(저장한 원고 포함)
const MAX_RESTORE = 3800000;  // 이어쓰기 응답 글자 수(Vercel 응답 한도 4.5MB 안쪽). 넘치면 오래된 책부터 뺀다
const MAX_EVENT_DATA = 4000;  // 사건 기록 부가 정보 글자 수

const SID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const BOOK_RE = /^[A-Za-z0-9_-]{1,40}$/;
const TYPE_RE = /^[a-z_]{1,40}$/;

// 새 방식의 비밀 키(sb_secret_...)는 JWT가 아니라 apikey 헤더에만 넣고, 예전 service_role 키(eyJ...)는 Authorization에도 넣는다.
async function sb(method, path, body, prefer) {
  const headers = { apikey: KEY, "content-type": "application/json" };
  if (KEY.startsWith("eyJ")) headers.authorization = "Bearer " + KEY;
  if (prefer) headers.prefer = prefer;
  const r = await fetch(BASE + "/rest/v1/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) console.error("supabase", method, path.split("?")[0], r.status, (await r.text()).slice(0, 200));
  return r;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  if (!BASE || !KEY) return send(res, 503, { code: "log_not_configured" });

  const denied = checkAccess(req);
  if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });

  let b;
  try { b = await readBody(req, MAX_BODY); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  if (!b || typeof b.sid !== "string" || !SID_RE.test(b.sid)) return send(res, 400, { code: "bad_request" });

  try {
    if (b.kind === "consent") {
      const v = String(b.version || "").slice(0, 40);
      if (!v) return send(res, 400, { code: "bad_request" });
      // 이미 있으면 동의 문구 버전만 갱신한다. consent_at은 보내지 않으므로 처음 동의한 시각(보관 기간의 기준)은 유지된다.
      const r = await sb("POST", "sessions?on_conflict=session_id", { session_id: b.sid, consent_version: v }, "resolution=merge-duplicates,return=minimal");
      return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { code: "store_error" });
    }

    if (b.kind === "event") {
      if (typeof b.type !== "string" || !TYPE_RE.test(b.type)) return send(res, 400, { code: "bad_request" });
      const data = b.data && typeof b.data === "object" ? b.data : {};
      if (JSON.stringify(data).length > MAX_EVENT_DATA) return send(res, 413, { code: "too_large" });
      const bookId = typeof b.bookId === "string" && BOOK_RE.test(b.bookId) ? b.bookId : null;
      const r = await sb("POST", "events", { session_id: b.sid, book_id: bookId, type: b.type, data }, "return=minimal");
      if (r.status === 409) return send(res, 409, { code: "no_session" }); // 동의(세션)가 아직 없다
      return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { code: "store_error" });
    }

    if (b.kind === "snapshot") {
      if (typeof b.bookId !== "string" || !BOOK_RE.test(b.bookId)) return send(res, 400, { code: "bad_request" });
      if (!b.state || typeof b.state !== "object" || Array.isArray(b.state)) return send(res, 400, { code: "bad_request" });
      if (JSON.stringify(b.state).length > MAX_STATE) return send(res, 413, { code: "too_large" });
      const r = await sb("POST", "snapshots?on_conflict=session_id,book_id", { session_id: b.sid, book_id: b.bookId, state: b.state, updated_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal");
      if (r.status === 409) return send(res, 409, { code: "no_session" });
      return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { code: "store_error" });
    }

    if (b.kind === "restore") {
      // 이어쓰기: 작가 코드(sid)가 맞으면 서버에 저장된 책들을 돌려준다. 코드는 추측할 수 없는 임의의 긴 값이고, 초대 코드도 함께 확인한다.
      if (overRestoreLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });
      const r = await sb("GET", "snapshots?session_id=eq." + encodeURIComponent(b.sid) + "&select=book_id,state,updated_at&order=updated_at.desc&limit=30");
      if (!r.ok) return send(res, 502, { code: "store_error" });
      const rows = await r.json(), books = [];
      let size = 0;
      for (const row of rows) {
        const len = JSON.stringify(row.state || {}).length;
        if (size + len > MAX_RESTORE) break;
        size += len; books.push({ bookId: row.book_id, state: row.state, updatedAt: row.updated_at });
      }
      return send(res, 200, { ok: true, books, truncated: books.length < rows.length });
    }

    if (b.kind === "delete") {
      // sessions 행을 지우면 events·snapshots도 함께 지워진다(on delete cascade).
      const r = await sb("DELETE", "sessions?session_id=eq." + encodeURIComponent(b.sid), undefined, "return=minimal");
      return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { code: "store_error" });
    }

    return send(res, 400, { code: "bad_request" });
  } catch (e) {
    console.error("log handler error", e && e.message);
    return send(res, 502, { code: "store_error" });
  }
};
