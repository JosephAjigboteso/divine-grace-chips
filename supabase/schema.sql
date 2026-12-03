-- =====================================================================
-- DIVINE GRACE CHIPS · database setup for Supabase
-- ---------------------------------------------------------------------
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is safe to run again: it only creates what is missing.
--
-- Who can do what (Row Level Security):
--   customers (not logged in)  read products, stock, batches, reviews, promo
--                              place orders ONLY through place_order()
--                              upload a transfer receipt (cannot read any)
--   admin (logged in + listed in public.admins)
--                              everything
-- Nobody but the admin can read orders, phone numbers or receipts.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- helper: "today" in Lagos time ----------
create or replace function public.lagos_today() returns date
language sql stable as $$ select (now() at time zone 'Africa/Lagos')::date $$;

-- ---------- admins ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- ---------- products ----------
create table if not exists public.products (
  id text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  name text not null check (char_length(name) between 1 and 80),
  price integer not null check (price > 0 and price <= 10000000),
  "group" text not null default 'sachet' check ("group" in ('sachet', 'jar')),
  weight text not null default '' check (char_length(weight) <= 40),
  description text not null default '' check (char_length(description) <= 400),
  photos text[] not null default '{}',               -- first = main photo
  placeholders boolean not null default true,         -- top up the slider with stand-in photos
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- stock (what can be ordered right now) ----------
create table if not exists public.stock (
  product_id text primary key references public.products (id) on delete cascade,
  status text not null default 'full' check (status in ('full', 'limited', 'out')),
  types text not null default 'both' check (types in ('both', 'Ripe', 'Unripe')),
  qty jsonb not null default '{}'::jsonb,             -- e.g. {"Ripe": 12, "Unripe": 4} or {"": 10}
  updated_at timestamptz not null default now()
);

-- ---------- delivery batches ----------
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  number integer not null,
  date date not null,                                  -- expected delivery
  closes date,                                         -- last day to order (optional)
  note text not null default '' check (char_length(note) <= 80),
  show boolean not null default true,                  -- pop-up on the order page
  pickups text[] not null default array['UNILAG', 'Charity Pavilion'],
  home boolean not null default true,                  -- home delivery offered
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index if not exists one_open_batch on public.batches ((status)) where status = 'open';

-- ---------- orders ----------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique check (ref ~ '^DG-[0-9]{4}-[0-9]{4}$'),
  created_at timestamptz not null default now(),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  phone text not null check (phone ~ '^0[789][01][0-9]{8}$'),
  email text not null default '' check (char_length(email) <= 120),
  order_type text not null check (order_type in ('Personal', 'Event', 'Reseller')),
  location text not null check (char_length(location) between 1 and 60),
  address text not null default '' check (char_length(address) <= 300),
  review text not null default '' check (char_length(review) <= 500),
  total integer not null check (total > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'out', 'delivered', 'cancelled')),
  payer_name text not null default '' check (char_length(payer_name) <= 80),   -- name on the account they paid from
  receipt_path text not null default '',                                       -- transfer receipt in the private "receipts" bucket
  batch_id uuid references public.batches (id) on delete set null,
  awaiting_batch boolean not null default false,       -- ordered between batches: needs a delivery date
  history jsonb not null default '[]'::jsonb           -- [{status, at, batchId?}]
);
create index if not exists orders_created on public.orders (created_at desc);
create index if not exists orders_phone on public.orders (phone, created_at desc);

create table if not exists public.order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id text not null,
  name text not null,
  type text not null default '' check (type in ('', 'Ripe', 'Unripe')),
  qty integer not null check (qty between 1 and 50),
  price integer not null check (price > 0)
);
create index if not exists order_items_order on public.order_items (order_id);

-- ---------- reviews pushed to the home page ----------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  tag text not null default '' check (char_length(tag) <= 40),
  text text not null check (char_length(text) between 1 and 400),
  date_label text not null default '',                 -- e.g. "March 2026" for the samples
  sample boolean not null default false,
  order_id uuid references public.orders (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists reviews_created on public.reviews (created_at desc);

-- ---------- promo flyer (one row) ----------
create table if not exists public.promo (
  id integer primary key default 1 check (id = 1),
  version text not null,                               -- changes with every new flyer
  image text not null,
  link text not null default 'order',                  -- 'none' | 'order' | product id
  until date,
  alt text not null default '' check (char_length(alt) <= 160),
  show boolean not null default true,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Access for the website (needed when "Grant API access to new tables
-- automatically" is off). Row Level Security below decides WHICH rows.
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;
grant select on public.products, public.stock, public.batches, public.reviews, public.promo to anon, authenticated;
grant insert, update, delete on public.products, public.stock, public.batches, public.reviews, public.promo to authenticated;
grant select, insert, update, delete on public.orders, public.order_items to authenticated;
grant select on public.admins to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all on all tables in schema public to service_role;          -- the order-email script (server only)
grant all on all sequences in schema public to service_role;
grant execute on function public.is_admin(), public.lagos_today() to anon, authenticated, service_role;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.admins      enable row level security;
alter table public.products    enable row level security;
alter table public.stock       enable row level security;
alter table public.batches     enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.reviews     enable row level security;
alter table public.promo       enable row level security;

do $$
declare t text;
begin
  -- public read + admin write
  foreach t in array array['products', 'stock', 'batches', 'reviews', 'promo'] loop
    execute format('drop policy if exists "%1$s: anyone can read" on public.%1$I', t);
    execute format('create policy "%1$s: anyone can read" on public.%1$I for select using (true)', t);
    execute format('drop policy if exists "%1$s: admin can change" on public.%1$I', t);
    execute format('create policy "%1$s: admin can change" on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
  -- admin only (customers add orders through place_order(), never directly)
  foreach t in array array['orders', 'order_items'] loop
    execute format('drop policy if exists "%1$s: admin only" on public.%1$I', t);
    execute format('create policy "%1$s: admin only" on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

drop policy if exists "admins: see yourself" on public.admins;
create policy "admins: see yourself" on public.admins for select to authenticated using (user_id = auth.uid());

-- =====================================================================
-- place_order(): the ONLY way customers can create an order.
-- Checks everything on the server, so the website can't be tricked:
-- real products, real prices (total is calculated here), stock limits,
-- delivery location offered by the batch, phone format, spam limits.
-- =====================================================================
create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid;
  v_ref text := p ->> 'ref';
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_phone text := regexp_replace(coalesce(p ->> 'phone', ''), '[\s\-().]', '', 'g');
  v_type text := p ->> 'orderType';
  v_location text := btrim(coalesce(p ->> 'location', ''));
  v_address text := btrim(coalesce(p ->> 'address', ''));
  v_total integer := 0;
  v_item jsonb;
  v_product public.products;
  v_stock public.stock;
  v_qty integer;
  v_itype text;
  v_left integer;
  v_batch public.batches;
  v_places_batch public.batches;
  v_offered text[];
  v_taking boolean := false;
  v_lines jsonb := '[]'::jsonb;
begin
  -- spam trap: a hidden field real people never fill in
  if coalesce(p ->> 'website', '') <> '' then raise exception 'Order rejected'; end if;

  -- phone: 0801…, +234801…, 234801… → 0801…
  v_phone := regexp_replace(v_phone, '^\+?234', '0');
  if v_phone !~ '^0[789][01][0-9]{8}$' then raise exception 'Enter a valid mobile number'; end if;

  -- slow down floods: max 5 orders per phone in 10 minutes, 40 per minute overall
  if (select count(*) from orders where phone = v_phone and created_at > now() - interval '10 minutes') >= 5
     or (select count(*) from orders where created_at > now() - interval '1 minute') >= 40 then
    raise exception 'Too many orders just now. Please wait a few minutes and try again.';
  end if;

  -- delivery batch: the open one if it's still taking orders, else "awaiting new batch"
  select * into v_batch from batches where status = 'open' limit 1;
  v_taking := v_batch.id is not null and v_batch.date >= lagos_today() and (v_batch.closes is null or v_batch.closes >= lagos_today());

  -- delivery location must be one this batch offers (or the latest batch, if none is open)
  select * into v_places_batch from batches order by (status = 'open') desc, number desc limit 1;
  if v_places_batch.id is null then
    v_offered := array['UNILAG', 'Charity Pavilion', 'Home Delivery'];
  else
    v_offered := v_places_batch.pickups || case when v_places_batch.home then array['Home Delivery'] else array[]::text[] end;
  end if;
  if not (v_location = any (v_offered)) then raise exception 'Choose one of the delivery locations offered'; end if;
  if v_location = 'Home Delivery' and char_length(v_address) < 5 then raise exception 'Enter your home address'; end if;

  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') not between 1 and 20 then
    raise exception 'Your order is empty';
  end if;

  -- 1) check every item, apply stock limits and price it (prices come from the database, never the website)
  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select * into v_product from products where id = v_item ->> 'id';
    if v_product.id is null then raise exception 'A product in your order is no longer available'; end if;
    v_qty := (v_item ->> 'qty')::integer;
    if v_qty is null or v_qty not between 1 and 50 then raise exception 'Check the quantities'; end if;
    v_itype := coalesce(v_item ->> 'type', '');
    -- plantain packs come ripe or unripe; potato packs have no type
    if v_product.name ~* 'potato' then v_itype := '';
    elsif v_itype not in ('Ripe', 'Unripe') then raise exception 'Choose ripe or unripe for %', v_product.name; end if;

    -- stock rules (set in the admin)
    select * into v_stock from stock where product_id = v_product.id for update;
    if v_stock.product_id is not null then
      if v_stock.status = 'out' then raise exception '% is sold out', v_product.name; end if;
      if v_itype <> '' and v_stock.types <> 'both' and v_stock.types <> v_itype then
        raise exception '% is only available %', v_product.name, lower(v_stock.types);
      end if;
      if v_stock.status = 'limited' then
        v_left := coalesce((v_stock.qty ->> v_itype)::integer, 0);
        if v_qty > v_left then raise exception 'Only % % left', v_left, v_product.name; end if;
        update stock set qty = jsonb_set(qty, array[v_itype], to_jsonb(v_left - v_qty)), updated_at = now()
          where product_id = v_product.id;
        -- limited stock that has run out everywhere becomes "Sold out"
        update stock s set status = 'out'
         where s.product_id = v_product.id
           and not exists (select 1 from jsonb_each_text(s.qty) q where q.value::integer > 0);
      end if;
    end if;

    v_total := v_total + v_qty * v_product.price;
    v_lines := v_lines || jsonb_build_object('id', v_product.id, 'name', v_product.name, 'type', v_itype, 'qty', v_qty, 'price', v_product.price);
  end loop;

  -- 2) save the order once, complete and with the real total (the email alert reads this row)
  insert into orders (ref, customer_name, phone, email, order_type, location, address, review, total,
                      payer_name, receipt_path, batch_id, awaiting_batch, history)
  values (v_ref, v_name, v_phone, btrim(coalesce(p ->> 'email', '')), v_type, v_location,
          case when v_location = 'Home Delivery' then v_address else '' end,
          btrim(coalesce(p ->> 'review', '')), v_total,
          btrim(coalesce(p ->> 'payerName', '')), coalesce(p ->> 'receiptPath', ''),
          case when v_taking then v_batch.id end, not v_taking,
          jsonb_build_array(jsonb_build_object('status', 'pending', 'at', now())))
  returning id into v_order_id;

  insert into order_items (order_id, product_id, name, type, qty, price)
  select v_order_id, l ->> 'id', l ->> 'name', l ->> 'type', (l ->> 'qty')::integer, (l ->> 'price')::integer
    from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'ref', v_ref, 'total', v_total, 'awaiting', not v_taking,
    'deliveryDate', case when v_taking then v_batch.date end,
    'deliveryNote', case when v_taking then v_batch.note end,
    'items', v_lines);
exception
  when unique_violation then raise exception 'REF_TAKEN';   -- the website picks a new reference and retries
end $$;

revoke all on function public.place_order(jsonb) from public;
grant execute on function public.place_order(jsonb) to anon, authenticated;

-- =====================================================================
-- Storage (photos and receipts)
--   product-photos  public: product photos and the promo flyer (admin uploads)
--   receipts        private: transfer receipts (customers can upload, only admin can view)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 3145728, array['image/webp', 'image/jpeg', 'image/png']),
       ('receipts', 'receipts', false, 3145728, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "photos: admin can upload" on storage.objects;
create policy "photos: admin can upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and public.is_admin());
drop policy if exists "photos: admin can change" on storage.objects;
create policy "photos: admin can change" on storage.objects for update to authenticated
  using (bucket_id = 'product-photos' and public.is_admin());
drop policy if exists "photos: admin can delete" on storage.objects;
create policy "photos: admin can delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and public.is_admin());

drop policy if exists "receipts: customers can upload" on storage.objects;
create policy "receipts: customers can upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'receipts' and name ~ '^[0-9]{4}/DG-[0-9]{4}-[0-9]{4}-[a-z0-9]{6,}\.(webp|jpg|png)$');
drop policy if exists "receipts: admin can view" on storage.objects;
create policy "receipts: admin can view" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_admin());
drop policy if exists "receipts: admin can delete" on storage.objects;
create policy "receipts: admin can delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_admin());

-- =====================================================================
-- Starting data: your current products (photos stay on GitHub Pages,
-- so they don't use Supabase bandwidth) and the 5 sample reviews.
-- Only added if the tables are empty.
-- =====================================================================
insert into public.products (id, name, price, "group", weight, description, photos, sort)
select * from (values
  ('ziploc',         'Ziploc',                 1000, 'sachet', '100 g',     'A convenient, crunchy pack for a quick snack or little treat.',            array['asset/products/ziploc/1.webp'], 1),
  ('refill-2000',    'Refill Pack 2k',         2000, 'sachet', '250 g',     'Light, crispy and satisfying — perfect to keep stocked.',                 array['asset/products/refill-2000/1.webp'], 2),
  ('plantain-dozen', 'Plantain Chips — Dozen', 3000, 'sachet', '12 × 50 g', 'A generous plantain option for sharing, events and resellers.',           array['asset/products/plantain-dozen/1.webp'], 3),
  ('potato-dozen',   'Potato Chips — Dozen',   3000, 'sachet', '12 × 50 g', 'Crunchy potato chips for something a little different.',                 array['asset/products/potato-dozen/1.webp'], 4),
  ('small-jar',      'Small Jar',              3500, 'jar',    '400 g',     'A handy jar filled with crispy plantain goodness.',                       array['asset/products/small-jar/1.webp'], 5),
  ('refill-4000',    'Refill Pack 4k',         4000, 'jar',    '500 g',     'A larger refill for your jar or for sharing.',                            array['asset/products/refill-4000/1.webp'], 6),
  ('big-jar',        'Big Jar',                5500, 'jar',    '900 g',     'A generous jar for homes, offices, parties and serious snackers.',        array['asset/products/big-jar/1.webp'], 7),
  ('refill-6000',    'Refill Pack 6k',         6000, 'jar',    '1 kg',      'A large refill option for bigger orders and regular customers.',          array['asset/products/refill-6000/1.webp'], 8)
) as v (id, name, price, "group", weight, description, photos, sort)
where not exists (select 1 from public.products);

insert into public.reviews (name, tag, text, date_label, sample, created_at)
select * from (values
  ('Blessing N.', 'Ordered on WhatsApp', 'Quick response on WhatsApp, fast delivery, and the chips arrived crisp and well packed. Will definitely order again.', 'January 2026', true, now() - interval '5 minutes'),
  ('Ibrahim M.',  'Plantain chips',      'The plantain chips taste like they were made that morning. You can tell the difference — it''s the freshness that keeps me coming back.', 'January 2026', true, now() - interval '4 minutes'),
  ('Chidinma E.', 'Party order',         'Ordered for a small party and everyone asked where I got them from. Divine Grace chips never disappoint — fresh and perfectly seasoned.', 'February 2026', true, now() - interval '3 minutes'),
  ('Tunde A.',    'Office orders',       'I order for my office every month. Clean packaging, great taste, and the refill packs make it easy to keep stocked without waste.', 'February 2026', true, now() - interval '2 minutes'),
  ('Amaka O.',    'Big Jar regular',     'The crunch is unbeatable. Every pack tastes fresh, and my family finishes them so fast. The big jar is now a permanent fixture in our home.', 'March 2026', true, now() - interval '1 minute')
) as v (name, tag, text, date_label, sample, created_at)
where not exists (select 1 from public.reviews);
