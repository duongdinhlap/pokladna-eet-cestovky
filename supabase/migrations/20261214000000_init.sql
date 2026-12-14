-- =====================================================================
-- Pokladna EET 2.0 pro cestovní kancelář (L-Shop Tour / WITCH ADVISOR s.r.o.)
-- Schéma: nastavení, provozovny, služby, číselné řady, prodeje, role.
-- Prodeje lze vytvořit jen přes funkce create_sale / create_storno,
-- měnit lze jen EET stav (edge funkce eet-send se service_role).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- role ----------
do $$ begin
  create type public.app_role as enum ('admin', 'staff');
exception when duplicate_object then null; end $$;

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  primary key (user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role);
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'staff') or public.has_role(auth.uid(), 'admin');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin');
$$;

drop policy if exists "own roles" on public.user_roles;
create policy "own roles" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admin manages roles" on public.user_roles;
create policy "admin manages roles" on public.user_roles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- nastavení (jediný řádek id = 1) ----------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  brand_name text not null default '',
  company_name text not null default '',
  sidlo text not null default '',
  ico text not null default '',
  dic text not null default '',
  vat_payer boolean not null default false,
  register_note text not null default '',
  email text not null default '',
  phone text not null default '',
  web text not null default '',
  receipt_thanks text not null default 'Děkujeme a přejeme krásnou cestu!',
  eet_env text not null default 'playground' check (eet_env in ('playground', 'production')),
  default_paper text not null default '80' check (default_paper in ('58', '80', 'a4')),
  idle_logout_minutes int not null default 0 check (idle_logout_minutes between 0 and 480),
  updated_at timestamptz not null default now(),
  constraint settings_dic_format check (dic = '' or dic ~ '^CZ[0-9]{8,10}$'),
  constraint settings_ico_format check (ico = '' or ico ~ '^[0-9]{8}$')
);
alter table public.settings enable row level security;
drop policy if exists "staff reads settings" on public.settings;
create policy "staff reads settings" on public.settings for select to authenticated using (public.is_staff());
drop policy if exists "admin updates settings" on public.settings;
create policy "admin updates settings" on public.settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- provozovny ----------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- stabilní klíč (např. 'libusska')
  name text not null,
  address text not null,
  icp text,                                  -- IČP: 10 číslic z živnostenského rejstříku, jen informativně
  eet_unit text,                             -- označení evidenční jednotky z DIS+ (max. 9 číslic)
  pos_id text not null default 'POK1',       -- označení pokladny (id_pokl), max. 20 znaků
  active boolean not null default true,
  sort_order int not null default 0
);
alter table public.branches enable row level security;
drop policy if exists "staff reads branches" on public.branches;
create policy "staff reads branches" on public.branches for select to authenticated using (public.is_staff());
drop policy if exists "admin manages branches" on public.branches;
create policy "admin manages branches" on public.branches for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.validate_branch() returns trigger language plpgsql as $$
begin
  new.icp := nullif(btrim(coalesce(new.icp, '')), '');
  new.eet_unit := nullif(btrim(coalesce(new.eet_unit, '')), '');
  if new.eet_unit is not null and new.eet_unit ~ '^[0-9]{10}$' then
    raise exception 'Toto je IČP (10 číslic), ne označení evidenční jednotky EET. Evidenční jednotku přiděluje DIS+ (max. 9 číslic).'
      using errcode = 'check_violation';
  end if;
  if new.eet_unit is not null and new.eet_unit !~ '^[1-9][0-9]{0,8}$' then
    raise exception 'Označení evidenční jednotky musí být číslo 1–999999999.' using errcode = 'check_violation';
  end if;
  if new.icp is not null and new.icp !~ '^[0-9]{10}$' then
    raise exception 'IČP musí mít 10 číslic.' using errcode = 'check_violation';
  end if;
  if new.pos_id !~ '^[0-9a-zA-Z.,:;/#_ -]{1,20}$' then
    raise exception 'Označení pokladny: 1–20 znaků bez diakritiky.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists validate_branch on public.branches;
create trigger validate_branch before insert or update on public.branches
  for each row execute function public.validate_branch();

-- ---------- služby (rychlá tlačítka) ----------
-- vat_mode se použije jen pokud je firma plátce DPH (settings.vat_payer).
--   p89  = zvláštní režim pro cestovní službu (§ 89 ZDPH) – DPH se na dokladu nevyčísluje
--   21 / 12 / 0 = sazba DPH, none = nepodléhá DPH / osvobozeno
-- !! Přiřazení režimů ověřte s účetní – viz docs/DPH.md !!
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_price numeric(12, 2) not null default 0 check (default_price >= 0),
  sort_order int not null default 0,
  active boolean not null default true,
  icon text not null default 'tag',
  vat_mode text not null default 'none' check (vat_mode in ('p89', '21', '12', '0', 'none'))
);
alter table public.services enable row level security;
drop policy if exists "staff reads services" on public.services;
create policy "staff reads services" on public.services for select to authenticated using (public.is_staff());
drop policy if exists "admin manages services" on public.services;
create policy "admin manages services" on public.services for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- číselné řady (bez mezer, po kalendářních letech v Praze, zvlášť test/ostrý provoz) ----------
create table if not exists public.receipt_counters (
  env text not null check (env in ('playground', 'production')),
  year int not null,
  last_no int not null default 0,
  primary key (env, year)
);
alter table public.receipt_counters enable row level security;  -- bez politik: přístup jen přes funkce

-- ---------- prodeje ----------
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  receipt_number text unique,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  branch_id uuid not null references public.branches(id),
  total_amount numeric(12, 2) not null,
  payment_method text not null check (payment_method in ('hotove', 'karta', 'qr', 'prevod', 'brana')),
  payment_kind text not null default 'full' check (payment_kind in ('full', 'deposit', 'final')),
  items jsonb not null,
  note text,
  customer_name text,
  customer_email text,
  booking_ref text,
  travel_date date,
  pax int check (pax is null or pax between 1 and 999),
  order_total numeric(12, 2),                -- celková cena zakázky (u zálohy / doplatku)
  booking_paid_before numeric(12, 2),        -- kolik bylo na tutéž rezervaci uhrazeno před tímto dokladem (počítá server)
  cash_given numeric(12, 2),
  cash_change numeric(12, 2),
  storno_of uuid references public.sales(id),
  storno_reason text,
  snapshot jsonb not null default '{}'::jsonb,  -- údaje firmy a provozovny v okamžiku prodeje (pro opakovaný tisk)
  -- EET
  eet_env text not null check (eet_env in ('playground', 'production')),
  eet_status text not null check (eet_status in ('pending', 'ok', 'error', 'not_required')),
  eet_pok text,
  eet_bkp text,                              -- EET 2.0 BKP nepoužívá; sloupec ponechán kvůli kompatibilitě, zůstává prázdný
  eet_test boolean,
  eet_attempts int not null default 0,
  eet_last_attempt_at timestamptz,
  eet_last_error text,
  eet_warnings jsonb,
  eet_dat_prij text,
  eet_uuid text,
  eet_gtid text,
  eet_sending_until timestamptz
);
create unique index if not exists sales_storno_of_unique on public.sales(storno_of) where storno_of is not null;
create index if not exists sales_created_at_idx on public.sales(created_at desc);
create index if not exists sales_booking_ref_idx on public.sales(lower(booking_ref)) where booking_ref is not null;
create index if not exists sales_eet_pending_idx on public.sales(eet_env, eet_status) where eet_status in ('pending', 'error');

alter table public.sales enable row level security;
drop policy if exists "staff reads sales" on public.sales;
create policy "staff reads sales" on public.sales for select to authenticated using (public.is_staff());
-- žádné politiky pro insert/update/delete: zápis jen přes security definer funkce a service_role

-- číslo dokladu: YYYY-000001 (ostrý provoz), TEST-YYYY-000001 (playground)
create or replace function public.assign_receipt_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  y int := extract(year from (new.created_at at time zone 'Europe/Prague'))::int;
  n int;
begin
  insert into public.receipt_counters(env, year, last_no) values (new.eet_env, y, 1)
  on conflict (env, year) do update set last_no = public.receipt_counters.last_no + 1
  returning last_no into n;
  new.receipt_number := case when new.eet_env = 'playground' then 'TEST-' else '' end
                        || y::text || '-' || lpad(n::text, 6, '0');
  return new;
end $$;
drop trigger if exists assign_receipt_number on public.sales;
create trigger assign_receipt_number before insert on public.sales
  for each row execute function public.assign_receipt_number();

-- doklad je po vystavení neměnný; měnit lze jen EET stav
create or replace function public.protect_sales() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Doklady nelze mazat. Použijte storno.'; end if;
  if (to_jsonb(new) - array['eet_status','eet_pok','eet_bkp','eet_test','eet_attempts','eet_last_attempt_at',
        'eet_last_error','eet_warnings','eet_dat_prij','eet_uuid','eet_gtid','eet_sending_until'])
     is distinct from
     (to_jsonb(old) - array['eet_status','eet_pok','eet_bkp','eet_test','eet_attempts','eet_last_attempt_at',
        'eet_last_error','eet_warnings','eet_dat_prij','eet_uuid','eet_gtid','eet_sending_until']) then
    raise exception 'Vystavený doklad nelze měnit. Použijte storno.';
  end if;
  if old.eet_status = 'ok' and new.eet_status <> 'ok' then
    raise exception 'Zaevidovanou tržbu nelze vrátit do jiného stavu.';
  end if;
  if old.eet_status = 'not_required' and new.eet_status <> 'not_required' then
    raise exception 'Platba převodem / platební bránou se do EET neodesílá.';
  end if;
  return new;
end $$;
drop trigger if exists protect_sales on public.sales;
create trigger protect_sales before update or delete on public.sales
  for each row execute function public.protect_sales();

-- ---------- vytvoření prodeje ----------
-- p: {branch_id, payment_method, payment_kind, items:[{name, price, qty, vat_mode, service_id?}],
--     note, customer_name, customer_email, booking_ref, travel_date, pax, order_total, cash_given}
create or replace function public.create_sale(p jsonb) returns public.sales
language plpgsql security definer set search_path = public as $$
declare
  s public.settings;
  b public.branches;
  it jsonb;
  clean_items jsonb := '[]'::jsonb;
  total numeric(12, 2) := 0;
  qty numeric; price numeric; line numeric(12, 2);
  pm text := p->>'payment_method';
  pk text := coalesce(nullif(p->>'payment_kind', ''), 'full');
  given numeric(12, 2) := nullif(p->>'cash_given', '')::numeric;
  bref text := nullif(btrim(coalesce(p->>'booking_ref', '')), '');
  r public.sales;
  paid_before numeric(12, 2);
begin
  if not public.is_staff() then raise exception 'Nedostatečná oprávnění.' using errcode = '42501'; end if;
  select * into s from public.settings where id = 1;
  if bref is not null then
    perform pg_advisory_xact_lock(hashtext('booking:' || lower(bref)));
    select coalesce(sum(total_amount), 0) into paid_before from public.sales
      where lower(booking_ref) = lower(bref) and eet_env = s.eet_env;
    -- stejné psaní čísla rezervace jako u první platby
    select coalesce((select booking_ref from public.sales where lower(booking_ref) = lower(bref) order by created_at limit 1), bref) into bref;
  end if;
  select * into b from public.branches where id = (p->>'branch_id')::uuid and active;
  if b.id is null then raise exception 'Neplatná provozovna.'; end if;
  if pm is null or pm not in ('hotove', 'karta', 'qr', 'prevod', 'brana') then raise exception 'Neplatný způsob platby.'; end if;
  if pk not in ('full', 'deposit', 'final') then raise exception 'Neplatný typ platby.'; end if;
  if pk in ('deposit', 'final') and bref is null then
    raise exception 'U zálohy a doplatku je nutné číslo rezervace / smlouvy.';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Doklad nemá žádné položky.';
  end if;
  if jsonb_array_length(p->'items') > 50 then raise exception 'Příliš mnoho položek.'; end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    qty := (it->>'qty')::numeric;
    price := round((it->>'price')::numeric, 2);
    if qty is null or qty <= 0 or qty <> trunc(qty) or qty > 999 then raise exception 'Neplatné množství.'; end if;
    if price is null or price <= 0 or price >= 10000000 then raise exception 'Neplatná cena.'; end if;
    if coalesce(btrim(it->>'name'), '') = '' then raise exception 'Položka nemá název.'; end if;
    line := round(price * qty, 2);
    total := total + line;
    clean_items := clean_items || jsonb_build_object(
      'name', left(normalize(btrim(it->>'name'), NFC), 120), 'price', price, 'qty', qty, 'line_total', line,
      'vat_mode', case when it->>'vat_mode' in ('p89', '21', '12', '0', 'none') then it->>'vat_mode' else 'none' end,
      'service_id', it->>'service_id');
  end loop;
  if total >= 100000000 then raise exception 'Částka je příliš vysoká.'; end if;
  if pm = 'hotove' and given is not null and given < total then
    raise exception 'Zákazník dal méně, než je třeba (chybí % Kč).', total - given;
  end if;

  insert into public.sales(branch_id, total_amount, payment_method, payment_kind, items, note,
    customer_name, customer_email, booking_ref, travel_date, pax, order_total, booking_paid_before,
    cash_given, cash_change, snapshot, eet_env, eet_status)
  values (b.id, total, pm, pk, clean_items, nullif(btrim(coalesce(p->>'note', '')), ''),
    nullif(normalize(btrim(coalesce(p->>'customer_name', '')), NFC), ''), nullif(btrim(coalesce(p->>'customer_email', '')), ''),
    bref, nullif(p->>'travel_date', '')::date, nullif(p->>'pax', '')::int,
    nullif(p->>'order_total', '')::numeric, paid_before,
    case when pm = 'hotove' then given end,
    case when pm = 'hotove' and given is not null then given - total end,
    jsonb_build_object(
      'brand_name', s.brand_name, 'company_name', s.company_name, 'sidlo', s.sidlo, 'ico', s.ico, 'dic', s.dic,
      'vat_payer', s.vat_payer, 'register_note', s.register_note, 'email', s.email, 'phone', s.phone, 'web', s.web,
      'receipt_thanks', s.receipt_thanks,
      'branch', jsonb_build_object('name', b.name, 'address', b.address, 'icp', b.icp, 'eet_unit', b.eet_unit, 'pos_id', b.pos_id)),
    s.eet_env,
    case when pm in ('hotove', 'karta', 'qr') then 'pending' else 'not_required' end)
  returning * into r;
  return r;
end $$;

-- ---------- storno (opravný doklad se zápornou částkou) ----------
create or replace function public.create_storno(original_id uuid, reason text default null) returns public.sales
language plpgsql security definer set search_path = public as $$
declare
  o public.sales;
  r public.sales;
begin
  if not public.is_staff() then raise exception 'Nedostatečná oprávnění.' using errcode = '42501'; end if;
  select * into o from public.sales where id = original_id for update;
  if o.id is null then raise exception 'Doklad neexistuje.'; end if;
  if o.storno_of is not null then raise exception 'Storno dokladu nelze stornovat.'; end if;
  if exists (select 1 from public.sales where storno_of = o.id) then raise exception 'Doklad už byl stornován.'; end if;
  insert into public.sales(branch_id, total_amount, payment_method, payment_kind, items, note,
    customer_name, customer_email, booking_ref, travel_date, pax, order_total, booking_paid_before, storno_of, storno_reason,
    snapshot, eet_env, eet_status)
  values (o.branch_id, -o.total_amount, o.payment_method, o.payment_kind,
    (select jsonb_agg(x || jsonb_build_object('line_total', -(x->>'line_total')::numeric)) from jsonb_array_elements(o.items) x),
    o.note, o.customer_name, o.customer_email, o.booking_ref, o.travel_date, o.pax, o.order_total,
    case when o.booking_ref is not null then (select coalesce(sum(total_amount), 0) from public.sales
      where lower(booking_ref) = lower(o.booking_ref) and eet_env = o.eet_env) end,
    o.id,
    nullif(btrim(coalesce(reason, '')), ''),
    o.snapshot, o.eet_env,               -- storno patří do stejného prostředí (test / ostrý) jako originál
    case when o.payment_method in ('hotove', 'karta', 'qr') then 'pending' else 'not_required' end)
  returning * into r;
  return r;
end $$;

-- ---------- přehled plateb podle rezervace (záloha / doplatek) ----------
create or replace function public.booking_summary(ref text) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'booking_ref', ref,
    'paid', coalesce(sum(total_amount), 0),
    'order_total', (array_agg(order_total order by created_at desc) filter (where order_total is not null))[1],
    'customer_name', (array_agg(customer_name order by created_at desc) filter (where customer_name is not null))[1],
    'travel_date', (array_agg(travel_date order by created_at desc) filter (where travel_date is not null))[1],
    'pax', (array_agg(pax order by created_at desc) filter (where pax is not null))[1],
    'payments', coalesce(jsonb_agg(jsonb_build_object('id', id, 'receipt_number', receipt_number, 'created_at', created_at,
        'total_amount', total_amount, 'payment_method', payment_method, 'payment_kind', payment_kind) order by created_at), '[]'::jsonb))
  from public.sales
  where lower(booking_ref) = lower(btrim(ref))
    and eet_env = (select eet_env from public.settings where id = 1);
$$;

-- ---------- EET: rezervace odeslání (proti dvojímu odeslání) a zápis výsledku – jen service_role ----------
create or replace function public.eet_claim(sale_id uuid, lock_seconds int default 40) returns public.sales
language plpgsql security definer set search_path = public as $$
declare r public.sales;
begin
  update public.sales set eet_sending_until = now() + make_interval(secs => lock_seconds)
  where id = sale_id and eet_status in ('pending', 'error')
    and (eet_sending_until is null or eet_sending_until < now())
  returning * into r;
  return r;
end $$;

create or replace function public.eet_record(sale_id uuid, result jsonb) returns public.sales
language plpgsql security definer set search_path = public as $$
declare r public.sales;
begin
  update public.sales set
    eet_status = coalesce(result->>'status', eet_status),
    eet_pok = coalesce(result->>'pok', eet_pok),
    eet_test = coalesce((result->>'test')::boolean, eet_test),
    eet_attempts = eet_attempts + coalesce((result->>'attempted')::int, 0),
    eet_last_attempt_at = now(),
    eet_last_error = result->>'error',
    eet_warnings = result->'warnings',
    eet_dat_prij = coalesce(result->>'dat_prij', eet_dat_prij),
    eet_uuid = coalesce(result->>'uuid', eet_uuid),
    eet_gtid = coalesce(result->>'gtid', eet_gtid),
    eet_sending_until = null
  where id = sale_id
  returning * into r;
  return r;
end $$;

-- ---------- práva na funkce ----------
revoke all on function public.create_sale(jsonb) from public, anon;
revoke all on function public.create_storno(uuid, text) from public, anon;
revoke all on function public.booking_summary(text) from public, anon;
revoke all on function public.eet_claim(uuid, int) from public, anon, authenticated;
revoke all on function public.eet_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_sale(jsonb) to authenticated;
grant execute on function public.create_storno(uuid, text) to authenticated;
grant execute on function public.booking_summary(text) to authenticated;
grant execute on function public.eet_claim(uuid, int) to service_role;
grant execute on function public.eet_record(uuid, jsonb) to service_role;
revoke all on function public.assign_receipt_number() from public, anon, authenticated;

-- ---------- výchozí údaje firmy ----------
-- Na už existující instalaci se doplní jen prázdná pole, nic se nepřepíše.
insert into public.settings (id, brand_name, company_name, sidlo, ico, dic, vat_payer, register_note, email, phone, web)
values (1, 'L-Shop Tour', 'WITCH ADVISOR s.r.o.', 'Dobevská 875/5, 143 00 Praha 4', '07068999', 'CZ07068999', false,
  'Společnost zapsaná v obchodním rejstříku vedeném Městským soudem v Praze, oddíl C, vložka 294102',
  'lshoptour.eu@gmail.com', '+420 773 022 666', 'cklshoptour.cz')
on conflict (id) do update set
  brand_name    = coalesce(nullif(public.settings.brand_name, ''), excluded.brand_name),
  company_name  = coalesce(nullif(public.settings.company_name, ''), excluded.company_name),
  sidlo         = coalesce(nullif(public.settings.sidlo, ''), excluded.sidlo),
  ico           = coalesce(nullif(public.settings.ico, ''), excluded.ico),
  dic           = coalesce(nullif(public.settings.dic, ''), excluded.dic),
  register_note = coalesce(nullif(public.settings.register_note, ''), excluded.register_note),
  email         = coalesce(nullif(public.settings.email, ''), excluded.email),
  phone         = coalesce(nullif(public.settings.phone, ''), excluded.phone),
  web           = coalesce(nullif(public.settings.web, ''), excluded.web);

insert into public.branches (code, name, address, eet_unit, pos_id, sort_order)
values ('libusska', 'L-Shop Tour Libušská', 'Libušská 319/126, 142 00 Praha 4', '256134', 'LSHOP1', 1)
on conflict (code) do update set
  name     = coalesce(nullif(public.branches.name, ''), excluded.name),
  address  = coalesce(nullif(public.branches.address, ''), excluded.address),
  eet_unit = coalesce(public.branches.eet_unit, excluded.eet_unit);

insert into public.services (name, default_price, sort_order, icon, vat_mode)
select * from (values
  ('Zájezd', 0::numeric, 1, 'palmtree', 'p89'),
  ('Letenka', 0, 2, 'plane', 'none'),
  ('Autobusová jízdenka', 0, 3, 'bus', 'none'),
  ('Ubytování', 0, 4, 'bed', 'p89'),
  ('Pojištění', 0, 5, 'shield', 'none'),
  ('Vízový servis', 0, 6, 'stamp', '21'),
  ('Ostatní', 0, 7, 'tag', 'none')
) v(name, default_price, sort_order, icon, vat_mode)
where not exists (select 1 from public.services);
