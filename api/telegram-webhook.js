// POST /api/telegram-webhook
// 하나의 봇 Webhook에서 연결된 역할을 찾아 기존 Claude 설정으로 답한다.
const { send } = require("../lib/guard");
const { telegramConfig, sendTelegram } = require("../lib/telegram");
const { askClaude } = require("../lib/claude");
const { findByCode, connectCode, findByChatAny } = require("../lib/telegram-connections");

function roleOf(req) { return new URL(req.url, "http://localhost").searchParams.get("role") === "fan" ? "fan" : "editor"; }
function secretFor(role) { return process.env.TELEGRAM_WEBHOOK_SECRET || process.env["TELEGRAM_" + role.toUpperCase() + "_WEBHOOK_SECRET"] || ""; }
async function body(req) {
  let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 20000) throw new Error("too_large"); }
  return JSON.parse(raw || "{}");
}
function supabaseConfig(connection) {
  return { base:(process.env.SUPABASE_URL||"").replace(/\/+$/,""), key:process.env.SUPABASE_SERVICE_KEY||"", book:String((connection&&connection.book_id)||process.env.DOCDALL_SCHEDULE_BOOK_ID||"").trim(), session:String((connection&&connection.session_id)||process.env.DOCDALL_SCHEDULE_SESSION_ID||"").trim() };
}
async function latestState(connection) {
  const {base,key,book,session}=supabaseConfig(connection);
  if(!base||!key) return null;
  const filters=[]; if(book)filters.push("book_id=eq."+encodeURIComponent(book)); if(session)filters.push("session_id=eq."+encodeURIComponent(session));
  const headers={apikey:key,accept:"application/json"}; if(key.startsWith("eyJ"))headers.authorization="Bearer "+key;
  const r=await fetch(base+"/rest/v1/snapshots?select=state&order=updated_at.desc&limit=1"+(filters.length?"&"+filters.join("&"):""),{headers,signal:AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS||30000))});
  if(!r.ok)return null; const rows=await r.json().catch(()=>[]); return rows[0]&&rows[0].state||null;
}
async function saveState(state, connection) {
  const {base,key,book,session}=supabaseConfig(connection);
  if(!base||!key||!book||!session)return false;
  const headers={apikey:key,"content-type":"application/json",prefer:"resolution=merge-duplicates,return=minimal"}; if(key.startsWith("eyJ"))headers.authorization="Bearer "+key;
  const r=await fetch(base+"/rest/v1/snapshots?on_conflict=session_id,book_id",{method:"POST",headers,signal:AbortSignal.timeout(Number(process.env.DOCDALL_EXTERNAL_TIMEOUT_MS||30000)),body:JSON.stringify({session_id:session,book_id:book,state,updated_at:new Date().toISOString()})});
  return r.ok;
}
function addDays(value, days) {
  const d=new Date(String(value)+"T00:00:00Z"); if(Number.isNaN(d.getTime()))return value;
  d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10);
}
function shiftSchedule(state, days) {
  const chapters=state.toc&&Array.isArray(state.toc.chapters)?state.toc.chapters:[];
  chapters.forEach(ch=>{
    const units=Array.isArray(ch.sections)&&ch.sections.some(s=>s&&typeof s==="object")?ch.sections:[ch];
    units.forEach(unit=>{if(unit&&unit.status!=="done"){if(unit.startDate)unit.startDate=addDays(unit.startDate,days);if(unit.dueDate)unit.dueDate=addDays(unit.dueDate,days);unit.late=false;unit.delayDays=0;}});
  });
  if(state.toc&&state.toc.scheduleStartDate)state.toc.scheduleStartDate=addDays(state.toc.scheduleStartDate,days);
  return state;
}
function requestedDelay(text) { const m=String(text).match(/(\d+)\s*일\s*(?:정도\s*)?(?:미뤄|늦춰|연기|밀어)/); return m?Math.max(1,Math.min(30,Number(m[1]))):0; }
function scheduleText(state) {
  const chapters=state&&state.toc&&Array.isArray(state.toc.chapters)?state.toc.chapters:[];
  const lines=["📅 현재 집필 일정", "책: "+(state&&state.title||"내 책")];
  chapters.forEach((chapter,index)=>{
    const sections=Array.isArray(chapter.sections)&&chapter.sections.some(s=>s&&typeof s==="object")?chapter.sections:[chapter];
    sections.forEach((unit,unitIndex)=>{
      const title=sections.length>1?chapter.title+" > "+(unit.title||"소제목"):unit.title||chapter.title;
      lines.push((index+1)+"."+unitIndex+" "+title+" · "+(unit.status==="done"?"완료":unit.dueDate||"날짜 미정"));
    });
  });
  return lines.slice(0,16).join("\n");
}
function context(state) {
  if(!state)return "현재 저장된 책 정보가 없습니다.";
  const chapters=state.toc&&Array.isArray(state.toc.chapters)?state.toc.chapters.map(c=>({title:c.title,sections:(c.sections||[]).map(s=>({title:typeof s==="string"?s:s.title,status:s.status,dueDate:s.dueDate}))})): [];
  return JSON.stringify({title:state.title||"내 책",persona:state.persona&&state.persona.chosen||null,chapters}).slice(0,9000);
}
function threadText(state, role, chatId) {
  const key = role + ":" + chatId, rows = state && state.telegramThreads && Array.isArray(state.telegramThreads[key]) ? state.telegramThreads[key] : [];
  return rows.slice(-8).map(x => (x.from === "author" ? "작가" : role === "fan" ? "독자 페르소나" : "편집자") + ": " + x.text).join("\n");
}
function rememberThread(state, role, chatId, authorText, replyText) {
  if(!state) return;
  if(!state.telegramThreads || typeof state.telegramThreads !== "object") state.telegramThreads = {};
  const key=role+":"+chatId, rows=Array.isArray(state.telegramThreads[key])?state.telegramThreads[key]:[];
  rows.push({from:"author",text:String(authorText).slice(0,1000),at:new Date().toISOString()},{from:role,text:String(replyText).slice(0,1400),at:new Date().toISOString()});
  state.telegramThreads[key]=rows.slice(-12);
}
async function answerCallback(token, id, text) {
  if (!token || !id) return;
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ callback_query_id:id, text }) }).catch(() => {});
}
module.exports = async function handler(req,res) {
  if(req.method!=="POST")return send(res,405,{code:"method_not_allowed"});
  let role=roleOf(req), expected=secretFor(role), given=req.headers["x-telegram-bot-api-secret-token"]||"";
  if((process.env.VERCEL&&!expected)|| (expected&&given!==expected))return send(res,401,{code:"webhook_unauthorized"});
  try {
    const update=await body(req), msg=update.message, callback=update.callback_query;
    const cfg=telegramConfig(role);
    const chatId=String((msg&&msg.chat&&msg.chat.id)||(callback&&callback.message&&callback.message.chat&&callback.message.chat.id)||"");
    const callbackData=callback&&callback.data||"";
    const text=msg&&typeof msg.text==="string"?msg.text.trim():"";
    const startCode=text.match(/^\/start(?:\s+)([A-Za-z0-9]+)$/i);
    if(startCode){
      const pending=await findByCode(startCode[1]);
      if(!pending)return send(res,200,{ok:true,ignored:true});
      role = pending.role === "fan" ? "fan" : "editor";
      const sent=await sendTelegram("Docdall 연결 요청을 확인했어요. 이 책의 알림을 이 대화방으로 연결할까요?",role,chatId,{reply_markup:{inline_keyboard:[[{text:"연결 승인",callback_data:"docdall:approve:"+pending.connection_code}]]}});
      return sent.ok?send(res,200,{ok:true,pending:true}):send(res,502,{code:sent.code});
    }
    const approve=callbackData.match(/^docdall:approve:([A-Za-z0-9]+)$/i);
    if(approve){
      const result=await connectCode(approve[1],chatId);
      role = result.connection && result.connection.role === "fan" ? "fan" : "editor";
      await answerCallback(telegramConfig(role).token,callback.id,result.ok?"연결됐어요":"연결 코드가 만료됐어요");
      if(result.ok) await sendTelegram("연결이 완료됐어요. 이제 Docdall에서 이 책의 알림을 받을 수 있어요.",role,chatId);
      return send(res,200,{ok:true,connected:result.ok});
    }
    if(!msg||!text)return send(res,200,{ok:true,ignored:true});
    const connections=await findByChatAny(chatId);
    let connection=connections.find(row=>row.role===role) || connections[0] || null;
    if(connection && connection.role) role=connection.role === "fan" ? "fan" : "editor";
    if(!connection && (!cfg.chatId||chatId!==String(cfg.chatId)))return send(res,200,{ok:true,ignored:true});
    let state=await latestState(connection||undefined);
    const requestedRole = text.match(/^\/(editor|fan)(?:\s|$)/i);
    if(requestedRole){
      const nextRole=requestedRole[1].toLowerCase();
      const nextConnection=connections.find(row=>row.role===nextRole);
      if(!nextConnection)return sendTelegram("아직 이 대화에는 Docdall "+(nextRole==="fan"?"독자":"편집자")+" 연결이 없어요.",role,chatId).then(sent=>send(res,sent.ok?200:502,{ok:sent.ok,role:nextRole,code:sent.ok?undefined:sent.code}));
      connection=nextConnection; role=nextRole; state=await latestState(connection);
      if(state){ state.telegramActiveRole=role; await saveState(state,connection); }
      const switched=await sendTelegram(role==="fan"?"독자 페르소나 대화로 전환했어요.":"편집자 대화로 전환했어요.",role,chatId);
      return switched.ok?send(res,200,{ok:true,role}):send(res,502,{code:switched.code});
    }
    if(state && (state.telegramActiveRole==="fan"||state.telegramActiveRole==="editor")){
      const active=connections.find(row=>row.role===state.telegramActiveRole);
      if(active){ connection=active; role=state.telegramActiveRole; state=await latestState(connection); }
    }
    if(role==="editor"&&state){
      const delay=requestedDelay(text), pending=state.telegramPending&&state.telegramPending.chatId===chatId?state.telegramPending:null;
      if(delay){
        state.telegramPending={role,chatId,days:delay,createdAt:new Date().toISOString()};
        if(!await saveState(state, connection))return send(res,503,{code:"schedule_store_not_configured"});
        const sent=await sendTelegram("현재 미완료 집필 일정 전체를 "+delay+"일 미룰까요?\n맞으면 “확인”, 아니면 “취소”라고 답해 주세요.","editor",chatId);
        return sent.ok?send(res,200,{ok:true,pending:true,messageId:sent.messageId}):send(res,502,{code:sent.code});
      }
      if(pending&&/^(확인|응|네|그래|진행)$/i.test(text)){
        shiftSchedule(state,Number(pending.days)||0); delete state.telegramPending;
        if(!await saveState(state, connection))return send(res,503,{code:"schedule_store_not_configured"});
        const sent=await sendTelegram("확인했어요. 미완료 집필 일정을 "+pending.days+"일 미뤘습니다. 새 일정으로 다시 시작해 보세요.","editor",chatId);
        return sent.ok?send(res,200,{ok:true,applied:true,messageId:sent.messageId}):send(res,502,{code:sent.code});
      }
      if(pending&&/^(취소|아니|그만)$/i.test(text)){
        delete state.telegramPending; await saveState(state, connection);
        const sent=await sendTelegram("알겠어요. 기존 일정을 유지할게요.","editor",chatId);
        return sent.ok?send(res,200,{ok:true,cancelled:true,messageId:sent.messageId}):send(res,502,{code:sent.code});
      }
      if(/(일정|스케줄|마감)/.test(text)&&/(보여|알려|확인|어때)/.test(text)){
        const sent=await sendTelegram(scheduleText(state),"editor",chatId);
        return sent.ok?send(res,200,{ok:true,schedule:true,messageId:sent.messageId}):send(res,502,{code:sent.code});
      }
    }
    const prompt=role==="fan"
      ? "너는 Docdall 책의 독자 페르소나다. 따뜻하고 짧게 답한다. 일정 변경을 직접 실행하지 말고, 필요하면 작가에게 확인이 필요하다고 말한다."
      : "너는 Docdall의 출판 편집자다. 작가의 질문에 짧고 구체적으로 답한다. 일정 변경은 바로 적용하지 말고 변경안을 확인받아야 한다고 말한다.";
    const history=threadText(state,role,chatId);
    const result=await askClaude(prompt+"\n\n[현재 책 정보]\n"+context(state)+(history?"\n\n[이 Telegram 대화의 최근 맥락]\n"+history:"")+"\n\n[텔레그램에서 작가가 보낸 말]\n"+text+"\n\n한국어 3문장 이내로 답해라.", "fast");
    if(!result.ok)return send(res,502,{code:result.code});
    const sent=await sendTelegram(result.text,role,chatId);
    if(!sent.ok)return send(res,502,{code:sent.code});
    rememberThread(state,role,chatId,text,result.text); if(connection) await saveState(state,connection);
    return send(res,200,{ok:true,replied:true,messageId:sent.messageId});
  } catch(e) { console.error("telegram webhook error",e&&e.message); return send(res,400,{code:"bad_request"}); }
};
