-- Security + performance advisor fixes (Dec 10 2026).
-- rls_auto_enable is the ensure_rls event-trigger function; nobody should call it over the API.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Covering indexes for foreign keys flagged by the linter.
create index if not exists social_bans_by_idx           on ludo_private.social_bans (by);
create index if not exists announcements_author_idx     on public.announcements (author);
create index if not exists dm_messages_snap_id_idx      on public.dm_messages (snap_id);
create index if not exists licenses_game_id_idx         on public.licenses (game_id);
create index if not exists snaps_recipient_idx          on public.snaps (recipient);
create index if not exists social_reports_handled_by_idx on public.social_reports (handled_by);
create index if not exists social_reports_reporter_idx  on public.social_reports (reporter);
create index if not exists social_reports_target_idx    on public.social_reports (target);
