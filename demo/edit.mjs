// Docdall 시연 편집: 낱장 → 1920x1080 30fps. 위 1920x920 앱 화면(확대 포함), 아래 160px 자막 띠.
// 실행: node edit.mjs [입력 구간 배속=1.25]   결과: docdall-demo.mp4
import { chromium } from "playwright";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";

const DIR = import.meta.dirname.replaceAll("\\", "/"), RAW = DIR + "/raw", FPS = 30;
const FAST = Number(process.argv[2] || 1.25);
const { marks, cams, caps, frames } = JSON.parse(fs.readFileSync(RAW + "/timeline.json", "utf8"));

const CAPTIONS = {
  intro: ["Docdall", "머릿속 이야기를 책으로 만들어 주는 AI 편집실"],
  story: ["이야기 찾기", "AI 편집자가 한 번에 하나씩 질문하며 작가의 이야기를 구체화"],
  reader: ["독자 만나기", "내 책을 읽을 가상 독자 3명을 AI가 제안, 한 명을 골라 함께 집필"],
  plan: ["책의 뼈대 잡기", "대화 내용을 바탕으로 구성·문체·목차·제목 후보를 제안"],
  doc: ["출간 기획서", "지금까지의 대화를 한 부의 출간 기획서로 자동 정리"],
  sched: ["집필 일정", "시작일만 입력하면 목차별 집필 일정을 자동으로 계산"],
  proof: ["맞춤법 검사", "원고의 틀린 표현을 찾아 주고 클릭 한 번으로 수정"],
  review: ["AI 피드백", "편집자의 평가와 내가 고른 독자의 솔직한 반응을 함께 확인"],
  publish: ["출간 준비", "완성한 원고를 PDF·EPUB으로 만들고 표지까지 디자인"],
};
const APP_H = 920, BAR_H = 160; // 위: 앱 화면, 아래: 자막 띠
const CW = Math.round(2160 * 1920 / APP_H / 2) * 2; // 앱 화면을 종이색으로 넓힌 캔버스 폭

// ---------- 구간 → 출력 시간 ----------
const segs = []; let total = 0;
// 읽을 시간을 주려고 화면을 멈추는 지점: [구간 시작부터 초(음수면 끝부터), 멈추는 초]
const HOLD = { "입력": [[0.05, 0.7]], "선명 개수": [[1, 0.5]], "독자 일러스트": [[1.2, 0.8], [5, 0.9]], "구성 후보": [[1.15, 1.7]], "문체 후보": [[1.1, 1.7]], "목차 후보": [[1.15, 1.7]], "가제 후보": [[1.15, 1.6]],
  "기획서": [[1.4, 1]], "일정": [[-0.2, 1.2]], "맞춤법 결과": [[1.2, 1.3]], "편집자 피드백": [[1.6, 2.2], [3.9, 1.2]], "독자 반응": [[-0.2, 2.6]], "출간 화면": [[-0.1, 1]] };
const push = (start, end, speed, len, label) => { if (len <= 0) return; segs.push({ start, end, speed, out: total, len, label }); total += len; };
for (let i = 0; i < marks.length - 1; i++) {
  const { t, type, label } = marks[i];
  let end = marks[i + 1].t;
  if (type === "cut" || type === "end" || end - t < 0.1) continue;
  if (/후보$/.test(label)) end -= 0.17; // 고른 직후 화면이 비는 순간을 뺀다
  const speed = type === "fast" ? FAST : 1;
  let p = t;
  for (const [at, h] of HOLD[label] || []) {
    const q = Math.min(end - 0.02, Math.max(p, at < 0 ? end + at : t + at));
    push(p, q, speed, (q - p) / speed, label);
    push(q, q + 0.01, 0.01 / h, h, label + " (멈춤)");
    p = q + 0.01;
  }
  push(p, end, speed, (end - p) / speed, label);
}
const outTime = (t) => {
  for (const s of segs) { if (t < s.start) return s.out; if (t < s.end) return s.out + (t - s.start) / s.speed; }
  return total;
};
for (const s of segs) console.log(`${s.out.toFixed(1).padStart(6)}s  ${s.len.toFixed(1).padStart(5)}s x${s.speed}  ${s.label}`);
console.log(`편집 후 길이: ${total.toFixed(1)}초`);
if (process.argv[3] === "dry") process.exit(0);

// ---------- 낱장 목록 ----------
frames.sort((a, b) => a.t - b.t);
const N = Math.round(total * FPS), lines = ["ffconcat version 1.0"];
let si = 0, fi = 0, f;
for (let k = 0; k < N; k++) {
  const o = k / FPS;
  while (si < segs.length - 1 && o >= segs[si + 1].out) si++;
  const t = segs[si].start + (o - segs[si].out) * segs[si].speed;
  while (fi < frames.length - 1 && frames[fi + 1].t <= t + 0.005) fi++;
  f = frames[fi].f;
  lines.push(`file 'frames/${f}'`, `duration ${(1 / FPS).toFixed(6)}`);
}
fs.writeFileSync(RAW + "/list.ffconcat", lines.join("\n"));

// ---------- 확대 식: 부드러운 계단의 합 ----------
const keys = cams.map((c) => ({ ...c, cx: 0.5, cy: c.z === 1.2 ? Math.min(c.cy, 0.42) : c.cy, n: Math.round(outTime(c.t) * FPS) })).sort((a, b) => a.n - b.n || a.t - b.t);
const EASE = Math.round(0.7 * FPS);
const expr = (get) => {
  let prev = get(keys[0]), s = prev.toFixed(4);
  for (const k of keys.slice(1)) {
    const v = get(k), d = v - prev; prev = v;
    if (Math.abs(d) < 1e-4) continue;
    if (k.snap) s += `+(${d.toFixed(4)})*gte(on,${k.n})`;
    else { const u = `clip((on-${k.n})/${EASE},0,1)`; s += `+(${d.toFixed(4)})*${u}*${u}*(3-2*${u})`; }
  }
  return s;
};
const clampC = (k, a) => Math.min(1 - 0.5 / k.z, Math.max(0.5 / k.z, k[a])); // 화면 밖으로 나가지 않는 중심
const zE = expr((k) => k.z), xE = expr((k) => clampC(k, "cx")), yE = expr((k) => clampC(k, "cy"));

// ---------- 자막 그림 ----------
const list = caps.map((c) => ({ id: c.id, s: outTime(c.t) })).filter((c, i, a) => i === 0 || c.id !== a[i - 1].id);
list.forEach((c, i) => (c.e = i + 1 < list.length ? list[i + 1].s : total));
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1920, height: BAR_H } });
const css = `<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@600;700&family=IBM+Plex+Sans+KR:wght@400;500;600&display=swap" rel="stylesheet">
<style>*{margin:0;box-sizing:border-box;word-break:keep-all}body{width:1920px;height:${BAR_H}px;font-family:"IBM Plex Sans KR","Noto Sans KR","Malgun Gothic";color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}
.t{font-weight:600;font-size:25px;color:#A9D3C9;letter-spacing:.02em}.d{font-weight:500;font-size:39px;letter-spacing:-.01em;white-space:nowrap}</style>`;
fs.mkdirSync(RAW + "/cap", { recursive: true });
await p.setContent(css + `<body style="background:#2E5E57"></body>`, { waitUntil: "networkidle" });
await p.screenshot({ path: RAW + "/cap/_bg.png" });
for (const c of list) {
  const [title, desc] = CAPTIONS[c.id];
  await p.setContent(css + `<body style="background:transparent"><div class="t">${title}</div><div class="d">${desc}</div></body>`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${RAW}/cap/${c.id}.png`, omitBackground: true });
}
await b.close();

// ---------- 합성 ----------
const args = ["-y", "-loglevel", "error", "-stats", "-f", "concat", "-safe", "0", "-i", RAW + "/list.ffconcat", "-loop", "1", "-framerate", String(FPS), "-i", RAW + "/cap/_bg.png"];
for (const c of list) args.push("-loop", "1", "-framerate", String(FPS), "-t", (c.e - c.s).toFixed(3), "-i", `${RAW}/cap/${c.id}.png`);
let fc = `[0:v]fps=${FPS},scale=out_range=tv,format=yuv444p,pad=${CW}:2160:(ow-iw)/2:0:color=0xF5F6F3,zoompan=z='${zE}':x='(${xE})*iw-iw/zoom/2':y='(${yE})*ih-ih/zoom/2':d=1:s=1920x${APP_H}:fps=${FPS}[app];[1:v]format=yuv444p[bar];[app][bar]vstack=shortest=1[v0]`;
list.forEach((c, i) => {
  const d = c.e - c.s, st = c.s.toFixed(3);
  fc += `;[${i + 2}:v]format=rgba,fade=in:st=0:d=0.35:alpha=1,fade=out:st=${Math.max(0, d - 0.25).toFixed(3)}:d=0.25:alpha=1,setpts=PTS+${st}/TB[c${i}];[v${i}][c${i}]overlay=0:${APP_H}:eof_action=pass:enable='between(t,${st},${c.e.toFixed(3)})'[v${i + 1}]`;
});
fs.writeFileSync(RAW + "/filter.txt", fc);
const OUT = DIR + "/docdall-demo.mp4";
args.push("-filter_complex_script", RAW + "/filter.txt", "-map", `[v${list.length}]`, "-t", total.toFixed(3), "-r", String(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p", "-color_range", "tv", "-movflags", "+faststart", OUT);
execFileSync(ffmpeg, args, { stdio: "inherit" });
console.log("\n완성:", OUT, (fs.statSync(OUT).size / 1048576).toFixed(1) + "MB");
