-- Ruft die Website alle 10 Minuten auf, damit der Bot pünktlich ans Briefing erinnert (24 und 2 Stunden vor dem Start)
-- und die Rennleitung 1 Stunde vorher die Liste bekommt. GitHub Actions startet zu unregelmäßig dafür.
-- Einmal im SQL Editor von Supabase ausführen. Noch einmal ausführen schadet nicht, der Zeitplan wird nur ersetzt.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'liga-takt',
  '*/10 * * * *',
  $$ select net.http_get(url := 'https://darklineperformance.de/api/liga?r=takt', timeout_milliseconds := 60000) $$
);

-- Abschalten:   select cron.unschedule('liga-takt');
-- Letzte Läufe: select status, start_time from cron.job_run_details order by start_time desc limit 10;
