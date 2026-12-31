alter table public.clients
  add column if not exists allow_static_resume boolean not null default false;
