-- A "status" announcement type (service status, maintenance in progress, back up again).
alter table public.announcements drop constraint announcements_severity_check;
alter table public.announcements add constraint announcements_severity_check check (severity in ('info', 'general', 'status', 'critical'));
