// 예약 호출용: Supabase에 저장된 최신 책 상태에서 오늘의 집필 단위를 찾아 알린다.
const { send } = require("../lib/guard");
const { sendTelegram } = require("../lib/telegram");
const { findByBook } = require("../lib/telegram-connections");
const { telegramConfig } = require("../lib/telegram");

function allowed(req) {
  const secret = process.env.DOCDALL_CRON_SECRET || "";
  if (!secret) return !process.env.VERCEL;
  return req.headers.authorization === `Bearer ${secret}` || req.headers["x-cron-secret"] === secret;
}
function sbConfig() { return { base: (process.env.SUPABASE_URL || "").replace(/\/+$/, ""), key: process.env.SUPABASE_SERVICE_KEY || "" }; }
async function latestStates() {
  const { base, key } = sbConfig();
  if (!base || !key) return { error: "supabase_not_configured" };
  const sessionId=String(process.env.DOCDALL_SCHEDULE_SESSION_ID||"").trim();
  const bookId=String(process.env.DOCDALL_SCHEDULE_BOOK_ID||"").trim();
  const headers = { apikey: key, accept: "application/json" }; if (key.startsWith("eyJ")) headers.authorization = "Bearer " + key;
  const filters=[]; if(sessionId) filters.push(`session_id=eq.${encodeURIComponent(sessionId)}`); if(bookId) filters.push(`book_id=eq.${encodeURIComponent(bookId)}`);
  const query=filters.length?`&${filters.join("&")}`:"";
  const r = await fetch(`${base}/rest/v1/snapshots?select=session_id,book_id,state,updated_at&order=updated_at.desc&limit=100${query}`, { headers });
  if (!r.ok) return { error: "snapshot_read_failed" };
  return { states: await r.json() };
}
function dateStr() { const d=new Date(); return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")}`; }
function latestReview(state) {
  const drafts=Array.isArray(state&&state.drafts)?state.drafts:[];
  for(const draft of drafts.slice().sort((a,b)=>Number(b.savedAt||0)-Number(a.savedAt||0))) {
    const result=draft.review&&draft.review.result;
    if(!result) continue;
    const criteria=Array.isArray(result.criteria)?result.criteria.find(x=>x&&x.comment):null;
    const next=Array.isArray(result.next)?result.next.find(x=>x&&x.question):null;
    const reader=result.reader&&result.reader.reaction;
    return {feedback:criteria&&criteria.comment||"",question:next&&next.question||"",reader:reader||"",section:draft.sectionTitle||draft.chapter||""};
  }
  return null;
}
function messageFor(state) {
  let s=state||{};
  if(typeof s === "string") { try { s=JSON.parse(s); } catch(e) { s={}; } }
  const toc=s.toc||{}, chapters=Array.isArray(toc.chapters)?toc.chapters:[], today=dateStr();
  const units=[]; chapters.forEach(c=>{const secs=Array.isArray(c.sections)?c.sections.filter(x=>x&&x.title):[]; if(secs.length)secs.forEach(x=>units.push({title:`${c.title} > ${x.title}`,ref:x}));else units.push({title:c.title,ref:c});});
  if(!units.length)return null;
  const pending=units.filter(x=>x.ref.status!=="done");
  if(!pending.length)return ["🎉 Docdall 집필 완료",`책: ${s.title||"내 책"}`,"모든 집필 단위를 완료했어요. 이제 표지와 출판 파일을 준비해 보세요."].join("\n");
  const dueToday=pending.filter(x=>x.ref.dueDate && x.ref.dueDate<=today).sort((a,b)=>String(a.ref.dueDate).localeCompare(String(b.ref.dueDate)));
  const upcoming=pending.filter(x=>x.ref.dueDate && x.ref.dueDate>today).sort((a,b)=>String(a.ref.dueDate).localeCompare(String(b.ref.dueDate)));
  const cur=dueToday[0]||upcoming[0]||pending[0]||units[0]; if(!cur)return null;
  const lines=["📚 Docdall 오늘의 집필 알림",`책: ${s.title||"내 책"}`,`오늘의 집필: ${cur.title}`];
  if(cur.ref.dueDate)lines.push(`마감: ${cur.ref.dueDate}${cur.ref.late?` · 늦음 +${cur.ref.delayDays||0}일`:cur.ref.dueDate===today?" · 오늘": ""}`);
  lines.push(cur.ref.status==="done"?"이 부분을 완료했어요.":"오늘은 이 부분을 조금만 이어 써 보세요.");
  const review=latestReview(s); if(review&&review.feedback) lines.push("", "📝 편집자 피드백", review.feedback.slice(0,220)); if(review&&review.question) lines.push("다음 질문: "+review.question.slice(0,180));
  return lines.join("\n");
}
function fanMessageFor(state) {
  let s=state||{};
  if(typeof s === "string") { try { s=JSON.parse(s); } catch(e) { s={}; } }
  const p=s.persona&&s.persona.chosen;
  const title=s.title||"내 책";
  const name=p&&p.name||"독자";
  const wants=p&&p.wants||"다음 이야기가 궁금해요.";
  const review=latestReview(s);
  return ["💬 Docdall 독자 응원","책: " + title,name + "님이 기다리고 있어요.",review&&review.reader?review.reader.slice(0,260):wants].join("\n");
}
module.exports = async function handler(req,res){
  if(req.method!=="GET")return send(res,405,{code:"method_not_allowed"});
  if(!allowed(req))return send(res,401,{code:"cron_unauthorized"});
  try{
    const data=await latestStates(); if(data.error)return send(res,503,{code:data.error});
    const rows=Array.isArray(data.states)?data.states:[], inspected=await Promise.all(rows.map(async row=>({row,connection:await findByBook(row.session_id,row.book_id,"editor")})));
    const connected=inspected.filter(x=>x.connection&&x.connection.chat_id), legacy=telegramConfig("editor").chatId;
    const targets=connected.length?connected:(legacy&&rows[0]?[{row:rows[0],connection:null}]:[]);
    if(!targets.length)return send(res,200,{ok:true,sent:false,reason:rows.length?"no_telegram_connections":"no_schedule"});
    let sentCount=0, skipped=rows.length-targets.length, fanSent=0; const errors=[];
    for(const target of targets){
      const state=target.row.state, message=messageFor(state); if(!message){skipped++;continue;}
      const chatId=target.connection&&target.connection.chat_id||"";
      const editor=await sendTelegram(message,"editor",chatId); if(!editor.ok){errors.push({bookId:target.row.book_id,role:"editor",code:editor.code});continue;}
      sentCount++;
      const fan=await sendTelegram(fanMessageFor(state),"fan",chatId); if(fan.ok)fanSent++; else if(fan.code!=="telegram_not_configured")errors.push({bookId:target.row.book_id,role:"fan",code:fan.code});
    }
    if(!sentCount&&errors.length)return send(res,502,{code:errors[0].code,errors});
    return send(res,200,{ok:true,sent:sentCount>0,booksSent:sentCount,skipped,fanSent,errors});
  }catch(e){console.error("telegram schedule error",e&&e.message);return send(res,502,{code:"telegram_schedule_failed"});}
};
