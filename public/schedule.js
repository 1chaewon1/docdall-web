// 집필 일정 계산의 단일 정의. 웹 화면과 서버(텔레그램)가 같이 쓴다.
// 화면: <script src="/schedule.js"> → window.DOCDALL_SCHEDULE / 서버: require("../public/schedule.js")
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DOCDALL_SCHEDULE = api;
})(typeof self !== "undefined" ? self : this, function () {
  function addDays(value, days) {
    const d = new Date(String(value) + "T00:00:00Z");
    if (Number.isNaN(d.getTime())) return value;
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  // 소제목이 있으면 소제목, 없으면 장 단위
  function units(state) {
    const chapters = state && state.toc && Array.isArray(state.toc.chapters) ? state.toc.chapters : [];
    const out = [];
    chapters.forEach(c => {
      const secs = Array.isArray(c.sections) ? c.sections.filter(s => s && typeof s === "object" && s.title) : [];
      if (secs.length) secs.forEach(s => out.push({ title: `${c.title} > ${s.title}`, ref: s }));
      else if (c && c.title) out.push({ title: c.title, ref: c });
    });
    return out;
  }
  // 끝나지 않은 집필 단위의 시작·마감을 days일 미룬다(state를 직접 바꾼다)
  function shift(state, days) {
    const n = Number(days) || 0;
    if (!n) return state;
    units(state).forEach(u => {
      if (u.ref.status === "done") return;
      if (u.ref.startDate) u.ref.startDate = addDays(u.ref.startDate, n);
      if (u.ref.dueDate) u.ref.dueDate = addDays(u.ref.dueDate, n);
      u.ref.late = false; u.ref.delayDays = 0;
    });
    // 웹의 일정 조정과 같게: 첫 단위가 함께 밀렸을 때만 시작일도 옮긴다
    const first = units(state)[0];
    if (first && first.ref.status !== "done" && state.toc && state.toc.scheduleStartDate) state.toc.scheduleStartDate = addDays(state.toc.scheduleStartDate, n);
    return state;
  }
  function text(state, max) {
    const lines = ["📅 현재 집필 일정", "책: " + (state && state.title || "내 책")];
    const list = units(state);
    if (!list.length) lines.push("아직 목차·일정이 없어요. Docdall에서 먼저 정해 주세요.");
    list.forEach((u, i) => lines.push(`${i + 1}. ${u.title} · ${u.ref.status === "done" ? "완료" : u.ref.dueDate || "날짜 미정"}`));
    return lines.slice(0, max || 18).join("\n");
  }
  return { addDays, units, shift, text };
});
