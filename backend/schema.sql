-- Apply once to a dedicated Supabase project. Keep the bucket PRIVATE.
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 100),
  category text not null check (category in ('talk','leaks','random')),
  object_path text unique not null,
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  mime_type text not null check (mime_type in ('video/mp4','video/quicktime','video/webm')),
  created_at timestamptz not null default now(),
  check (object_path ~ ('^' || category || '/[0-9a-f-]+\.(mp4|mov|webm)$'))
);
create index videos_category_created_idx on public.videos(category, created_at desc);
alter table public.videos enable row level security;
revoke all on public.videos from anon;
grant select, insert, delete on public.videos to authenticated;
revoke update on public.videos from authenticated;

-- app_metadata can only be assigned by the trusted administrative API.
create policy "members read videos" on public.videos for select to authenticated
  using (((select auth.jwt())->'app_metadata'->>'club_role') in ('viewer','admin'));
create policy "admin inserts videos" on public.videos for insert to authenticated
  with check (((select auth.jwt())->'app_metadata'->>'club_role') = 'admin');
create policy "admin deletes videos" on public.videos for delete to authenticated
  using (((select auth.jwt())->'app_metadata'->>'club_role') = 'admin');

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('club-videos','club-videos',false,52428800,array['video/mp4','video/quicktime','video/webm']);
create policy "members read club media" on storage.objects for select to authenticated
  using (bucket_id='club-videos' and ((select auth.jwt())->'app_metadata'->>'club_role') in ('viewer','admin'));
create policy "admin uploads club media" on storage.objects for insert to authenticated
  with check (bucket_id='club-videos' and ((select auth.jwt())->'app_metadata'->>'club_role')='admin'
    and (storage.foldername(name))[1] in ('talk','leaks','random'));
create policy "admin deletes club media" on storage.objects for delete to authenticated
  using (bucket_id='club-videos' and ((select auth.jwt())->'app_metadata'->>'club_role')='admin');
