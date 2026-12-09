// 텔레그램 봇은 하나(TELEGRAM_BOT_TOKEN)만 쓴다. 받는 사람은 항상 연결 행의 chat_id로 정한다.
// (예전의 고정 대화방 TELEGRAM_CHAT_ID 폴백은 다른 작가의 책이 섞일 수 있어 없앴다)
function botToken() { return process.env.TELEGRAM_BOT_TOKEN || ""; }

async function telegramApi(method, payload) {
  const token = botToken();
  if (!token) return { ok: false, code: "telegram_not_configured" };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS || 30000)),
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    return r.ok && data.ok ? { ok: true, result: data.result } : { ok: false, code: "telegram_send_failed", detail: data.description };
  } catch (e) {
    return { ok: false, code: "telegram_network_error" };
  }
}

async function sendTelegram(chatId, message, extra) {
  const target = String(chatId || "").trim();
  if (!target) return { ok: false, code: "telegram_no_chat" };
  const r = await telegramApi("sendMessage", Object.assign({ chat_id: target, text: String(message).slice(0, 4000), disable_web_page_preview: true }, extra || {}));
  return r.ok ? { ok: true, messageId: r.result && r.result.message_id } : r;
}

async function answerCallback(id, text) {
  if (!id) return;
  await telegramApi("answerCallbackQuery", { callback_query_id: id, text });
}

module.exports = { botToken, telegramApi, sendTelegram, answerCallback };
