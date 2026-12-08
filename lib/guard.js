// /api/ai 와 /api/log 가 함께 쓰는 공통 부분: 응답 보내기, 본문 읽기, 초대 코드 확인, 횟수 제한.
const INVITE = process.env.DOCDALL_INVITE || ""; // 비어 있으면 초대 코드 검사를 하지 않는다(로컬 개발용)

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody(req, maxBytes) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw new Error("too_large");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

// 초대 코드 검사. 통과하면 null, 막으면 { status, code }.
function checkAccess(req) {
  // Vercel에 올라간 상태에서 초대 코드가 비어 있으면 누구나 내 비용·저장 공간을 쓸 수 있으므로 열어 두지 않는다.
  if (!INVITE && process.env.VERCEL) return { status: 500, code: "server_not_configured" };
  if (INVITE && req.headers["x-invite-code"] !== INVITE) return { status: 401, code: "invite_required" };
  return null;
}

function clientKey(req) {
  return String(req.headers["x-invite-code"] || "") + "|" + String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "");
}

// 접속자별로 1시간에 limit번까지. 서버가 재시작되거나 인스턴스가 바뀌면 초기화되는 간이 제한이다.
function makeLimiter(limit) {
  const hits = new Map();
  return function overLimit(key) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < 3600 * 1000);
    if (arr.length >= limit) { hits.set(key, arr); return true; }
    arr.push(now);
    hits.set(key, arr);
    return false;
  };
}

module.exports = { send, readBody, checkAccess, clientKey, makeLimiter };
