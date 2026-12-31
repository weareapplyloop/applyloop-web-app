begin;

-- Allow 'message' notifications in client_notifications
alter table public.client_notifications
  drop constraint if exists client_notifications_type_check;

alter table public.client_notifications
  add constraint client_notifications_type_check
  check (
    type in (
      'application_created',
      'application_status',
      'feedback',
      'message',
      'system'
    )
  );

-- General staff / applicant notifications table (direct messages, escalations, updates)
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null default 'message'
    check (
      type in (
        'message',
        'feedback',
        'application',
        'escalation',
        'system'
      )
    ),
  title text not null
    check (char_length(btrim(title)) between 1 and 200),
  message text not null
    check (char_length(btrim(message)) between 1 and 3000),
  href text,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_notifications_user_created_idx
  on public.user_notifications(user_id, created_at desc);

create index if not exists user_notifications_user_unread_idx
  on public.user_notifications(user_id, read_at, created_at desc);

alter table public.user_notifications enable row level security;

revoke all on public.user_notifications from anon;

drop policy if exists "Users can view their own notifications" on public.user_notifications;
create policy "Users can view their own notifications"
  on public.user_notifications
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can mark their own notifications read" on public.user_notifications;
create policy "Users can mark their own notifications read"
  on public.user_notifications
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

commit;
