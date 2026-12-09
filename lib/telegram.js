function telegramConfig(role = "editor") {
  const prefix = role === "fan" ? "FAN" : "EDITOR";
  return {
    token: process.env["TELEGRAM_" + prefix + "_BOT_TOKEN"] || process.env.TELEGRAM_BOT_TOKEN || "",
    chatId: process.env["TELEGRAM_" + prefix + "_CHAT_ID"] || process.env.TELEGRAM_CHAT_ID || "",
  };
}

async function sendTelegram(message, role = "editor", chatIdOverride = "", extra = {}) {
  const { token, chatId } = telegramConfig(role);
  const target = String(chatIdOverride || chatId || "").trim();
  if (!token || !target) return { ok: false, code: "telegram_not_configured" };
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS || 30000)),
    body: JSON.stringify(Object.assign({ chat_id: target, text: message, disable_web_page_preview: true }, extra)),
  });
  const data = await r.json().catch(() => ({}));
  return r.ok && data.ok ? { ok: true, messageId: data.result && data.result.message_id } : { ok: false, code: "telegram_send_failed", detail: data.description };
}

module.exports = { telegramConfig, sendTelegram };
