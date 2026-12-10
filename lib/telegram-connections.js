// 텔레그램 연결·대화 기록 저장소 (Supabase REST).
// 원칙: 모든 조회는 session_id + book_id (+ chat_id)로 좁힌다. 필터 없이 "가장 최근 아무 책"을 읽는 함수는 두지 않는다.
const crypto = require("crypto");

const CODE_TTL_MS = 15 * 60 * 1000;
const ROLES = ["editor", "fan"];

function config() {
  return { base: (process.env.SUPABASE_URL || "").replace(/\/+$/, ""), key: process.env.SUPABASE_SERVICE_KEY || "" };
}
function valid() { const { base, key } = config(); return !!(base && key); }
function headers(extra) {
  const { key } = config();
  const h = Object.assign({ apikey: key, "content-type": "application/json", accept: "application/json" }, extra || {});
  if (key.startsWith("eyJ")) h.authorization = "Bearer " + key;
  return h;
}
function enc(v) { return encodeURIComponent(String(v)); }
async function request(path, options) {
  const o = Object.assign({}, options || {});
  o.headers = headers(o.headers);
  o.signal = AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS || 30000));
  return fetch(config().base + "/rest/v1/" + path, o);
}
async function rows(path) {
  const r = await request(path);
  if (!r.ok) throw new Error("store_read_failed " + r.status);
  const data = await r.json().catch(() => []);
  return Array.isArray(data) ? data : [];
}
function newCode() { return crypto.randomBytes(4).toString("hex").toUpperCase(); }
function bookFilter(sessionId, bookId) { return "session_id=eq." + enc(sessionId) + "&book_id=eq." + enc(bookId); }

// ---------- 연결 ----------

// 웹에서 역할별로 별도 연결 코드를 발급한다(15분).
async function createConnection({ sessionId, bookId, role = "editor", consentVersion, legacyPair = false }) {
  if (!valid()) return { ok: false, code: "connection_store_not_configured" };
  if (!ROLES.includes(role)) return { ok: false, code: "bad_role" };
  const connectionCode = newCode(), now = new Date().toISOString();
  const payload = { session_id: sessionId, book_id: bookId, role, connection_code: connectionCode, chat_id: null, status: "pending", created_at: now, connected_at: null, updated_at: now, consent_version: consentVersion, consent_at: now };
  // 새 역할별 연결은 기존 Production 스키마에서도 동작해야 하므로 migration 전에는 이 호환 필드를 보내지 않는다.
  if (legacyPair) payload.legacy_pair = true;
  const r = await request("telegram_connections?on_conflict=session_id,book_id,role", {
    method: "POST",
    headers: { prefer: "resolution=merge-duplicates,return=minimal" },
    // created_at도 새로 써야 재발급한 코드가 바로 만료되지 않는다
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 200);
    // sessions 표에 없는 작가(연구 참여 동의 전)는 외래 키 오류(23503)로 거절된다
    if (t.includes("23503")) return { ok: false, code: "consent_required" };
    console.error("telegram connection create", r.status, t);
    return { ok: false, code: "connection_store_failed" };
  }
  return { ok: true, connectionCode, expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString() };
}

// 유효한(대기 중이고 15분 안의) 코드만 찾는다. 결과: {row} 또는 {reason:"invalid"|"expired"}
async function findPendingByCode(connectionCode) {
  const code = String(connectionCode || "").toUpperCase();
  if (!/^[A-F0-9]{8}$/.test(code)) return { reason: "invalid" };
  const found = await rows("telegram_connections?select=*&connection_code=eq." + enc(code) + "&limit=1");
  const row = found[0];
  if (!row || row.status !== "pending") return { reason: "invalid" };
  if (!row.created_at || Date.now() - Date.parse(row.created_at) > CODE_TTL_MS) return { reason: "expired" };
  return { row };
}

// 승인: 해당 역할의 연결 행 하나만 이 대화방에 연결한다.
async function approve(connectionCode, chatId, updateId) {
  const found = await findPendingByCode(connectionCode);
  if (!found.row) return { ok: false, code: found.reason === "expired" ? "connection_code_expired" : "connection_code_invalid" };
  const row = found.row, chat = String(chatId), now = Date.now(), uid = Number(updateId) || 0;
  // status=pending 조건을 걸어 같은 코드를 두 번 승인하지 못하게 한다
  const r = await request("telegram_connections?connection_code=eq." + enc(row.connection_code) + "&status=eq.pending", {
    method: "PATCH",
    headers: { prefer: "return=representation" },
    body: JSON.stringify({ chat_id: chat, status: "connected", connected_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(), active_update_id: uid }),
  });
  const changed = r.ok ? await r.json().catch(() => []) : [];
  if (!r.ok || !changed.length) return { ok: false, code: "connection_code_invalid" };
  if (row.legacy_pair && row.role === "editor") {
    const fan = await request("telegram_connections?on_conflict=session_id,book_id,role", {
      method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ session_id: row.session_id, book_id: row.book_id, role: "fan", legacy_pair: true, connection_code: newCode(), chat_id: chat, status: "connected", created_at: new Date(now).toISOString(), connected_at: new Date(now).toISOString(), updated_at: new Date(now - 1000).toISOString(), active_update_id: uid }),
    });
    if (!fan.ok) console.error("telegram legacy fan connect", fan.status, (await fan.text()).slice(0, 180));
  }
  return { ok: true, connection: Object.assign({}, row, { chat_id: chat, status: "connected" }) };
}

async function status(sessionId, bookId) {
  const found = await rows("telegram_connections?select=role,status,chat_id,connection_code,created_at,connected_at&" + bookFilter(sessionId, bookId));
  const editor = found.find(x => x.role === "editor"), fan = found.find(x => x.role === "fan");
  const info = row => row ? { status: row.status, connectedAt: row.connected_at || null, connectionCode: row.status === "pending" ? row.connection_code : null, chatId: row.chat_id || null } : { status: "not_connected", connectedAt: null, connectionCode: null, chatId: null };
  const editorInfo = info(editor), fanInfo = info(fan);
  const fresh = row => row && row.status === "pending" && row.created_at && Date.now() - Date.parse(row.created_at) <= CODE_TTL_MS;
  return { status: editor && editor.status === "connected" || fan && fan.status === "connected" ? "connected" : fresh(editor) || fresh(fan) ? "pending" : "not_connected", editor: editorInfo, fan: fanInfo, connectedAt: editorInfo.connectedAt || fanInfo.connectedAt || null, fan: !!(fan && fan.status === "connected" && editor && fan.chat_id === editor.chat_id) };
}

// 이 대화방의 연결 행. 순서: 텔레그램 update_id(큰 쪽이 나중에 연결·전환) → 같으면 최근 사용 시각. 맨 앞 행이 지금 대화 중인 책·역할이다.
async function connectionsForChat(chatId) {
  return rows("telegram_connections?select=*&chat_id=eq." + enc(chatId) + "&status=eq.connected&order=active_update_id.desc,updated_at.desc&limit=40");
}
function groupChatConnections(list) {
  const groups = new Map();
  list.forEach(row => {
    const key = row.session_id + "\u0000" + row.book_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.values()).map(group => {
    const active = group.slice().sort((a, b) => (Number(b.active_update_id) || 0) - (Number(a.active_update_id) || 0) || String(b.updated_at || "").localeCompare(String(a.updated_at || "")))[0];
    return { active, byRole: Object.fromEntries(ROLES.map(role => [role, group.find(row => row.role === role) || null])) };
  }).sort((a, b) => (Number(b.active.active_update_id) || 0) - (Number(a.active.active_update_id) || 0) || String(b.active.updated_at || "").localeCompare(String(a.active.updated_at || "")));
}
async function booksForChat(chatId) { return groupChatConnections(await connectionsForChat(chatId)); }
async function bookForChat(chatId, bookId) { return (await booksForChat(chatId)).find(x => x.active.book_id === String(bookId)) || null; }
// 지금 대화 중인 책 하나와 그 책의 역할별 연결만 돌려준다(다른 책 행은 섞지 않는다).
async function activeForChat(chatId) {
  return (await booksForChat(chatId))[0] || null;
}
// 역할 전환: 해당 행을 "지금 대화 상대"로 표시한다.
// 텔레그램 update_id는 보낸 순서대로 커진다. 빠르게 /fan → /editor를 보내 서버가 순서를 바꿔 처리해도,
// 이미 더 큰 update_id로 전환된 대화방이면 늦게 도착한 옛 명령은 무시해서 마지막 명령이 이긴다.
async function touch(row, updateId) {
  const id = Number(updateId) || 0;
  const current = await connectionsForChat(row.chat_id);
  const sameBook = current.filter(x => x.session_id === row.session_id && x.book_id === row.book_id);
  const latest = sameBook.reduce((max, x) => Math.max(max, Date.parse(x.updated_at || x.connected_at || 0) || 0), 0);
  if (id) {
    const newest = current.reduce((m, x) => Math.max(m, Number(x.active_update_id) || 0), 0);
    if (id <= newest) return { ok: false, stale: true };
  }
  const next = new Date(Math.max(Date.now(), latest + 1)).toISOString();
  const r = await request("telegram_connections?" + bookFilter(row.session_id, row.book_id) + "&role=eq." + enc(row.role) + "&chat_id=eq." + enc(row.chat_id) + (id ? "&active_update_id=lt." + id : ""), {
    method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ updated_at: next, active_update_id: id }),
  });
  if (!r.ok) return { ok: false };
  const changed = await r.json().catch(() => []);
  return changed.length ? { ok: true } : { ok: false, stale: true };
}
async function findConnected(sessionId, bookId, role) {
  const found = await rows("telegram_connections?select=*&" + bookFilter(sessionId, bookId) + "&role=eq." + enc(role) + "&status=eq.connected&limit=1");
  const row = found[0];
  return row && row.chat_id ? row : null;
}
// 예약 알림용: 연결된 모든 행
async function allConnected() {
  return rows("telegram_connections?select=session_id,book_id,role,chat_id&status=eq.connected&chat_id=not.is.null&limit=1000");
}

// ---------- 책 상태(웹이 저장한 snapshots) ----------
async function bookState(sessionId, bookId) {
  const found = await rows("snapshots?select=state&" + bookFilter(sessionId, bookId) + "&limit=1");
  const s = found[0] && found[0].state;
  if (typeof s === "string") { try { return JSON.parse(s); } catch (e) { return null; } }
  return s || null;
}

// ---------- 대화 기록·일정 변경 요청(telegram_events) ----------
async function addEvent(conn, fields) {
  const r = await request("telegram_events", {
    method: "POST", headers: { prefer: "return=representation" },
    body: JSON.stringify(Object.assign({ session_id: conn.session_id, book_id: conn.book_id, role: conn.role, chat_id: String(conn.chat_id) }, fields)),
  });
  if (!r.ok) { console.error("telegram event save", r.status, (await r.text()).slice(0, 180)); return null; }
  const data = await r.json().catch(() => []);
  return data[0] || null;
}
// 한 책·한 역할의 최근 대화(오래된 순)
async function history(conn, limit) {
  const list = await rows("telegram_events?select=kind,text,created_at&" + bookFilter(conn.session_id, conn.book_id) + "&role=eq." + enc(conn.role) + "&kind=in.(author,editor,fan)&order=created_at.desc&limit=" + (limit || 8));
  return list.reverse();
}
// 웹 화면에 보여 줄 최근 대화(두 역할 모두)
async function recentMessages(sessionId, bookId, limit) {
  const list = await rows("telegram_events?select=id,role,kind,text,created_at&" + bookFilter(sessionId, bookId) + "&kind=in.(author,editor,fan)&order=created_at.desc&limit=" + (limit || 20));
  return list.reverse();
}
async function shifts(sessionId, bookId, statusValue) {
  return rows("telegram_events?select=id,days,status,created_at&" + bookFilter(sessionId, bookId) + "&kind=eq.schedule_shift&status=eq." + enc(statusValue) + "&order=created_at.asc&limit=20");
}
async function setShiftStatus(sessionId, bookId, ids, from, to) {
  const list = (ids || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (!list.length) return 0;
  const r = await request("telegram_events?" + bookFilter(sessionId, bookId) + "&kind=eq.schedule_shift&status=eq." + enc(from) + "&id=in.(" + list.join(",") + ")", {
    method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ status: to }),
  });
  if (!r.ok) return 0;
  const data = await r.json().catch(() => []);
  return data.length;
}

module.exports = {
  CODE_TTL_MS, valid, createConnection, findPendingByCode, approve, status,
  connectionsForChat, booksForChat, bookForChat, activeForChat, touch, findConnected, allConnected,
  bookState, addEvent, history, recentMessages, shifts, setShiftStatus,
};
