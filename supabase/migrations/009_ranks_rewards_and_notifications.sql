-- Did I Like That? — ranks, contribution points, recommendation thank-yous, and in-app notifications.
-- Run this entire file once in the Supabase SQL Editor on an existing database
-- after 008_friend_invites_and_suggestions.sql.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, friendships, or groups.
-- Points are awarded only by triggers and SECURITY DEFINER functions. Clients cannot write the ledger.
-- To tweak values later, update private.reward_settings and private.rank_thresholds, then run:
--   select private.backfill_rewards();

create schema if not exists private;

create table if not exists private.reward_settings (
  id integer primary key default 1 check (id = 1),
  dish_log integer not null default 8,
  dish_note_bonus integer not null default 4,
  dish_note_min_length integer not null default 20,
  restaurant_add integer not null default 6,
  restaurant_first_bonus integer not null default 10,
  restaurant_note_bonus integer not null default 2,
  restaurant_note_min_length integer not null default 20,
  rec_send integer not null default 2,
  rec_tried_loved_recommender integer not null default 35,
  rec_tried_liked_recommender integer not null default 20,
  rec_tried_skip_recommender integer not null default 5,
  rec_tried_loved_friend integer not null default 15,
  rec_tried_liked_friend integer not null default 8,
  rec_tried_skip_friend integer not null default 3,
  thank_you_recommender integer not null default 3,
  thank_you_friend integer not null default 1,
  daily_dish_cap integer not null default 40,
  daily_restaurant_cap integer not null default 18,
  daily_rec_send_cap integer not null default 10,
  dish_diminishing_after integer not null default 3
);

insert into private.reward_settings (id) values (1)
on conflict (id) do nothing;

create table if not exists private.rank_thresholds (
  rank text primary key,
  min_points integer not null,
  constraint rank_thresholds_rank_check check (rank in ('Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend'))
);

insert into private.rank_thresholds (rank, min_points) values
  ('Taster', 40),
  ('Regular', 120),
  ('Foodie', 280),
  ('Connoisseur', 500),
  ('Critic', 750),
  ('DILT Legend', 1000)
on conflict (rank) do update set min_points = excluded.min_points;

alter table public.profiles add column if not exists points integer;
alter table public.profiles add column if not exists rank text;
update public.profiles set points = 0 where points is null;
alter table public.profiles alter column points set default 0;
alter table public.profiles alter column rank set default null;
alter table public.profiles alter column points set not null;
alter table public.profiles alter column rank drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_points_nonnegative') then
    alter table public.profiles add constraint profiles_points_nonnegative check (points >= 0);
  end if;
  alter table public.profiles drop constraint if exists profiles_rank_check;
  alter table public.profiles
    add constraint profiles_rank_check check (
      rank is null or rank in ('Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend')
    );
end $$;

alter table public.dish_entries add column if not exists matched_recommendation_id uuid references public.recommendations (id) on delete set null;
alter table public.dish_entries add column if not exists matched_group_recommendation_id uuid references public.group_recommendations (id) on delete set null;
alter table public.dish_entries add column if not exists recommender_id uuid references public.profiles (id) on delete set null;
alter table public.dish_entries add column if not exists thanked_at timestamptz;

create table if not exists public.point_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  reason text not null,
  source_type text not null,
  source_id uuid,
  awarded_on date not null default ((timezone('utc', now()))::date),
  created_at timestamptz not null default now(),
  constraint point_ledger_reason_check check (reason in (
    'dish_log', 'dish_note', 'restaurant_add', 'rec_send', 'rec_tried', 'thank_you', 'reversal'
  )),
  constraint point_ledger_source_type_check check (source_type in (
    'dish', 'restaurant', 'recommendation', 'group_recommendation', 'thank_you'
  ))
);

create unique index if not exists point_ledger_award_unique
  on public.point_ledger (user_id, reason, source_type, source_id)
  where reason <> 'reversal' and source_id is not null;

create index if not exists point_ledger_user_day_idx
  on public.point_ledger (user_id, awarded_on, reason);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  actor_id uuid references public.profiles (id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_kind_check check (kind in (
    'rec_tried', 'kudos', 'rank_up', 'friend_accepted', 'invite_accepted', 'group_join_accepted'
  )),
  constraint notifications_title_length check (char_length(btrim(title)) between 1 and 140),
  constraint notifications_body_length check (char_length(body) <= 280)
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;
create index if not exists dish_entries_matched_recommendation_idx
  on public.dish_entries (matched_recommendation_id);
create index if not exists dish_entries_matched_group_recommendation_idx
  on public.dish_entries (matched_group_recommendation_id);

create or replace function private.reward_settings_row()
returns private.reward_settings
language sql
stable
security definer
set search_path = ''
as $$
  select * from private.reward_settings where id = 1;
$$;

create or replace function private.rank_for_points(p_points integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.rank
  from private.rank_thresholds t
  where t.min_points <= greatest(coalesce(p_points, 0), 0)
  order by t.min_points desc
  limit 1;
$$;

create or replace function private.refresh_profile_points(p_user_id uuid, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
  next_rank text;
  previous_rank text;
  display text;
begin
  if p_user_id is null then
    return;
  end if;

  select coalesce(sum(l.amount), 0) into total
  from public.point_ledger l
  where l.user_id = p_user_id;

  if total < 0 then
    total := 0;
  end if;

  next_rank := private.rank_for_points(total);

  select p.rank, p.display_name into previous_rank, display
  from public.profiles p
  where p.id = p_user_id;

  update public.profiles
  set points = total,
      rank = next_rank
  where id = p_user_id;

  if p_notify
     and next_rank is not null
     and previous_rank is distinct from next_rank
     and (
       previous_rank is null
       or (
         select t.min_points from private.rank_thresholds t where t.rank = next_rank
       ) > (
         select t.min_points from private.rank_thresholds t where t.rank = previous_rank
       )
     ) then
    insert into public.notifications (user_id, kind, title, body, payload)
    values (
      p_user_id,
      'rank_up',
      'You reached ' || next_rank,
      'Keep logging dishes and recommending the ones worth repeating.',
      jsonb_build_object('rank', next_rank, 'points', total)
    );
  end if;
end;
$$;

create or replace function private.award_points(
  p_user_id uuid,
  p_amount integer,
  p_reason text,
  p_source_type text,
  p_source_id uuid,
  p_awarded_on date,
  p_notify boolean default true
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted integer := 0;
begin
  if p_user_id is null or p_amount is null or p_amount = 0 then
    return 0;
  end if;

  insert into public.point_ledger (user_id, amount, reason, source_type, source_id, awarded_on)
  values (p_user_id, p_amount, p_reason, p_source_type, p_source_id, coalesce(p_awarded_on, (timezone('utc', now()))::date))
  on conflict (user_id, reason, source_type, source_id)
    where reason <> 'reversal' and source_id is not null
  do nothing;

  get diagnostics inserted = row_count;
  if inserted > 0 then
    perform private.refresh_profile_points(p_user_id, p_notify);
  end if;
  return inserted;
end;
$$;

create or replace function private.reverse_source_points(
  p_source_type text,
  p_source_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec record;
begin
  if p_source_id is null then
    return;
  end if;

  for rec in
    select l.user_id, sum(l.amount) as amount
    from public.point_ledger l
    where l.source_type = p_source_type
      and l.source_id = p_source_id
      and l.reason <> 'reversal'
    group by l.user_id
  loop
    if rec.amount <> 0 and not exists (
      select 1
      from public.point_ledger x
      where x.user_id = rec.user_id
        and x.reason = 'reversal'
        and x.source_type = p_source_type
        and x.source_id = p_source_id
    ) then
      insert into public.point_ledger (user_id, amount, reason, source_type, source_id, awarded_on)
      values (
        rec.user_id,
        -rec.amount,
        'reversal',
        p_source_type,
        p_source_id,
        (timezone('utc', now()))::date
      );
      perform private.refresh_profile_points(rec.user_id, p_notify);
    end if;
  end loop;
end;
$$;

create or replace function private.day_points(p_user_id uuid, p_reason text, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.amount), 0)::integer
  from public.point_ledger l
  where l.user_id = p_user_id
    and l.reason = p_reason
    and l.awarded_on = p_day
    and l.amount > 0;
$$;

create or replace function private.dishes_logged_on(p_user_id uuid, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.point_ledger l
  where l.user_id = p_user_id
    and l.reason = 'dish_log'
    and l.awarded_on = p_day
    and l.amount > 0;
$$;

create or replace function private.notify_user(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_actor_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.notifications (user_id, kind, title, body, actor_id, payload)
  values (p_user_id, p_kind, left(p_title, 140), left(coalesce(p_body, ''), 280), p_actor_id, coalesce(p_payload, '{}'::jsonb));
end;
$$;

create or replace function private.find_clear_recommendation(
  p_user_id uuid,
  p_restaurant_id uuid,
  p_dish_name text
)
returns table (
  kind text,
  recommendation_id uuid,
  recommender_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with candidates as (
    select
      'direct'::text as kind,
      r.id as recommendation_id,
      r.from_user_id as recommender_id,
      r.created_at
    from public.recommendations r
    where r.to_user_id = p_user_id
      and r.restaurant_id = p_restaurant_id
      and lower(btrim(r.dish_name)) = lower(btrim(p_dish_name))
      and r.from_user_id <> p_user_id
    union all
    select
      'group'::text,
      g.id,
      g.from_user_id,
      g.created_at
    from public.group_recommendations g
    join public.group_members m
      on m.group_id = g.group_id
     and m.user_id = p_user_id
     and m.status = 'approved'
    join public.groups grp on grp.id = g.group_id
    where g.restaurant_id = p_restaurant_id
      and lower(btrim(g.dish_name)) = lower(btrim(p_dish_name))
      and g.from_user_id <> p_user_id
      and grp.archived_at is null
  )
  select c.kind, c.recommendation_id, c.recommender_id
  from candidates c
  order by c.created_at desc, c.recommendation_id
  limit 1;
$$;

create or replace function private.apply_recommendation_match(
  p_dish public.dish_entries,
  p_kind text,
  p_recommendation_id uuid,
  p_recommender_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awards record;
  friend_name text;
  verb text;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
begin
  if p_dish.recommender_id is not null then
    return;
  end if;
  if p_recommender_id is null or p_recommender_id = p_dish.user_id then
    return;
  end if;

  settings := private.reward_settings_row();
  awards := case p_dish.verdict
    when 'loved' then (settings.rec_tried_loved_recommender, settings.rec_tried_loved_friend)
    when 'liked' then (settings.rec_tried_liked_recommender, settings.rec_tried_liked_friend)
    else (settings.rec_tried_skip_recommender, settings.rec_tried_skip_friend)
  end;

  update public.dish_entries
  set matched_recommendation_id = case when p_kind = 'direct' then p_recommendation_id else null end,
      matched_group_recommendation_id = case when p_kind = 'group' then p_recommendation_id else null end,
      recommender_id = p_recommender_id
  where id = p_dish.id
    and recommender_id is null;

  perform private.award_points(
    p_recommender_id,
    awards.recommender,
    'rec_tried',
    'dish',
    p_dish.id,
    awarded_on,
    p_notify
  );
  perform private.award_points(
    p_dish.user_id,
    awards.friend,
    'rec_tried',
    'dish',
    p_dish.id,
    awarded_on,
    p_notify
  );

  if p_notify then
    select p.display_name into friend_name from public.profiles p where p.id = p_dish.user_id;
    verb := case p_dish.verdict
      when 'loved' then 'loved it'
      when 'liked' then 'liked it'
      else 'tried it'
    end;
    perform private.notify_user(
      p_recommender_id,
      'rec_tried',
      coalesce(friend_name, 'A friend') || ' tried your ' || p_dish.dish_name || ' and ' || verb,
      '',
      p_dish.user_id,
      jsonb_build_object(
        'dish_entry_id', p_dish.id,
        'restaurant_id', p_dish.restaurant_id,
        'dish_name', p_dish.dish_name,
        'verdict', p_dish.verdict
      )
    );
  end if;
end;
$$;

create or replace function private.award_dish_log(p_dish public.dish_entries, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
  amount integer;
  already integer;
  logged integer;
  match record;
begin
  settings := private.reward_settings_row();
  amount := settings.dish_log;
  if char_length(btrim(coalesce(p_dish.notes, ''))) >= settings.dish_note_min_length then
    amount := amount + settings.dish_note_bonus;
  end if;

  logged := private.dishes_logged_on(p_dish.user_id, awarded_on);
  if logged >= settings.dish_diminishing_after then
    amount := amount / 2;
  end if;

  already := private.day_points(p_dish.user_id, 'dish_log', awarded_on)
    + private.day_points(p_dish.user_id, 'dish_note', awarded_on);
  amount := least(amount, greatest(settings.daily_dish_cap - already, 0));

  perform private.award_points(p_dish.user_id, amount, 'dish_log', 'dish', p_dish.id, awarded_on, p_notify);

  select * into match
  from private.find_clear_recommendation(p_dish.user_id, p_dish.restaurant_id, p_dish.dish_name);

  if match.recommendation_id is not null then
    perform private.apply_recommendation_match(p_dish, match.kind, match.recommendation_id, match.recommender_id, p_notify);
  end if;
end;
$$;

create or replace function private.award_restaurant_add(p_restaurant public.restaurants, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_restaurant.created_at))::date;
  amount integer;
  already integer;
  first_in_dilt boolean;
begin
  if p_restaurant.created_by is null then
    return;
  end if;

  settings := private.reward_settings_row();
  amount := settings.restaurant_add;

  select not exists (
    select 1
    from public.restaurants r
    where r.id <> p_restaurant.id
      and lower(btrim(r.name)) = lower(btrim(p_restaurant.name))
      and lower(btrim(r.city)) = lower(btrim(p_restaurant.city))
      and lower(btrim(r.state)) = lower(btrim(p_restaurant.state))
      and r.created_at < p_restaurant.created_at
  ) into first_in_dilt;

  if first_in_dilt then
    amount := amount + settings.restaurant_first_bonus;
  end if;
  if char_length(btrim(coalesce(p_restaurant.notes, ''))) >= settings.restaurant_note_min_length then
    amount := amount + settings.restaurant_note_bonus;
  end if;

  already := private.day_points(p_restaurant.created_by, 'restaurant_add', awarded_on);
  amount := least(amount, greatest(settings.daily_restaurant_cap - already, 0));
  perform private.award_points(
    p_restaurant.created_by,
    amount,
    'restaurant_add',
    'restaurant',
    p_restaurant.id,
    awarded_on,
    p_notify
  );
end;
$$;

create or replace function private.award_rec_send(
  p_user_id uuid,
  p_source_type text,
  p_source_id uuid,
  p_dish_entry_id uuid,
  p_created_at timestamptz,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_created_at))::date;
  amount integer;
  already integer;
begin
  if p_dish_entry_id is null then
    return;
  end if;
  settings := private.reward_settings_row();
  already := private.day_points(p_user_id, 'rec_send', awarded_on);
  amount := least(settings.rec_send, greatest(settings.daily_rec_send_cap - already, 0));
  perform private.award_points(p_user_id, amount, 'rec_send', p_source_type, p_source_id, awarded_on, p_notify);
end;
$$;

create or replace function private.on_dish_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_dish_log(new, true);
  return new;
end;
$$;

create or replace function private.refresh_rec_tried_points(p_dish public.dish_entries, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  recommender_points integer;
  friend_points integer;
  rec record;
begin
  if p_dish.recommender_id is null then
    return;
  end if;

  settings := private.reward_settings_row();
  if p_dish.verdict = 'loved' then
    recommender_points := settings.rec_tried_loved_recommender;
    friend_points := settings.rec_tried_loved_friend;
  elsif p_dish.verdict = 'liked' then
    recommender_points := settings.rec_tried_liked_recommender;
    friend_points := settings.rec_tried_liked_friend;
  else
    recommender_points := settings.rec_tried_skip_recommender;
    friend_points := settings.rec_tried_skip_friend;
  end if;

  for rec in
    select l.id, l.user_id
    from public.point_ledger l
    where l.reason = 'rec_tried'
      and l.source_type = 'dish'
      and l.source_id = p_dish.id
  loop
    update public.point_ledger
    set amount = case when rec.user_id = p_dish.recommender_id then recommender_points else friend_points end
    where id = rec.id;
    perform private.refresh_profile_points(rec.user_id, p_notify);
  end loop;
end;
$$;

create or replace function private.on_dish_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  match_row public.dish_entries%rowtype;
begin
  if new.notes is distinct from old.notes
     and char_length(btrim(coalesce(old.notes, ''))) < (private.reward_settings_row()).dish_note_min_length
     and char_length(btrim(coalesce(new.notes, ''))) >= (private.reward_settings_row()).dish_note_min_length then
    settings := private.reward_settings_row();
    perform private.award_points(
      new.user_id,
      least(
        settings.dish_note_bonus,
        greatest(
          settings.daily_dish_cap
            - private.day_points(new.user_id, 'dish_log', (timezone('utc', now()))::date)
            - private.day_points(new.user_id, 'dish_note', (timezone('utc', now()))::date),
          0
        )
      ),
      'dish_note',
      'dish',
      new.id,
      (timezone('utc', now()))::date,
      true
    );
  end if;

  if new.verdict is distinct from old.verdict and new.recommender_id is not null then
    perform private.refresh_rec_tried_points(new, true);
  end if;

  select * into match_row from public.dish_entries where id = new.id;
  return new;
end;
$$;

create or replace function private.on_dish_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.reverse_source_points('dish', old.id, true);
  perform private.reverse_source_points('thank_you', old.id, true);
  return old;
end;
$$;

create or replace function private.guard_dish_reward_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.matched_recommendation_id := null;
    new.matched_group_recommendation_id := null;
    new.recommender_id := null;
    new.thanked_at := null;
    return new;
  end if;

  if current_setting('dilt.internal_rewards', true) is distinct from '1' then
    new.matched_recommendation_id := old.matched_recommendation_id;
    new.matched_group_recommendation_id := old.matched_group_recommendation_id;
    new.recommender_id := old.recommender_id;
    new.thanked_at := old.thanked_at;
  end if;
  return new;
end;
$$;

create or replace function private.on_restaurant_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_restaurant_add(new, true);
  return new;
end;
$$;

create or replace function private.on_restaurant_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.reverse_source_points('restaurant', old.id, true);
  return old;
end;
$$;

create or replace function private.on_recommendation_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_rec_send(new.from_user_id, 'recommendation', new.id, new.dish_entry_id, new.created_at, true);
  return new;
end;
$$;

create or replace function private.on_group_recommendation_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_rec_send(new.from_user_id, 'group_recommendation', new.id, new.dish_entry_id, new.created_at, true);
  return new;
end;
$$;

create or replace function private.on_friendship_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_name text;
begin
  if new.status = 'accepted' and old.status = 'pending' then
    select p.display_name into actor_name from public.profiles p where p.id = new.addressee_id;
    perform private.notify_user(
      new.requester_id,
      'friend_accepted',
      coalesce(actor_name, 'A friend') || ' accepted your friend request',
      '',
      new.addressee_id,
      jsonb_build_object('friendship_id', new.id)
    );
  end if;
  return new;
end;
$$;

create or replace function private.on_group_member_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_name text;
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    if new.role = 'admin' and tg_op = 'INSERT' then
      return new;
    end if;
    select g.name into group_name from public.groups g where g.id = new.group_id;
    perform private.notify_user(
      new.user_id,
      'group_join_accepted',
      'You joined ' || coalesce(group_name, 'a group'),
      '',
      null,
      jsonb_build_object('group_id', new.group_id)
    );
  end if;
  return new;
end;
$$;

-- Internal reward writes set this flag so clients cannot stamp match columns themselves.
create or replace function private.mark_internal_rewards()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform set_config('dilt.internal_rewards', '1', true);
end;
$$;

create or replace function private.apply_recommendation_match(
  p_dish public.dish_entries,
  p_kind text,
  p_recommendation_id uuid,
  p_recommender_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  recommender_points integer;
  friend_points integer;
  friend_name text;
  verb text;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
begin
  if p_dish.recommender_id is not null then
    return;
  end if;
  if p_recommender_id is null or p_recommender_id = p_dish.user_id then
    return;
  end if;

  settings := private.reward_settings_row();
  if p_dish.verdict = 'loved' then
    recommender_points := settings.rec_tried_loved_recommender;
    friend_points := settings.rec_tried_loved_friend;
  elsif p_dish.verdict = 'liked' then
    recommender_points := settings.rec_tried_liked_recommender;
    friend_points := settings.rec_tried_liked_friend;
  else
    recommender_points := settings.rec_tried_skip_recommender;
    friend_points := settings.rec_tried_skip_friend;
  end if;

  perform private.mark_internal_rewards();

  update public.dish_entries
  set matched_recommendation_id = case when p_kind = 'direct' then p_recommendation_id else null end,
      matched_group_recommendation_id = case when p_kind = 'group' then p_recommendation_id else null end,
      recommender_id = p_recommender_id
  where id = p_dish.id
    and recommender_id is null;

  perform private.award_points(p_recommender_id, recommender_points, 'rec_tried', 'dish', p_dish.id, awarded_on, p_notify);
  perform private.award_points(p_dish.user_id, friend_points, 'rec_tried', 'dish', p_dish.id, awarded_on, p_notify);

  if p_notify then
    select p.display_name into friend_name from public.profiles p where p.id = p_dish.user_id;
    verb := case p_dish.verdict
      when 'loved' then 'loved it'
      when 'liked' then 'liked it'
      else 'tried it'
    end;
    perform private.notify_user(
      p_recommender_id,
      'rec_tried',
      coalesce(friend_name, 'A friend') || ' tried your ' || p_dish.dish_name || ' and ' || verb,
      '',
      p_dish.user_id,
      jsonb_build_object(
        'dish_entry_id', p_dish.id,
        'restaurant_id', p_dish.restaurant_id,
        'dish_name', p_dish.dish_name,
        'verdict', p_dish.verdict
      )
    );
  end if;
end;
$$;

drop trigger if exists guard_dish_reward_columns on public.dish_entries;
create trigger guard_dish_reward_columns
  before insert or update on public.dish_entries
  for each row execute function private.guard_dish_reward_columns();

drop trigger if exists on_dish_insert_rewards on public.dish_entries;
create trigger on_dish_insert_rewards
  after insert on public.dish_entries
  for each row execute function private.on_dish_insert();

drop trigger if exists on_dish_update_rewards on public.dish_entries;
create trigger on_dish_update_rewards
  after update on public.dish_entries
  for each row execute function private.on_dish_update();

drop trigger if exists on_dish_delete_rewards on public.dish_entries;
create trigger on_dish_delete_rewards
  after delete on public.dish_entries
  for each row execute function private.on_dish_delete();

drop trigger if exists on_restaurant_insert_rewards on public.restaurants;
create trigger on_restaurant_insert_rewards
  after insert on public.restaurants
  for each row execute function private.on_restaurant_insert();

drop trigger if exists on_restaurant_delete_rewards on public.restaurants;
create trigger on_restaurant_delete_rewards
  after delete on public.restaurants
  for each row execute function private.on_restaurant_delete();

drop trigger if exists on_recommendation_insert_rewards on public.recommendations;
create trigger on_recommendation_insert_rewards
  after insert on public.recommendations
  for each row execute function private.on_recommendation_insert();

drop trigger if exists on_group_recommendation_insert_rewards on public.group_recommendations;
create trigger on_group_recommendation_insert_rewards
  after insert on public.group_recommendations
  for each row execute function private.on_group_recommendation_insert();

drop trigger if exists on_friendship_accepted_notify on public.friendships;
create trigger on_friendship_accepted_notify
  after update on public.friendships
  for each row execute function private.on_friendship_accepted();

drop trigger if exists on_group_member_approved_notify on public.group_members;
create trigger on_group_member_approved_notify
  after insert or update on public.group_members
  for each row execute function private.on_group_member_approved();

create or replace function public.link_dish_recommendation(
  p_dish_id uuid,
  p_kind text,
  p_recommendation_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  dish public.dish_entries%rowtype;
  recommender uuid;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  select * into dish from public.dish_entries d where d.id = p_dish_id and d.user_id = me;
  if not found then
    raise exception 'You can only link a dish you logged.';
  end if;
  if dish.recommender_id is not null then
    raise exception 'This dish is already linked to a recommendation.';
  end if;

  if p_kind = 'direct' then
    select r.from_user_id into recommender
    from public.recommendations r
    where r.id = p_recommendation_id
      and r.to_user_id = me
      and r.restaurant_id = dish.restaurant_id;
  elsif p_kind = 'group' then
    select g.from_user_id into recommender
    from public.group_recommendations g
    join public.group_members m
      on m.group_id = g.group_id
     and m.user_id = me
     and m.status = 'approved'
    where g.id = p_recommendation_id
      and g.restaurant_id = dish.restaurant_id;
  else
    raise exception 'Pick a friend or group recommendation.';
  end if;

  if recommender is null then
    raise exception 'That recommendation does not match this dish’s restaurant.';
  end if;

  perform private.apply_recommendation_match(dish, p_kind, p_recommendation_id, recommender, true);
end;
$$;

create or replace function public.thank_recommender(p_dish_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  dish public.dish_entries%rowtype;
  settings private.reward_settings;
  friend_name text;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  select * into dish from public.dish_entries d where d.id = p_dish_id and d.user_id = me;
  if not found then
    raise exception 'You can only thank someone for a dish you logged.';
  end if;
  if dish.recommender_id is null then
    raise exception 'This dish is not linked to a recommendation.';
  end if;
  if dish.thanked_at is not null then
    return;
  end if;

  settings := private.reward_settings_row();
  perform private.mark_internal_rewards();
  update public.dish_entries
  set thanked_at = pg_catalog.now()
  where id = dish.id
    and user_id = me
    and thanked_at is null;

  perform private.award_points(dish.recommender_id, settings.thank_you_recommender, 'thank_you', 'thank_you', dish.id, (timezone('utc', now()))::date, true);
  perform private.award_points(me, settings.thank_you_friend, 'thank_you', 'thank_you', dish.id, (timezone('utc', now()))::date, true);

  select p.display_name into friend_name from public.profiles p where p.id = me;
  perform private.notify_user(
    dish.recommender_id,
    'kudos',
    coalesce(friend_name, 'A friend') || ' thanked you for ' || dish.dish_name,
    '',
    me,
    jsonb_build_object('dish_entry_id', dish.id, 'restaurant_id', dish.restaurant_id, 'dish_name', dish.dish_name)
  );
end;
$$;

create or replace function public.mark_notification_read(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;
  update public.notifications
  set read_at = coalesce(read_at, pg_catalog.now())
  where id = p_id
    and user_id = me;
end;
$$;

create or replace function public.mark_all_notifications_read()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;
  update public.notifications
  set read_at = pg_catalog.now()
  where user_id = me
    and read_at is null;
end;
$$;

create or replace function public.friends_monthly_explorers()
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer,
  new_spots integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  month_start date := date_trunc('month', timezone('utc', now()))::date;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  return query
  with circle as (
    select me as id
    union
    select case when f.requester_id = me then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = me or f.addressee_id = me)
  ),
  first_logs as (
    select d.user_id, d.restaurant_id, min(d.created_at) as first_at
    from public.dish_entries d
    join circle c on c.id = d.user_id
    group by d.user_id, d.restaurant_id
  )
  select
    p.id,
    p.display_name,
    p.handle,
    p.avatar_color,
    p.avatar_url,
    p.rank,
    p.points,
    count(fl.restaurant_id) filter (
      where fl.first_at is not null
        and (timezone('utc', fl.first_at))::date >= month_start
    )::integer as new_spots
  from circle c
  join public.profiles p on p.id = c.id
  left join first_logs fl on fl.user_id = p.id
  group by p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url, p.rank, p.points
  order by new_spots desc, p.display_name, p.handle;
end;
$$;

create or replace function private.backfill_rewards()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  restaurant public.restaurants%rowtype;
  dish public.dish_entries%rowtype;
  rec public.recommendations%rowtype;
  grec public.group_recommendations%rowtype;
begin
  perform private.mark_internal_rewards();

  delete from public.point_ledger;
  update public.profiles set points = 0, rank = null;
  update public.dish_entries
  set matched_recommendation_id = null,
      matched_group_recommendation_id = null,
      recommender_id = null,
      thanked_at = null;

  for restaurant in
    select * from public.restaurants order by created_at, id
  loop
    perform private.award_restaurant_add(restaurant, false);
  end loop;

  for dish in
    select * from public.dish_entries order by created_at, id
  loop
    perform private.award_dish_log(dish, false);
  end loop;

  for rec in
    select * from public.recommendations order by created_at, id
  loop
    perform private.award_rec_send(rec.from_user_id, 'recommendation', rec.id, rec.dish_entry_id, rec.created_at, false);
  end loop;

  for grec in
    select * from public.group_recommendations order by created_at, id
  loop
    perform private.award_rec_send(grec.from_user_id, 'group_recommendation', grec.id, grec.dish_entry_id, grec.created_at, false);
  end loop;
end;
$$;

alter table public.point_ledger enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Read your point ledger" on public.point_ledger;
create policy "Read your point ledger"
  on public.point_ledger for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read your notifications" on public.notifications;
create policy "Read your notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Mark your notifications read" on public.notifications;
create policy "Mark your notifications read"
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on table public.point_ledger from anon, authenticated;
revoke all on table public.notifications from anon, authenticated;
grant select on table public.point_ledger to authenticated;
grant select on table public.notifications to authenticated;
revoke update on table public.notifications from authenticated;
grant update (read_at) on table public.notifications to authenticated;

revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at, points, rank)
  on public.profiles to authenticated;
grant update (display_name, handle, avatar_color, avatar_url) on public.profiles to authenticated;

-- Keep invite lookup and suggestions returning public profile fields, now including rank and points.
-- Postgres cannot change a function's OUT columns with CREATE OR REPLACE, so drop first.
drop function if exists public.lookup_friend_invite(text);
create or replace function public.lookup_friend_invite(p_token text)
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  clean text := lower(btrim(coalesce(p_token, '')));
begin
  if clean !~ '^[a-f0-9]{32,64}$' then
    return;
  end if;

  return query
  select p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url, p.rank, p.points
  from public.friend_invites i
  join public.profiles p on p.id = i.user_id
  where i.token = clean;
end;
$$;

drop function if exists public.people_you_may_know();
create or replace function public.people_you_may_know()
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer,
  mutual_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  return query
  with my_friends as (
    select case
      when f.requester_id = me then f.addressee_id
      else f.requester_id
    end as friend_id
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = me or f.addressee_id = me)
  ),
  candidates as (
    select
      case
        when f.requester_id = mf.friend_id then f.addressee_id
        else f.requester_id
      end as candidate_id,
      mf.friend_id
    from my_friends mf
    join public.friendships f
      on f.status = 'accepted'
     and (f.requester_id = mf.friend_id or f.addressee_id = mf.friend_id)
  ),
  ranked as (
    select
      c.candidate_id,
      count(distinct c.friend_id)::integer as mutual_count
    from candidates c
    where c.candidate_id <> me
      and not exists (
        select 1
        from public.friendships p
        where (p.requester_id = me and p.addressee_id = c.candidate_id)
           or (p.requester_id = c.candidate_id and p.addressee_id = me)
      )
      and not exists (
        select 1
        from public.dismissed_friend_suggestions d
        where d.user_id = me
          and d.suggested_id = c.candidate_id
      )
    group by c.candidate_id
  )
  select
    p.id,
    p.display_name,
    p.handle,
    p.avatar_color,
    p.avatar_url,
    p.rank,
    p.points,
    r.mutual_count
  from ranked r
  join public.profiles p on p.id = r.candidate_id
  order by r.mutual_count desc, p.display_name, p.handle
  limit 24;
end;
$$;

create or replace function public.accept_friend_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := lower(btrim(coalesce(p_token, '')));
  inviter public.profiles%rowtype;
  existing public.friendships%rowtype;
  inviter_json jsonb;
  accepter_name text;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  if clean !~ '^[a-f0-9]{32,64}$' then
    return jsonb_build_object('status', 'invalid', 'inviter', null);
  end if;

  select p.* into inviter
  from public.friend_invites i
  join public.profiles p on p.id = i.user_id
  where i.token = clean;

  if not found then
    return jsonb_build_object('status', 'invalid', 'inviter', null);
  end if;

  inviter_json := jsonb_build_object(
    'id', inviter.id,
    'display_name', inviter.display_name,
    'handle', inviter.handle,
    'avatar_color', inviter.avatar_color,
    'avatar_url', inviter.avatar_url,
    'rank', inviter.rank,
    'points', inviter.points
  );

  if inviter.id = me then
    return jsonb_build_object('status', 'self', 'inviter', inviter_json);
  end if;

  select f.* into existing
  from public.friendships f
  where (f.requester_id = me and f.addressee_id = inviter.id)
     or (f.requester_id = inviter.id and f.addressee_id = me);

  if found then
    if existing.status = 'accepted' then
      return jsonb_build_object('status', 'already_friends', 'inviter', inviter_json);
    end if;
    if existing.addressee_id = me and existing.status = 'pending' then
      update public.friendships
      set status = 'accepted'
      where id = existing.id
        and addressee_id = me
        and status = 'pending';
      return jsonb_build_object('status', 'accepted', 'inviter', inviter_json);
    end if;
    return jsonb_build_object('status', 'outgoing_pending', 'inviter', inviter_json);
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (me, inviter.id, 'pending');

  select p.display_name into accepter_name from public.profiles p where p.id = me;
  perform private.notify_user(
    inviter.id,
    'invite_accepted',
    coalesce(accepter_name, 'Someone') || ' used your invite link',
    'They sent you a friend request.',
    me,
    jsonb_build_object('from_user_id', me)
  );

  return jsonb_build_object('status', 'requested', 'inviter', inviter_json);
end;
$$;

revoke all on function private.reward_settings_row() from public, anon, authenticated;
revoke all on function private.rank_for_points(integer) from public, anon, authenticated;
revoke all on function private.refresh_profile_points(uuid, boolean) from public, anon, authenticated;
revoke all on function private.award_points(uuid, integer, text, text, uuid, date, boolean) from public, anon, authenticated;
revoke all on function private.reverse_source_points(text, uuid, boolean) from public, anon, authenticated;
revoke all on function private.day_points(uuid, text, date) from public, anon, authenticated;
revoke all on function private.dishes_logged_on(uuid, date) from public, anon, authenticated;
revoke all on function private.notify_user(uuid, text, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.find_clear_recommendation(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.apply_recommendation_match(public.dish_entries, text, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.award_dish_log(public.dish_entries, boolean) from public, anon, authenticated;
revoke all on function private.award_restaurant_add(public.restaurants, boolean) from public, anon, authenticated;
revoke all on function private.award_rec_send(uuid, text, uuid, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function private.refresh_rec_tried_points(public.dish_entries, boolean) from public, anon, authenticated;
revoke all on function private.backfill_rewards() from public, anon, authenticated;
revoke all on function private.mark_internal_rewards() from public, anon, authenticated;

grant execute on function private.reward_settings_row() to service_role;
grant execute on function private.rank_for_points(integer) to service_role;
grant execute on function private.refresh_profile_points(uuid, boolean) to service_role;
grant execute on function private.award_points(uuid, integer, text, text, uuid, date, boolean) to service_role;
grant execute on function private.reverse_source_points(text, uuid, boolean) to service_role;
grant execute on function private.backfill_rewards() to service_role;

revoke all on function public.link_dish_recommendation(uuid, text, uuid) from public, anon;
grant execute on function public.link_dish_recommendation(uuid, text, uuid) to authenticated, service_role;

revoke all on function public.thank_recommender(uuid) from public, anon;
grant execute on function public.thank_recommender(uuid) to authenticated, service_role;

revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated, service_role;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated, service_role;

revoke all on function public.friends_monthly_explorers() from public, anon;
grant execute on function public.friends_monthly_explorers() to authenticated, service_role;

revoke all on function public.lookup_friend_invite(text) from public;
grant execute on function public.lookup_friend_invite(text) to anon, authenticated, service_role;

revoke all on function public.people_you_may_know() from public, anon;
grant execute on function public.people_you_may_know() to authenticated, service_role;

revoke all on function public.accept_friend_invite(text) from public, anon;
grant execute on function public.accept_friend_invite(text) to authenticated, service_role;

select private.backfill_rewards();
