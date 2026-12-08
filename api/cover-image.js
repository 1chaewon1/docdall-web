// POST /api/cover-image { prompt }
// 이미지 생성 키는 서버 환경변수 OPENAI_API_KEY에만 둔다.
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const overLimit = makeLimiter(Number(process.env.DOCDALL_IMAGE_RATE_PER_HOUR || 8));

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  if (!process.env.OPENAI_API_KEY) return send(res, 503, { code: "image_not_configured" });
  const denied = checkAccess(req); if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });
  let body; try { body = await readBody(req, 12000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 6000) : "";
  if (!prompt) return send(res, 400, { code: "bad_prompt" });
  try {
    const r = await fetch("https://api.openai.com/v1/images/generations", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS || 30000)), body: JSON.stringify({ model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2", prompt, size: "1024x1536", quality: "medium", output_format: "png" }) });
    const data = await r.json().catch(() => ({}));
    const b64 = data.data && data.data[0] && data.data[0].b64_json;
    if (!r.ok || !b64) { console.error("image API error", r.status, data.error && data.error.message); return send(res, 502, { code: "image_generation_failed" }); }
    return send(res, 200, { ok: true, dataUrl: `data:image/png;base64,${b64}` });
  } catch (e) { console.error("cover image handler error", e && e.message); return send(res, 502, { code: "image_network_error" }); }
};
