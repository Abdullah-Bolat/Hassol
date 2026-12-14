-- Project Invoice: initial multi-tenant schema
-- Run in Supabase SQL Editor or with Supabase CLI.
-- All monetary values use NUMERIC, never floating point.

create extension if not exists pgcrypto;

create type public.company_role as enum ('owner', 'admin', 'member');
create type public.invoice_type as enum ('incoming', 'outgoing');
create type public.invoice_payment_status as enum ('unpaid', 'partially_paid', 'paid', 'overdue');
create type public.invoice_document_status as enum ('draft', 'pending', 'delivered', 'rejected', 'received', 'cancelled');
create type public.peppol_direction as enum ('inbound', 'outbound');
create type public.peppol_status as enum ('queued', 'processing', 'delivered', 'failed', 'received');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  vat_number text,
  enterprise_number text,
  peppol_participant_id text,
  address_line1 text,
  postal_code text,
  city text,
  country_code char(2) not null default 'BE',
  email text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.company_members (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.company_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  vat_number text,
  peppol_participant_id text,
  email text,
  phone text,
  address_line1 text,
  postal_code text,
  city text,
  country_code char(2) not null default 'BE',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  invoice_type public.invoice_type not null,
  invoice_number text not null,
  issue_date date not null,
  due_date date,
  currency char(3) not null default 'EUR',
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  vat_total numeric(14,2) not null default 0 check (vat_total >= 0),
  total numeric(14,2) not null default 0 check (total >= 0),
  payment_status public.invoice_payment_status not null default 'unpaid',
  document_status public.invoice_document_status not null default 'draft',
  buyer_reference text,
  purchase_order_reference text,
  notes text,
  source text not null default 'manual' check (source in ('manual','peppol','upload')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, invoice_type, invoice_number)
);

create index invoices_company_issue_date_idx on public.invoices(company_id, issue_date desc);
create index invoices_company_payment_status_idx on public.invoices(company_id, payment_status);
create index invoices_company_type_idx on public.invoices(company_id, invoice_type);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_code text not null default 'C62',
  unit_price numeric(14,4) not null default 0 check (unit_price >= 0),
  vat_rate numeric(5,2) not null default 21 check (vat_rate >= 0 and vat_rate <= 100),
  line_net_amount numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  storage_bucket text not null default 'invoice-documents',
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size >= 0),
  document_kind text not null check (document_kind in ('pdf','ubl','other')),
  checksum_sha256 text,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(storage_bucket, storage_path)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  payment_date date not null,
  reference text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.peppol_messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  direction public.peppol_direction not null,
  provider_name text not null,
  provider_document_id text,
  status public.peppol_status not null default 'queued',
  error_code text,
  error_message text,
  event_payload jsonb,
  sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index peppol_provider_document_unique
  on public.peppol_messages(provider_name, provider_document_id)
  where provider_document_id is not null;

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Membership helper is SECURITY DEFINER to avoid recursive RLS evaluation
-- on company_members. It only returns whether auth.uid() belongs to company.
create or replace function public.is_company_member(target_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_members cm
    where cm.company_id = target_company_id
      and cm.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_company_member(uuid) from public;
grant execute on function public.is_company_member(uuid) to authenticated;

-- Secure onboarding: create a company and make the caller its owner.
create or replace function public.create_company_for_current_user(
  p_legal_name text,
  p_vat_number text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if nullif(trim(p_legal_name), '') is null then
    raise exception 'Company name is required';
  end if;

  insert into public.companies (legal_name, vat_number)
  values (trim(p_legal_name), nullif(trim(p_vat_number), ''))
  returning id into new_company_id;

  insert into public.company_members (company_id, user_id, role)
  values (new_company_id, auth.uid(), 'owner');

  return new_company_id;
end;
$$;

revoke all on function public.create_company_for_current_user(text,text) from public;
grant execute on function public.create_company_for_current_user(text,text) to authenticated;

-- Profile creation for new Auth users.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Enable RLS on all tenant and user tables.
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.documents enable row level security;
alter table public.payments enable row level security;
alter table public.peppol_messages enable row level security;
alter table public.activity_logs enable row level security;

create policy "Users can read own profile" on public.profiles
for select to authenticated using (id = (select auth.uid()));
create policy "Users can update own profile" on public.profiles
for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Members can read their companies" on public.companies
for select to authenticated using (public.is_company_member(id));
create policy "Members can update their companies" on public.companies
for update to authenticated using (public.is_company_member(id)) with check (public.is_company_member(id));

create policy "Members can read company membership" on public.company_members
for select to authenticated using (public.is_company_member(company_id));

create policy "Members can read customers" on public.customers
for select to authenticated using (public.is_company_member(company_id));
create policy "Members can insert customers" on public.customers
for insert to authenticated with check (public.is_company_member(company_id));
create policy "Members can update customers" on public.customers
for update to authenticated using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
create policy "Members can delete customers" on public.customers
for delete to authenticated using (public.is_company_member(company_id));

create policy "Members can read invoices" on public.invoices
for select to authenticated using (public.is_company_member(company_id));
create policy "Members can insert invoices" on public.invoices
for insert to authenticated with check (public.is_company_member(company_id));
create policy "Members can update invoices" on public.invoices
for update to authenticated using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));

create policy "Members can read invoice lines" on public.invoice_lines
for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and public.is_company_member(i.company_id))
);
create policy "Members can insert invoice lines" on public.invoice_lines
for insert to authenticated with check (
  exists (select 1 from public.invoices i where i.id = invoice_id and public.is_company_member(i.company_id))
);
create policy "Members can update invoice lines" on public.invoice_lines
for update to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and public.is_company_member(i.company_id))
) with check (
  exists (select 1 from public.invoices i where i.id = invoice_id and public.is_company_member(i.company_id))
);

create policy "Members can read documents" on public.documents
for select to authenticated using (public.is_company_member(company_id));
create policy "Members can add documents" on public.documents
for insert to authenticated with check (public.is_company_member(company_id));
create policy "Members can delete documents" on public.documents
for delete to authenticated using (public.is_company_member(company_id));

create policy "Members can read payments" on public.payments
for select to authenticated using (public.is_company_member(company_id));
create policy "Members can add payments" on public.payments
for insert to authenticated with check (public.is_company_member(company_id));

create policy "Members can read Peppol messages" on public.peppol_messages
for select to authenticated using (public.is_company_member(company_id));

create policy "Members can read activity logs" on public.activity_logs
for select to authenticated using (public.is_company_member(company_id));

-- NOTE: no client-side write policy for Peppol messages or activity logs.
-- Those should be written by trusted server-side code after provider verification.
