-- 보관 기간(처음 동의한 날부터 30일) 자동 삭제.
-- 동의 화면에 "30일 뒤 서버에서 삭제"라고 안내하므로, 이 작업을 꼭 설정해야 안내가 사실이 된다.
-- 사용법: schema.sql을 먼저 실행한 뒤, SQL Editor에 이 파일 전체를 붙여 넣고 Run.
--
-- 주의
--  * 삭제되면 대화·기획서 기록이 모두 사라진다. 분석에 필요한 자료는 30일이 지나기 전에 내려받아 둘 것.
--  * pg_cron 확장이 켜져 있어야 한다. 아래 줄에서 오류가 나면 Supabase 대시보드의
--    Database → Extensions에서 pg_cron을 켠 뒤 다시 실행한다.

create extension if not exists pg_cron;

-- 같은 이름의 작업이 이미 있으면 먼저 지우고 다시 만든다(여러 번 실행해도 안전).
select cron.unschedule(jobid) from cron.job where jobname = 'docdall-retention-30d';

-- 매일 새벽 3시(UTC)에, 처음 동의한 지 30일이 지난 참여자의 기록을 지운다.
-- sessions 행을 지우면 events·snapshots도 함께 지워진다(on delete cascade).
select cron.schedule(
  'docdall-retention-30d',
  '0 3 * * *',
  $$delete from public.sessions where consent_at < now() - interval '30 days'$$
);

-- 확인용: 예약된 작업 목록
-- select jobid, jobname, schedule, command from cron.job;
