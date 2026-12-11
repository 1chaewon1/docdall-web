// Docdall 시연 녹화: 3배 해상도(2880x2160) 낱장 캡처 + 편집용 표시(구간·확대·자막).
// 실행: node record.mjs   결과: raw/frames/*.jpg, raw/timeline.json
import { chromium } from "playwright";
import fs from "node:fs";
import fsp from "node:fs/promises";

const DIR = import.meta.dirname.replaceAll("\\", "/");
const PROFILE = DIR + "/profile";
const RAW = DIR + "/raw";
const URL = "https://docdall-web.vercel.app/";
const W = 960, H = 720, DSF = 3;
const TODAY = new Date().toLocaleDateString("sv-SE"); // 집필 시작일(오늘, YYYY-MM-DD)
const TOP = 178, BOTTOM = H - 220; // 머리띠와 입력칸에 가리지 않는 영역

// 시연용으로 지어낸 작가의 답변과 원고
const A = {
  name: "솔솔이라고 불러 주세요.",
  job: "유치원에서 일곱 살 반 담임 교사로 일해요. 퇴근하면 아이들이 한 말을 수첩에 적어 두는 게 취미예요.",
  why: "작년 겨울에 한 아이가 '선생님, 눈사람은 밤에 무서워서 녹는 거예요'라고 했어요. 그 말이 자꾸 맴돌아서, 아이들 말에서 시작한 동화를 써 보고 싶어졌어요.",
  story: [
    "일곱 살 아이들이 무서운 마음을 어떻게 달래는지에 대한 동화를 쓰고 싶어요. 밤에 혼자 남은 눈사람이 무서워서 녹는다는 아이의 말처럼, 아이들은 무서움을 사물에 빗대어 말하거든요.",
    "세 가지 장면이 떠올라요. 첫째, 엄마가 늦게 오는 날 신발장 앞에서 '신발도 엄마 기다려요'라고 한 아이. 둘째, 천둥소리가 나자 '하늘이 기침하는 거야'라고 친구를 달래던 아이. 셋째, 밤에 혼자 남은 눈사람이 무서워서 녹는다는 이야기. 세 장면 모두 아이들이 무서움을 스스로 달래는 순간이에요.",
    "밤마다 불을 끄면 우는 아이와, 그 옆에서 '무서워하지 마'라는 말밖에 못 하는 부모요. 지금 그림책은 대부분 어른이 괴물을 물리치는 이야기라서, 아이가 스스로 무서움을 달래는 방법은 잘 보여 주지 않아요. 다 읽은 아이가 불 꺼진 방에서 자기만의 '하늘이 기침하는 거야' 같은 말을 하나 지어 보게 하고 싶어요.",
    "낮잠 시간에 불을 끄면 우는 아이가 있었는데, 옆 친구가 '어둠은 햇빛이 자러 간 거야'라고 하자 울음을 그친 날이 있어요. 저는 6년 동안 이런 아이들 말을 수첩 세 권에 적어 왔어요. 어른이 지어낸 달래는 말이 아니라, 실제로 아이들이 한 말에서 출발한다는 게 다른 동화와 다른 점이에요.",
    "아이들이 무서울 때 실제로 한 말을 모아, 그 말로 스스로 무서움을 달래는 장면들을 보여 주는 동화예요.",
  ],
  concept: [
    "불 끄면 우는 일곱 살이, 친구들이 실제로 한 말을 듣고 자기만의 무서움 달래는 말을 지어 보게 되는 동화예요.",
    "밤이 무서운 일곱 살을 위한, 아이들이 실제로 한 달래는 말로 만든 동화예요.",
  ],
  draft: "작년 겨울, 우리 반 마당에 눈사람이 하나 있었어요. 아이들은 하루 종일 눈사람 옆에서 놀았어요. 다음날 아침, 눈사람은 반쯤 녹아 있었어요. 그때 서윤이가 제 소매를 잡고 말했어요. \"선생님, 눈사람은 밤에 무서워서 녹는 거예요. 혼자 있어서요.\" 저는 무슨 대답을 해야 될지 몰랐어요. 그날 저녁 수첩에 그 말을 적어 두었는데, 이상하게 자꾸 그 말이 생각났어요. 어른들은 무서울 때 어떻해 하는지 잘 말하지 않지만, 아이들은 이렇게 눈사람에게 자기 마음을 빌려 주거든요. 이 책은 그날 서윤이의 한마디에서 시작됐어요. 이제 우리 반 아이들이 들려준 무서움을 달래는 말들을 하나씩 꺼내 볼게요.",
};

// 화면에 보이는 가상 커서와 클릭 물결
function cursorScript() {
  if (window !== window.top) return;
  const install = () => {
    if (document.getElementById("__cur")) return;
    const c = document.createElement("div");
    c.id = "__cur";
    c.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2.5 L4 19.5 L8.6 15.3 L11.7 21.8 L14.6 20.4 L11.6 14 L17.8 14 Z" fill="#1E2320" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))" });
    const ring = document.createElement("div");
    ring.id = "__ring";
    Object.assign(ring.style, { position: "fixed", left: "0", top: "0", width: "40px", height: "40px", margin: "-20px 0 0 -20px", borderRadius: "50%", border: "3px solid rgba(168,76,23,.85)", zIndex: "2147483646", pointerEvents: "none", opacity: "0" });
    document.documentElement.append(ring, c);
    let p = null; try { p = JSON.parse(sessionStorage.getItem("__curpos") || "null"); } catch (e) {}
    c.style.transform = p ? `translate(${p[0] - 4}px,${p[1] - 3}px)` : "translate(640px,420px)";
  };
  document.addEventListener("mousemove", (e) => {
    const c = document.getElementById("__cur");
    if (c) c.style.transform = `translate(${e.clientX - 4}px,${e.clientY - 3}px)`;
    try { sessionStorage.setItem("__curpos", JSON.stringify([e.clientX, e.clientY])); } catch (err) {}
  }, true);
  document.addEventListener("mousedown", (e) => {
    const r = document.getElementById("__ring");
    if (!r) return;
    r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
    r.animate([{ opacity: 1, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.5)" }], { duration: 500, easing: "ease-out" });
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
}

const launch = () => chromium.launchPersistentContext(PROFILE, {
  channel: "chromium", headless: true, viewport: null, locale: "ko-KR",
  args: [`--force-device-scale-factor=${DSF}`, `--window-size=${W + 16},${H + 95}`, "--hide-scrollbars", "--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
});

// ---------- 1) 초기화: 책 기록과 작가 번호만 지운다(동의·초대 코드는 유지) ----------
{
  const ctx = await launch();
  const p = ctx.pages()[0] || (await ctx.newPage());
  await p.goto(URL);
  const info = await p.evaluate(() => {
    const sid = localStorage.getItem("docdall-sid");
    const ok = !!(localStorage.getItem("docdall-consent") && localStorage.getItem("docdall-invite"));
    if (ok) ["docdall-service-v1", "docdall-sid", "docdall-nav-v1"].forEach((k) => localStorage.removeItem(k));
    return { sid, ok, w: innerWidth, h: innerHeight, d: devicePixelRatio };
  });
  await ctx.close();
  console.log(`화면 ${info.w}x${info.h} @${info.d}x`);
  if (!info.ok) { console.error("동의나 초대 코드가 프로필에 없어요."); process.exit(1); }
  if (info.sid && !(fs.existsSync(DIR + "/test-sids.txt") && fs.readFileSync(DIR + "/test-sids.txt", "utf8").includes(info.sid))) await fsp.appendFile(DIR + "/test-sids.txt", info.sid + "\n");
  if (process.argv[2] === "check") process.exit(0);
}

// ---------- 2) 녹화 ----------
await fsp.mkdir(RAW + "/frames", { recursive: true });
const ctx = await launch();
await ctx.addInitScript(`(${cursorScript})()`);
const page = ctx.pages()[0] || (await ctx.newPage());
page.on("dialog", async (d) => { console.log("dialog:", d.message()); await d.dismiss(); });

const marks = [], cams = [], caps = [], frames = [];
const now = () => Date.now() / 1000;
let mode = "cut", lastFrame = null, writes = [], nFrame = 0;
const saveFrame = (f, t) => {
  const name = String(++nFrame).padStart(6, "0") + ".jpg";
  frames.push({ t, f: name });
  writes.push(fsp.writeFile(RAW + "/frames/" + name, f.buf));
};
const mark = (type, label) => {
  const t = now();
  if (mode === "cut" && type !== "cut" && type !== "end" && lastFrame) saveFrame(lastFrame, t); // 잘라 낸 뒤 첫 화면
  mode = type === "end" ? "cut" : type;
  marks.push({ t, type, label }); console.log(type.padEnd(5), label);
};
// 확대: z배, 중심(cx, cy)은 CSS 픽셀. snap=true면 컷 직후라 바로 적용한다.
const cam = (z, cx = W / 2, cy = H / 2, snap = false) => cams.push({ t: now(), z, cx: cx / W, cy: cy / H, snap });
const caption = (id) => caps.push({ t: now(), id });

const sleep = (ms) => page.waitForTimeout(ms);
let cur = { x: 480, y: 420 };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
async function moveTo(x, y, ms) {
  const d = Math.hypot(x - cur.x, y - cur.y), dur = ms ?? Math.min(650, 220 + d * 0.6);
  const sx = cur.x, sy = cur.y, s = Date.now();
  for (;;) {
    const u = Math.min(1, (Date.now() - s) / dur), k = ease(u);
    await page.mouse.move(sx + (x - sx) * k, sy + (y - sy) * k);
    if (u >= 1) break;
    await sleep(8);
  }
  cur = { x, y };
}
const top = (loc, y = TOP, smooth = true) => loc.evaluate((el, [yy, sm]) => window.scrollBy({ top: el.getBoundingClientRect().top - yy, behavior: sm ? "smooth" : "instant" }), [y, smooth]);
async function point(loc) {
  let b = await loc.boundingBox();
  if (!b) throw new Error("보이지 않는 대상");
  const sticky = await loc.evaluate((el) => !!el.closest(".composer,.writebar,.top,.sheet"));
  if (!sticky && (b.y < TOP || b.y + b.height > BOTTOM)) {
    await loc.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
    await sleep(600);
    b = await loc.boundingBox();
  }
  return { x: b.x + Math.min(b.width / 2, 120), y: b.y + Math.min(b.height / 2, 60) };
}
async function click(loc, pause = 200) {
  const p = await point(loc);
  await moveTo(p.x, p.y); await sleep(pause);
  await page.mouse.click(p.x, p.y);
}
async function typeText(text, per = 5, gap = 18) {
  for (let i = 0; i < text.length; i += per) { await page.keyboard.insertText(text.slice(i, i + per)); await sleep(gap); }
}
async function waitIdle(timeout = 150000) {
  await sleep(350);
  await page.waitForFunction(() => !busy && !document.querySelector("#main .typing"), undefined, { timeout, polling: 250 });
  await sleep(350);
}
const btn = (name) => page.locator("#main button:not([disabled])", { hasText: name });
const phase = () => page.evaluate(() => S.phase);
const CHAT = [1.4, W / 2, 463];

async function answer(text) {
  await click(page.locator("#answer"));
  await typeText(text); await sleep(150);
  await click(page.getByRole("button", { name: "보내기", exact: true }));
  mark("cut", "AI 대기");
  await waitIdle();
}
// 후보를 고르는 장면 공통: 컷 → 후보가 보이게 스크롤 → 확대 → 클릭
async function choose(label, listLoc, target, hold, pick) {
  await top(listLoc, TOP + 8, false); await sleep(300);
  cam(1.0, W / 2, H / 2, true);
  mark("keep", label);
  cam(1.4, W / 2, 340);
  await moveTo(560, 330, 500);
  await sleep(hold);
  await click(pick, 250); await sleep(150);
  mark("cut", "AI 대기");
  await waitIdle();
}

let failed = false;
try {
  await page.goto(URL);
  await page.locator("#main .welcome").waitFor();
  await page.mouse.move(cur.x, cur.y);
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", (f) => {
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    lastFrame = { buf: Buffer.from(f.data, "base64") };
    if (mode !== "cut") saveFrame(lastFrame, f.metadata.timestamp || now());
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 93, maxWidth: 4000, maxHeight: 4000, everyNthFrame: 1 });
  await sleep(1200);

  // 첫 화면
  caption("intro"); cam(1, W / 2, H / 2, true);
  mark("keep", "첫 화면");
  await sleep(900); cam(1.2, W / 2 - 60, 330);
  await moveTo(330, 420, 600); await sleep(900);
  await click(page.locator("#main .welcome button", { hasText: "시작하기" }));
  await sleep(150);
  mark("cut", "입장 대기");
  await btn("이미 알아요").waitFor({ timeout: 30000 });
  await click(btn("이미 알아요"));
  await waitIdle();
  await page.locator("#answer").waitFor();

  // 호칭·소개·계기
  caption("story"); cam(...CHAT, true);
  for (const text of [A.name, A.job, A.why]) {
    mark("fast", "입력");
    await sleep(700);
    await answer(text);
  }
  await btn("없어요, 바로 시작할게요").waitFor({ timeout: 30000 });
  await click(btn("없어요, 바로 시작할게요"));
  await waitIdle();

  // 이야기 찾기: 답할 때마다 위쪽 "N개 선명"을 확대해 보여 준다
  for (let i = 0; i < A.story.length; i++) {
    if ((await phase()) !== "interview") break;
    cam(...CHAT, true);
    if (i > 0) {
      cam(1.75, 600, 200, true);
      mark("keep", "선명 개수");
      await sleep(1700);
      cam(...CHAT); await sleep(500);
    }
    if (i === A.story.length - 1 && (await btn("여기까지 하고 독자 만나기").count())) { await click(btn("여기까지 하고 독자 만나기")); mark("cut", "AI 대기"); await waitIdle(); break; }
    mark("fast", "입력");
    await answer(A.story[i]);
  }
  if ((await phase()) === "interview") { await click(btn("여기까지 하고 독자 만나기")); await waitIdle(); }

  // 독자 카드: 일러스트가 머리띠 바로 아래에 오게 맞추고 천천히 보여 준다
  await page.locator(".pcard button:not([disabled])").first().waitFor({ timeout: 150000 });
  const cards = page.locator(".pcard:has(button:not([disabled]))"), faces = page.locator(".pcard:has(button:not([disabled])) .face");
  await top(cards.first(), TOP + 14, false); await sleep(500);
  caption("reader"); cam(1, W / 2, H / 2, true);
  mark("keep", "독자 일러스트");
  await sleep(500);
  const n = await cards.count();
  let fb = await faces.first().boundingBox();
  cam(1.42, W / 2, fb.y + 130);
  await sleep(500);
  for (let i = 0; i < n; i++) { const b = await faces.nth(i).boundingBox(); await moveTo(b.x + b.width + 14, b.y + b.height - 6, 450); await sleep(500); }
  let pick = -1;
  for (const re of [/(^|[^0-9])([3-9]|1[0-2])\s?세|[곱덟섯] 살|[3-9]살|유치원생/, /아이|어린이/]) {
    for (let i = 0; i < n && pick < 0; i++) if (re.test(await cards.nth(i).locator(".tag").innerText())) pick = i;
  }
  if (pick < 0) pick = 0;
  console.log("독자:", await cards.nth(pick).locator("h3").innerText(), "/", await cards.nth(pick).locator(".tag").innerText());
  fb = await faces.nth(pick).boundingBox();
  cam(2, fb.x + 90, fb.y + 90);
  await moveTo(fb.x + fb.width + 14, fb.y + fb.height - 6, 400); await sleep(1500);
  cam(1.42, W / 2, 340); await sleep(250);
  await click(cards.nth(pick).locator("button"), 300); await sleep(150);
  mark("cut", "AI 대기");
  await waitIdle();

  // 구성 → 문체 → 목차
  caption("plan");
  const sBtn = page.locator(".tcard button:not([disabled])", { hasText: "이 구성으로" });
  await sBtn.first().waitFor({ timeout: 150000 });
  await choose("구성 후보", page.locator(".tcard:has(button:not([disabled]))").first(), null, 700, sBtn.first());
  const styles = page.locator("button.tbtn.style:not([disabled])");
  await styles.first().waitFor({ timeout: 150000 });
  let si = Math.min(1, (await styles.count()) - 1);
  for (let i = 0; i < (await styles.count()); i++) if (/말.?(을 )?(걸|거는|건네)/.test(await styles.nth(i).innerText())) { si = i; break; }
  await choose("문체 후보", styles.first(), null, 700, styles.nth(si));
  const tBtn = page.locator(".tcard button:not([disabled])", { hasText: "이 목차로" });
  await tBtn.first().waitFor({ timeout: 150000 });
  await choose("목차 후보", page.locator(".tcard:has(button:not([disabled]))").first(), null, 700, tBtn.first());

  // 콘셉트 → 가제
  for (const text of A.concept) {
    if ((await phase()) !== "interview") break;
    cam(...CHAT, true); mark("fast", "입력");
    await answer(text);
  }
  if ((await phase()) === "interview") { await click(btn("이 질문은 나중에")); await waitIdle(); }
  const titles = page.locator("button.tbtn:not(.style):not([disabled])");
  await titles.first().waitFor({ timeout: 150000 });
  let ti = 0;
  for (let i = 0; i < (await titles.count()); i++) if ((await titles.nth(i).innerText()).includes("기침")) { ti = i; break; }
  console.log("가제:", (await titles.nth(ti).innerText()).split("\n")[0]);
  await choose("가제 후보", titles.first(), null, 800, titles.nth(ti));

  // 기획서 → 확정
  await btn("이대로 확정할게요").waitFor({ timeout: 90000 });
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(400);
  caption("doc"); cam(1, W / 2, H / 2, true);
  mark("keep", "기획서");
  cam(1.35, W / 2, 440); await moveTo(760, 420, 400); await sleep(1300);
  mark("fast", "기획서 훑기");
  await page.evaluate(() => { const t0 = performance.now(), y0 = scrollY, d = Math.min(2600, document.documentElement.scrollHeight - innerHeight - y0); (function f(t) { const u = Math.min(1, (t - t0) / 3200); scrollTo(0, y0 + d * u); if (u < 1) requestAnimationFrame(f); })(t0); });
  await sleep(3300);
  await btn("이대로 확정할게요").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" })); await sleep(250);
  await click(btn("이대로 확정할게요"), 300); await sleep(500);
  mark("cut", "확정 후");
  await waitIdle();

  // 일정
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("#tabs button", { hasText: "일정" }).click(); await sleep(500);
  caption("sched"); cam(1, W / 2, H / 2, true);
  mark("keep", "일정");
  await click(btn("집필 일정 만들기")); await sleep(300);
  const date = page.locator("#main input[type=date]").first();
  await click(date);
  await date.fill(TODAY); await date.dispatchEvent("change");
  await sleep(500);
  await top(page.locator(".sched-list").first(), 330); cam(1.42, W / 2, 440);
  await moveTo(700, 400, 600); await sleep(2300);
  mark("cut", "탭 이동");

  // 집필 · 맞춤법
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("#tabs button", { hasText: "집필" }).click(); await sleep(500);
  await top(page.locator("#draftBody"), 230, false); await sleep(300);
  caption("proof"); cam(1, W / 2, H / 2, true);
  mark("keep", "집필");
  await click(page.locator("#draftBody"));
  await typeText(A.draft, 12, 12); await sleep(150);
  await click(page.locator("#proofRun"));
  mark("cut", "맞춤법 대기");
  await page.waitForFunction(() => { const p = document.getElementById("proofPanel"); return p && !p.hidden && !/검사하는 중/.test(p.innerText); }, undefined, { timeout: 150000, polling: 250 });
  await top(page.locator("#proofPanel"), 230, false); await sleep(400);
  const pb = await page.locator("#proofPanel").boundingBox();
  cam(1.3, W / 2, 420, true);
  mark("keep", "맞춤법 결과");
  cam(1.75, pb.x + pb.width / 2 + 30, Math.min(pb.y + 150, 430)); await sleep(1500);
  const all = page.locator("#proofPanel button", { hasText: "모두 적용" }), one = page.locator("#proofPanel button", { hasText: /^적용$/ });
  console.log("맞춤법:", (await page.locator("#proofPanel").innerText()).split("\n")[0]);
  if (await all.count()) await click(all, 250); else if (await one.count()) await click(one.first(), 250);
  await sleep(500);

  // AI 피드백
  caption("review"); cam(1, W / 2, H / 2); await sleep(350);
  await click(page.locator("#reviewRun")); await sleep(150);
  mark("cut", "피드백 대기");
  await page.waitForFunction(() => { const p = document.getElementById("reviewPanel"); return p && !p.hidden && /편집자 피드백/.test(p.innerText); }, undefined, { timeout: 180000, polling: 250 });
  const tab = (f) => page.locator(`.reaction-tabs button[data-filter=${f}]`);
  await page.evaluate(() => setReactionFilter("editor")); await sleep(200);
  await top(page.locator(".reaction-tabs"), 190, false); await sleep(400);
  const rb = await page.locator("#reviewPanel").boundingBox();
  cam(1.2, W / 2 + 60, 400, true);
  mark("keep", "편집자 피드백");
  cam(1.85, rb.x + rb.width / 2, 375);
  await moveTo(rb.x + rb.width - 24, 420, 500); await sleep(1900);
  await page.evaluate(() => window.scrollBy({ top: 230, behavior: "smooth" })); await sleep(2000);
  await top(page.locator(".reaction-tabs"), 190); await sleep(600);
  mark("keep", "독자 반응");
  const fb2 = await tab("fan").boundingBox();
  await moveTo(fb2.x + fb2.width / 2, fb2.y + fb2.height / 2, 400); await sleep(150);
  await page.mouse.click(cur.x, cur.y); await sleep(700);
  await moveTo(rb.x + rb.width - 24, 560, 500); await sleep(3600);
  mark("cut", "출간 준비");

  // 출간: 화면 밖에서 모든 장을 완료로 바꿔 실제 책의 출간 화면을 연다
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("#tabs button", { hasText: "일정" }).click(); await sleep(600);
  const sel = page.locator("#main .sched-list select");
  for (let i = 0, m = await sel.count(); i < m; i++) { await sel.nth(i).selectOption("done"); await sleep(120); }
  const ready = await page.evaluate(() => allWritingDone());
  console.log("모든 장 완료:", ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (!ready) throw new Error("모든 장을 완료로 바꾸지 못했어요");
  await sleep(300);
  caption("publish"); cam(1, W / 2, H / 2, true);
  mark("keep", "출간 화면");
  await click(page.locator("#tabs button", { hasText: "출간" }));
  await sleep(600); cam(1.35, W / 2, 440);
  await moveTo(620, 560, 700); await sleep(3400);
  mark("end", "끝");
} catch (e) {
  failed = true;
  mark("end", "오류: " + e.message.split("\n")[0]);
  console.error(e.message);
  await page.screenshot({ path: RAW + "/error.png" }).catch(() => {});
}
const sid = await page.evaluate(() => localStorage.getItem("docdall-sid")).catch(() => null);
if (sid) await fsp.appendFile(DIR + "/test-sids.txt", sid + "\n");
await Promise.all(writes);
await fsp.writeFile(RAW + "/timeline.json", JSON.stringify({ marks, cams, caps, frames }));
await ctx.close();
console.log(`프레임 ${frames.length}장`);
process.exit(failed ? 1 : 0);
