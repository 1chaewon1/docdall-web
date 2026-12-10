-- Docdall 편집실 연구용 기록 저장소.
-- 사용법: Supabase 프로젝트 → SQL Editor → New query에 이 파일 전체를 붙여 넣고 Run.
-- 여러 번 실행해도 안전하도록 if not exists / or replace로 썼다.

-- 1) 참여자(동의한 브라우저 하나). 이 행을 지우면 아래 기록이 함께 지워진다.
create table if not exists public.sessions (
  session_id      text primary key,
  consent_version text not null,
  consent_at      timestamptz not null default now()
);

-- 2) 짧은 사건 기록(오류 등)
create table if not exists public.events (
  id         bigint generated always as identity primary key,
  session_id text not null references public.sessions(session_id) on delete cascade,
  book_id    text,
  type       text not null,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_session_idx on public.events (session_id, created_at);

-- 3) 책 한 권의 현재 전체 상태(대화·기획서 전문 포함). 저장할 때마다 같은 행을 덮어쓴다.
create table if not exists public.snapshots (
  session_id text not null references public.sessions(session_id) on delete cascade,
  book_id    text not null,
  state      jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (session_id, book_id)
);

-- 4) 작가별 텔레그램 연결. 전화번호는 저장하지 않고 봇이 확인한 chat_id만 저장한다.
create table if not exists public.telegram_connections (
  session_id      text not null references public.sessions(session_id) on delete cascade,
  book_id         text not null,
  role            text not null default 'editor' check (role in ('editor', 'fan')),
  legacy_pair     boolean not null default false,
  connection_code text not null unique,
  chat_id         text,
  status          text not null default 'pending' check (status in ('pending', 'connected')),
  created_at      timestamptz not null default now(),
  connected_at    timestamptz,
  updated_at      timestamptz not null default now(),
  consent_version text,                        -- 연결할 때 동의한 텔레그램 동의 문구 버전
  consent_at      timestamptz,
  active_update_id bigint not null default 0,  -- 마지막으로 처리한 /editor·/fan 명령의 텔레그램 update_id(빠른 연속 전환 순서 보장)
  primary key (session_id, book_id, role)
);
-- 이미 표를 만든 경우를 위한 추가(여러 번 실행해도 안전, 기존 데이터는 그대로)
alter table public.telegram_connections add column if not exists consent_version text;
alter table public.telegram_connections add column if not exists consent_at timestamptz;
alter table public.telegram_connections add column if not exists active_update_id bigint not null default 0;
alter table public.telegram_connections add column if not exists legacy_pair boolean not null default false;
create index if not exists telegram_connections_code_idx on public.telegram_connections (connection_code, status);
create index if not exists telegram_connections_chat_idx on public.telegram_connections (chat_id, status);

-- 4-1) 텔레그램 대화 기록과 일정 변경 요청. 웹 저장(snapshots 덮어쓰기)과 분리해 사라지지 않게 한다.
--      kind: author(작가가 보낸 말) / editor / fan(AI 답) / schedule_shift(일정 미루기 요청)
--      status: schedule_shift만 사용 — pending(확인 대기) / confirmed(작가 확인, 웹 반영 전) / applied(웹 반영됨) / cancelled
create table if not exists public.telegram_events (
  id         bigint generated always as identity primary key,
  session_id text not null references public.sessions(session_id) on delete cascade,
  book_id    text not null,
  role       text not null check (role in ('editor', 'fan')),
  chat_id    text not null,
  kind       text not null check (kind in ('author', 'editor', 'fan', 'schedule_shift')),
  text       text not null default '',
  days       int,
  status     text check (status in ('pending', 'confirmed', 'applied', 'cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists telegram_events_book_idx on public.telegram_events (session_id, book_id, created_at desc);

-- 4) 보안: 화면(브라우저)에서는 어떤 표도 읽거나 쓸 수 없게 막는다. 서버 함수만 비밀 키로 접근한다.
alter table public.sessions  enable row level security;
alter table public.events    enable row level security;
alter table public.snapshots enable row level security;
alter table public.telegram_connections enable row level security;
alter table public.telegram_events enable row level security;
revoke all on public.sessions, public.events, public.snapshots, public.telegram_connections, public.telegram_events from anon, authenticated;

-- 5) 책별 진행 현황 (확정 시각·쓰기 시작 시각은 state 안에 들어 있다)
create or replace view public.v_book_progress with (security_invoker = true) as
select
  s.session_id,
  s.book_id,
  s.updated_at,
  s.state->>'phase'                                         as phase,
  coalesce((s.state->>'locked')::boolean, false)            as locked,
  (s.state->>'turns')::int                                  as turns,
  to_timestamp(nullif((s.state->>'created')::bigint, 0) / 1000.0)   as book_created_at,
  to_timestamp(nullif((s.state->>'lockedAt')::bigint, 0) / 1000.0)   as locked_at,
  to_timestamp(nullif((s.state->'write'->>'startedAt')::bigint, 0) / 1000.0) as write_started_at,
  s.state->'write'->>'chapter'                              as write_chapter,
  s.state->'write'->>'plannedDate'                          as write_planned_date,
  coalesce(jsonb_array_length(s.state->'stats'->'picked'), 0) as picked_count,
  coalesce(jsonb_array_length(s.state->'stats'->'edited'), 0) as edited_count
from public.snapshots s;

-- 6) 성공 지표 요약 (한 줄)
--    * 완성률: 확정한 책 / 시작한 책(phase가 welcome이 아닌 책)
--    * 첫 집필 시작률: 확정한 지 7일이 지난 책 중, 확정 후 7일 안에 '첫 글을 썼어요'를 누른 책의 비율
--    * 자기 말 수정률(근사치): 고쳐 쓴 칸 수 / (AI 제안을 고른 수 + AI가 요약해 준 칸 수). 칸 수 정의가 달라질 수 있어 참고용
create or replace view public.v_metric_summary with (security_invoker = true) as
with p as (select * from public.v_book_progress),
started as (select * from p where phase is not null and phase <> 'welcome'),
eligible as (select * from p where locked and locked_at is not null and locked_at <= now() - interval '7 days')
select
  (select count(*) from started)                                                  as started_books,
  (select count(*) from started where locked)                                     as confirmed_books,
  round(100.0 * (select count(*) from started where locked) / nullif((select count(*) from started), 0), 1) as completion_rate_pct,
  (select count(*) from eligible)                                                 as eligible_for_7day,
  (select count(*) from eligible where write_started_at is not null and write_started_at <= locked_at + interval '7 days') as wrote_within_7day,
  round(100.0 * (select count(*) from eligible where write_started_at is not null and write_started_at <= locked_at + interval '7 days')
        / nullif((select count(*) from eligible), 0), 1)                          as first_write_rate_pct,
  (select sum(edited_count) from started)                                         as edited_fields,
  (select sum(picked_count) from started)                                         as picked_suggestions;

-- 7) 중도 이탈 지점: 확정하지 못한 책이 마지막으로 머문 단계별 개수
create or replace view public.v_dropoff with (security_invoker = true) as
select phase, count(*) as books
from public.v_book_progress
where not locked and phase is not null and phase <> 'welcome'
group by phase
order by books desc;

revoke all on public.v_book_progress, public.v_metric_summary, public.v_dropoff from anon, authenticated;

-- 8) 서버 함수(service_role)가 기록 표를 읽고 쓸 수 있게 권한을 준다.
--    새 프로젝트에서는 표를 만들어도 이 권한이 자동으로 붙지 않아, 빠뜨리면 저장이 403(42501)으로 거절된다.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.sessions, public.events, public.snapshots, public.telegram_connections, public.telegram_events to service_role;
grant usage, select on all sequences in schema public to service_role;
