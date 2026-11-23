-- profiles.tool_layout (customizable tools, founder 2026-11-24): null by
-- default, an object of bounded size, and a user changes only their own.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', '71111111-1111-4111-8111-111111111111',
   'authenticated', 'authenticated', 'layout-a@rls.test'),
  ('00000000-0000-0000-0000-000000000000', '72222222-2222-4222-8222-222222222222',
   'authenticated', 'authenticated', 'layout-b@rls.test');
update public.profiles set status = 'active'
where id in ('71111111-1111-4111-8111-111111111111', '72222222-2222-4222-8222-222222222222');

select col_is_null('public', 'profiles', 'tool_layout', 'tool_layout is nullable');
select is(
  (select tool_layout from public.profiles where id = '71111111-1111-4111-8111-111111111111'),
  null::jsonb,
  'a new profile has no tool layout (the default)'
);
select throws_ok(
  $$ update public.profiles set tool_layout = '["a"]'::jsonb where id = '71111111-1111-4111-8111-111111111111' $$,
  '23514', null,
  'the check constraint rejects a layout that is not an object'
);
select throws_ok(
  $$ update public.profiles
       set tool_layout = jsonb_build_object('rail', (select string_agg(md5(i::text), '') from generate_series(1, 1000) i))
     where id = '71111111-1111-4111-8111-111111111111' $$,
  '23514', null,
  'the check constraint rejects an oversized layout'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"71111111-1111-4111-8111-111111111111","role":"authenticated"}';
select results_eq(
  $$ with u as (update public.profiles set tool_layout = '{"toolbar":[],"rail":["select"],"hidden":[]}'::jsonb
       where id = '71111111-1111-4111-8111-111111111111' returning 1)
     select count(*)::int from u $$,
  $$ values (1) $$,
  'user A changes their own tool layout'
);
select results_eq(
  $$ with u as (update public.profiles set tool_layout = '{}'::jsonb
       where id = '72222222-2222-4222-8222-222222222222' returning 1)
     select count(*)::int from u $$,
  $$ values (0) $$,
  'user A''s update of user B''s layout changes 0 rows'
);
select throws_ok(
  $$ update public.profiles set tool_layout = '{}'::jsonb, is_platform_admin = true
     where id = '71111111-1111-4111-8111-111111111111' $$,
  '42501', null,
  'a layout update cannot carry another column (is_platform_admin)'
);

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok(
  $$ update public.profiles set tool_layout = '{}'::jsonb where id = '72222222-2222-4222-8222-222222222222' $$,
  '42501', null,
  'anon cannot change any layout'
);

reset role;
select is(
  (select tool_layout from public.profiles where id = '72222222-2222-4222-8222-222222222222'),
  null::jsonb,
  'user B''s layout is unchanged'
);

select * from finish();
rollback;
