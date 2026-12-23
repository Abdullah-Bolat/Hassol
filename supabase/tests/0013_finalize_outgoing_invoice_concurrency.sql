-- Disposable-database tests for optimistic finalization concurrency.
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

create or replace function pg_temp.invoice_updated_at(p_id uuid)
returns timestamptz
language sql
as $$
  select updated_at from public.invoices where id = p_id;
$$;

create or replace function pg_temp.finalize_with_review(p_id uuid, p_invoice_updated_at timestamptz)
returns text
language plpgsql
as $$
declare
  v_customer timestamptz;
  v_company timestamptz;
begin
  select customer.updated_at, company.updated_at
    into v_customer, v_company
  from public.invoices as invoice
  join public.customers as customer on customer.id = invoice.customer_id
  join public.companies as company on company.id = invoice.company_id
  where invoice.id = p_id;
  return public.finalize_outgoing_invoice(p_id, p_invoice_updated_at, v_customer, v_company);
end;
$$;

-- Function security: only the four-argument signature remains.
do $$
declare
  v_count integer;
  v_args text;
  v_definer boolean;
  v_config text[];
  v_owner text;
begin
  select count(*) into v_count
  from pg_proc as proc
  join pg_namespace as ns on ns.oid = proc.pronamespace
  where ns.nspname = 'public'
    and proc.proname = 'finalize_outgoing_invoice';

  if v_count is distinct from 1 then
    raise exception 'finalize_overload_count:%', v_count;
  end if;

  select pg_catalog.pg_get_function_identity_arguments(proc.oid),
         proc.prosecdef,
         proc.proconfig,
         owner.rolname
    into v_args, v_definer, v_config, v_owner
  from pg_proc as proc
  join pg_namespace as ns on ns.oid = proc.pronamespace
  join pg_roles as owner on owner.oid = proc.proowner
  where ns.nspname = 'public'
    and proc.proname = 'finalize_outgoing_invoice';

  if v_args is distinct from 'p_invoice_id uuid, p_expected_updated_at timestamp with time zone, p_expected_customer_updated_at timestamp with time zone, p_expected_company_updated_at timestamp with time zone'
     or v_definer is not true
     or v_config is distinct from array['search_path=pg_catalog, pg_temp']
     or v_owner is distinct from 'postgres' then
    raise exception 'finalize_security_config_invalid';
  end if;

  if has_function_privilege('authenticated', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') is not true then
    raise exception 'authenticated_cannot_execute_finalize';
  end if;
  if has_function_privilege('anon', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') then
    raise exception 'anon_can_execute_finalize';
  end if;
  if has_function_privilege('service_role', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') then
    raise exception 'service_role_can_execute_finalize';
  end if;
  if has_function_privilege('public', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') then
    raise exception 'public_can_execute_finalize';
  end if;
  if to_regprocedure('public.finalize_outgoing_invoice(uuid)') is not null
     or to_regprocedure('public.finalize_outgoing_invoice(uuid, timestamptz)') is not null then
    raise exception 'old_finalize_signature_still_callable';
  end if;
end;
$$;

select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;

-- Successful finalization with a matching review timestamp.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_number text;
  v_invoice public.invoices%rowtype;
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
  v_updated := pg_temp.invoice_updated_at(v_id);
  v_number := pg_temp.finalize_with_review(v_id, v_updated);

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
     or v_invoice.buyer_snapshot ->> 'name' is distinct from 'An Peeters' then
    raise exception 'finalize_persisted_values_invalid';
  end if;

  perform set_config('test.finalized_id', v_id::text, true);
  perform set_config('test.finalized_updated_at', v_updated::text, true);
end;
$$;

-- Repeated finalization is rejected and does not allocate another number.
do $$
declare
  v_invoice public.invoices%rowtype;
  v_seq integer;
begin
  perform pg_temp.expect_error(
    format(
      'select pg_temp.finalize_with_review(%L, %L)',
      current_setting('test.finalized_id'),
      current_setting('test.finalized_updated_at')
    ),
    'outgoing_draft_required'
  );

  select * into v_invoice
  from public.invoices
  where id = current_setting('test.finalized_id')::uuid;
  if v_invoice.document_status is distinct from 'finalized'
     or v_invoice.invoice_number is distinct from 'F2026-0001' then
    raise exception 'repeated_finalize_changed_invoice';
  end if;

  select next_number into v_seq
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq is distinct from 2 then
    raise exception 'repeated_finalize_changed_sequence';
  end if;
end;
$$;

-- A mismatched review timestamp is rejected and leaves the draft unnumbered.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_invoice public.invoices%rowtype;
  v_seq_before integer;
  v_seq_after integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-11',
    date '2026-12-25',
    jsonb_build_array(jsonb_build_object('description', 'Stale', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  v_updated := pg_temp.invoice_updated_at(v_id);

  select next_number into v_seq_before
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;

  perform pg_temp.expect_error(
    format(
      'select pg_temp.finalize_with_review(%L, %L)',
      v_id,
      v_updated - interval '1 second'
    ),
    'stale_invoice_review'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.finalized_at is not null
     or v_invoice.updated_at is distinct from v_updated then
    raise exception 'stale_finalize_changed_invoice';
  end if;

  select next_number into v_seq_after
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq_after is distinct from v_seq_before then
    raise exception 'stale_finalize_changed_sequence';
  end if;

  perform set_config('test.stale_draft_id', v_id::text, true);
end;
$$;

-- An edit after review makes the earlier timestamp stale.
do $$
declare
  v_id uuid;
  v_original timestamptz;
  v_invoice public.invoices%rowtype;
  v_seq_before integer;
  v_seq_after integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-12',
    date '2026-12-26',
    jsonb_build_array(jsonb_build_object('description', 'Review', 'quantity', 1, 'unitPrice', 20, 'vatRate', 21, 'position', 1))
  );
  v_original := pg_temp.invoice_updated_at(v_id);

  perform public.update_outgoing_invoice_draft(
    v_id,
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-13',
    date '2026-12-27',
    jsonb_build_array(jsonb_build_object('description', 'Gewijzigd', 'quantity', 1, 'unitPrice', 20, 'vatRate', 21, 'position', 1)),
    v_original
  );

  select next_number into v_seq_before
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;

  perform pg_temp.expect_error(
    format('select pg_temp.finalize_with_review(%L, %L)', v_id, v_original),
    'stale_invoice_review'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.issue_date is distinct from date '2026-12-13' then
    raise exception 'edited_draft_was_finalized';
  end if;

  select next_number into v_seq_after
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq_after is distinct from v_seq_before then
    raise exception 'edited_stale_finalize_changed_sequence';
  end if;
end;
$$;

-- Archived customers cannot be finalized.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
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
declare
  v_updated timestamptz;
begin
  v_updated := pg_temp.invoice_updated_at(current_setting('test.archived_draft_id')::uuid);
  perform pg_temp.expect_error(
    format(
      'select pg_temp.finalize_with_review(%L, %L)',
      current_setting('test.archived_draft_id'),
      v_updated
    ),
    'archived_customer'
  );
end;
$$;

-- Incomplete buyer data is rejected.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '14000000-0000-0000-0000-0000000000a4',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Koper', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  v_updated := pg_temp.invoice_updated_at(v_id);
  perform pg_temp.expect_error(
    format('select pg_temp.finalize_with_review(%L, %L)', v_id, v_updated),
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
declare
  v_updated timestamptz;
begin
  v_updated := pg_temp.invoice_updated_at('70000000-0000-0000-0000-0000000000d1');
  perform pg_temp.expect_error(
    format(
      'select pg_temp.finalize_with_review(%L, %L)',
      '70000000-0000-0000-0000-0000000000d1',
      v_updated
    ),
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
  v_updated timestamptz;
  v_invoice public.invoices%rowtype;
  v_seq integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-14',
    date '2026-12-28',
    jsonb_build_array(jsonb_build_object('description', 'Verkoper', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  v_updated := pg_temp.invoice_updated_at(v_id);

  perform pg_temp.expect_error(
    format('select pg_temp.finalize_with_review(%L, %L)', v_id, v_updated),
    'invoice_seller_incomplete'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.finalized_at is not null then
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

-- Unauthenticated finalization is rejected.
select pg_temp.set_auth(null);
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    'select public.finalize_outgoing_invoice(''70000000-0000-0000-0000-0000000000d1'', pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
    'authentication_required'
  );
end;
$$;

-- Cross-company finalization does not disclose invoice existence.
select pg_temp.set_auth('00000000-0000-0000-0000-0000000000b2');
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    format(
      'select public.finalize_outgoing_invoice(%L, pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
      current_setting('test.archived_draft_id')
    ),
    'invoice_not_found'
  );
  perform pg_temp.expect_error(
    'select public.finalize_outgoing_invoice(''70000000-0000-0000-0000-000000009999'', pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
    'invoice_not_found'
  );
end;
$$;

reset role;
set local role anon;
do $$
begin
  begin
    perform public.finalize_outgoing_invoice('70000000-0000-0000-0000-0000000000d1', pg_catalog.now(), pg_catalog.now(), pg_catalog.now());
    raise exception 'anon_executed_finalize';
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
    perform public.finalize_outgoing_invoice('70000000-0000-0000-0000-0000000000d1', pg_catalog.now(), pg_catalog.now(), pg_catalog.now());
    raise exception 'service_role_executed_finalize';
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
