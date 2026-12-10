// POST /api/telegram-webhook — 봇 하나, Webhook 하나.
// 받은 대화방(chat_id)의 연결 행으로 작가·책·역할을 정하고, 그 책의 정보만으로 답한다.
// 인증을 통과한 요청에는 항상 200을 돌려준다(오류 응답을 주면 텔레그램이 같은 메시지를 다시 보내 중복 답변·비용이 생긴다).
const { send, readBody, makeLimiter } = require("../lib/guard");
const { sendTelegram, answerCallback } = require("../lib/telegram");
const { askClaude } = require("../lib/claude");
const store = require("../lib/telegram-connections");
const P = require("../public/personas.js");
const SCHEDULE = require("../public/schedule.js");

const overLimit = makeLimiter(Number(process.env.DOCDALL_TELEGRAM_CHAT_RATE_PER_HOUR || 60));
const PENDING_TTL_MS = 60 * 60 * 1000;
const ROLE_NAME = { editor: "편집자", fan: "독자" };
const HELP = "Docdall에서 책을 열고 ‘텔레그램 연결하기’를 누르면 연결 코드가 나와요. 그 화면의 ‘텔레그램 봇 열기’를 누르거나 /start 연결코드 를 보내 주세요. 여러 책을 연결했다면 /books 로 책을 바꿀 수 있어요.";

function secretOk(req) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (!expected) return !process.env.VERCEL; // 배포본은 비밀값 없이는 받지 않는다
  return req.headers["x-telegram-bot-api-secret-token"] === expected;
}
function requestedDelay(text) {
  const m = String(text).match(/(\d+)\s*일\s*(?:정도\s*)?(?:만\s*)?(?:미뤄|늦춰|연기|밀어)/);
  return m ? Math.max(1, Math.min(30, Number(m[1]))) : 0;
}
// 작가가 확인했지만 웹에 아직 반영되지 않은 일정 변경을 더해서 본다
async function viewState(conn) {
  const state = await store.bookState(conn.session_id, conn.book_id);
  if (!state) return null;
  const confirmed = await store.shifts(conn.session_id, conn.book_id, "confirmed");
  confirmed.forEach(x => SCHEDULE.shift(state, x.days));
  return state;
}
async function latestPending(conn) {
  const list = await store.shifts(conn.session_id, conn.book_id, "pending");
  const last = list[list.length - 1];
  return last && Date.now() - Date.parse(last.created_at) <= PENDING_TTL_MS ? last : null;
}

async function onStart(chatId, code) {
  if (!code) return sendTelegram(chatId, "안녕하세요, Docdall 봇이에요. " + HELP);
  const found = await store.findPendingByCode(code);
  if (!found.row) return sendTelegram(chatId, found.reason === "expired" ? "연결 코드가 만료됐어요(15분). Docdall에서 ‘텔레그램 연결하기’를 다시 눌러 새 코드를 받아 주세요." : "연결 코드를 찾지 못했어요. Docdall 화면에 나온 코드를 다시 확인해 주세요.");
  const role = found.row.role === "fan" ? "독자" : "편집자";
  return sendTelegram(chatId, `Docdall ${role} 연결 요청을 확인했어요. 이 대화방을 이 책의 ${role} 대화방으로 연결할까요?`, {
    reply_markup: { inline_keyboard: [[{ text: "연결 승인", callback_data: "docdall:approve:" + found.row.connection_code }]] },
  });
}

async function onApprove(chatId, callbackId, code, updateId) {
  const result = await store.approve(code, chatId, updateId);
  await answerCallback(callbackId, result.ok ? "연결됐어요" : result.code === "connection_code_expired" ? "연결 코드가 만료됐어요" : "이미 처리됐거나 잘못된 코드예요");
  if (!result.ok) return sendTelegram(chatId, result.code === "connection_code_expired" ? "연결 코드가 만료됐어요. Docdall에서 새 코드를 받아 주세요." : "이 연결 요청은 이미 처리됐거나 잘못된 코드예요.");
  const role = result.connection.role === "fan" ? "fan" : "editor";
  const state = await store.bookState(result.connection.session_id, result.connection.book_id);
  const title = state && state.title ? `「${state.title}」` : "이 책";
  const reader = state && state.persona && state.persona.chosen;
  const greeting = role === "fan"
    ? `안녕하세요, 저는 ${reader && reader.name ? reader.name : "이 책의 독자"}이에요. ${title}을 읽는 사람의 마음으로 함께 이야기할게요. 쓰고 싶은 장면이나 고민을 편하게 들려주세요.`
    : `안녕하세요. ${title}의 편집자예요. 원고의 흐름과 독자에게 전해지는 지점을 함께 살펴볼게요. 쓰고 있는 부분이나 막힌 곳을 편하게 말씀해 주세요.`;
  return sendTelegram(chatId, `연결이 완료됐어요. 이 대화방은 ${role === "fan" ? "독자" : "편집자"} 대화방이에요.\n\n${greeting}${role === "editor" ? "\n\n집필 일정도 이 대화방에서 확인하고, 미루기가 필요하면 제가 먼저 확인을 요청할게요." : "\n\n편집자와는 별도의 대화방에서 이야기하고, 저는 독자로서 느낀 점을 말할게요."}`);
}

async function onBooks(chatId) {
  const books = await store.booksForChat(chatId);
  if (!books.length) return sendTelegram(chatId, "아직 연결된 책이 없어요. " + HELP);
  const buttons = [];
  for (const item of books) {
    const state = await store.bookState(item.active.session_id, item.active.book_id);
    const title = state && (state.title || state.authorName) || `책 ${item.active.book_id.slice(0, 8)}`;
    buttons.push([{ text: (item.active.role === "fan" ? "독자 · " : "편집자 · ") + title, callback_data: "docdall:book:" + item.active.book_id }]);
  }
  return sendTelegram(chatId, "연결된 책을 골라 주세요. 선택한 책의 편집자·독자 대화가 이어집니다.", { reply_markup: { inline_keyboard: buttons } });
}

async function onBookSelect(chatId, callbackId, bookId, updateId) {
  const ctx = await store.bookForChat(chatId, bookId);
  if (!ctx) { await answerCallback(callbackId, "연결된 책을 찾지 못했어요"); return sendTelegram(chatId, "이 대화방에 연결된 책이 아니에요. /books 로 다시 선택해 주세요."); }
  const editor = ctx.byRole.editor || ctx.active;
  const moved = await store.touch(editor, updateId);
  if (moved.stale) return;
  const state = await store.bookState(editor.session_id, editor.book_id);
  const title = state && (state.title || state.authorName) || `책 ${editor.book_id.slice(0, 8)}`;
  await answerCallback(callbackId, "책을 바꿨어요");
  return sendTelegram(chatId, `「${title}」로 전환했어요. 지금은 편집자와 대화 중이에요.\n· /fan 을 보내면 이 책의 독자와 대화해요.\n· /editor 로 다시 편집자에게 돌아와요.`);
}

async function onSwitch(chatId, ctx, role, updateId) {
  const target = ctx.byRole[role];
  if (!target) return sendTelegram(chatId, `이 대화방은 ${ROLE_NAME[ctx.active.role] || "현재 역할"} 대화방이에요. ${ROLE_NAME[role]}와 이야기하려면 Docdall에서 ${ROLE_NAME[role]} Telegram 연결을 별도로 완료해 주세요.`);
  const moved = await store.touch(target, updateId);
  if (moved.stale) return; // 더 나중에 보낸 전환 명령이 이미 처리됨 — 옛 명령은 조용히 무시
  return sendTelegram(chatId, role === "fan" ? "이 책의 핵심 독자와 대화로 전환했어요." : "편집자와 대화로 전환했어요.");
}

async function onMessage(chatId, text, ctx) {
  const conn = ctx.active, role = conn.role === "fan" ? "fan" : "editor";
  if (overLimit("chat:" + chatId)) return sendTelegram(chatId, "메시지가 너무 많아요. 잠시 뒤 다시 보내 주세요.");
  const state = await viewState(conn);

  if (role === "editor") {
    const delay = requestedDelay(text), pending = await latestPending(conn);
    if (delay) {
      if (pending) await store.setShiftStatus(conn.session_id, conn.book_id, [pending.id], "pending", "cancelled");
      const saved = await store.addEvent(conn, { kind: "schedule_shift", text, days: delay, status: "pending" });
      if (!saved) return sendTelegram(chatId, "일정 변경 요청을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      return sendTelegram(chatId, `끝나지 않은 집필 일정 전체를 ${delay}일 미룰까요?\n맞으면 “확인”, 아니면 “취소”라고 답해 주세요.`);
    }
    if (pending && /^(확인|응|네|그래|진행)[.!]?$/.test(text)) {
      const n = await store.setShiftStatus(conn.session_id, conn.book_id, [pending.id], "pending", "confirmed");
      return sendTelegram(chatId, n ? `확인했어요. 끝나지 않은 일정을 ${pending.days}일 미뤘어요. 다음에 Docdall을 열면 일정 화면에도 반영돼요.` : "이미 처리된 요청이에요.");
    }
    if (pending && /^(취소|아니|아니요|그만)[.!]?$/.test(text)) {
      await store.setShiftStatus(conn.session_id, conn.book_id, [pending.id], "pending", "cancelled");
      return sendTelegram(chatId, "알겠어요. 기존 일정을 유지할게요.");
    }
    if (/(일정|스케줄|마감)/.test(text) && /(보여|알려|확인|어때|뭐)/.test(text)) return sendTelegram(chatId, SCHEDULE.text(state));
  }

  const plan = state ? P.planLines(state).join("\n") : "";
  const schedule = state && role === "editor" ? SCHEDULE.text(state, 12) : "";
  const past = await store.history(conn, 8);
  const historyText = past.map(x => (x.kind === "author" ? "작가" : ROLE_NAME[x.kind] || x.kind) + ": " + x.text).join("\n");
  const result = await askClaude(P.chatPrompt(role, plan, schedule, historyText, text.slice(0, 2000)), "fast");
  if (!result.ok) return sendTelegram(chatId, "지금은 답을 만들지 못했어요. 잠시 뒤 다시 보내 주세요.");
  const sent = await sendTelegram(chatId, result.text);
  await store.addEvent(conn, { kind: "author", text: text.slice(0, 2000) });
  await store.addEvent(conn, { kind: role, text: result.text.slice(0, 2000) });
  return sent;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { code: "method_not_allowed" });
  if (!secretOk(req)) return send(res, 401, { code: "webhook_unauthorized" });
  let update;
  try { update = await readBody(req, 20000); } catch (e) { return send(res, 200, { ok: true, ignored: "bad_body" }); }
  try {
    const msg = update.message, callback = update.callback_query;
    const chatId = String((msg && msg.chat && msg.chat.id) || (callback && callback.message && callback.message.chat && callback.message.chat.id) || "");
    if (!chatId) return send(res, 200, { ok: true, ignored: "no_chat" });
    if (!store.valid()) { await sendTelegram(chatId, "Docdall 서버 설정이 아직 끝나지 않았어요."); return send(res, 200, { ok: true, ignored: "store_not_configured" }); }

    const approve = callback && typeof callback.data === "string" && callback.data.match(/^docdall:approve:([A-Fa-f0-9]{8})$/);
    if (approve) { await onApprove(chatId, callback.id, approve[1], update.update_id); return send(res, 200, { ok: true, handled: "approve" }); }
    const bookPick = callback && typeof callback.data === "string" && callback.data.match(/^docdall:book:([A-Za-z0-9_-]{1,40})$/);
    if (bookPick) { await onBookSelect(chatId, callback.id, bookPick[1], update.update_id); return send(res, 200, { ok: true, handled: "book_select" }); }
    if (callback) { await answerCallback(callback.id, ""); return send(res, 200, { ok: true, ignored: "callback" }); }

    const text = msg && typeof msg.text === "string" ? msg.text.trim() : "";
    if (!text) return send(res, 200, { ok: true, ignored: "no_text" });
    const start = text.match(/^\/start(?:@\w+)?(?:\s+(\S+))?$/i);
    if (start) { await onStart(chatId, start[1] || ""); return send(res, 200, { ok: true, handled: "start" }); }
    if (/^\/(?:books|book)(?:@\w+)?$/i.test(text)) { await onBooks(chatId); return send(res, 200, { ok: true, handled: "books" }); }

    const ctx = await store.activeForChat(chatId);
    if (!ctx) { await sendTelegram(chatId, "아직 이 대화방은 Docdall 책과 연결되지 않았어요. " + HELP); return send(res, 200, { ok: true, handled: "not_connected" }); }
    const sw = text.match(/^\/(editor|fan)(?:@\w+)?$/i);
    if (sw) { await onSwitch(chatId, ctx, sw[1].toLowerCase(), update.update_id); return send(res, 200, { ok: true, handled: "switch" }); }
    await onMessage(chatId, text, ctx);
    return send(res, 200, { ok: true, handled: "message" });
  } catch (e) {
    console.error("telegram webhook error", e && e.message);
    return send(res, 200, { ok: true, error: "handled" });
  }
};
