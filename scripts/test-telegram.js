// 텔레그램 연동 자동 시험: 가짜 Supabase·Telegram·Claude로 실제 핸들러를 그대로 돌린다(네트워크·비용 없음).
// 실행: node scripts/test-telegram.js
// 실제 텔레그램 계정으로 하는 시험을 대신하지는 않는다. 코드 흐름과 작가 간 격리를 확인하는 용도.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

Object.assign(process.env, {
  VERCEL: "1", DOCDALL_INVITE: "inv", SUPABASE_URL: "https://fake.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_fake",
  TELEGRAM_BOT_TOKEN: "TOKEN", TELEGRAM_BOT_USERNAME: "mekhander_tt_hermes_bot", TELEGRAM_WEBHOOK_SECRET: "hook-secret",
  CRON_SECRET: "cron-secret", ANTHROPIC_API_KEY: "sk-fake",
});
delete process.env.DOCDALL_MODEL;

// ---------- 가짜 Supabase(PostgREST 일부) ----------
const db = { sessions: [], snapshots: [], telegram_connections: [], telegram_events: [] };
let nextId = 1;
const CONFLICT = { telegram_connections: ["session_id", "book_id", "role"], snapshots: ["session_id", "book_id"] };
function parse(url) {
  const u = new URL(url), table = u.pathname.split("/").pop(), filters = [], opts = {};
  for (const [k, v] of u.searchParams) {
    if (["select", "on_conflict"].includes(k)) opts[k] = v;
    else if (k === "order") opts.order = v;
    else if (k === "limit") opts.limit = Number(v);
    else filters.push([k, v]);
  }
  return { table, filters, opts };
}
function match(row, filters) {
  return filters.every(([k, v]) => {
    const val = row[k] == null ? null : String(row[k]);
    if (v.startsWith("eq.")) return val === v.slice(3);
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(val);
    if (v.startsWith("lt.")) return Number(row[k] || 0) < Number(v.slice(3));
    if (v === "not.is.null") return val !== null;
    throw new Error("filter not supported: " + k + "=" + v);
  });
}
function supabase(url, init) {
  const { table, filters, opts } = parse(url), method = (init && init.method) || "GET", list = db[table];
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (!list) return json(404, { message: "no table" });
  if (method === "GET") {
    let out = list.filter(r => match(r, filters));
    if (opts.order) {
      const keys = opts.order.split(",").map(k => k.split("."));
      out = out.slice().sort((a, b) => { for (const [col, dir] of keys) { const x = a[col] == null ? 0 : a[col], y = b[col] == null ? 0 : b[col]; if (x === y) continue; const c = (typeof x === "number" ? x - y : String(x) < String(y) ? -1 : 1); return c * (dir === "desc" ? -1 : 1); } return 0; });
    }
    if (opts.limit) out = out.slice(0, opts.limit);
    return json(200, out.map(r => Object.assign({}, r)));
  }
  const body = JSON.parse(init.body);
  if (method === "POST") {
    if (body.session_id && table !== "sessions" && !db.sessions.some(s => s.session_id === body.session_id)) return json(409, { code: "23503", message: "foreign key violation" });
    const now = new Date().toISOString();
    if (opts.on_conflict) {
      const keys = CONFLICT[table], hit = list.find(r => keys.every(k => r[k] === body[k]));
      if (hit) { Object.assign(hit, body); return json(201, [hit]); }
    }
    const row = Object.assign({ created_at: now }, table === "telegram_events" ? { id: nextId++ } : {}, body);
    if (table === "telegram_connections" && list.some(r => r.connection_code === row.connection_code)) return json(409, { code: "23505" });
    list.push(row); return json(201, [row]);
  }
  if (method === "PATCH") {
    const hits = list.filter(r => match(r, filters)); hits.forEach(r => Object.assign(r, body)); return json(200, hits);
  }
  return json(405, {});
}

// ---------- 가짜 Telegram·Claude ----------
const sent = [], callbacks = [], prompts = [];
global.fetch = async (url, init) => {
  url = String(url);
  if (url.startsWith("https://fake.supabase.co/rest/v1/")) return supabase(url, init);
  if (url.startsWith("https://api.telegram.org/botTOKEN/")) {
    const method = url.split("/").pop(), body = JSON.parse(init.body);
    if (method === "sendMessage") sent.push(body); else callbacks.push(body);
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: sent.length } }) };
  }
  if (url === "https://api.anthropic.com/v1/messages") {
    const body = JSON.parse(init.body), prompt = body.messages[0].content;
    prompts.push({ model: body.model, prompt, key: init.headers["x-api-key"] });
    const who = prompt.startsWith("너는 이 책의 핵심 독자다") ? "FAN" : "EDITOR";
    const title = (prompt.match(/책 제목\(가제\): (.+)/) || [])[1] || "?";
    return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: `[${who}] ${title} 답변` }] }) };
  }
  throw new Error("unexpected fetch " + url);
};

// ---------- 핸들러 호출 도구 ----------
const H = {
  webhook: require("../api/telegram-webhook.js"), connect: require("../api/telegram-connect.js"),
  telegram: require("../api/telegram.js"), schedule: require("../api/telegram-schedule.js"), log: require("../api/log.js"),
};
async function call(handler, { method = "GET", url = "/", headers = {}, body } = {}) {
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(d) { this.body = d ? JSON.parse(d) : null; } };
  await handler({ method, url, headers, body }, res);
  return { status: res.statusCode, body: res.body };
}
const INV = { "x-invite-code": "inv" };
const CV = require("../public/telegram-consent.js").VERSION;
const hook = (update, secret = "hook-secret") => call(H.webhook, { method: "POST", url: "/api/telegram-webhook", headers: { "x-telegram-bot-api-secret-token": secret }, body: update });
let uid = 1;
const say = (chat, text) => hook({ update_id: uid++, message: { message_id: uid, chat: { id: chat }, text } });
const tap = (chat, data) => hook({ update_id: uid++, callback_query: { id: "cb" + uid, data, message: { chat: { id: chat } } } });
const lastTo = chat => sent.filter(m => String(m.chat_id) === String(chat)).pop();

// ---------- 시험 데이터: 작가 A(책A), 작가 B(책B), 동의 안 한 작가 C ----------
const A = "sessA_aaaaaaaaaaaaaaaa", B = "sessB_bbbbbbbbbbbbbbbb", C = "sessC_cccccccccccccccc";
const D = "sessD_dddddddddddddddd";
db.sessions.push({ session_id: A }, { session_id: B }, { session_id: D });
const book = (title, reader, due) => ({ title, persona: { chosen: { name: reader, wants: reader + "의 바람" } }, dims: { purpose: { summary: title + " 필요성" } },
  toc: { status: "chosen", scheduleStartDate: "2026-12-01", chapters: [{ title: "1장", sections: [{ title: "첫 절", status: "done", startDate: "2026-12-01", dueDate: "2026-12-02" }, { title: "둘째 절", status: "todo", startDate: "2026-12-03", dueDate: due }] }] } });
db.snapshots.push({ session_id: A, book_id: "bookA", state: book("책A", "민지", "2026-12-10") }, { session_id: B, book_id: "bookB", state: book("책B", "철수", "2026-12-20") });
db.snapshots.push({ session_id: D, book_id: "bookD", state: book("책D", "하늘", "2026-12-30") });

const results = [];
async function check(name, fn) {
  try { await fn(); results.push(["통과", name]); } catch (e) { results.push(["실패", name + " — " + e.message]); }
}

(async () => {
  await check("Webhook 비밀값 없거나 틀리면 거절(401)", async () => {
    assert.strictEqual((await hook({ message: { chat: { id: 1 }, text: "hi" } }, "")).status, 401);
    assert.strictEqual((await hook({ message: { chat: { id: 1 }, text: "hi" } }, "wrong")).status, 401);
  });
  await check("연구 동의 안 한 작가는 연결 코드 발급 거절(consent_required)", async () => {
    const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: C, bookId: "bookC", telegramConsent: CV } });
    assert.strictEqual(r.status, 409); assert.strictEqual(r.body.code, "consent_required");
  });
  let codeA;
  await check("연결 코드 생성 + 봇 링크(단일 봇)", async () => {
    const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: A, bookId: "bookA", telegramConsent: CV } });
    assert.strictEqual(r.status, 200); codeA = r.body.connectionCode;
    assert.match(codeA, /^[A-F0-9]{8}$/); assert.strictEqual(r.body.botUrl, "https://t.me/mekhander_tt_hermes_bot?start=" + codeA);
  });
  await check("/start 틀린 코드·코드 없음에 안내 응답", async () => {
    await say(111, "/start ZZZZ1234"); assert.match(lastTo(111).text, /찾지 못했어요/);
    await say(111, "/start"); assert.match(lastTo(111).text, /연결 코드/);
  });
  await check("/start 코드 → 연결 승인 버튼", async () => {
    await say(111, "/start " + codeA);
    const m = lastTo(111); assert.strictEqual(m.reply_markup.inline_keyboard[0][0].callback_data, "docdall:approve:" + codeA);
  });
  await check("승인 → 편집자·독자 두 연결에 chat_id 저장", async () => {
    await tap(111, "docdall:approve:" + codeA);
    const rows = db.telegram_connections.filter(r => r.session_id === A && r.book_id === "bookA");
    assert.deepStrictEqual(rows.map(r => [r.role, r.status, r.chat_id]).sort(), [["editor", "connected", "111"], ["fan", "connected", "111"]]);
    const st = await call(H.connect, { headers: INV, url: `/api/telegram-connect?sid=${A}&bookId=bookA` });
    assert.strictEqual(st.body.status, "connected"); assert.strictEqual(st.body.fan, true);
  });
  await check("같은 코드 두 번 승인 불가", async () => {
    await tap(999, "docdall:approve:" + codeA);
    assert.match(lastTo(999).text, /이미 처리됐거나/);
    assert.ok(!db.telegram_connections.some(r => r.chat_id === "999"));
  });
  await check("작가 B는 다른 대화방(222)에 연결", async () => {
    const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: B, bookId: "bookB", telegramConsent: CV } });
    await say(222, "/start " + r.body.connectionCode); await tap(222, "docdall:approve:" + r.body.connectionCode);
    assert.strictEqual(db.telegram_connections.filter(x => x.chat_id === "222").length, 2);
  });
  await check("새 역할별 연결은 편집자·팬을 서로 다른 대화방에 연결하고 역할 인사말을 보낸다", async () => {
    const ed = await call(H.connect, { method: "POST", headers: INV, body: { sid: D, bookId: "bookD", role: "editor", telegramConsent: CV } });
    const fa = await call(H.connect, { method: "POST", headers: INV, body: { sid: D, bookId: "bookD", role: "fan", telegramConsent: CV } });
    await say(444, "/start " + ed.body.connectionCode); await tap(444, "docdall:approve:" + ed.body.connectionCode);
    await say(445, "/start " + fa.body.connectionCode); await tap(445, "docdall:approve:" + fa.body.connectionCode);
    const pair = db.telegram_connections.filter(x => x.session_id === D && x.book_id === "bookD");
    assert.deepStrictEqual(pair.map(x => [x.role, x.chat_id]).sort(), [["editor", "444"], ["fan", "445"]]);
    assert.match(sent.filter(x => x.chat_id === "444").pop().text, /편집자 대화방/);
    assert.match(sent.filter(x => x.chat_id === "445").pop().text, /독자 대화방/);
  });
  await check("한 대화방에 여러 책 연결 + /books로 책별 편집자·독자 전환", async () => {
    db.snapshots.push({ session_id: A, book_id: "bookA2", state: book("책A-두번째", "지수", "2026-12-24") });
    const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: A, bookId: "bookA2", telegramConsent: CV } });
    await say(111, "/start " + r.body.connectionCode); await tap(111, "docdall:approve:" + r.body.connectionCode);
    const pair = db.telegram_connections.filter(x => x.session_id === A && x.book_id === "bookA2");
    assert.strictEqual(pair.length, 2); assert.ok(pair.every(x => x.chat_id === "111"));
    await say(111, "/books"); const menu = lastTo(111); assert.ok(menu.reply_markup.inline_keyboard.flat().some(x => x.callback_data === "docdall:book:bookA"));
    await tap(111, "docdall:book:bookA"); await say(111, "이 책은 어느 책인가요?"); assert.strictEqual(lastTo(111).text, "[EDITOR] 책A 답변");
  });
  await check("연결 안 된 대화방은 AI를 부르지 않고 안내만", async () => {
    const before = prompts.length; await say(333, "안녕하세요");
    assert.strictEqual(prompts.length, before); assert.match(lastTo(333).text, /연결되지 않았어요/);
  });
  await check("편집자 대화: 책A 정보만 사용, 기존 Claude(haiku 기본값) 호출", async () => {
    await say(111, "1장 흐름이 괜찮을까요?");
    const p = prompts[prompts.length - 1];
    assert.strictEqual(p.model, "claude-haiku-5-5"); assert.strictEqual(p.key, "sk-fake");
    assert.ok(p.prompt.includes("책A") && !p.prompt.includes("책B") && !p.prompt.includes("철수"));
    assert.strictEqual(lastTo(111).text, "[EDITOR] 책A 답변");
  });
  await check("/fan 전환 후 독자 페르소나(민지)로 대화", async () => {
    await say(111, "/fan"); assert.match(lastTo(111).text, /독자와 대화로 전환/);
    await say(111, "어떤 점이 좋았어요?");
    const p = prompts[prompts.length - 1].prompt;
    assert.ok(p.startsWith("너는 이 책의 핵심 독자다") && p.includes("민지") && !p.includes("책B"));
    assert.strictEqual(lastTo(111).text, "[FAN] 책A 답변");
  });
  await check("/editor 전환 후 다시 편집자", async () => {
    await say(111, "/editor"); await say(111, "다음 장은요?");
    assert.strictEqual(lastTo(111).text, "[EDITOR] 책A 답변");
  });
  await check("대화 기록은 책A에만 저장, 역할별 맥락 유지", async () => {
    const evA = db.telegram_events.filter(e => e.session_id === A);
    assert.ok(evA.some(e => e.kind === "fan") && evA.some(e => e.kind === "editor"));
    assert.ok(!db.telegram_events.some(e => e.session_id === B));
    assert.ok(prompts[prompts.length - 1].prompt.includes("편집자: [EDITOR] 책A 답변"));
  });
  await check("일정 변경은 작가 확인 후에만 적용(확인 전엔 그대로)", async () => {
    await say(111, "3일 미뤄 줘"); assert.match(lastTo(111).text, /3일 미룰까요/);
    await say(111, "일정 보여줘"); assert.match(lastTo(111).text, /둘째 절 · 2026-12-10/);
    await say(111, "확인"); assert.match(lastTo(111).text, /3일 미뤘어요/);
    await say(111, "일정 보여줘"); assert.match(lastTo(111).text, /둘째 절 · 2026-12-13/);
  });
  await check("웹이 확인된 일정 변경을 받아 반영(ack), B 일정은 그대로", async () => {
    const st = await call(H.connect, { headers: INV, url: `/api/telegram-connect?sid=${A}&bookId=bookA` });
    assert.strictEqual(st.body.shifts.length, 1); assert.strictEqual(st.body.shifts[0].days, 3);
    assert.ok(st.body.messages.length >= 4);
    const ack = await call(H.connect, { method: "POST", headers: INV, body: { sid: A, bookId: "bookA", action: "ack", ids: [st.body.shifts[0].id] } });
    assert.strictEqual(ack.body.applied, 1);
    const stB = await call(H.connect, { headers: INV, url: `/api/telegram-connect?sid=${B}&bookId=bookB` });
    assert.strictEqual(stB.body.shifts.length, 0);
    // B가 A의 변경을 ack 하려 해도 바뀌지 않는다
    const evil = await call(H.connect, { method: "POST", headers: INV, body: { sid: B, bookId: "bookB", action: "ack", ids: [st.body.shifts[0].id] } });
    assert.strictEqual(evil.body.applied, 0);
  });
  await check("독자 역할에선 일정 변경 요청을 실행하지 않음", async () => {
    await say(111, "/fan"); const before = db.telegram_events.filter(e => e.kind === "schedule_shift").length;
    await say(111, "2일 미뤄 줘");
    assert.strictEqual(db.telegram_events.filter(e => e.kind === "schedule_shift").length, before);
    await say(111, "/editor");
  });
  await check("예약 알림: 인증 필요, 각 작가에게 자기 책만", async () => {
    assert.strictEqual((await call(H.schedule, { headers: {} })).status, 401);
    const mark = sent.length;
    const r = await call(H.schedule, { headers: { authorization: "Bearer cron-secret" } });
    assert.strictEqual(r.status, 200);
    const out = sent.slice(mark);
    const to111 = out.filter(m => m.chat_id === "111"), to222 = out.filter(m => m.chat_id === "222");
    assert.strictEqual(to111.length, 4);
    assert.strictEqual(to111.filter(m => m.text.includes("책: 책A\n")).length, 2);
    assert.strictEqual(to111.filter(m => m.text.includes("책: 책A-두번째\n")).length, 2);
    assert.ok(to222.length === 2 && to222.every(m => m.text.includes("책B") && !m.text.includes("책A")));
    const to444 = out.filter(m => m.chat_id === "444"), to445 = out.filter(m => m.chat_id === "445");
    assert.ok(to444.length === 1 && to444[0].text.includes("책D"));
    assert.ok(to445.length === 1 && to445[0].text.includes("책D"));
    assert.ok(!out.some(m => !["111", "222", "444", "445"].includes(m.chat_id)));
  });
  await check("만료 코드(15분 지남)는 승인 안 됨", async () => {
    db.sessions.push({ session_id: "sessA2_aaaaaaaaaaaaaaa" });
    const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: "sessA2_aaaaaaaaaaaaaaa", bookId: "bookX", telegramConsent: CV } });
    const row = db.telegram_connections.find(x => x.connection_code === r.body.connectionCode);
    row.created_at = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    await say(444, "/start " + r.body.connectionCode); assert.match(lastTo(444).text, /만료/);
    await tap(444, "docdall:approve:" + r.body.connectionCode); assert.match(lastTo(444).text, /만료/);
    assert.strictEqual(row.status, "pending");
    // 재발급하면 새 코드는 바로 쓸 수 있다(예전 버그: 재발급 코드도 만료 처리)
    const again = await call(H.connect, { method: "POST", headers: INV, body: { sid: "sessA2_aaaaaaaaaaaaaaa", bookId: "bookX", telegramConsent: CV } });
    await say(444, "/start " + again.body.connectionCode);
    assert.ok(lastTo(444).reply_markup, "재발급 코드에 승인 버튼이 와야 함");
  });
  await check("테스트 알림 API: 연결된 대화방으로만, sid 없으면 거절", async () => {
    assert.strictEqual((await call(H.telegram, { method: "POST", headers: INV, body: { message: "hi" } })).status, 400);
    const r = await call(H.telegram, { method: "POST", headers: INV, body: { sid: B, bookId: "bookB", role: "fan", message: "B 테스트" } });
    assert.strictEqual(r.status, 200); assert.strictEqual(lastTo(222).text, "B 테스트");
    const none = await call(H.telegram, { method: "POST", headers: INV, body: { sid: C, bookId: "bookC", message: "x" } });
    assert.strictEqual(none.status, 409);
  });
  await check("텔레그램 별도 동의 없이는 연결 코드 발급 안 됨(없음·옛 버전)", async () => {
    for (const bad of [undefined, "2020-01-01", true]) {
      const r = await call(H.connect, { method: "POST", headers: INV, body: { sid: A, bookId: "bookA", telegramConsent: bad } });
      assert.strictEqual(r.status, 400); assert.strictEqual(r.body.code, "telegram_consent_required");
    }
  });
  await check("동의한 버전·시각이 연결 기록에 남음", async () => {
    const row = db.telegram_connections.find(r => r.session_id === A && r.book_id === "bookA" && r.role === "editor");
    assert.strictEqual(row.consent_version, CV); assert.ok(row.consent_at);
  });
  await check("연구 동의 없이도(=텔레그램 안 써도) 기존 기능은 영향 없음: 상태 조회는 그대로", async () => {
    const r = await call(H.connect, { headers: INV, url: `/api/telegram-connect?sid=${C}&bookId=bookC` });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.body.status, "not_connected");
  });
  await check("/fan → /editor를 빠르게 보내 서버가 순서를 바꿔 처리해도 마지막 명령(편집자)이 이긴다", async () => {
    await hook({ update_id: 5001, message: { message_id: 1, chat: { id: 111 }, text: "/editor" } });   // 나중에 보낸 명령이 먼저 처리됨
    await hook({ update_id: 5000, message: { message_id: 2, chat: { id: 111 }, text: "/fan" } });      // 먼저 보낸 옛 명령이 늦게 도착
    const rows = db.telegram_connections.filter(r => r.chat_id === "111" && r.book_id === "bookA").sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    assert.strictEqual(rows[0].role, "editor");
    await say(111, "지금 누구예요?"); assert.strictEqual(lastTo(111).text, "[EDITOR] 책A 답변");
    // 순서대로 오면 정상 전환
    await hook({ update_id: 5002, message: { message_id: 3, chat: { id: 111 }, text: "/fan" } });
    await say(111, "그럼 지금은?"); assert.strictEqual(lastTo(111).text, "[FAN] 책A 답변");
    await hook({ update_id: 5003, message: { message_id: 4, chat: { id: 111 }, text: "/editor" } });
    await say(111, "다시 편집자죠?"); assert.strictEqual(lastTo(111).text, "[EDITOR] 책A 답변");
  });
  await check("이어쓰기: 작가 코드가 맞는 책만 돌려주고, 초대 코드·형식을 확인", async () => {
    db.snapshots.push({ session_id: A, book_id: "resumeA", state: { id: "resumeA", title: "이어쓰기A", updatedAt: 100 }, updated_at: "2026-12-09T00:00:00Z" },
                      { session_id: B, book_id: "resumeB", state: { id: "resumeB", title: "이어쓰기B", updatedAt: 200 }, updated_at: "2026-12-09T00:00:00Z" });
    const restore = (sid, headers = INV) => call(H.log, { method: "POST", url: "/api/log", headers, body: { sid, kind: "restore" } });
    let r = await restore(A); assert.strictEqual(r.status, 200);
    const ids = x => x.body.books.map(b => b.bookId);
    assert.ok(ids(r).includes("resumeA") && !ids(r).includes("resumeB")); assert.ok(r.body.books.every(b => b.state.title !== "이어쓰기B"));
    r = await restore(B); assert.ok(ids(r).includes("resumeB") && !ids(r).includes("resumeA"));
    assert.strictEqual((await restore(A, {})).status, 401);
    assert.strictEqual((await restore("short")).status, 400);
    r = await restore("sessZ_zzzzzzzzzzzzzzzz"); assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.body.books, []);
  });
  await check("이어쓰기: 작가 코드 추측 시도는 시간당 횟수 제한", async () => {
    const restore = sid => call(H.log, { method: "POST", url: "/api/log", headers: { "x-invite-code": "inv", "x-forwarded-for": "9.9.9.9" }, body: { sid, kind: "restore" } });
    let last; for (let i = 0; i < 45; i++) last = await restore("sessG_" + String(i).padStart(10, "0") + "gggg");
    assert.strictEqual(last.status, 429);
  });
  await check("화면: 작가 코드 복사·다른 기기 이어쓰기·시작 시 서버 저장본 확인이 들어 있음", async () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    for (const k of ["resumeWithCode", "mergeServerBooks", "pullServer", "fetchRestore", "작가 코드 복사", "다른 기기 코드로 이어쓰기", "const pulled = await pullServer(); if(!pulled.failed) syncSnapshot();"]) assert.ok(html.includes(k), k);
  });
  await check("웹 피드백과 텔레그램이 같은 인격 정의 사용", async () => {
    const P = require("../public/personas.js");
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    assert.ok(html.includes('<script src="/personas.js"></script>'));
    assert.ok(html.includes("${P.rulesText(P.EDITOR_RULES)}") && html.includes("${P.READER_RULE}"));
    assert.ok(html.includes("DOCDALL_PERSONAS.planLines(S, L)"));
    assert.ok(html.includes('<script src="/telegram-consent.js"></script>') && html.includes("askTelegramConsent()") && html.includes("telegramConsent:DOCDALL_TELEGRAM_CONSENT.VERSION"));
    const C = require("../public/telegram-consent.js");
    assert.ok(C.POINTS.some(t => /텔레그램/.test(t) && /AI/.test(t)) && C.POINTS.some(t => /일정/.test(t) && /대화방/.test(t)) && C.POINTS.some(t => /연결하지 않아도/.test(t)));
    const ed = P.chatPrompt("editor", "- x", "", "", "q"), fan = P.chatPrompt("fan", "- x", "", "", "q");
    P.EDITOR_RULES.forEach(r => assert.ok(ed.includes(r)));
    assert.ok(fan.includes(P.READER_RULE));
  });
  await check("처리 중 오류가 나도 텔레그램에는 200(재전송 방지)", async () => {
    const real = global.fetch; global.fetch = async (u, i) => { if (String(u).includes("supabase")) throw new Error("down"); return real(u, i); };
    const r = await say(111, "안녕"); global.fetch = real;
    assert.strictEqual(r.status, 200);
  });

  const failed = results.filter(r => r[0] === "실패");
  results.forEach(r => console.log(r[0] + " · " + r[1]));
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  process.exit(failed.length ? 1 : 0);
})();
