// GET /api/telegram-schedule — Vercel cron(vercel.json)이 매일 호출한다.
// 연결된 책마다, 그 책의 상태만 읽어 그 책에 연결된 대화방으로만 보낸다.
// Vercel cron은 CRON_SECRET 환경변수를 "Authorization: Bearer ..."로 보낸다.
const { send } = require("../lib/guard");
const { sendTelegram } = require("../lib/telegram");
const store = require("../lib/telegram-connections");
const SCHEDULE = require("../public/schedule.js");

function allowed(req) {
  const secret = process.env.CRON_SECRET || process.env.DOCDALL_CRON_SECRET || "";
  if (!secret) return !process.env.VERCEL;
  return req.headers.authorization === `Bearer ${secret}`;
}
// 한국 날짜(알림은 한국 시간 아침에 나간다)
function today() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }

function latestReview(state) {
  const drafts = Array.isArray(state && state.drafts) ? state.drafts : [];
  for (const draft of drafts.slice().sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0))) {
    const result = draft.review && draft.review.result;
    if (!result) continue;
    const criteria = Array.isArray(result.criteria) ? result.criteria.find(x => x && x.comment) : null;
    const next = Array.isArray(result.next) ? result.next.find(x => x && x.question) : null;
    return { feedback: criteria && criteria.comment || "", question: next && next.question || "", reader: result.reader && result.reader.reaction || "" };
  }
  return null;
}
function editorMessage(state) {
  const units = SCHEDULE.units(state), d = today();
  if (!units.length) return null;
  const pending = units.filter(u => u.ref.status !== "done");
  if (!pending.length) return ["🎉 Docdall 집필 완료", `책: ${state.title || "내 책"}`, "모든 집필 단위를 완료했어요. 이제 표지와 출판 파일을 준비해 보세요."].join("\n");
  const due = pending.filter(u => u.ref.dueDate).sort((a, b) => String(a.ref.dueDate).localeCompare(String(b.ref.dueDate)));
  const cur = due.find(u => u.ref.dueDate <= d) || due[0] || pending[0];
  const lines = ["📚 Docdall 오늘의 집필 알림", `책: ${state.title || "내 책"}`, `오늘의 집필: ${cur.title}`];
  if (cur.ref.dueDate) lines.push(`마감: ${cur.ref.dueDate}${cur.ref.dueDate < d ? " · 지남" : cur.ref.dueDate === d ? " · 오늘" : ""}`);
  lines.push("오늘은 이 부분을 조금만 이어 써 보세요.");
  const review = latestReview(state);
  if (review && review.feedback) lines.push("", "📝 편집자 피드백", review.feedback.slice(0, 220));
  if (review && review.question) lines.push("다음 질문: " + review.question.slice(0, 180));
  return lines.join("\n");
}
function fanMessage(state) {
  const p = state.persona && state.persona.chosen, review = latestReview(state);
  if (!p) return null;
  return ["💬 Docdall 독자 응원", `책: ${state.title || "내 책"}`, `${p.name || "독자"}님이 기다리고 있어요.`, review && review.reader ? review.reader.slice(0, 260) : (p.wants || "다음 이야기가 궁금해요.")].join("\n");
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { code: "method_not_allowed" });
  if (!allowed(req)) return send(res, 401, { code: "cron_unauthorized" });
  if (!store.valid()) return send(res, 503, { code: "connection_store_not_configured" });
  try {
    // 책·대화방 단위로 묶는다: key = session|book|chat
    const groups = new Map();
    for (const row of await store.allConnected()) {
      const key = [row.session_id, row.book_id, row.chat_id].join("|");
      if (!groups.has(key)) groups.set(key, { session_id: row.session_id, book_id: row.book_id, chat_id: row.chat_id, roles: new Set() });
      groups.get(key).roles.add(row.role);
    }
    let sent = 0, skipped = 0; const errors = [];
    for (const g of groups.values()) {
      const state = await store.bookState(g.session_id, g.book_id);
      if (!state) { skipped++; continue; }
      (await store.shifts(g.session_id, g.book_id, "confirmed")).forEach(x => SCHEDULE.shift(state, x.days));
      const messages = [];
      if (g.roles.has("editor")) messages.push(editorMessage(state));
      if (g.roles.has("fan")) messages.push(fanMessage(state));
      const list = messages.filter(Boolean);
      if (!list.length) { skipped++; continue; }
      for (const m of list) {
        const r = await sendTelegram(g.chat_id, m);
        if (r.ok) sent++; else errors.push({ code: r.code });
      }
    }
    return send(res, 200, { ok: true, books: groups.size, sent, skipped, errors: errors.length });
  } catch (e) {
    console.error("telegram schedule error", e && e.message);
    return send(res, 502, { code: "telegram_schedule_failed" });
  }
};
