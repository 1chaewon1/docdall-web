/* 3-1 시스템 구성도 (비스듬히 본 입체 판)
   - 아래 ‘내용’의 값만 고치면 그림이 다시 그려진다. 좌표는 판 위의 위치(가로 0~1540, 세로 0~490).
   - → 단계는 docdall-final-presentation.html의 #arch-overview 안 .route[data-f="n"] 이 만들고,
     여기서는 그 단계에 맞는 ROUTES[n]의 길만 밝힌다. (INTERACTIONS.md 3-6)
   - 색은 모두 deck.css의 .arch-fig 규칙에 있다. */
(() => {
  const host = document.getElementById('archFig');
  if (!host) return;

  /* ── 내용 ─────────────────────────────────── */
  const BOARD = { w: 1540, d: 490, thick: 24 };
  const ZONES = [
    { x: 28, y: 22, w: 324, d: 412, label: '작가', cls: 'g' },
    { x: 440, y: 22, w: 682, d: 412, label: 'Docdall 서버 · Vercel', cls: 'g' },
    { x: 1202, y: 22, w: 310, d: 412, label: '외부 서비스', cls: 'o' },
  ];
  const NODES = {
    web:   { x: 50,   y: 40,  w: 280, d: 160, name: '편집실',         sub: ['웹 브라우저'],               icon: 'web' },
    tg:    { x: 50,   y: 256, w: 280, d: 160, name: '텔레그램 대화방', sub: ['휴대폰 · PC'],               icon: 'telegram' },
    guard: { x: 462,  y: 40,  w: 206, d: 376, name: '출입 확인',       sub: ['초대 코드 · 비밀값', '횟수 제한'], icon: 'shield' },
    ai:    { x: 790,  y: 40,  w: 310, d: 88,  name: 'AI 편집자·독자',  sub: ['질문 · 피드백 · 표지'],      icon: 'ai' },
    bot:   { x: 790,  y: 184, w: 310, d: 88,  name: '텔레그램 봇',     sub: ['대화 · 아침 9시 알림'],      icon: 'bot' },
    log:   { x: 790,  y: 328, w: 310, d: 88,  name: '기록 저장',       sub: ['동의한 작가의 책만'],        icon: 'log' },
    claude:{ x: 1224, y: 40,  w: 266, d: 88,  name: 'Claude',         sub: ['글을 읽고 묻기'],          icon: 'claude' },
    gemini:{ x: 1224, y: 184, w: 266, d: 88,  name: 'Gemini',         sub: ['표지 그림'],                 icon: 'gemini' },
    db:    { x: 1224, y: 328, w: 266, d: 88,  name: 'Supabase',       sub: ['책 · 대화 저장소'],          icon: 'supabase' },
  };
  // pts: 판 위의 점들. 끝점은 블록 가장자리. label은 [글, x, y]
  const LINKS = {
    web_guard: { pts: [[330, 120], [454, 120]], label: ['글 · 답', 392, 106] },
    tg_guard:  { pts: [[330, 336], [454, 336]], label: ['메시지', 392, 322] },
    guard_ai:  { pts: [[668, 84], [782, 84]] },
    guard_bot: { pts: [[668, 228], [782, 228]] },
    guard_log: { pts: [[668, 372], [782, 372]] },
    bot_ai:    { pts: [[900, 184], [900, 130]] },
    bot_log:   { pts: [[900, 272], [900, 303]] },
    ai_claude: { pts: [[1100, 84], [1216, 84]], label: ['기획서', 1156, 70] },
    ai_gemini: { pts: [[1100, 112], [1160, 112], [1160, 228], [1216, 228]] },
    log_db:    { pts: [[1100, 372], [1216, 372]], label: ['저장', 1156, 358] },
  };
  // → 단계마다 요청이 지나는 길 (블록과 선을 번갈아)
  const ROUTES = {
    1: ['web', 'web_guard', 'guard', 'guard_ai', 'ai', 'ai_claude', 'claude'],
    2: ['web', 'web_guard', 'guard', 'guard_log', 'log', 'log_db', 'db'],
    3: ['tg', 'tg_guard', 'guard', 'guard_bot', 'bot', 'bot_ai', 'ai', 'ai_claude', 'claude'],
  };
  const LIFT = 22; // 블록 높이

  /* ── 로고·그림 (48×48 칸) ───────────────────── */
  const tile = (c, inner) => `<rect width="48" height="48" rx="12" fill="${c}"/>${inner}`;
  const line = d => `<path d="${d}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
  const ICONS = {
    web: tile('#3E8E7E', line('M10 12h28v24H10zM10 19h28') + line('M17 30l9-5')),
    telegram: '<circle cx="24" cy="24" r="24" fill="#2AABEE"/><path d="M10 23.6 36 13.4c1.3-.5 2.4.3 2 2l-4.3 20.2c-.3 1.4-1.2 1.8-2.4 1.1l-6.6-4.9-3.2 3.1c-.6.6-.9.8-1.6.8l.5-6.9 12.4-11.2c.6-.5-.1-.8-.8-.3L16.600 27 10.200 25c-1.4-.4-1.4-1.1-.2-1.400z" fill="#fff"/>',
    shield: tile('#3E8E7E', line('M24 9l12 4v10c0 8-5 13-12 16-7-3-12-8-12-16V13z') + line('M18.500 24l4 4 7.500-8')),
    ai: tile('#C9702F', '<text x="24" y="32" text-anchor="middle" font-size="23" font-weight="700" fill="#fff">AI</text>'),
    bot: tile('#3E8E7E', line('M11 20c0-4 2-6 6-6h14c4 0 6 2 6 6v8c0 4-2 6-6 6H17c-4 0-6-2-6-6zM24 14V8') + '<circle cx="19" cy="24" r="2.600" fill="#fff"/><circle cx="29" cy="24" r="2.600" fill="#fff"/>'),
    log: tile('#3E8E7E', line('M14 10h15l6 6v22H14zM20 23h9M20 30h9')),
    claude: `<g stroke="#D97757" stroke-width="4.600" stroke-linecap="round">${Array.from({ length: 11 }, (_, i) => { const a = i * 2 * Math.PI / 11 - .2, r = i % 2 ? 22 : 20; return `<path d="M24 24L${(24 + r * Math.cos(a)).toFixed(1)} ${(24 + r * Math.sin(a)).toFixed(1)}"/>`; }).join('')}</g>`,
    gemini: '<path d="M24 1c2 13.500 9.500 21 23 23-13.500 2-21 9.500-23 23-2-13.500-9.500-21-23-23 13.500-2 21-9.500 23-23z" fill="#5B8DEF"/>',
    supabase: '<path d="M27 3 8 27.500c-.8 1.100 0 2.500 1.300 2.500H23v15.500L41.500 21c.8-1.100 0-2.500-1.300-2.500H27z" fill="#3ECF8E"/>',
  };

  /* ── 투영: 판 위 (x, y)와 높이 z → 화면 ───────── */
  const AX = [1, .07], AY = [-.24, .93], O = [BOARD.d * .24 + 2, LIFT + 4];
  const P = (x, y, z = 0) => [O[0] + x * AX[0] + y * AY[0], O[1] + x * AX[1] + y * AY[1] - z];
  const str = p => p.map(v => v.toFixed(1)).join(',');
  const poly = (cls, pts) => `<polygon class="${cls}" points="${pts.map(str).join(' ')}"/>`;
  const onPlane = (x, y, z = 0) => { const [a, b] = P(x, y, z); return `matrix(${AX[0]} ${AX[1]} ${AY[0]} ${AY[1]} ${a.toFixed(1)} ${b.toFixed(1)})`; };
  const path = pts => 'M' + pts.map(p => str(P(...p))).join('L');
  const rect = (x, y, w, d, z = 0) => [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)];
  // 윗면·앞면·오른쪽 면을 가진 상자. top: 윗면 높이, bottom: 바닥 높이
  const slab = (x, y, w, d, top, bottom) =>
    poly('side r', [P(x + w, y, top), P(x + w, y + d, top), P(x + w, y + d, bottom), P(x + w, y, bottom)]) +
    poly('side', [P(x, y + d, top), P(x + w, y + d, top), P(x + w, y + d, bottom), P(x, y + d, bottom)]) +
    poly('top', rect(x, y, w, d, top));

  /* ── 그리기 ────────────────────────────────── */
  const { w: BW, d: BD, thick } = BOARD;
  const VW = Math.ceil(P(BW, 0)[0]) + 2, VH = Math.ceil(P(BW, BD)[1]) + thick + 4;
  let s = `<g class="board">${slab(0, 0, BW, BD, 0, -thick)}`;
  for (let x = 70; x < BW; x += 70) s += `<path class="gridline" d="${path([[x, 0], [x, BD]])}"/>`;
  for (let y = 70; y < BD; y += 70) s += `<path class="gridline" d="${path([[0, y], [BW, y]])}"/>`;
  s += '</g>';
  for (const z of ZONES) {
    s += `<g class="zone ${z.cls}">${poly('', rect(z.x, z.y, z.w, z.d))}<text transform="${onPlane(z.x + 4, z.y + z.d + 34)}">${z.label}</text></g>`;
  }
  for (const [id, l] of Object.entries(LINKS)) {
    const n = l.pts.length, [bx, by] = l.pts[n - 1], [ax, ay] = l.pts[n - 2];
    const k = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / k, uy = (by - ay) / k;
    const head = [[bx, by], [bx - ux * 15 - uy * 8, by - uy * 15 + ux * 8], [bx - ux * 15 + uy * 8, by - uy * 15 - ux * 8]].map(p => P(...p));
    const cut = [...l.pts.slice(0, -1), [bx - ux * 12, by - uy * 12]];
    s += `<g class="link" data-id="${id}"><path d="${path(cut)}"/>${poly('head', head)}`;
    if (l.label) s += `<text transform="${onPlane(l.label[1], l.label[2])}" text-anchor="middle">${l.label[0]}</text>`;
    s += '</g>';
  }
  s += '<g class="packet" id="archPacket"></g>';
  // 뒤쪽(y가 작은) 블록부터 그려야 앞 블록이 위에 온다
  for (const [id, b] of Object.entries(NODES).sort((a, c) => a[1].y - c[1].y || a[1].x - c[1].x)) {
    const base = b.y + b.d - 18 - (b.sub.length - 1) * 25;
    s += `<g class="node" data-id="${id}">${poly('shade', rect(b.x + 8, b.y + 8, b.w + 4, b.d + 6))}${slab(b.x, b.y, b.w, b.d, LIFT, 0)}` +
      `<g transform="${onPlane(b.x, b.y, LIFT)}"><text class="nm" x="20" y="${base - b.y - 28}">${b.name}</text>` +
      b.sub.map((t, i) => `<text class="sb" x="20" y="${base - b.y + i * 25}">${t}</text>`).join('') +
      `<g transform="translate(${b.w - 64} ${b.d > 100 ? 18 : 20})">${ICONS[b.icon]}</g></g></g>`;
  }
  host.innerHTML = `<svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="시스템 구성도: 작가의 편집실과 텔레그램 대화방에서 온 요청이 Docdall 서버의 출입 확인을 거쳐 AI 편집자·독자, 텔레그램 봇, 기록 저장으로 가고, 각각 Claude·Gemini·Supabase와 연결된다">${s}</svg>`;

  /* ── → 단계: 길 밝히기 + 점이 길을 따라 이동 ─────── */
  const svg = host.firstElementChild, packet = svg.querySelector('#archPacket');
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const slide = host.closest('.slide');
  let shown = -1;
  function show(step) {
    if (step === shown) return;
    shown = step;
    slide.querySelectorAll('.route').forEach(r => r.classList.toggle('now', +r.dataset.f === step)); // 지금 단계 설명만 밝게
    const on = ROUTES[step] || [];
    svg.classList.toggle('tracing', on.length > 0);
    svg.querySelectorAll('[data-id]').forEach(g => g.classList.toggle('on', on.includes(g.dataset.id)));
    packet.innerHTML = '';
    if (!on.length || calm) return;
    const pts = on.flatMap(id => LINKS[id] ? LINKS[id].pts : []);
    packet.innerHTML = `<circle r="9"><animateMotion dur="${(1.1 + on.length * .28).toFixed(1)}s" repeatCount="indefinite" path="${path(pts)}"/></circle>`;
  }
  const sync = () => show(Deck.current === slide ? Deck.frag : 0);
  Deck.on('change', sync);
  sync();
})();
