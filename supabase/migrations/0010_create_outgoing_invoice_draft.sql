-- Create one outgoing draft and its lines in a single transaction.
-- Does not edit migrations 0001 through 0009.
-- Does not allocate an invoice number and does not finalize or send.
-- SECURITY INVOKER: the caller stays authenticated, so RLS and the
-- existing write triggers still apply. postgres does not bypass them here.

create or replace function public.create_outgoing_invoice_draft(
  p_customer_id uuid,
  p_issue_date date,
  p_due_date date,
  p_lines jsonb
)
returns uuid
language plpgsql
security invoker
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

  -- jsonb_array_length throws on a non-array. Check the type first.
  -- PL/pgSQL does not promise short-circuit evaluation inside one condition.
  if p_lines is null or pg_catalog.jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  if pg_catalog.jsonb_array_length(p_lines) < 1
     or pg_catalog.jsonb_array_length(p_lines) > 100 then
    raise exception 'draft_lines_required' using errcode = '23514';
  end if;

  -- Same company as loadCompanySession / findCompanyMembership:
  -- oldest created_at, then the lowest company_id when timestamps match.
  select member.company_id
    into v_company_id
  from public.company_members as member
  where member.user_id = (select auth.uid())
  order by member.created_at asc, member.company_id asc
  limit 1;

  if v_company_id is null then
    raise exception 'company_membership_required' using errcode = '42501';
  end if;

  -- Lock the customer the caller is allowed to see. A concurrent archive
  -- updates this row, so it waits for this transaction or this transaction
  -- waits and then observes the committed archived_at.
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
    -- Unconstrained numeric. A numeric(14,3) variable would round first and
    -- make a later scale() check see the already rounded value.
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

    -- Same half-away-from-zero numeric round later used at finalization.
    -- Header totals stay 0. The browser still calculates through
    -- calculateInvoiceTotals and does not send this amount.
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

  -- Finalization writes these same sums into numeric(14,2) header columns.
  -- Reject a draft whose lines cannot be finalized without overflow.
  -- Do not copy the sums onto the draft header.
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

revoke all on function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) from public;
revoke all on function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) from anon;
revoke all on function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) from authenticated;
revoke all on function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) from service_role;
grant execute on function public.create_outgoing_invoice_draft(uuid, date, date, jsonb) to authenticated;
