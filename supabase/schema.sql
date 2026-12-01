-- English Class — Supabase schema
-- Run this once in Supabase Dashboard → SQL Editor → New query → Run.

create extension if not exists pgcrypto;

-- ───────────── Tables ─────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'student' check (role in ('teacher', 'student')),
  created_at timestamptz not null default now()
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, student_id)
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  intro text not null default '',
  items jsonb not null default '[]'::jsonb,   -- [{marathi, english, note}]
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.tests (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  questions jsonb not null default '[]'::jsonb, -- [{type, prompt, marathi, options, answer}]
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  answers jsonb not null default '[]'::jsonb,  -- [{given, correct}]
  score numeric not null default 0,
  total int not null default 0,
  teacher_note text not null default '',
  created_at timestamptz not null default now()
);

-- ───────────── Profile on sign-up ─────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    case when new.raw_user_meta_data->>'role' = 'teacher' then 'teacher' else 'student' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Helper functions (bypass RLS safely) ─────────────
create or replace function public.is_class_teacher(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from classes where id = cid and teacher_id = auth.uid());
$$;

create or replace function public.is_class_member(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from class_members where class_id = cid and student_id = auth.uid());
$$;

create or replace function public.shares_class(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from classes c
    left join class_members m on m.class_id = c.id
    where (c.teacher_id = auth.uid() and m.student_id = other)
       or (m.student_id = auth.uid() and c.teacher_id = other)
  );
$$;

create or replace function public.test_class(tid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select class_id from tests where id = tid;
$$;

-- Student joins a class with the teacher's code
create or replace function public.join_class(p_code text)
returns public.classes language plpgsql security definer set search_path = public as $$
declare c public.classes;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into c from classes where upper(code) = upper(trim(p_code));
  if not found then raise exception 'No class found with that code'; end if;
  if c.teacher_id = auth.uid() then raise exception 'You are the teacher of this class'; end if;
  insert into class_members (class_id, student_id) values (c.id, auth.uid())
  on conflict do nothing;
  return c;
end $$;

-- ───────────── Row Level Security ─────────────
alter table public.profiles      enable row level security;
alter table public.classes       enable row level security;
alter table public.class_members enable row level security;
alter table public.lessons       enable row level security;
alter table public.tests         enable row level security;
alter table public.attempts      enable row level security;

-- profiles
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select
  using (id = auth.uid() or public.shares_class(id));
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- classes
drop policy if exists "classes read" on public.classes;
create policy "classes read" on public.classes for select
  using (teacher_id = auth.uid() or public.is_class_member(id));
drop policy if exists "classes insert" on public.classes;
create policy "classes insert" on public.classes for insert
  with check (teacher_id = auth.uid()
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher'));
drop policy if exists "classes update" on public.classes;
create policy "classes update" on public.classes for update using (teacher_id = auth.uid());
drop policy if exists "classes delete" on public.classes;
create policy "classes delete" on public.classes for delete using (teacher_id = auth.uid());

-- class_members
drop policy if exists "members read" on public.class_members;
create policy "members read" on public.class_members for select
  using (student_id = auth.uid() or public.is_class_teacher(class_id));
drop policy if exists "members delete" on public.class_members;
create policy "members delete" on public.class_members for delete
  using (student_id = auth.uid() or public.is_class_teacher(class_id));

-- lessons
drop policy if exists "lessons read" on public.lessons;
create policy "lessons read" on public.lessons for select
  using (public.is_class_teacher(class_id) or public.is_class_member(class_id));
drop policy if exists "lessons write" on public.lessons;
create policy "lessons write" on public.lessons for all
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));

-- tests
drop policy if exists "tests read" on public.tests;
create policy "tests read" on public.tests for select
  using (public.is_class_teacher(class_id) or (published and public.is_class_member(class_id)));
drop policy if exists "tests write" on public.tests;
create policy "tests write" on public.tests for all
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));

-- attempts
drop policy if exists "attempts read" on public.attempts;
create policy "attempts read" on public.attempts for select
  using (student_id = auth.uid() or public.is_class_teacher(public.test_class(test_id)));
drop policy if exists "attempts insert" on public.attempts;
create policy "attempts insert" on public.attempts for insert
  with check (student_id = auth.uid()
    and public.is_class_member(public.test_class(test_id))
    and exists (select 1 from public.tests t where t.id = test_id and t.published));
drop policy if exists "attempts teacher update" on public.attempts;
create policy "attempts teacher update" on public.attempts for update
  using (public.is_class_teacher(public.test_class(test_id)));
drop policy if exists "attempts teacher delete" on public.attempts;
create policy "attempts teacher delete" on public.attempts for delete
  using (public.is_class_teacher(public.test_class(test_id)));

grant execute on function public.join_class(text) to authenticated;
