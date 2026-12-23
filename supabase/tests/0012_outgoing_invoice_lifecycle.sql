-- Disposable-database tests for the outgoing invoice lifecycle.
-- Not a migration. Do not run this against hosted Staging or Production.
-- Requires migrations 0001 through 0013.
-- auth.uid() reads request.jwt.claim.sub / request.jwt.claims.
-- The script inserts fixture rows and rolls them back.
-- Concurrent finalization is executed separately after this rollback.

begin;

insert into auth.users (id)
values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2')
on conflict (id) do nothing;

insert into public.companies (
  id, legal_name, country_code, vat_number, address_line1, postal_code, city, email,
  invoice_number_prefix, invoice_number_include_year, invoice_next_number, default_payment_term_days
) values
  (
    '10000000-0000-0000-0000-0000000000a1',
    'Oudste BV', 'BE', 'BE0111111113', 'Kerkstraat 1', '3500', 'Hasselt', 'a@example.be',
    'F', true, 1, 30
  ),
  (
    '30000000-0000-0000-0000-0000000000c3',
    'Andere BV', 'BE', 'BE0333333339', 'Kerkstraat 3', '3500', 'Hasselt', 'c@example.be',
    'F', true, 1, 30
  );

insert into public.company_members (company_id, user_id, role, created_at)
values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner', '2026-01-01 00:00:00+00'),
  ('30000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'owner', '2026-01-01 00:00:00+00');

insert into public.customers (
  id, company_id, customer_kind, name, first_name, last_name, country_code,
  address_line1, postal_code, city, vat_number
) values
  (
    '11000000-0000-0000-0000-0000000000a1',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'An Peeters', 'An', 'Peeters', 'BE',
    'Dorpsstraat 1', '3500', 'Hasselt', null
  ),
  (
    '12000000-0000-0000-0000-0000000000a2',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Bert Claes', 'Bert', 'Claes', 'BE',
    'Dorpsstraat 2', '3500', 'Hasselt', null
  ),
  (
    '13000000-0000-0000-0000-0000000000a3',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Archief Klant', 'Archief', 'Klant', 'BE',
    'Dorpsstraat 3', '3500', 'Hasselt', null
  ),
  (
    '14000000-0000-0000-0000-0000000000a4',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Onvolledig Adres', 'Onvolledig', 'Adres', 'BE',
    null, '3500', 'Hasselt', null
  ),
  (
    '31000000-0000-0000-0000-0000000000c3',
    '30000000-0000-0000-0000-0000000000c3',
    'private', 'Celine Maes', 'Celine', 'Maes', 'BE',
    'Dorpsstraat 4', '3500', 'Hasselt', null
  );

insert into public.invoices (
  id, company_id, customer_id, invoice_type, invoice_number, issue_date, due_date,
  document_status, payment_status, source
) values (
  '60000000-0000-0000-0000-0000000000f1',
  '10000000-0000-0000-0000-0000000000a1',
  '11000000-0000-0000-0000-0000000000a1',
  'incoming',
  'IN-100',
  date '2026-12-01',
  date '2026-12-15',
  'received',
  'unpaid',
  'manual'
);

create or replace function pg_temp.set_auth(p_user_id uuid)
returns void
language plpgsql
as $$
begin
  if p_user_id is null then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claim.sub', p_user_id::text, true);
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text,
      true
    );
  end if;
end;
$$;

create or replace function pg_temp.expect_error(p_sql text, p_message text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
    raise exception 'expected_%', p_message;
  exception
    when others then
      if sqlerrm is distinct from p_message then
        raise;
      end if;
  end;
end;
$$;

create or replace function pg_temp.finalize_draft(p_id uuid)
returns text
language plpgsql
as $$
declare
  v_updated timestamptz;
  v_customer timestamptz;
  v_company timestamptz;
begin
  select invoice.updated_at, customer.updated_at, company.updated_at
    into v_updated, v_customer, v_company
  from public.invoices as invoice
  join public.customers as customer on customer.id = invoice.customer_id
  join public.companies as company on company.id = invoice.company_id
  where invoice.id = p_id;
  return public.finalize_outgoing_invoice(p_id, v_updated, v_customer, v_company);
end;
$$;

select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;

-- Cancellation: authenticated member can cancel an outgoing draft.
do $$
declare
  v_id uuid;
  v_invoice public.invoices%rowtype;
  v_line_count integer;
  v_description text;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(
      jsonb_build_object('description', 'Consultancy', 'quantity', 1, 'unitPrice', 100, 'vatRate', 21, 'position', 1),
      jsonb_build_object('description', 'Nazicht', 'quantity', 2, 'unitPrice', 50, 'vatRate', 6, 'position', 2)
    )
  );

  perform public.cancel_outgoing_invoice(v_id);

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'cancelled'
     or v_invoice.cancelled_at is null
     or v_invoice.invoice_number is not null
     or v_invoice.finalized_at is not null
     or v_invoice.sent_at is not null then
    raise exception 'draft_cancel_state_invalid';
  end if;

  select count(*), min(description)
    into v_line_count, v_description
  from public.invoice_lines
  where invoice_id = v_id;

  if v_line_count is distinct from 2 or v_description is distinct from 'Consultancy' then
    raise exception 'draft_cancel_changed_lines';
  end if;

  perform set_config('test.cancelled_draft_id', v_id::text, true);
end;
$$;

-- Repeated cancellation is rejected.
do $$
begin
  perform pg_temp.expect_error(
    format('select public.cancel_outgoing_invoice(%L)', current_setting('test.cancelled_draft_id')),
    'invoice_cancel_not_allowed'
  );
end;
$$;

-- Incoming invoice cancellation is rejected.
do $$
begin
  perform pg_temp.expect_error(
    'select public.cancel_outgoing_invoice(''60000000-0000-0000-0000-0000000000f1'')',
    'invoice_not_outgoing'
  );
end;
$$;

-- Finalization of a valid draft.
do $$
declare
  v_id uuid;
  v_number text;
  v_invoice public.invoices%rowtype;
  v_line public.invoice_lines%rowtype;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(
      jsonb_build_object('description', 'Consultancy', 'quantity', 1, 'unitPrice', 100, 'vatRate', 21, 'position', 1),
      jsonb_build_object('description', 'Nazicht', 'quantity', 2, 'unitPrice', 50, 'vatRate', 6, 'position', 2)
    )
  );

  v_number := pg_temp.finalize_draft(v_id);
  if v_number is distinct from 'F2026-0001' then
    raise exception 'invoice_number_invalid:%', v_number;
  end if;

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'finalized'
     or v_invoice.invoice_number is distinct from 'F2026-0001'
     or v_invoice.subtotal is distinct from 200.00
     or v_invoice.vat_total is distinct from 27.00
     or v_invoice.total is distinct from 227.00
     or v_invoice.finalized_at is null
     or v_invoice.seller_snapshot ->> 'legal_name' is distinct from 'Oudste BV'
     or v_invoice.seller_snapshot ->> 'email' is distinct from 'a@example.be'
     or v_invoice.buyer_snapshot ->> 'name' is distinct from 'An Peeters'
     or v_invoice.buyer_snapshot ->> 'city' is distinct from 'Hasselt'
     or v_invoice.vat_breakdown is null then
    raise exception 'finalize_persisted_values_invalid';
  end if;

  if v_invoice.vat_breakdown <> jsonb_build_array(
       jsonb_build_object('rate', 6, 'taxable', 100.00, 'vat', 6.00),
       jsonb_build_object('rate', 21, 'taxable', 100.00, 'vat', 21.00)
     ) then
    raise exception 'vat_breakdown_invalid:%', v_invoice.vat_breakdown;
  end if;

  select * into v_line
  from public.invoice_lines
  where invoice_id = v_id and position = 1;
  if v_line.line_net_amount is distinct from 100.00 then
    raise exception 'finalized_line_net_invalid';
  end if;

  perform set_config('test.finalized_id', v_id::text, true);
end;
$$;

-- Second finalization is rejected.
do $$
begin
  perform pg_temp.expect_error(
    format('select pg_temp.finalize_draft(%L)', current_setting('test.finalized_id')),
    'outgoing_draft_required'
  );
end;
$$;

-- Finalized invoice cancellation is rejected.
do $$
declare
  v_invoice public.invoices%rowtype;
begin
  perform pg_temp.expect_error(
    format('select public.cancel_outgoing_invoice(%L)', current_setting('test.finalized_id')),
    'invoice_cancel_not_allowed'
  );

  select * into v_invoice
  from public.invoices
  where id = current_setting('test.finalized_id')::uuid;
  if v_invoice.document_status is distinct from 'finalized'
     or v_invoice.invoice_number is distinct from 'F2026-0001'
     or v_invoice.cancelled_at is not null then
    raise exception 'finalized_cancel_changed_invoice';
  end if;
end;
$$;

-- Direct member writes cannot change status, numbers, totals, headers or lines.
do $$
declare
  v_id uuid := current_setting('test.finalized_id')::uuid;
  v_draft uuid;
begin
  begin
    update public.invoices
    set document_status = 'cancelled'
    where id = v_id;
    raise exception 'expected_invoice_locked';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'invoice_locked' then
        raise;
      end if;
  end;

  begin
    update public.invoices
    set invoice_number = 'HACK-1',
        total = 1
    where id = v_id;
    raise exception 'expected_finalized_header_locked';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'invoice_locked' then
        raise;
      end if;
  end;

  begin
    update public.invoices
    set notes = 'gewijzigd'
    where id = v_id;
    raise exception 'expected_finalized_notes_locked';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'invoice_locked' then
        raise;
      end if;
  end;

  begin
    insert into public.invoice_lines (
      invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
    ) values (
      v_id, 9, 'Mag niet', 1, 10, 21, 'S', 0, 10
    );
    raise exception 'expected_finalized_line_insert_locked';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    update public.invoice_lines
    set description = 'Mag niet'
    where invoice_id = v_id;
  exception
    when insufficient_privilege then
      null;
  end;

  if exists (
    select 1 from public.invoice_lines
    where invoice_id = v_id and description = 'Mag niet'
  ) then
    raise exception 'finalized_line_update_succeeded';
  end if;

  begin
    delete from public.invoice_lines
    where invoice_id = v_id;
  exception
    when insufficient_privilege then
      null;
  end;

  if (select count(*) from public.invoice_lines where invoice_id = v_id) is distinct from 2 then
    raise exception 'finalized_line_delete_succeeded';
  end if;

  v_draft := public.create_outgoing_invoice_draft(
    '12000000-0000-0000-0000-0000000000a2',
    date '2026-12-11',
    date '2026-12-25',
    jsonb_build_array(jsonb_build_object('description', 'Concept', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );

  begin
    update public.invoices
    set document_status = 'cancelled'
    where id = v_draft;
    raise exception 'expected_draft_status_locked';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'invoice_status_change_required' then
        raise;
      end if;
  end;

  begin
    update public.invoices
    set invoice_number = 'F2026-9999'
    where id = v_draft;
    raise exception 'expected_draft_number_locked';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'invoice_field_locked' then
        raise;
      end if;
  end;
end;
$$;

-- Sent status.
do $$
declare
  v_id uuid := current_setting('test.finalized_id')::uuid;
  v_invoice public.invoices%rowtype;
  v_draft uuid;
  v_cancelled uuid;
begin
  perform public.mark_outgoing_invoice_sent(v_id);

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'sent'
     or v_invoice.sent_at is null
     or v_invoice.invoice_number is distinct from 'F2026-0001' then
    raise exception 'mark_sent_state_invalid';
  end if;

  perform pg_temp.expect_error(
    format('select public.mark_outgoing_invoice_sent(%L)', v_id),
    'invoice_not_ready_to_send'
  );

  perform pg_temp.expect_error(
    format('select public.cancel_outgoing_invoice(%L)', v_id),
    'invoice_cancel_not_allowed'
  );

  v_draft := public.create_outgoing_invoice_draft(
    '12000000-0000-0000-0000-0000000000a2',
    date '2026-12-12',
    date '2026-12-26',
    jsonb_build_array(jsonb_build_object('description', 'Nog concept', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  perform pg_temp.expect_error(
    format('select public.mark_outgoing_invoice_sent(%L)', v_draft),
    'invoice_not_ready_to_send'
  );

  v_cancelled := public.create_outgoing_invoice_draft(
    '12000000-0000-0000-0000-0000000000a2',
    date '2026-12-13',
    date '2026-12-27',
    jsonb_build_array(jsonb_build_object('description', 'Annuleer mij', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  perform public.cancel_outgoing_invoice(v_cancelled);
  perform pg_temp.expect_error(
    format('select public.mark_outgoing_invoice_sent(%L)', v_cancelled),
    'invoice_not_ready_to_send'
  );
end;
$$;

-- Archived customer, incomplete buyer, invalid dates, missing seller.
do $$
declare
  v_id uuid;
  v_before public.invoices%rowtype;
  v_after public.invoices%rowtype;
  v_seq_before integer;
  v_seq_after integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '13000000-0000-0000-0000-0000000000a3',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Archief', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  perform set_config('test.archived_draft_id', v_id::text, true);
end;
$$;

reset role;
update public.customers
set archived_at = pg_catalog.now()
where id = '13000000-0000-0000-0000-0000000000a3';
set local role authenticated;
select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');

do $$
begin
  perform pg_temp.expect_error(
    format('select pg_temp.finalize_draft(%L)', current_setting('test.archived_draft_id')),
    'archived_customer'
  );
end;
$$;

do $$
declare
  v_id uuid;
begin
  v_id := public.create_outgoing_invoice_draft(
    '14000000-0000-0000-0000-0000000000a4',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Koper', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  perform pg_temp.expect_error(
    format('select pg_temp.finalize_draft(%L)', v_id),
    'invoice_buyer_incomplete'
  );
end;
$$;

reset role;

insert into public.invoices (
  id, company_id, customer_id, invoice_type, invoice_number, issue_date, due_date,
  document_status, payment_status, source
) values (
  '70000000-0000-0000-0000-0000000000d1',
  '10000000-0000-0000-0000-0000000000a1',
  '11000000-0000-0000-0000-0000000000a1',
  'outgoing',
  null,
  date '2026-12-20',
  date '2026-12-10',
  'draft',
  'unpaid',
  'manual'
);

insert into public.invoice_lines (
  invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
) values (
  '70000000-0000-0000-0000-0000000000d1',
  1, 'Ongeldige datum', 1, 10, 21, 'S', 0, 10
);

set local role authenticated;
select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');

do $$
begin
  perform pg_temp.expect_error(
    'select pg_temp.finalize_draft(''70000000-0000-0000-0000-0000000000d1'')',
    'due_date_invalid'
  );
end;
$$;

reset role;
update public.companies
set email = null
where id = '10000000-0000-0000-0000-0000000000a1';

do $$
declare
  v_seq integer;
begin
  select next_number into v_seq
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  perform set_config('test.seq_before_failed_finalize', v_seq::text, true);
end;
$$;

set local role authenticated;
select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');

do $$
declare
  v_id uuid;
  v_invoice public.invoices%rowtype;
  v_seq integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-14',
    date '2026-12-28',
    jsonb_build_array(jsonb_build_object('description', 'Verkoper', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );

  perform pg_temp.expect_error(
    format('select pg_temp.finalize_draft(%L)', v_id),
    'invoice_seller_incomplete'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.finalized_at is not null
     or v_invoice.seller_snapshot is not null then
    raise exception 'failed_finalize_changed_invoice';
  end if;

  select next_number into v_seq
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq is distinct from current_setting('test.seq_before_failed_finalize')::integer then
    raise exception 'failed_finalize_changed_sequence';
  end if;
end;
$$;

reset role;
update public.companies
set email = 'a@example.be'
where id = '10000000-0000-0000-0000-0000000000a1';

-- Unauthenticated cancellation, finalization and sending are rejected.
select pg_temp.set_auth(null);
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    'select public.cancel_outgoing_invoice(''70000000-0000-0000-0000-0000000000d1'')',
    'authentication_required'
  );
  perform pg_temp.expect_error(
    'select public.finalize_outgoing_invoice(''70000000-0000-0000-0000-0000000000d1'', pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
    'authentication_required'
  );
  perform pg_temp.expect_error(
    format('select public.mark_outgoing_invoice_sent(%L)', current_setting('test.finalized_id')),
    'authentication_required'
  );
end;
$$;

-- Non-member and cross-company access do not disclose invoice existence.
select pg_temp.set_auth('00000000-0000-0000-0000-0000000000b2');
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    'select public.cancel_outgoing_invoice(''70000000-0000-0000-0000-0000000000d1'')',
    'invoice_not_found'
  );
  perform pg_temp.expect_error(
    'select public.cancel_outgoing_invoice(''70000000-0000-0000-0000-000000009999'')',
    'invoice_not_found'
  );
  perform pg_temp.expect_error(
    format('select public.finalize_outgoing_invoice(%L, pg_catalog.now(), pg_catalog.now(), pg_catalog.now())', current_setting('test.archived_draft_id')),
    'invoice_not_found'
  );
  perform pg_temp.expect_error(
    format('select public.mark_outgoing_invoice_sent(%L)', current_setting('test.finalized_id')),
    'invoice_not_found'
  );
end;
$$;

reset role;

do $$
begin
  if not has_function_privilege('authenticated', 'public.cancel_outgoing_invoice(uuid)', 'EXECUTE') then
    raise exception 'authenticated_cannot_execute_cancel';
  end if;
  if has_function_privilege('anon', 'public.cancel_outgoing_invoice(uuid)', 'EXECUTE') then
    raise exception 'anon_can_execute_cancel';
  end if;
  if has_function_privilege('service_role', 'public.cancel_outgoing_invoice(uuid)', 'EXECUTE') then
    raise exception 'service_role_can_execute_cancel';
  end if;
  if has_function_privilege('public', 'public.cancel_outgoing_invoice(uuid)', 'EXECUTE') then
    raise exception 'public_can_execute_cancel';
  end if;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform public.cancel_outgoing_invoice('70000000-0000-0000-0000-0000000000d1');
    raise exception 'anon_executed_cancel';
  exception
    when insufficient_privilege then
      if sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
end;
$$;

reset role;
set local role service_role;
do $$
begin
  begin
    perform public.cancel_outgoing_invoice('70000000-0000-0000-0000-0000000000d1');
    raise exception 'service_role_executed_cancel';
  exception
    when insufficient_privilege then
      if sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
end;
$$;

reset role;
rollback;
