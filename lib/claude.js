// 텔레그램 답변도 앱과 같은 Anthropic Claude 설정을 사용한다.
function modelFor(tier) { return tier === "write" ? (process.env.DOCDALL_MODEL_WRITE || "claude-sonnet-5-5") : (process.env.DOCDALL_MODEL || "claude-haiku-5-5"); }
function thinkingFor(model) {
  if (model.startsWith("claude-haiku-5-5")) return { thinking: { type: "disabled" } };
  if (model.startsWith("claude-sonnet-5-5")) return { thinking: { type: "between_tools" } };
  return {};
}
async function askClaude(prompt, tier = "fast") {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, code: "server_not_configured" };
  const model = modelFor(tier);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    signal: AbortSignal.timeout(Number(process.env.DOCDALL_AI_TIMEOUT_MS || 45000)),
    body: JSON.stringify({ model, max_tokens: 700, ...thinkingFor(model), messages: [{ role: "user", content: prompt }] }),
  });
  if (r.status === 429) return { ok: false, code: "rate_limited" };
  if (!r.ok) return { ok: false, code: "upstream_error" };
  const data = await r.json().catch(() => ({}));
  const text = (data.content || []).filter(c => c.type === "text").map(c => c.text).join("").trim();
  return text ? { ok: true, text } : { ok: false, code: "bad_output" };
}
module.exports = { askClaude };
