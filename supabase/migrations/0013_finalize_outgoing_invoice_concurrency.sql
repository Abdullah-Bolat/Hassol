-- Optimistic concurrency for outgoing invoice finalization.
-- Does not edit migrations 0001 through 0012.
-- Does not change cancel_outgoing_invoice or mark_outgoing_invoice_sent.
--
-- The review timestamp is compared only after the invoice row is locked.
-- A concurrent draft edit that committed first changes updated_at, so the
-- later finalization is rejected with stale_invoice_review.
--
-- The old one-argument function is dropped so it cannot remain callable.

drop function if exists public.finalize_outgoing_invoice(uuid);

create or replace function public.finalize_outgoing_invoice(
  p_invoice_id uuid,
  p_expected_updated_at timestamptz
)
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

  -- Compare only after the row lock. A concurrent editor that committed
  -- first has already changed updated_at, so this caller is stale.
  if p_expected_updated_at is null
     or v_invoice.updated_at is distinct from p_expected_updated_at then
    raise exception 'stale_invoice_review' using errcode = '40001';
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

alter function public.finalize_outgoing_invoice(uuid, timestamptz) owner to postgres;

do $$
declare
  fn_signature text := 'public.finalize_outgoing_invoice(uuid, timestamptz)';
  leftover record;
  grantee_oid oid;
  role_name text;
  grantees oid[];
begin
  if exists (
    select 1
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'finalize_outgoing_invoice'
      and proc.pronargs = 1
  ) then
    raise exception 'finalize_old_signature_still_present';
  end if;

  for leftover in
    select pg_catalog.pg_get_function_identity_arguments(proc.oid) as args
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'finalize_outgoing_invoice'
      and proc.pronargs is distinct from 2
  loop
    raise exception 'finalize_unexpected_overload:%', leftover.args;
  end loop;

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
    and proc.proname = 'finalize_outgoing_invoice'
    and proc.pronargs = 2;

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
end;
$$;
