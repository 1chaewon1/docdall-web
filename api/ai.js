// POST /api/ai  { prompt, tier } -> { v: <Claude가 돌려준 JSON> }
// Vercel 서버리스 함수 형태(module.exports = (req, res))이고, 로컬에서는 server.js가 같은 함수를 부른다.
// API 키는 환경변수 ANTHROPIC_API_KEY에만 둔다. 화면 코드에는 절대 넣지 않는다.
const { send, readBody, checkAccess, clientKey, makeLimiter } = require("../lib/guard");

// 판정·질문처럼 호출이 많은 단계는 빠른 모델, 독자·구성·문체·목차·가제를 만드는 단계("write")는 글솜씨가 좋은 모델.
const MODELS = {
  fast: process.env.DOCDALL_MODEL || "claude-haiku-5-5",
  write: process.env.DOCDALL_MODEL_WRITE || "claude-sonnet-5-5",
};

// 모델마다 생각(thinking) 설정 규칙이 달라서, 아는 모델만 설정하고 나머지는 API 기본값에 맡긴다.
// - Haiku 5.5: 기본이 켜져 있어 긴 JSON에서 출력 한도를 생각에 다 쓸 수 있으므로 끈다.
// - Sonnet 5.5: "disabled"는 400 오류라서, 생각을 최소로 줄이는 "between_tools"를 쓴다.
function thinkingFor(model) {
  if (model.startsWith("claude-haiku-5-5")) return { thinking: { type: "disabled" } };
  if (model.startsWith("claude-sonnet-5-5")) return { thinking: { type: "between_tools" } };
  return {};
}

const MAX_PROMPT_CHARS = Number(process.env.DOCDALL_MAX_PROMPT || 24000);
const overLimit = makeLimiter(Number(process.env.DOCDALL_RATE_PER_HOUR || 200)); // 같은 접속자가 1시간에 보낼 수 있는 호출 수

// 모델이 코드펜스나 앞뒤 설명을 붙여도 JSON 하나를 꺼낸다.
function extractJson(text) {
  const t = String(text || "").replace(/```(?:json)?/gi, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("no_json");
  return JSON.parse(t.slice(a, b + 1));
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  if (!process.env.ANTHROPIC_API_KEY) return send(res, 500, { code: "server_not_configured" });

  const denied = checkAccess(req);
  if (denied) return send(res, denied.status, { code: denied.code });

  if (overLimit(clientKey(req))) return send(res, 429, { code: "rate_limited" });

  let prompt, tier;
  try { const b = await readBody(req, 200000); prompt = b.prompt; tier = b.tier === "write" ? "write" : "fast"; } catch (e) { return send(res, 400, { code: "bad_request" }); }
  if (typeof prompt !== "string" || !prompt.trim()) return send(res, 400, { code: "bad_request" });
  const model = MODELS[tier];
  if (prompt.length > MAX_PROMPT_CHARS) return send(res, 413, { code: "prompt_too_long" });

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(Number(process.env.DOCDALL_AI_TIMEOUT_MS || 45000)),
      body: JSON.stringify({ model, max_tokens: 16000, ...thinkingFor(model), messages: [{ role: "user", content: prompt }] }),
    });
    if (r.status === 429) return send(res, 429, { code: "rate_limited" });
    if (!r.ok) {
      console.error("Anthropic API error", "model=" + model, r.status, (await r.text()).slice(0, 300));
      return send(res, 502, { code: "upstream_error" });
    }
    const data = await r.json();
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    try {
      return send(res, 200, { v: extractJson(text) });
    } catch (e) {
      console.error("bad_output", "model=" + model, "stop_reason=" + data.stop_reason, "chars=" + text.length, "out_tokens=" + (data.usage && data.usage.output_tokens), "tail=" + JSON.stringify(text.slice(-80)));
      return send(res, 502, { code: "bad_output" });
    }
  } catch (e) {
    console.error("ai handler error", e && e.message);
    return send(res, 502, { code: "upstream_error" });
  }
};
