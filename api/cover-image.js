// POST /api/cover-image { prompt }
// 이미지 생성 키는 서버 환경변수 GEMINI_API_KEY에만 둔다.
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");
const overLimit = makeLimiter(Number(process.env.DOCDALL_IMAGE_RATE_PER_HOUR || 8));

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  if (!process.env.GEMINI_API_KEY) return send(res, 503, { code: "image_not_configured" });
  const denied = checkAccess(req); if (denied) return send(res, denied.status, { code: denied.code });
  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });
  let body; try { body = await readBody(req, 12000); } catch (e) { return send(res, 400, { code: "bad_request" }); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 6000) : "";
  if (!prompt) return send(res, 400, { code: "bad_prompt" });
  try {
    const model = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY }, signal: AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS || 30000)), body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "2:3", imageSize: process.env.GEMINI_IMAGE_SIZE || "1K" } } }) });
    const data = await r.json().catch(() => ({}));
    const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || [];
    const imagePart = parts.find(part => (part.inlineData || part.inline_data) && (part.inlineData || part.inline_data).data);
    const image = imagePart && (imagePart.inlineData || imagePart.inline_data);
    if (!r.ok || !image) { console.error("Gemini image API error", r.status, data.error && data.error.message); return send(res, 502, { code: "image_generation_failed" }); }
    return send(res, 200, { ok: true, dataUrl: `data:${image.mimeType || image.mime_type || "image/png"};base64,${image.data}` });
  } catch (e) { console.error("cover image handler error", e && e.message); return send(res, 502, { code: "image_network_error" }); }
};
