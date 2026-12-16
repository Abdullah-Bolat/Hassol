-- Outgoing invoice preparation. Do not execute until this version is approved.
-- Does not allocate numbers, does not finalize invoices, and does not recreate
-- invoices or invoice_lines. Migrations 0001-0007 stay as they are.
--
-- finalized and sent are added here and must be committed before 0009 uses them.
-- This file does not refer to those new labels.

alter type public.invoice_document_status add value if not exists 'finalized';
alter type public.invoice_document_status add value if not exists 'sent';

-- Existing rows already have a number and a standard VAT rate. Abort rather
-- than rewrite them when that is not true.
do $$
begin
  if exists (
    select 1
    from public.invoices
    where invoice_number is null
      or btrim(invoice_number) = ''
  ) then
    raise exception 'invoices_blank_number' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.invoices
    where currency is distinct from 'EUR'
  ) then
    raise exception 'invoices_currency_not_eur' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.invoice_lines
    where vat_rate not in (0, 6, 12, 21)
  ) then
    raise exception 'invoice_lines_nonstandard_vat' using errcode = '23514';
  end if;
end;
$$;

alter table public.invoices
  add column if not exists payment_term_days integer,
  add column if not exists payment_instructions text,
  add column if not exists seller_snapshot jsonb,
  add column if not exists buyer_snapshot jsonb,
  add column if not exists vat_breakdown jsonb,
  add column if not exists finalized_at timestamptz,
  add column if not exists sent_at timestamptz,
  add column if not exists cancelled_at timestamptz;

-- Outgoing drafts may omit the number. Incoming invoices keep one.
-- finalized and sent are not named here; once they exist, any outgoing status
-- other than draft or cancelled still requires a number. A cancelled draft may
-- keep a null number. A cancelled finalized invoice may keep its number.
alter table public.invoices alter column invoice_number drop not null;

alter table public.invoices drop constraint if exists invoices_number_presence_check;
alter table public.invoices
  add constraint invoices_number_presence_check check (
    case
      when invoice_type = 'incoming' then
        invoice_number is not null and btrim(invoice_number) <> ''
      when invoice_type = 'outgoing' and document_status in ('draft', 'cancelled') then
        true
      when invoice_type = 'outgoing' then
        invoice_number is not null and btrim(invoice_number) <> ''
      else false
    end
  );

alter table public.invoices drop constraint if exists invoices_payment_term_check;
alter table public.invoices
  add constraint invoices_payment_term_check check (
    payment_term_days is null or payment_term_days in (14, 30, 60)
  );

alter table public.invoices drop constraint if exists invoices_snapshot_check;
alter table public.invoices
  add constraint invoices_snapshot_check check (
    (seller_snapshot is null or jsonb_typeof(seller_snapshot) = 'object')
    and (buyer_snapshot is null or jsonb_typeof(buyer_snapshot) = 'object')
    and (vat_breakdown is null or jsonb_typeof(vat_breakdown) = 'array')
  );

alter table public.invoices drop constraint if exists invoices_payment_instructions_check;
alter table public.invoices
  add constraint invoices_payment_instructions_check check (
    payment_instructions is null or char_length(payment_instructions) <= 2000
  );

alter table public.invoices drop constraint if exists invoices_currency_check;
alter table public.invoices
  add constraint invoices_currency_check check (currency = 'EUR');

alter table public.invoice_lines
  add column if not exists position integer,
  add column if not exists discount_rate numeric(5,2) not null default 0,
  add column if not exists vat_category text not null default 'S';

-- New column only. Existing line amounts are not rewritten.
-- A new column is null for every current row, so this numbering cannot collide
-- with a position that was already stored. An empty line table stays valid.
update public.invoice_lines as line
set position = numbered.pos
from (
  select id,
         row_number() over (partition by invoice_id order by created_at, id) as pos
  from public.invoice_lines
) as numbered
where line.id = numbered.id
  and line.position is null;

do $$
begin
  if exists (
    select 1
    from public.invoice_lines
    where position is null
      or position <= 0
  ) then
    raise exception 'invoice_lines_position_invalid' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.invoice_lines
    group by invoice_id, position
    having count(*) > 1
  ) then
    raise exception 'invoice_lines_position_duplicate' using errcode = '23514';
  end if;
end;
$$;

alter table public.invoice_lines
  alter column position set not null;

alter table public.invoice_lines drop constraint if exists invoice_lines_position_check;
alter table public.invoice_lines
  add constraint invoice_lines_position_check check (position is not null and position > 0);

-- The original column checks treat a NULL expression as success. Repeat the
-- requirement inside the check so a null cannot slip through.
do $$
begin
  if exists (
    select 1
    from public.invoice_lines
    where description is null or btrim(description) = ''
  ) then
    raise exception 'invoice_lines_description_blank' using errcode = '23514';
  end if;
end;
$$;

alter table public.invoice_lines drop constraint if exists invoice_lines_description_present_check;
alter table public.invoice_lines
  add constraint invoice_lines_description_present_check check (
    description is not null and btrim(description) <> ''
  );

alter table public.invoice_lines drop constraint if exists invoice_lines_quantity_check;
alter table public.invoice_lines
  add constraint invoice_lines_quantity_check check (
    quantity is not null and quantity > 0
  );

alter table public.invoice_lines drop constraint if exists invoice_lines_unit_price_check;
alter table public.invoice_lines
  add constraint invoice_lines_unit_price_check check (
    unit_price is not null and unit_price >= 0
  );

-- Standard rate S agrees with validateInvoiceDraft: 0, 6, 12 or 21.
-- Another Peppol category can be stored later without changing this column.
-- Z is zero-rated. The other categories accept a legal rate in 0..100.
alter table public.invoice_lines drop constraint if exists invoice_lines_vat_rate_check;
alter table public.invoice_lines drop constraint if exists invoice_lines_vat_check;
alter table public.invoice_lines
  add constraint invoice_lines_vat_check check (
    vat_rate is not null
    and vat_category is not null
    and case
      when vat_category = 'S' then vat_rate in (0, 6, 12, 21)
      when vat_category = 'Z' then vat_rate = 0
      when vat_category in ('E', 'AE', 'K', 'G', 'O', 'L', 'M') then
        vat_rate >= 0 and vat_rate <= 100
      else false
    end
  );

alter table public.invoice_lines drop constraint if exists invoice_lines_discount_not_enabled_check;
alter table public.invoice_lines
  add constraint invoice_lines_discount_not_enabled_check check (discount_rate = 0);

create unique index if not exists invoice_lines_invoice_position_uidx
  on public.invoice_lines (invoice_id, position);

create index if not exists invoices_customer_id_idx on public.invoices (customer_id);
create index if not exists invoice_lines_invoice_id_idx on public.invoice_lines (invoice_id);

create index if not exists invoices_outgoing_open_idx
  on public.invoices (company_id, due_date)
  where invoice_type = 'outgoing'
    and document_status <> 'cancelled'
    and payment_status <> 'paid';

-- One counter per company and calendar year. sequence_year 0 is the single
-- series used when the company number does not include a year.
-- Members may read rows. Only postgres, through finalize_outgoing_invoice,
-- may insert or advance a counter.
create table if not exists public.company_invoice_sequences (
  company_id uuid not null references public.companies(id) on delete cascade,
  sequence_year integer not null,
  next_number integer not null,
  primary key (company_id, sequence_year),
  constraint company_invoice_sequences_year_check check (
    sequence_year = 0 or sequence_year between 2000 and 2100
  ),
  -- 1000000 means the series is exhausted. 999999 is the last number that
  -- finalize_outgoing_invoice may issue.
  constraint company_invoice_sequences_next_check check (
    next_number between 1 and 1000000
  )
);

alter table public.company_invoice_sequences enable row level security;

drop policy if exists "Members can read invoice sequences" on public.company_invoice_sequences;
create policy "Members can read invoice sequences"
  on public.company_invoice_sequences
  for select
  to authenticated
  using (public.is_company_member(company_id));

grant select on public.company_invoice_sequences to authenticated;

create or replace function public.company_invoice_sequences_protect()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  raise exception 'invoice_sequence_locked' using errcode = '42501';
end;
$$;

drop trigger if exists company_invoice_sequences_protect on public.company_invoice_sequences;
create trigger company_invoice_sequences_protect
  before insert or update or delete on public.company_invoice_sequences
  for each row execute function public.company_invoice_sequences_protect();

revoke all on function public.company_invoice_sequences_protect() from public;
revoke all on function public.company_invoice_sequences_protect() from anon;
revoke all on function public.company_invoice_sequences_protect() from authenticated;
revoke all on function public.company_invoice_sequences_protect() from service_role;

create or replace function public.invoices_protect_company()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.company_id is distinct from old.company_id then
    raise exception 'invoice_company_immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_protect_company on public.invoices;
create trigger invoices_protect_company
  before update of company_id on public.invoices
  for each row execute function public.invoices_protect_company();

revoke all on function public.invoices_protect_company() from public;
revoke all on function public.invoices_protect_company() from anon;
revoke all on function public.invoices_protect_company() from authenticated;
revoke all on function public.invoices_protect_company() from service_role;

-- Existing insert and update policies stay. They are permissive, so they are
-- OR-combined. These restrictive policies are AND-combined with them.
-- A member may write a line on an incoming invoice or on an outgoing draft.
-- A finalized or other non-draft outgoing invoice stays closed.
drop policy if exists "Outgoing draft lines insert" on public.invoice_lines;
drop policy if exists "Invoice lines insert" on public.invoice_lines;
create policy "Invoice lines insert"
  on public.invoice_lines
  as restrictive
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.invoices as invoice
      where invoice.id = invoice_id
        and public.is_company_member(invoice.company_id)
        and (
          invoice.invoice_type = 'incoming'
          or (
            invoice.invoice_type = 'outgoing'
            and invoice.document_status = 'draft'
          )
        )
    )
  );

drop policy if exists "Outgoing draft lines update" on public.invoice_lines;
drop policy if exists "Invoice lines update" on public.invoice_lines;
create policy "Invoice lines update"
  on public.invoice_lines
  as restrictive
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.invoices as invoice
      where invoice.id = invoice_id
        and public.is_company_member(invoice.company_id)
        and (
          invoice.invoice_type = 'incoming'
          or (
            invoice.invoice_type = 'outgoing'
            and invoice.document_status = 'draft'
          )
        )
    )
  )
  with check (
    exists (
      select 1
      from public.invoices as invoice
      where invoice.id = invoice_id
        and public.is_company_member(invoice.company_id)
        and (
          invoice.invoice_type = 'incoming'
          or (
            invoice.invoice_type = 'outgoing'
            and invoice.document_status = 'draft'
          )
        )
    )
  );

-- Permissive policies grant access. A restrictive policy alone would deny
-- every delete. Both are created together, and the restrictive one still
-- applies if a later permissive delete policy is added.
grant delete on public.invoice_lines to authenticated;

drop policy if exists "Members can delete draft invoice lines" on public.invoice_lines;
drop policy if exists "Members can delete outgoing draft invoice lines" on public.invoice_lines;
create policy "Members can delete outgoing draft invoice lines"
  on public.invoice_lines
  as permissive
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.invoices as invoice
      where invoice.id = invoice_id
        and invoice.invoice_type = 'outgoing'
        and invoice.document_status = 'draft'
        and public.is_company_member(invoice.company_id)
    )
  );

drop policy if exists "Outgoing draft lines delete" on public.invoice_lines;
create policy "Outgoing draft lines delete"
  on public.invoice_lines
  as restrictive
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.invoices as invoice
      where invoice.id = invoice_id
        and invoice.invoice_type = 'outgoing'
        and invoice.document_status = 'draft'
        and public.is_company_member(invoice.company_id)
    )
  );
