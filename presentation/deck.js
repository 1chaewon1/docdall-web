/* 닥달 발표 덱 엔진
   모드
     docdall-final-presentation.html              청중 화면(발표 화면)
     docdall-final-presentation.html?presenter    발표자 모드: 현재·다음 장, 대본, 타이머 (P 키로 엽니다)
     docdall-final-presentation.html?embed        발표자 모드 안의 미리보기용(직접 열 일 없음)
   규칙(조각·대본·공유 상태)은 INTERACTIONS.md에 정리되어 있다. */
(() => {
  const W = 1920, H = 1080;
  const q = new URLSearchParams(location.search);
  const MODE = q.has('presenter') ? 'presenter' : q.has('embed') ? 'embed' : 'deck';
  const root = document.documentElement;
  root.dataset.mode = MODE;

  const stage = document.querySelector('.stage');
  const slides = [...stage.querySelectorAll(':scope > .slide')];
  const last = slides.length - 1;

  /* ── 조각(fragment) 모으기 ─────────────────────────
     .f 또는 [data-f] 요소가 조각. data-f="n"이 있으면 n단계, 없으면 문서 순서.
     .notes 안의 요소는 조각이 아니다. */
  const frags = slides.map(s => {
    const els = [...s.querySelectorAll('.f, [data-f]')].filter(el => !el.closest('.notes'));
    return els.map((el, i) => ({ el, step: el.dataset.f ? +el.dataset.f : i + 1 }));
  });
  const steps = frags.map(fs => fs.reduce((m, x) => Math.max(m, x.step), 0));

  /* ── 위·아래 막대 ────────────────────────────── */
  const chrome = document.createElement('div');
  chrome.className = 'chrome';
  chrome.innerHTML = '<div class="brand"><b>Docdall</b><span></span></div><div class="page"></div><div class="bar"></div>';
  stage.append(chrome);
  const partEl = chrome.querySelector('.brand span'), pageEl = chrome.querySelector('.page'), barEl = chrome.querySelector('.bar');

  const blackout = Object.assign(document.createElement('div'), { className: 'blackout' });
  const toast = Object.assign(document.createElement('div'), { className: 'toast' });
  document.body.append(blackout, toast);
  let toastT;
  const say = (msg, ms = 2600) => { toast.textContent = msg; toast.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove('show'), ms); };

  /* ── 상태 ──────────────────────────────────── */
  let cur = 0, frag = 0;
  const listeners = { change: [] }, shareFns = {};

  function render() {
    slides.forEach((s, i) => {
      const on = i === cur;
      s.classList.toggle('active', on);
      s.inert = !on;
      s.setAttribute('aria-hidden', String(!on));
    });
    frags[cur].forEach(x => x.el.classList.toggle('on', x.step <= frag));
    const s = slides[cur];
    stage.classList.toggle('dark', s.classList.contains('part'));
    stage.classList.toggle('cover-on', s.classList.contains('cover'));
    partEl.textContent = s.dataset.part || '';
    pageEl.textContent = `${cur + 1} / ${slides.length}`;
    barEl.style.width = `${(cur / last) * 100}%`;
    if (MODE === 'deck') { try { history.replaceState(null, '', `#${cur + 1}${frag ? '.' + frag : ''}`); } catch {} } // 웹에 올린 틀 안에서는 막힐 수 있다
    listeners.change.forEach(fn => fn({ slide: cur, frag, el: s }));
  }

  function go(n, f = 0, opt = {}) {
    n = Math.max(0, Math.min(last, n));
    if (f === 'end') f = steps[n];
    f = Math.max(0, Math.min(steps[n], f));
    if (n === cur && f === frag && !opt.force) return;
    cur = n; frag = f;
    render();
    if (!opt.silent) send({ type: 'goto', slide: cur, frag });
  }
  const next = () => frag < steps[cur] ? go(cur, frag + 1) : go(cur + 1, 0);
  const prev = () => frag > 0 ? go(cur, frag - 1) : cur > 0 && go(cur - 1, 'end');

  /* ── 창 사이 동기화 ─────────────────────────────
     청중 화면 ↔ 발표자 창은 postMessage(창 참조)와 BroadcastChannel 둘 다 쓴다.
     file://로 열어도 창 참조 방식은 동작한다. 같은 메시지가 두 번 와도 결과는 같다. */
  let bc = null;
  if (MODE !== 'embed' && 'BroadcastChannel' in window) { try { bc = new BroadcastChannel('docdall-deck'); } catch {} }
  const peers = new Set();
  if (MODE === 'presenter' && window.opener) peers.add(window.opener);
  const frames = []; // 발표자 모드의 미리보기 iframe

  function send(msg) {
    if (MODE === 'embed') return;
    msg.__deck = 1;
    peers.forEach(w => { try { if (!w.closed) w.postMessage(msg, '*'); } catch {} });
    try { bc && bc.postMessage(msg); } catch {}
    if (MODE === 'presenter' && msg.type === 'share') frames.forEach(fr => post(fr, msg));
  }
  const post = (fr, msg) => { try { fr.contentWindow.postMessage({ ...msg, __deck: 1 }, '*'); } catch {} };

  function receive(msg) {
    if (!msg || !msg.__deck) return;
    if (msg.type === 'goto') go(msg.slide, msg.frag, { silent: true });
    else if (msg.type === 'share') {
      applyShare(msg.key, msg.value);
      if (MODE === 'presenter') frames.forEach(fr => post(fr, msg));
    } else if (msg.type === 'hello' && MODE !== 'embed') {
      // 새로 열린 발표자 창이 현재 위치를 묻는다
      send({ type: 'goto', slide: cur, frag });
    }
  }
  addEventListener('message', e => receive(e.data));
  if (bc) bc.onmessage = e => receive(e.data);

  /* 공유 상태: 슬라이드 안 인터랙션(예: 루브릭 탭)이 다른 창에도 똑같이 보이게 */
  function applyShare(key, value) {
    if (key === 'black') root.classList.toggle('black', !!value);
    if (key === 'theme') setTheme(value, false);
    (shareFns[key] || []).forEach(fn => fn(value));
  }
  const share = (key, value) => send({ type: 'share', key, value });

  /* ── 테마: 다크(기본) / 라이트 ───────────────────
     L 키(또는 발표자 창의 버튼)로 바꾼다. 브라우저에 기억되고(localStorage),
     주소에 ?theme=light 를 붙이면 그 테마로 시작한다. 다른 창에도 함께 반영된다. */
  const THEME_KEY = 'docdall-theme';
  function setTheme(t, save = true) {
    t = t === 'light' ? 'light' : 'dark';
    root.dataset.theme = t;
    if (save) { try { localStorage.setItem(THEME_KEY, t); } catch {} }
    document.dispatchEvent(new CustomEvent('deck:theme', { detail: t }));
  }
  const toggleTheme = () => { const t = root.dataset.theme === 'light' ? 'dark' : 'light'; setTheme(t); share('theme', t); return t; };
  { let t0 = q.get('theme'); if (!t0) { try { t0 = localStorage.getItem(THEME_KEY); } catch {} } setTheme(t0 || 'dark', false); }

  /* ── 화면 맞춤 ─────────────────────────────── */
  // 휴대폰을 세로로 든 채 '가로로 크게'를 켜면(.rot) 무대를 90도 돌려 그린다
  const vw = () => root.clientWidth, vh = () => root.clientHeight; // innerWidth는 두 손가락 확대에 따라 바뀐다
  const portrait = () => vh() > vw();
  let wantRot = false;
  const isRot = () => wantRot && portrait();
  function fit() {
    const rot = isRot(), w = rot ? vh() : vw(), h = rot ? vw() : vh();
    root.classList.toggle('rot', rot);
    stage.style.setProperty('--s', Math.min(w / W, h / H));
  }
  addEventListener('resize', fit);
  fit();

  /* ── 키보드 ────────────────────────────────── */
  function onKey(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable],[role=tablist]')) return;
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'Home') go(0);
    else if (k === 'End') go(last, 'end');
    else if (k === 'f' || k === 'F') toggleFull();
    else if (k === 'l' || k === 'L') { const t = toggleTheme(); if (MODE === 'deck') say(t === 'light' ? '라이트 모드' : '다크 모드', 1200); }
    else if (k === 'b' || k === 'B' || k === '.') { const v = !root.classList.contains('black'); applyShare('black', v); share('black', v); }
    else if ((k === 'p' || k === 'P') && MODE === 'deck') openPresenter();
    else return;
  }
  if (MODE !== 'embed') addEventListener('keydown', onKey);

  /* ── 터치(휴대폰·태블릿) ─────────────────────
     옆으로 밀기: 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전.
     누르기: 화면 왼쪽 1/3은 이전, 나머지는 다음. 링크·버튼·영상 위에서는 원래 동작을 한다.
     두 손가락으로 확대한 동안에는 넘기지 않는다. */
  const TOUCH = MODE === 'deck' && matchMedia('(pointer:coarse)').matches;
  function setupTouch() {
    let t0 = null;
    const busy = e => e.touches.length > 1 || (window.visualViewport && visualViewport.scale > 1.05);
    document.addEventListener('touchstart', e => {
      t0 = busy(e) || e.target.closest('.tnav') ? null
        : { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, skip: !!e.target.closest('a,button,video,input,[role=tab]') };
    }, { passive: true });
    document.addEventListener('touchmove', e => { if (busy(e)) t0 = null; }, { passive: true });
    document.addEventListener('touchcancel', () => { t0 = null; }, { passive: true });
    document.addEventListener('touchend', e => {
      const s = t0; t0 = null;
      if (!s || e.touches.length) return;
      const p = e.changedTouches[0], rot = isRot();
      const dx = p.clientX - s.x, dy = p.clientY - s.y;
      const along = rot ? dy : dx, across = rot ? dx : dy; // 돌린 화면에서는 세로 움직임이 가로 밀기다
      if (Math.abs(along) > 45 && Math.abs(along) > Math.abs(across) * 1.3) { along < 0 ? next() : prev(); return; }
      if (s.skip || Math.hypot(dx, dy) > 12 || e.timeStamp - s.at > 500) return;
      const pos = rot ? p.clientY / vh() : p.clientX / vw();
      pos < 1 / 3 ? prev() : next();
    }, { passive: true });

    if (!TOUCH) return;
    root.classList.add('touch');
    const nav = document.createElement('div');
    nav.className = 'tnav';
    nav.innerHTML = `<button class="tprev" aria-label="이전">‹</button><span class="tnum"></span>
      <button class="trot" aria-label="가로로 크게 보기"></button><button class="tnext" aria-label="다음">›</button>`;
    document.body.append(nav);
    const $ = c => nav.querySelector(c);
    const rotLabel = () => { $('.trot').textContent = isRot() ? '↺' : '가로로 크게'; };
    $('.tprev').onclick = prev;
    $('.tnext').onclick = next;
    $('.trot').onclick = () => { wantRot = !wantRot; fit(); rotLabel(); if (isRot()) say('휴대폰을 옆으로 돌려서 보세요', 2200); };
    addEventListener('resize', rotLabel);
    rotLabel();
    const num = () => { $('.tnum').textContent = `${cur + 1} / ${slides.length}`; };
    listeners.change.push(num);
    num();
  }

  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  let presenterWin = null;
  function openPresenter() {
    const url = location.href.split('#')[0].split('?')[0] + `?presenter#${cur + 1}${frag ? '.' + frag : ''}`;
    presenterWin = window.open(url, 'docdall-presenter', 'width=1400,height=860');
    if (!presenterWin) { say('팝업이 막혔어요. 주소창 오른쪽에서 팝업을 허용해 주세요.', 4000); return; }
    peers.add(presenterWin);
  }

  /* ── 시작 위치: #장 또는 #장.조각 ───────────────── */
  function fromHash() {
    const m = location.hash.match(/^#(\d+)(?:\.(\d+))?/);
    return m ? [+m[1] - 1, +(m[2] || 0)] : [0, 0];
  }
  addEventListener('hashchange', () => { if (MODE === 'deck') { const [n, f] = fromHash(); go(n, f); } });

  /* ── 공개 API: 슬라이드 안 스크립트가 쓴다 ───────── */
  window.Deck = {
    get slide() { return cur; }, get frag() { return frag; },
    get current() { return slides[cur]; }, slides, steps, mode: MODE,
    go, next, prev,
    on(evt, fn) { (listeners[evt] ||= []).push(fn); },
    /** 다른 창(청중·발표자·미리보기)에 상태를 알린다. 받는 쪽은 onShare로 같은 화면을 그린다. */
    share,
    onShare(key, fn) { (shareFns[key] ||= []).push(fn); },
  };

  const [n0, f0] = fromHash();
  cur = -1; // 첫 render가 반드시 일어나도록
  go(n0, f0, { silent: true, force: true });

  if (MODE === 'deck') setupTouch();
  if (TOUCH) setTimeout(() => say('옆으로 밀거나 눌러서 넘기세요', 3200), 600);
  else if (MODE === 'deck') setTimeout(() => say('→ 다음 · ← 이전 · P 발표자 모드 · F 전체 화면 · B 화면 가리기 · L 다크/라이트'), 600);
  if (MODE === 'presenter') buildPresenter();
  if (MODE === 'presenter' && !window.opener) send({ type: 'hello' });

  /* ══════════════════════════════════════════════
     발표자 모드
     ══════════════════════════════════════════════ */
  function buildPresenter() {
    document.title = '발표자 모드 · ' + document.title;
    const base = location.href.split('#')[0].split('?')[0] + '?embed';
    const pv = document.createElement('div');
    pv.className = 'pv';
    pv.innerHTML = `
      <header>
        <span class="t">Docdall · 발표자 모드</span>
        <span class="clock" id="pvClock"></span>
        <button class="primary" id="pvStart">시작</button>
        <button id="pvReset" title="R">타이머 초기화</button>
        <button id="pvFont" title="대본 글자 크기">가 ±</button>
        <button id="pvTheme" title="L: 청중 화면 다크/라이트 전환"></button>
      </header>
      <div class="frame cur"><iframe id="pvCur" title="현재 화면"></iframe></div>
      <div class="side">
        <div class="nextbox"><span class="lbl" id="pvNextLbl">다음</span><div class="frame"><iframe id="pvNext" title="다음 화면"></iframe></div></div>
        <div class="timers">
          <div class="tm" id="pvSlideTm"><small>이 장 · 목표 <span id="pvTarget">-</span></small><b id="pvSlide">0:00</b><div class="meter"><i></i></div></div>
          <div class="tm"><small>전체 · 목표 <span id="pvTotalTarget">-</span></small><b id="pvTotal">0:00</b><small class="pace" id="pvPace">&nbsp;</small></div>
        </div>
        <div class="notes-box" id="pvNotes"></div>
      </div>
      <footer>
        <button id="pvPrev">← 이전</button><button class="primary" id="pvNextBtn">다음 →</button>
        <span class="where" id="pvWhere"></span>
        <span><kbd>←</kbd><kbd>→</kbd> 넘기기 · <kbd>T</kbd> 타이머 · <kbd>R</kbd> 초기화 · <kbd>B</kbd> 청중 화면 가리기 · <kbd>L</kbd> 다크/라이트 · <kbd>F</kbd> 전체 화면</span>
      </footer>`;
    document.body.append(pv);
    const $ = id => pv.querySelector('#' + id);
    const curF = $('pvCur'), nextF = $('pvNext');
    frames.push(curF, nextF);

    // 장별 목표 시간(초)과 누적
    const target = slides.map(s => +(s.querySelector('.notes')?.dataset.time || 0));
    const totalTarget = target.reduce((a, b) => a + b, 0);
    const cum = target.map((_, i) => target.slice(0, i + 1).reduce((a, b) => a + b, 0));
    const mmss = sec => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    $('pvTotalTarget').textContent = mmss(totalTarget);

    // 미리보기: 현재 화면은 지금 조각까지, 다음 화면은 '다음 장 전체'
    const syncFrames = () => {
      post(curF, { type: 'goto', slide: cur, frag });
      if (cur < last) post(nextF, { type: 'goto', slide: cur + 1, frag: steps[cur + 1] });
      $('pvNextLbl').textContent = frag < steps[cur]
        ? `다음: 이 장의 ${frag + 1}/${steps[cur]}단계 → 그다음 장`
        : cur < last ? `다음 장 · ${cur + 2}. ${title(cur + 1)}` : '마지막 장입니다';
      nextF.parentElement.style.opacity = cur < last ? 1 : .25;
    };
    curF.onload = nextF.onload = syncFrames;
    curF.src = base; nextF.src = base;

    const title = i => (slides[i].querySelector('h1,h2')?.textContent || '').trim();

    // 타이머
    let running = false, total = 0, onSlide = 0, lastTick = 0, shownSlide = cur;
    const tick = () => {
      const now = performance.now();
      if (running) { const d = (now - lastTick) / 1000; total += d; onSlide += d; }
      lastTick = now;
      $('pvTotal').textContent = mmss(total);
      $('pvSlide').textContent = mmss(onSlide);
      const t = target[cur];
      $('pvTarget').textContent = t ? mmss(t) : '-';
      $('pvSlideTm').classList.toggle('over', !!t && onSlide > t);
      $('pvSlideTm').querySelector('.meter i').style.width = t ? Math.min(100, (onSlide / t) * 100) + '%' : '0';
      // 진도: 이 장을 목표대로 마쳤을 때의 누적 시간과 비교
      const planned = cum[cur] - Math.max(0, target[cur] - onSlide);
      const diff = total - planned;
      const pace = $('pvPace');
      pace.className = 'pace ' + (Math.abs(diff) < 5 ? '' : diff > 0 ? 'late' : 'ahead');
      pace.textContent = !running && total === 0 ? '시작을 누르거나 → 로 넘기면 시작' : Math.abs(diff) < 5 ? '계획대로' : diff > 0 ? `${mmss(diff)} 늦음` : `${mmss(-diff)} 여유`;
      $('pvClock').textContent = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      requestAnimationFrame(tick);
    };
    const setRun = v => { running = v; lastTick = performance.now(); $('pvStart').textContent = v ? '일시정지' : (total ? '계속' : '시작'); };
    const reset = () => { total = 0; onSlide = 0; setRun(false); };
    $('pvStart').onclick = () => setRun(!running);
    $('pvReset').onclick = reset;
    $('pvPrev').onclick = prev;
    $('pvNextBtn').onclick = () => { if (!running && total === 0) setRun(true); next(); };
    let nf = +(localStorage.getItem('docdall-notes-font') || 22);
    const applyFont = () => pv.style.setProperty('--nf', nf + 'px');
    $('pvFont').onclick = () => { nf = nf >= 32 ? 18 : nf + 2; localStorage.setItem('docdall-notes-font', nf); applyFont(); };
    applyFont();
    const themeBtn = $('pvTheme');
    const themeLabel = () => { themeBtn.textContent = root.dataset.theme === 'light' ? '☀ 라이트' : '☾ 다크'; };
    themeBtn.onclick = () => toggleTheme();
    document.addEventListener('deck:theme', themeLabel);
    themeLabel();
    addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 't' || e.key === 'T') setRun(!running);
      else if (e.key === 'r' || e.key === 'R') reset();
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key) && !running && total === 0) setRun(true);
    }, true);

    // 대본: 현재 조각 단계에 맞는 문단을 밝힌다 (p[data-at="n"])
    const renderNotes = () => {
      const n = slides[cur].querySelector('.notes');
      const box = $('pvNotes');
      box.innerHTML = `<h4>${cur + 1}. ${title(cur)}</h4>` + (n ? n.innerHTML : '<p class="empty">이 장에는 대본이 없습니다. docdall-final-presentation.html의 &lt;aside class="notes"&gt;에 적어 주세요.</p>');
      let nowEl = null;
      box.querySelectorAll('p').forEach(p => {
        if (p.classList.contains('empty')) return;
        const at = +(p.dataset.at || 0);
        p.classList.toggle('now', at === frag);
        p.classList.toggle('done', at < frag);
        if (at === frag && !nowEl) nowEl = p;
      });
      // 단계가 지정되지 않은 대본은 전부 밝게
      if (!box.querySelector('p[data-at]')) box.querySelectorAll('p').forEach(p => p.classList.add('now'));
      nowEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    Deck.on('change', () => {
      if (shownSlide !== cur) { onSlide = 0; shownSlide = cur; }
      $('pvWhere').textContent = `${cur + 1} / ${slides.length} · ${slides[cur].dataset.part || '표지'} · 단계 ${frag}/${steps[cur]}`;
      renderNotes();
      syncFrames();
    });
    renderNotes(); syncFrames(); setRun(false); tick();
    $('pvWhere').textContent = `${cur + 1} / ${slides.length} · 단계 ${frag}/${steps[cur]}`;
  }
})();
