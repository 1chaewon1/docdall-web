-- 서버 함수(service_role)가 기록 표를 읽고 쓸 수 있게 권한을 준다.
-- 증상: Vercel 로그에 "supabase POST sessions 403 {"code":"42501" ... Grant the required privileges" 가 찍힐 때.
-- 새 Supabase 프로젝트는 표를 만들어도 서버용 역할에 권한이 자동으로 붙지 않을 수 있어서, 명시적으로 준다.
-- 여러 번 실행해도 안전하다. (같은 내용이 schema.sql 끝에도 들어 있다)

grant usage on schema public to service_role;
grant select, insert, update, delete on public.sessions, public.events, public.snapshots to service_role;
-- 텔레그램 표(schema.sql 4·4-1)를 만든 뒤에 실행
grant select, insert, update, delete on public.telegram_connections, public.telegram_events to service_role;
grant usage, select on all sequences in schema public to service_role;
