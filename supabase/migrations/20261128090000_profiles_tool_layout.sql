-- Customizable tools (founder 2026-11-24): the user's toolbar and rail layout
-- on their profile, so it follows them to another computer.
--
-- The app validates and normalizes the value (unknown ids dropped); the
-- database only keeps it an object of a bounded size. A user may change their
-- own layout: profiles_update_self limits the rows, the column grant the
-- columns (name, theme and tool_layout). Null: the default layout.

alter table public.profiles
  add column tool_layout jsonb;

alter table public.profiles
  add constraint profiles_tool_layout_check
  check (tool_layout is null or (jsonb_typeof(tool_layout) = 'object' and pg_column_size(tool_layout) <= 16384));

comment on column public.profiles.tool_layout is 'Toolbar and rail layout (item order per surface, hidden items); null = default. Writable by the user for their own row.';

grant update (tool_layout) on public.profiles to authenticated;
