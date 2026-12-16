-- Outgoing invoice finalization and status transitions.
-- Do not execute until 0008 has been committed. finalized and sent must
-- already exist. This file does not recreate invoices or invoice_lines.
-- Option B: each issue year has its own counter in company_invoice_sequences.
-- Finalizing another year does not reset the counter of the current year.

-- Incoming invoices keep draft, pending, delivered, rejected, received and
-- cancelled. finalized and sent are outgoing statuses only.
do $$
begin
  if exists (
    select 1
    from public.invoices
    where invoice_type = 'incoming'
      and document_status in ('finalized', 'sent')
  ) then
    raise exception 'incoming_invoice_status_invalid' using errcode = '23514';
  end if;
end;
$$;

alter table public.invoices drop constraint if exists invoices_incoming_status_check;
alter table public.invoices
  add constraint invoices_incoming_status_check check (
    case
      when invoice_type = 'incoming'
        and document_status in ('finalized', 'sent') then false
      else true
    end
  );
--
-- The allocator is SECURITY DEFINER so current_user inside it is postgres.
-- companies_protect_sensitive_settings allows postgres to change
-- invoice_next_number. A member calling the table directly is not postgres
-- and cannot move that counter or the protected invoice columns.

create or replace function public.finalize_outgoing_invoice(p_invoice_id uuid)
returns text
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_invoice public.invoices%rowtype;
  v_customer public.customers%rowtype;
  v_company public.companies%rowtype;
  v_issue_year integer;
  v_sequence_year integer;
  v_start integer;
  v_seq integer;
  v_sequence_text text;
  v_number text;
  v_subtotal numeric(14,2);
  v_vat numeric(14,2);
  v_breakdown jsonb;
  v_term integer;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if not public.is_company_member(v_invoice.company_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if v_invoice.invoice_type is distinct from 'outgoing' then
    raise exception 'outgoing_invoice_required' using errcode = '23514';
  end if;

  if v_invoice.document_status is distinct from 'draft' then
    raise exception 'outgoing_draft_required' using errcode = '23514';
  end if;

  if v_invoice.invoice_number is not null then
    raise exception 'outgoing_draft_already_numbered' using errcode = '23514';
  end if;

  if v_invoice.customer_id is null then
    raise exception 'customer_required' using errcode = '23502';
  end if;

  if v_invoice.due_date is null or v_invoice.due_date < v_invoice.issue_date then
    raise exception 'due_date_invalid' using errcode = '23514';
  end if;

  select * into v_customer
  from public.customers
  where id = v_invoice.customer_id
  for update;

  if not found then
    raise exception 'customer_not_found' using errcode = '23503';
  end if;

  if v_customer.company_id is distinct from v_invoice.company_id then
    raise exception 'customer_company_mismatch' using errcode = '23514';
  end if;

  if v_customer.archived_at is not null then
    raise exception 'archived_customer' using errcode = '23514';
  end if;

  if v_customer.name is null or btrim(v_customer.name) = ''
     or v_customer.address_line1 is null or btrim(v_customer.address_line1) = ''
     or v_customer.postal_code is null or btrim(v_customer.postal_code) = ''
     or v_customer.city is null or btrim(v_customer.city) = ''
     or v_customer.country_code is null or btrim(v_customer.country_code) = ''
  then
    raise exception 'invoice_buyer_incomplete' using errcode = '23514';
  end if;

  perform 1
  from public.invoice_lines
  where invoice_id = p_invoice_id
  for update;

  if not exists (
    select 1 from public.invoice_lines where invoice_id = p_invoice_id
  ) then
    raise exception 'invoice_lines_required' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.invoice_lines
    where invoice_id = p_invoice_id
      and (
        description is null
        or btrim(description) = ''
        or quantity <= 0
        or unit_price < 0
        or discount_rate <> 0
        or vat_category is distinct from 'S'
        or vat_rate not in (0, 6, 12, 21)
      )
  ) then
    raise exception 'invoice_line_invalid' using errcode = '23514';
  end if;

  update public.invoice_lines
  set line_net_amount = round(quantity * unit_price, 2)
  where invoice_id = p_invoice_id;

  select coalesce(sum(line_net_amount), 0)
    into v_subtotal
  from public.invoice_lines
  where invoice_id = p_invoice_id;

  select jsonb_agg(
           jsonb_build_object(
             'rate', grouped.rate,
             'taxable', grouped.taxable,
             'vat', round(grouped.taxable * grouped.rate / 100, 2)
           )
           order by grouped.rate
         ),
         coalesce(sum(round(grouped.taxable * grouped.rate / 100, 2)), 0)
    into v_breakdown, v_vat
  from (
    select vat_rate as rate, sum(line_net_amount) as taxable
    from public.invoice_lines
    where invoice_id = p_invoice_id
    group by vat_rate
  ) as grouped;

  select * into v_company
  from public.companies
  where id = v_invoice.company_id
  for update;

  if v_company.legal_name is null or btrim(v_company.legal_name) = ''
     or v_company.vat_number is null or btrim(v_company.vat_number) = ''
     or v_company.address_line1 is null or btrim(v_company.address_line1) = ''
     or v_company.postal_code is null or btrim(v_company.postal_code) = ''
     or v_company.city is null or btrim(v_company.city) = ''
     or v_company.country_code is null or btrim(v_company.country_code) = ''
     or v_company.email is null or btrim(v_company.email) = ''
  then
    raise exception 'invoice_seller_incomplete' using errcode = '23514';
  end if;

  v_issue_year := extract(year from v_invoice.issue_date)::integer;
  if v_company.invoice_number_include_year
     and (v_issue_year < 2000 or v_issue_year > 2100) then
    raise exception 'invoice_sequence_year_invalid' using errcode = '23514';
  end if;

  v_sequence_year := case
    when v_company.invoice_number_include_year then v_issue_year
    else 0
  end;

  -- The company row is already locked, so two finalizations cannot create
  -- the same year twice. The first series of a company starts at the
  -- configured invoice_next_number. Every later year starts at 1.
  -- Changing that setting afterwards does not move an existing counter.
  if not exists (
    select 1
    from public.company_invoice_sequences
    where company_id = v_company.id
  ) then
    v_start := v_company.invoice_next_number;
  else
    v_start := 1;
  end if;

  insert into public.company_invoice_sequences (company_id, sequence_year, next_number)
  values (v_company.id, v_sequence_year, v_start)
  on conflict (company_id, sequence_year) do nothing;

  select next_number
    into v_seq
  from public.company_invoice_sequences
  where company_id = v_company.id
    and sequence_year = v_sequence_year
  for update;

  if not found then
    raise exception 'invoice_number_exhausted' using errcode = '23514';
  end if;

  -- 999999 can be issued. The stored counter may then be 1000000, which
  -- means the series is exhausted. The table check allows that value.
  if v_seq < 1 or v_seq > 999999 then
    raise exception 'invoice_number_exhausted' using errcode = '23514';
  end if;

  -- lpad truncates when the value is longer than 4 characters, so 999999
  -- would be stored as 9999 and could collide with an earlier number.
  -- Pad only values that are shorter than 4 digits.
  v_sequence_text := case
    when char_length(v_seq::text) > 4 then v_seq::text
    else pg_catalog.lpad(v_seq::text, 4, '0')
  end;

  if v_company.invoice_number_include_year then
    v_number := v_company.invoice_number_prefix
      || v_issue_year::text
      || '-'
      || v_sequence_text;
  else
    v_number := v_company.invoice_number_prefix || v_sequence_text;
  end if;

  update public.company_invoice_sequences
  set next_number = v_seq + 1
  where company_id = v_company.id
    and sequence_year = v_sequence_year;

  v_term := coalesce(v_invoice.payment_term_days, v_company.default_payment_term_days);
  if v_term is null or v_term not in (14, 30, 60) then
    raise exception 'invoice_payment_term_invalid' using errcode = '23514';
  end if;

  update public.invoices
  set invoice_number = v_number,
      subtotal = v_subtotal,
      vat_total = v_vat,
      total = v_subtotal + v_vat,
      vat_breakdown = v_breakdown,
      payment_term_days = v_term,
      seller_snapshot = jsonb_build_object(
        'legal_name', v_company.legal_name,
        'vat_number', v_company.vat_number,
        'enterprise_number', v_company.enterprise_number,
        'address_line1', v_company.address_line1,
        'postal_code', v_company.postal_code,
        'city', v_company.city,
        'country_code', v_company.country_code,
        'email', v_company.email,
        'phone', v_company.phone,
        'website', v_company.website
      ),
      buyer_snapshot = jsonb_build_object(
        'name', v_customer.name,
        'customer_kind', v_customer.customer_kind,
        'first_name', v_customer.first_name,
        'last_name', v_customer.last_name,
        'vat_number', v_customer.vat_number,
        'enterprise_number', v_customer.enterprise_number,
        'email', v_customer.email,
        'phone', v_customer.phone,
        'address_line1', v_customer.address_line1,
        'postal_code', v_customer.postal_code,
        'city', v_customer.city,
        'country_code', v_customer.country_code
      ),
      document_status = 'finalized',
      finalized_at = pg_catalog.now()
  where id = p_invoice_id;

  return v_number;
end;
$$;

create or replace function public.cancel_outgoing_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_invoice public.invoices%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if not public.is_company_member(v_invoice.company_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if v_invoice.invoice_type is distinct from 'outgoing' then
    raise exception 'outgoing_invoice_required' using errcode = '23514';
  end if;

  if v_invoice.document_status = 'sent' or v_invoice.sent_at is not null then
    raise exception 'invoice_sent_cannot_cancel' using errcode = '23514';
  end if;

  if v_invoice.document_status = 'draft' then
    update public.invoices
    set document_status = 'cancelled',
        cancelled_at = pg_catalog.now()
    where id = p_invoice_id;
    return;
  end if;

  if v_invoice.document_status = 'finalized' then
    update public.invoices
    set document_status = 'cancelled',
        cancelled_at = pg_catalog.now()
    where id = p_invoice_id;
    return;
  end if;

  raise exception 'invoice_cancel_not_allowed' using errcode = '23514';
end;
$$;

create or replace function public.mark_outgoing_invoice_sent(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_invoice public.invoices%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if not public.is_company_member(v_invoice.company_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if v_invoice.invoice_type is distinct from 'outgoing'
     or v_invoice.document_status is distinct from 'finalized'
     or v_invoice.sent_at is not null
     or v_invoice.invoice_number is null then
    raise exception 'invoice_not_ready_to_send' using errcode = '23514';
  end if;

  update public.invoices
  set document_status = 'sent',
      sent_at = pg_catalog.now()
  where id = p_invoice_id;
end;
$$;

-- Owner postgres makes SECURITY DEFINER run as postgres. The sequence trigger
-- allows that role to insert and advance a year counter. CREATE OR REPLACE
-- keeps old grants, so every existing grantee is revoked before authenticated
-- receives EXECUTE.
alter function public.finalize_outgoing_invoice(uuid) owner to postgres;
alter function public.cancel_outgoing_invoice(uuid) owner to postgres;
alter function public.mark_outgoing_invoice_sent(uuid) owner to postgres;

do $$
declare
  fn_name text;
  fn_signature text;
  grantee_oid oid;
  role_name text;
  grantees oid[];
begin
  foreach fn_name in array array[
    'finalize_outgoing_invoice',
    'cancel_outgoing_invoice',
    'mark_outgoing_invoice_sent'
  ]
  loop
    fn_signature := format('public.%I(uuid)', fn_name);
    execute format('revoke all on function %s from public', fn_signature);
    execute format('revoke all on function %s from anon', fn_signature);
    execute format('revoke all on function %s from authenticated', fn_signature);
    execute format('revoke all on function %s from service_role', fn_signature);

    select coalesce(array_agg(distinct acl.grantee), '{}'::oid[])
      into grantees
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    cross join lateral aclexplode(proc.proacl) as acl
    where ns.nspname = 'public'
      and proc.proname = fn_name
      and proc.pronargs = 1;

    foreach grantee_oid in array grantees
    loop
      if grantee_oid = 0 then
        execute format('revoke all on function %s from public', fn_signature);
      else
        select pg_roles.rolname into role_name
        from pg_roles
        where pg_roles.oid = grantee_oid;
        if role_name is not null then
          execute format('revoke all on function %s from %I', fn_signature, role_name);
        end if;
      end if;
    end loop;

    execute format('grant execute on function %s to authenticated', fn_signature);
  end loop;
end;
$$;

-- Authenticated writes cannot set the number, totals, snapshots or status.
-- The functions above run as postgres and are allowed through.
create or replace function public.invoices_protect_member_writes()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' and new.invoice_type = 'outgoing' then
    if new.document_status is distinct from 'draft'
       or new.invoice_number is not null
       or new.subtotal is distinct from 0
       or new.vat_total is distinct from 0
       or new.total is distinct from 0
       or new.seller_snapshot is not null
       or new.buyer_snapshot is not null
       or new.vat_breakdown is not null
       or new.finalized_at is not null
       or new.sent_at is not null
       or new.cancelled_at is not null
       or new.payment_status is distinct from 'unpaid'
    then
      raise exception 'outgoing_draft_insert_only' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and (old.invoice_type = 'outgoing' or new.invoice_type = 'outgoing') then
    if old.document_status is distinct from 'draft' then
      raise exception 'invoice_locked' using errcode = '42501';
    end if;

    if new.document_status is distinct from old.document_status then
      raise exception 'invoice_status_change_required' using errcode = '42501';
    end if;

    if new.invoice_number is distinct from old.invoice_number
       or new.subtotal is distinct from old.subtotal
       or new.vat_total is distinct from old.vat_total
       or new.total is distinct from old.total
       or new.seller_snapshot is distinct from old.seller_snapshot
       or new.buyer_snapshot is distinct from old.buyer_snapshot
       or new.vat_breakdown is distinct from old.vat_breakdown
       or new.finalized_at is distinct from old.finalized_at
       or new.sent_at is distinct from old.sent_at
       or new.cancelled_at is distinct from old.cancelled_at
       or new.payment_status is distinct from old.payment_status
       or new.invoice_type is distinct from old.invoice_type
       or new.currency is distinct from old.currency
    then
      raise exception 'invoice_field_locked' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' and new.invoice_type = 'incoming' then
    if new.document_status in ('finalized', 'sent')
       or new.seller_snapshot is not null
       or new.buyer_snapshot is not null
       or new.vat_breakdown is not null
       or new.finalized_at is not null
       or new.sent_at is not null
    then
      raise exception 'incoming_invoice_insert_invalid' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.invoice_type = 'incoming' then
    if new.invoice_number is distinct from old.invoice_number
       or new.subtotal is distinct from old.subtotal
       or new.vat_total is distinct from old.vat_total
       or new.total is distinct from old.total
       or new.seller_snapshot is distinct from old.seller_snapshot
       or new.buyer_snapshot is distinct from old.buyer_snapshot
       or new.vat_breakdown is distinct from old.vat_breakdown
       or new.finalized_at is distinct from old.finalized_at
       or new.sent_at is distinct from old.sent_at
       or new.cancelled_at is distinct from old.cancelled_at
       or new.invoice_type is distinct from old.invoice_type
       or new.currency is distinct from old.currency
    then
      raise exception 'invoice_field_locked' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists invoices_protect_member_writes on public.invoices;
create trigger invoices_protect_member_writes
  before insert or update on public.invoices
  for each row execute function public.invoices_protect_member_writes();

revoke all on function public.invoices_protect_member_writes() from public;
revoke all on function public.invoices_protect_member_writes() from anon;
revoke all on function public.invoices_protect_member_writes() from authenticated;
revoke all on function public.invoices_protect_member_writes() from service_role;

-- Outgoing lines can be written only while that invoice is a draft.
-- Incoming lines can be inserted and updated. Deletes stay limited to an
-- outgoing draft. Finalization updates lines while the invoice is still a
-- draft, and it runs as postgres. PostgreSQL checks EXECUTE on a trigger
-- function when the trigger is created, not on every later row change.
-- The revokes below stay so these functions are not directly callable.
create or replace function public.invoice_lines_protect_finalized()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_target_id uuid;
  v_target_type public.invoice_type;
  v_target_status public.invoice_document_status;
  v_source_type public.invoice_type;
  v_source_status public.invoice_document_status;
begin
  if current_user in ('postgres', 'supabase_admin') then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  v_target_id := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;

  select invoice.invoice_type, invoice.document_status
    into v_target_type, v_target_status
  from public.invoices as invoice
  where invoice.id = v_target_id;

  if tg_op = 'DELETE' then
    if v_target_type is distinct from 'outgoing'
       or v_target_status is distinct from 'draft' then
      raise exception 'invoice_lines_locked' using errcode = '42501';
    end if;
    return old;
  end if;

  if v_target_type is null
     or (v_target_type = 'outgoing' and v_target_status is distinct from 'draft') then
    raise exception 'invoice_lines_locked' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.invoice_id is distinct from old.invoice_id then
    select invoice.invoice_type, invoice.document_status
      into v_source_type, v_source_status
    from public.invoices as invoice
    where invoice.id = old.invoice_id;

    if v_source_type is null
       or (v_source_type = 'outgoing' and v_source_status is distinct from 'draft') then
      raise exception 'invoice_lines_locked' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists invoice_lines_protect_finalized on public.invoice_lines;
create trigger invoice_lines_protect_finalized
  before insert or update or delete on public.invoice_lines
  for each row execute function public.invoice_lines_protect_finalized();

revoke all on function public.invoice_lines_protect_finalized() from public;
revoke all on function public.invoice_lines_protect_finalized() from anon;
revoke all on function public.invoice_lines_protect_finalized() from authenticated;
revoke all on function public.invoice_lines_protect_finalized() from service_role;
