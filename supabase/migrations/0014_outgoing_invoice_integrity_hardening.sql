-- Outgoing invoice integrity hardening.
-- Does not edit migrations 0001 through 0013.
-- Does not change cancel_outgoing_invoice or mark_outgoing_invoice_sent.
--
-- Outgoing draft line writes move behind SECURITY DEFINER RPCs.
-- Incoming invoice line INSERT and UPDATE stay available to authenticated
-- members. Direct outgoing line writes are denied.
--
-- Lock order shared by update and finalize:
--   invoice -> invoice_lines -> customer -> company
-- Create locks the customer first because the invoice row does not exist yet.
-- No line trigger locks the parent invoice, so a reverse lock order cannot
-- be introduced by a line write.

create or replace function public.create_outgoing_invoice_draft(
  p_customer_id uuid,
  p_issue_date date,
  p_due_date date,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_company_id uuid;
  v_invoice_id uuid;
  v_archived timestamptz;
  v_customer_company uuid;
  v_line jsonb;
  v_description text;
  v_quantity numeric;
  v_unit_price numeric;
  v_vat_rate numeric;
  v_position_input numeric;
  v_position integer;
  v_line_net numeric;
  v_subtotal numeric;
  v_vat numeric;
  v_seen_positions integer[] := '{}';
  v_money_max constant numeric := 999999999999.99;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_customer_id is null or p_issue_date is null or p_due_date is null then
    raise exception 'draft_input_incomplete' using errcode = '23514';
  end if;

  if p_due_date < p_issue_date then
    raise exception 'due_date_before_issue' using errcode = '23514';
  end if;

  if p_lines is null or pg_catalog.jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  if pg_catalog.jsonb_array_length(p_lines) < 1
     or pg_catalog.jsonb_array_length(p_lines) > 100 then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  select member.company_id
    into v_company_id
  from public.company_members as member
  where member.user_id = (select auth.uid())
  order by member.created_at asc, member.company_id asc
  limit 1;

  if v_company_id is null then
    raise exception 'company_membership_required' using errcode = '42501';
  end if;

  select customer.archived_at, customer.company_id
    into v_archived, v_customer_company
  from public.customers as customer
  where customer.id = p_customer_id
    and customer.company_id = v_company_id
  for update;

  if not found then
    raise exception 'customer_not_found' using errcode = '23503';
  end if;

  if v_customer_company is distinct from v_company_id then
    raise exception 'customer_company_mismatch' using errcode = '23514';
  end if;

  if v_archived is not null then
    raise exception 'archived_customer' using errcode = '23514';
  end if;

  insert into public.invoices (
    company_id,
    customer_id,
    invoice_type,
    invoice_number,
    issue_date,
    due_date,
    currency,
    subtotal,
    vat_total,
    total,
    payment_status,
    document_status,
    seller_snapshot,
    buyer_snapshot,
    vat_breakdown,
    finalized_at,
    sent_at,
    cancelled_at,
    source
  ) values (
    v_company_id,
    p_customer_id,
    'outgoing',
    null,
    p_issue_date,
    p_due_date,
    'EUR',
    0,
    0,
    0,
    'unpaid',
    'draft',
    null,
    null,
    null,
    null,
    null,
    null,
    'manual'
  )
  returning id into v_invoice_id;

  for v_line in
    select value from pg_catalog.jsonb_array_elements(p_lines)
  loop
    if pg_catalog.jsonb_typeof(v_line) is distinct from 'object' then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    if pg_catalog.jsonb_typeof(v_line->'description') is distinct from 'string'
       or pg_catalog.jsonb_typeof(v_line->'quantity') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'unitPrice') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'vatRate') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'position') is distinct from 'number' then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_description := pg_catalog.btrim(v_line->>'description');
    v_quantity := (v_line->>'quantity')::numeric;
    v_unit_price := (v_line->>'unitPrice')::numeric;
    v_vat_rate := (v_line->>'vatRate')::numeric;
    v_position_input := (v_line->>'position')::numeric;

    if v_description is null
       or pg_catalog.char_length(v_description) < 1
       or pg_catalog.char_length(v_description) > 500
       or v_quantity is null
       or v_quantity <= 0
       or v_quantity > 1000000
       or v_quantity > 99999999999.999
       or pg_catalog.scale(v_quantity) is null
       or pg_catalog.scale(v_quantity) < 0
       or pg_catalog.scale(v_quantity) > 3
       or v_unit_price is null
       or v_unit_price < 0
       or v_unit_price > 1000000
       or v_unit_price > 9999999999.9999
       or pg_catalog.scale(v_unit_price) is null
       or pg_catalog.scale(v_unit_price) < 0
       or pg_catalog.scale(v_unit_price) > 4
       or v_vat_rate is null
       or v_vat_rate not in (0, 6, 12, 21)
       or v_position_input is null
       or v_position_input <> pg_catalog.trunc(v_position_input)
       or v_position_input < 1
       or v_position_input > 100 then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_position := v_position_input::integer;

    if v_position = any (v_seen_positions) then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_seen_positions := v_seen_positions || v_position;
    v_line_net := pg_catalog.round(v_quantity * v_unit_price, 2);

    if v_line_net < 0 or v_line_net > v_money_max then
      raise exception 'draft_amount_overflow' using errcode = '23514';
    end if;

    insert into public.invoice_lines (
      invoice_id,
      position,
      description,
      quantity,
      unit_code,
      unit_price,
      vat_rate,
      vat_category,
      discount_rate,
      line_net_amount
    ) values (
      v_invoice_id,
      v_position,
      v_description,
      v_quantity,
      'C62',
      v_unit_price,
      v_vat_rate,
      'S',
      0,
      v_line_net
    );
  end loop;

  select coalesce(pg_catalog.sum(line.line_net_amount), 0)
    into v_subtotal
  from public.invoice_lines as line
  where line.invoice_id = v_invoice_id;

  select coalesce(pg_catalog.sum(pg_catalog.round(grouped.taxable * grouped.rate / 100, 2)), 0)
    into v_vat
  from (
    select line.vat_rate as rate, pg_catalog.sum(line.line_net_amount) as taxable
    from public.invoice_lines as line
    where line.invoice_id = v_invoice_id
    group by line.vat_rate
  ) as grouped;

  if v_subtotal < 0
     or v_subtotal > v_money_max
     or v_vat < 0
     or v_vat > v_money_max
     or v_subtotal + v_vat > v_money_max then
    raise exception 'draft_amount_overflow' using errcode = '23514';
  end if;

  return v_invoice_id;
end;
$$;

create or replace function public.update_outgoing_invoice_draft(
  p_invoice_id uuid,
  p_customer_id uuid,
  p_issue_date date,
  p_due_date date,
  p_lines jsonb,
  p_expected_updated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_company_id uuid;
  v_invoice public.invoices%rowtype;
  v_archived timestamptz;
  v_customer_company uuid;
  v_line jsonb;
  v_description text;
  v_quantity numeric;
  v_unit_price numeric;
  v_vat_rate numeric;
  v_position_input numeric;
  v_position integer;
  v_line_net numeric;
  v_subtotal numeric;
  v_vat numeric;
  v_seen_positions integer[] := '{}';
  v_money_max constant numeric := 999999999999.99;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_invoice_id is null
     or p_customer_id is null
     or p_issue_date is null
     or p_due_date is null
     or p_expected_updated_at is null then
    raise exception 'draft_input_incomplete' using errcode = '23514';
  end if;

  if p_due_date < p_issue_date then
    raise exception 'due_date_before_issue' using errcode = '23514';
  end if;

  if p_lines is null or pg_catalog.jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  if pg_catalog.jsonb_array_length(p_lines) < 1
     or pg_catalog.jsonb_array_length(p_lines) > 100 then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  select member.company_id
    into v_company_id
  from public.company_members as member
  where member.user_id = (select auth.uid())
  order by member.created_at asc, member.company_id asc
  limit 1;

  if v_company_id is null then
    raise exception 'company_membership_required' using errcode = '42501';
  end if;

  for v_line in
    select value from pg_catalog.jsonb_array_elements(p_lines)
  loop
    if pg_catalog.jsonb_typeof(v_line) is distinct from 'object' then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    if pg_catalog.jsonb_typeof(v_line->'description') is distinct from 'string'
       or pg_catalog.jsonb_typeof(v_line->'quantity') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'unitPrice') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'vatRate') is distinct from 'number'
       or pg_catalog.jsonb_typeof(v_line->'position') is distinct from 'number' then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_description := pg_catalog.btrim(v_line->>'description');
    v_quantity := (v_line->>'quantity')::numeric;
    v_unit_price := (v_line->>'unitPrice')::numeric;
    v_vat_rate := (v_line->>'vatRate')::numeric;
    v_position_input := (v_line->>'position')::numeric;

    if v_description is null
       or pg_catalog.char_length(v_description) < 1
       or pg_catalog.char_length(v_description) > 500
       or v_quantity is null
       or v_quantity <= 0
       or v_quantity > 1000000
       or v_quantity > 99999999999.999
       or pg_catalog.scale(v_quantity) is null
       or pg_catalog.scale(v_quantity) < 0
       or pg_catalog.scale(v_quantity) > 3
       or v_unit_price is null
       or v_unit_price < 0
       or v_unit_price > 1000000
       or v_unit_price > 9999999999.9999
       or pg_catalog.scale(v_unit_price) is null
       or pg_catalog.scale(v_unit_price) < 0
       or pg_catalog.scale(v_unit_price) > 4
       or v_vat_rate is null
       or v_vat_rate not in (0, 6, 12, 21)
       or v_position_input is null
       or v_position_input <> pg_catalog.trunc(v_position_input)
       or v_position_input < 1
       or v_position_input > 100 then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_position := v_position_input::integer;

    if v_position = any (v_seen_positions) then
      raise exception 'draft_line_invalid' using errcode = '23514';
    end if;

    v_seen_positions := v_seen_positions || v_position;
    v_line_net := pg_catalog.round(v_quantity * v_unit_price, 2);

    if v_line_net < 0 or v_line_net > v_money_max then
      raise exception 'draft_amount_overflow' using errcode = '23514';
    end if;
  end loop;

  select invoice.*
    into v_invoice
  from public.invoices as invoice
  where invoice.id = p_invoice_id
    and invoice.company_id = v_company_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if v_invoice.invoice_type is distinct from 'outgoing'
     or v_invoice.document_status is distinct from 'draft' then
    raise exception 'outgoing_draft_required' using errcode = '23514';
  end if;

  if v_invoice.updated_at is distinct from p_expected_updated_at then
    raise exception 'stale_invoice_edit' using errcode = '40001';
  end if;

  perform 1
  from public.invoice_lines as line
  where line.invoice_id = p_invoice_id
  for update;

  select customer.archived_at, customer.company_id
    into v_archived, v_customer_company
  from public.customers as customer
  where customer.id = p_customer_id
    and customer.company_id = v_company_id
  for update;

  if not found then
    raise exception 'customer_not_found' using errcode = '23503';
  end if;

  if v_customer_company is distinct from v_company_id then
    raise exception 'customer_company_mismatch' using errcode = '23514';
  end if;

  if v_archived is not null then
    raise exception 'archived_customer' using errcode = '23514';
  end if;

  update public.invoices as invoice
     set customer_id = p_customer_id,
         issue_date = p_issue_date,
         due_date = p_due_date,
         updated_at = pg_catalog.clock_timestamp()
   where invoice.id = p_invoice_id
     and invoice.company_id = v_company_id
     and invoice.invoice_type = 'outgoing'
     and invoice.document_status = 'draft';

  if not found then
    raise exception 'outgoing_draft_required' using errcode = '23514';
  end if;

  delete from public.invoice_lines as line
   where line.invoice_id = p_invoice_id;

  for v_line in
    select value from pg_catalog.jsonb_array_elements(p_lines)
  loop
    v_description := pg_catalog.btrim(v_line->>'description');
    v_quantity := (v_line->>'quantity')::numeric;
    v_unit_price := (v_line->>'unitPrice')::numeric;
    v_vat_rate := (v_line->>'vatRate')::numeric;
    v_position := ((v_line->>'position')::numeric)::integer;
    v_line_net := pg_catalog.round(v_quantity * v_unit_price, 2);

    insert into public.invoice_lines (
      invoice_id,
      position,
      description,
      quantity,
      unit_code,
      unit_price,
      vat_rate,
      vat_category,
      discount_rate,
      line_net_amount
    ) values (
      p_invoice_id,
      v_position,
      v_description,
      v_quantity,
      'C62',
      v_unit_price,
      v_vat_rate,
      'S',
      0,
      v_line_net
    );
  end loop;

  select coalesce(pg_catalog.sum(line.line_net_amount), 0)
    into v_subtotal
  from public.invoice_lines as line
  where line.invoice_id = p_invoice_id;

  select coalesce(pg_catalog.sum(pg_catalog.round(grouped.taxable * grouped.rate / 100, 2)), 0)
    into v_vat
  from (
    select line.vat_rate as rate, pg_catalog.sum(line.line_net_amount) as taxable
    from public.invoice_lines as line
    where line.invoice_id = p_invoice_id
    group by line.vat_rate
  ) as grouped;

  if v_subtotal < 0
     or v_subtotal > v_money_max
     or v_vat < 0
     or v_vat > v_money_max
     or v_subtotal + v_vat > v_money_max then
    raise exception 'draft_amount_overflow' using errcode = '23514';
  end if;

  return p_invoice_id;
end;
$$;

drop function if exists public.finalize_outgoing_invoice(uuid, timestamptz);
drop function if exists public.finalize_outgoing_invoice(uuid);

create or replace function public.finalize_outgoing_invoice(
  p_invoice_id uuid,
  p_expected_updated_at timestamptz,
  p_expected_customer_updated_at timestamptz,
  p_expected_company_updated_at timestamptz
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

  select * into v_customer
  from public.customers
  where id = v_invoice.customer_id
  for update;

  if not found then
    raise exception 'customer_not_found' using errcode = '23503';
  end if;

  if p_expected_customer_updated_at is null
     or v_customer.updated_at is distinct from p_expected_customer_updated_at then
    raise exception 'stale_master_data_review' using errcode = '40001';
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

  select * into v_company
  from public.companies
  where id = v_invoice.company_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if p_expected_company_updated_at is null
     or v_company.updated_at is distinct from p_expected_company_updated_at then
    raise exception 'stale_master_data_review' using errcode = '40001';
  end if;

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

  v_issue_year := extract(year from v_invoice.issue_date)::integer;
  if v_company.invoice_number_include_year
     and (v_issue_year < 2000 or v_issue_year > 2100) then
    raise exception 'invoice_sequence_year_invalid' using errcode = '23514';
  end if;

  v_sequence_year := case
    when v_company.invoice_number_include_year then v_issue_year
    else 0
  end;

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

  if v_seq < 1 or v_seq > 999999 then
    raise exception 'invoice_number_exhausted' using errcode = '23514';
  end if;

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

alter function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) owner to postgres;
alter function public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz) owner to postgres;
alter function public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz) owner to postgres;

do $$
declare
  fn_signature text;
  leftover record;
  grantee_oid oid;
  role_name text;
  grantees oid[];
begin
  if to_regprocedure('public.finalize_outgoing_invoice(uuid)') is not null
     or to_regprocedure('public.finalize_outgoing_invoice(uuid, timestamptz)') is not null then
    raise exception 'finalize_old_signature_still_present';
  end if;

  foreach fn_signature in array array[
    'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)',
    'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)',
    'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)'
  ]
  loop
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
      and proc.oid = fn_signature::regprocedure;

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

  for leftover in
    select pg_catalog.pg_get_function_identity_arguments(proc.oid) as args
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'finalize_outgoing_invoice'
      and proc.pronargs is distinct from 4
  loop
    raise exception 'finalize_unexpected_overload:%', leftover.args;
  end loop;
end;
$$;

revoke insert, update, delete, truncate on public.invoice_lines from public;
revoke insert, update, delete, truncate on public.invoice_lines from anon;
revoke insert, update, delete, truncate on public.invoice_lines from authenticated;
grant select on public.invoice_lines to authenticated;
-- Incoming invoices have no draft RPC. Keep INSERT and UPDATE so those
-- line writes continue to work. Outgoing writes are denied by RLS below.
grant insert, update on public.invoice_lines to authenticated;

-- Keep the existing incoming-or-outgoing-draft RLS window so an attempted
-- outgoing line UPDATE still reaches the trigger and is rejected. The trigger
-- below denies every non-postgres write to an outgoing invoice line.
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

drop policy if exists "Members can delete outgoing draft invoice lines" on public.invoice_lines;
drop policy if exists "Outgoing draft lines delete" on public.invoice_lines;

-- Direct authenticated writes to outgoing lines must fail, including UPDATE
-- that RLS would otherwise turn into a silent zero-row change. Incoming
-- INSERT and UPDATE stay allowed. postgres RPCs continue to write lines.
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

  if v_target_type is distinct from 'incoming' then
    raise exception 'invoice_lines_locked' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    raise exception 'invoice_lines_locked' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.invoice_id is distinct from old.invoice_id then
    select invoice.invoice_type, invoice.document_status
      into v_source_type, v_source_status
    from public.invoices as invoice
    where invoice.id = old.invoice_id;

    if v_source_type is distinct from 'incoming' then
      raise exception 'invoice_lines_locked' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.invoice_lines_protect_finalized() from public;
revoke all on function public.invoice_lines_protect_finalized() from anon;
revoke all on function public.invoice_lines_protect_finalized() from authenticated;
revoke all on function public.invoice_lines_protect_finalized() from service_role;

create or replace function public.invoices_touch_outgoing_draft_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and old.invoice_type = 'outgoing'
     and old.document_status = 'draft'
     and new.document_status = 'draft' then
    new.updated_at := pg_catalog.clock_timestamp();
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_touch_outgoing_draft_updated_at on public.invoices;
create trigger invoices_touch_outgoing_draft_updated_at
  before update on public.invoices
  for each row execute function public.invoices_touch_outgoing_draft_updated_at();

revoke all on function public.invoices_touch_outgoing_draft_updated_at() from public;
revoke all on function public.invoices_touch_outgoing_draft_updated_at() from anon;
revoke all on function public.invoices_touch_outgoing_draft_updated_at() from authenticated;
revoke all on function public.invoices_touch_outgoing_draft_updated_at() from service_role;

create or replace function public.touch_row_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

drop trigger if exists customers_touch_updated_at on public.customers;
create trigger customers_touch_updated_at
  before update on public.customers
  for each row execute function public.touch_row_updated_at();

drop trigger if exists companies_touch_updated_at on public.companies;
create trigger companies_touch_updated_at
  before update on public.companies
  for each row execute function public.touch_row_updated_at();

revoke all on function public.touch_row_updated_at() from public;
revoke all on function public.touch_row_updated_at() from anon;
revoke all on function public.touch_row_updated_at() from authenticated;
revoke all on function public.touch_row_updated_at() from service_role;
