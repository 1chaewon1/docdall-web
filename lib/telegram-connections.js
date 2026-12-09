const crypto = require("crypto");

function config() {
  return { base: (process.env.SUPABASE_URL || "").replace(/\/+$/, ""), key: process.env.SUPABASE_SERVICE_KEY || "" };
}
function headers(extra) {
  const { key } = config();
  const h = Object.assign({ apikey: key, "content-type": "application/json" }, extra || {});
  if (key.startsWith("eyJ")) h.authorization = "Bearer " + key;
  return h;
}
function valid() { const { base, key } = config(); return !!(base && key); }
function code() { return crypto.randomBytes(4).toString("hex").toUpperCase(); }
function notExpired(row) { return !row || !row.created_at || Date.now() - Date.parse(row.created_at) <= 15 * 60 * 1000; }
async function request(path, options) {
  const { base } = config();
  return fetch(base + "/rest/v1/" + path, Object.assign({ headers: headers() }, options || {}));
}
async function createConnection({ sessionId, bookId, role = "editor" }) {
  if (!valid()) return { ok: false, code: "connection_store_not_configured" };
  const connectionCode = code();
  const r = await request("telegram_connections?on_conflict=session_id,book_id,role", {
    method: "POST",
    headers: headers({ prefer: "resolution=merge-duplicates,return=representation" }),
    body: JSON.stringify({ session_id: sessionId, book_id: bookId, role: role === "fan" ? "fan" : "editor", connection_code: connectionCode, chat_id: null, status: "pending", connected_at: null, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) { console.error("telegram connection create", r.status, (await r.text()).slice(0, 180)); return { ok: false, code: "connection_store_failed" }; }
  return { ok: true, connectionCode, expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString() };
}
async function findByCode(connectionCode) {
  if (!valid()) return null;
  const r = await request("telegram_connections?select=*&connection_code=eq." + encodeURIComponent(String(connectionCode).toUpperCase()) + "&status=eq.pending&limit=1", { headers: headers({ accept: "application/json" }) });
  if (!r.ok) return null; const rows = await r.json().catch(() => []); const row = rows[0] || null; return notExpired(row) ? row : null;
}
async function findByBook(sessionId, bookId, role) {
  if (!valid()) return null;
  const q = "telegram_connections?select=*&session_id=eq." + encodeURIComponent(sessionId) + "&book_id=eq." + encodeURIComponent(bookId) + (role === "fan" || role === "editor" ? "&role=eq." + role : "") + "&limit=1";
  const r = await request(q, { headers: headers({ accept: "application/json" }) });
  if (!r.ok) return null; const rows = await r.json().catch(() => []); const row = rows[0] || null; if (row && (row.status === "connected" || notExpired(row))) return row;
  return role === "fan" ? findByBook(sessionId, bookId, "editor") : null;
}
async function findByChat(chatId, role) {
  if (!valid()) return null;
  let q = "telegram_connections?select=*&chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.connected&limit=1";
  if (role === "fan" || role === "editor") q += "&role=eq." + role;
  const r = await request(q, { headers: headers({ accept: "application/json" }) });
  if (!r.ok) return null; const rows = await r.json().catch(() => []); if(rows[0]) return rows[0];
  return role === "fan" ? findByChat(chatId, "editor") : null;
}
async function findByChatAny(chatId) {
  if (!valid()) return [];
  const q = "telegram_connections?select=*&chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.connected&order=updated_at.desc&limit=20";
  const r = await request(q, { headers: headers({ accept: "application/json" }) });
  if (!r.ok) return [];
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}
async function connectCode(connectionCode, chatId) {
  const pending = await findByCode(connectionCode);
  if (!pending) return { ok: false, code: "connection_code_invalid" };
  const r = await request("telegram_connections?connection_code=eq." + encodeURIComponent(pending.connection_code), {
    method: "PATCH",
    headers: headers({ prefer: "return=representation" }),
    body: JSON.stringify({ chat_id: String(chatId), status: "connected", connected_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
  });
  if (!r.ok) return { ok: false, code: "connection_store_failed" };
  return { ok: true, connection: pending };
}
async function status(sessionId, bookId) {
  const row = await findByBook(sessionId, bookId);
  if (!row) return { status: "not_connected" };
  return { status: row.status === "connected" ? "connected" : "pending", connectionCode: row.status === "pending" ? row.connection_code : "", connectedAt: row.connected_at || null };
}
module.exports = { config, valid, createConnection, findByCode, findByBook, findByChat, findByChatAny, connectCode, status };
