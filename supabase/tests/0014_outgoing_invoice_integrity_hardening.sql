-- Disposable-database tests for outgoing invoice integrity hardening.
-- Not a migration. Do not run this against hosted Staging or Production.
-- Requires migrations 0001 through 0014.
-- Concurrent edit/finalization is executed separately after this rollback.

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

insert into public.invoice_lines (
  invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
) values (
  '60000000-0000-0000-0000-0000000000f1',
  1, 'Inkomend', 1, 50, 21, 'S', 0, 50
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
      if sqlerrm is distinct from p_message and sqlerrm not like '%' || p_message || '%' then
        raise;
      end if;
  end;
end;
$$;

create or replace function pg_temp.review_timestamps(p_invoice_id uuid)
returns table (
  invoice_updated_at timestamptz,
  customer_updated_at timestamptz,
  company_updated_at timestamptz
)
language sql
as $$
  select invoice.updated_at, customer.updated_at, company.updated_at
  from public.invoices as invoice
  join public.customers as customer on customer.id = invoice.customer_id
  join public.companies as company on company.id = invoice.company_id
  where invoice.id = p_invoice_id;
$$;

create or replace function pg_temp.finalize_reviewed(p_invoice_id uuid)
returns text
language plpgsql
as $$
declare
  v_invoice timestamptz;
  v_customer timestamptz;
  v_company timestamptz;
begin
  select invoice_updated_at, customer_updated_at, company_updated_at
    into v_invoice, v_customer, v_company
  from pg_temp.review_timestamps(p_invoice_id);
  return public.finalize_outgoing_invoice(p_invoice_id, v_invoice, v_customer, v_company);
end;
$$;

do $$
declare
  v_args text;
  v_definer boolean;
  v_config text[];
  v_owner text;
begin
  if to_regprocedure('public.finalize_outgoing_invoice(uuid)') is not null
     or to_regprocedure('public.finalize_outgoing_invoice(uuid, timestamptz)') is not null then
    raise exception 'old_finalize_signature_still_callable';
  end if;

  select pg_catalog.pg_get_function_identity_arguments(proc.oid), proc.prosecdef, proc.proconfig, owner.rolname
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

  if not exists (
    select 1
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'create_outgoing_invoice_draft'
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, pg_temp']
  ) then
    raise exception 'create_draft_not_definer';
  end if;

  if not exists (
    select 1
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'update_outgoing_invoice_draft'
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, pg_temp']
  ) then
    raise exception 'update_draft_not_definer';
  end if;

  if has_function_privilege('authenticated', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') is not true then
    raise exception 'authenticated_cannot_execute_finalize';
  end if;
  if has_function_privilege('anon', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE')
     or has_function_privilege('public', 'public.finalize_outgoing_invoice(uuid, timestamptz, timestamptz, timestamptz)', 'EXECUTE') then
    raise exception 'finalize_execute_grant_too_wide';
  end if;
  if has_function_privilege('anon', 'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)', 'EXECUTE')
     or has_function_privilege('public', 'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)', 'EXECUTE') then
    raise exception 'create_execute_grant_too_wide';
  end if;
  if has_function_privilege('anon', 'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('public', 'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)', 'EXECUTE') then
    raise exception 'update_execute_grant_too_wide';
  end if;

  if has_table_privilege('authenticated', 'public.invoice_lines', 'DELETE')
     or has_table_privilege('authenticated', 'public.invoice_lines', 'TRUNCATE') then
    raise exception 'authenticated_can_delete_or_truncate_lines';
  end if;
  if has_table_privilege('authenticated', 'public.invoice_lines', 'SELECT') is not true then
    raise exception 'authenticated_cannot_select_lines';
  end if;
end;
$$;

select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;

do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_line_id uuid;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Concept', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;
  select id into v_line_id from public.invoice_lines where invoice_id = v_id;

  begin
    insert into public.invoice_lines (
      invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
    ) values (
      v_id, 2, 'Direct', 1, 10, 21, 'S', 0, 10
    );
    raise exception 'direct_outgoing_line_insert_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    update public.invoice_lines
    set description = 'Direct gewijzigd'
    where id = v_line_id;
    raise exception 'direct_outgoing_line_update_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    delete from public.invoice_lines where id = v_line_id;
    raise exception 'direct_outgoing_line_delete_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    execute 'truncate public.invoice_lines';
    raise exception 'direct_line_truncate_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  if (select count(*) from public.invoice_lines where invoice_id = v_id) is distinct from 1
     or (select description from public.invoice_lines where id = v_line_id) is distinct from 'Concept'
     or (select updated_at from public.invoices where id = v_id) is distinct from v_updated then
    raise exception 'direct_line_write_changed_draft';
  end if;

  perform set_config('test.draft_id', v_id::text, true);
end;
$$;

do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_new timestamptz;
begin
  v_id := current_setting('test.draft_id')::uuid;
  select updated_at into v_updated from public.invoices where id = v_id;

  perform public.update_outgoing_invoice_draft(
    v_id,
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-11',
    date '2026-12-25',
    jsonb_build_array(jsonb_build_object('description', 'Bijgewerkt', 'quantity', 2, 'unitPrice', 15, 'vatRate', 21, 'position', 1)),
    v_updated
  );

  select updated_at into v_new from public.invoices where id = v_id;
  if v_new is not distinct from v_updated
     or (select description from public.invoice_lines where invoice_id = v_id) is distinct from 'Bijgewerkt' then
    raise exception 'update_draft_did_not_persist';
  end if;
end;
$$;

do $$
declare
  v_id uuid;
  v_invoice timestamptz;
  v_customer timestamptz;
  v_company timestamptz;
  v_after timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-12',
    date '2026-12-26',
    jsonb_build_array(jsonb_build_object('description', 'Header', 'quantity', 1, 'unitPrice', 20, 'vatRate', 21, 'position', 1))
  );
  select invoice_updated_at, customer_updated_at, company_updated_at
    into v_invoice, v_customer, v_company
  from pg_temp.review_timestamps(v_id);

  update public.invoices
  set notes = 'Na controle',
      updated_at = v_invoice
  where id = v_id;

  select updated_at into v_after from public.invoices where id = v_id;
  if v_after is not distinct from v_invoice then
    raise exception 'header_edit_kept_review_timestamp';
  end if;

  perform pg_temp.expect_error(
    format(
      'select public.finalize_outgoing_invoice(%L, %L, %L, %L)',
      v_id, v_invoice, v_customer, v_company
    ),
    'stale_invoice_review'
  );
end;
$$;

do $$
declare
  v_id uuid;
  v_invoice public.invoices%rowtype;
  v_seq_before integer;
  v_seq_after integer;
  v_invoice_ts timestamptz;
  v_customer_ts timestamptz;
  v_company_ts timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-13',
    date '2026-12-27',
    jsonb_build_array(jsonb_build_object('description', 'Klant', 'quantity', 1, 'unitPrice', 30, 'vatRate', 21, 'position', 1))
  );
  select invoice_updated_at, customer_updated_at, company_updated_at
    into v_invoice_ts, v_customer_ts, v_company_ts
  from pg_temp.review_timestamps(v_id);

  update public.customers
  set address_line1 = 'Nieuwstraat 9',
      updated_at = v_customer_ts
  where id = '11000000-0000-0000-0000-0000000000a1';

  select next_number into v_seq_before
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;

  perform pg_temp.expect_error(
    format(
      'select public.finalize_outgoing_invoice(%L, %L, %L, %L)',
      v_id, v_invoice_ts, v_customer_ts, v_company_ts
    ),
    'stale_master_data_review'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.seller_snapshot is not null
     or v_invoice.buyer_snapshot is not null
     or v_invoice.total is distinct from 0 then
    raise exception 'stale_customer_finalize_changed_invoice';
  end if;

  select next_number into v_seq_after
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq_before is not null and v_seq_after is distinct from v_seq_before then
    raise exception 'stale_customer_finalize_changed_sequence';
  end if;
end;
$$;

update public.customers
set address_line1 = 'Dorpsstraat 1'
where id = '11000000-0000-0000-0000-0000000000a1';

do $$
declare
  v_id uuid;
  v_invoice public.invoices%rowtype;
  v_seq_before integer;
  v_seq_after integer;
  v_invoice_ts timestamptz;
  v_customer_ts timestamptz;
  v_company_ts timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-14',
    date '2026-12-28',
    jsonb_build_array(jsonb_build_object('description', 'Bedrijf', 'quantity', 1, 'unitPrice', 40, 'vatRate', 21, 'position', 1))
  );
  select invoice_updated_at, customer_updated_at, company_updated_at
    into v_invoice_ts, v_customer_ts, v_company_ts
  from pg_temp.review_timestamps(v_id);

  update public.companies
  set address_line1 = 'Andere Straat 2',
      vat_number = 'BE0999999999',
      updated_at = v_company_ts
  where id = '10000000-0000-0000-0000-0000000000a1';

  select next_number into v_seq_before
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;

  perform pg_temp.expect_error(
    format(
      'select public.finalize_outgoing_invoice(%L, %L, %L, %L)',
      v_id, v_invoice_ts, v_customer_ts, v_company_ts
    ),
    'stale_master_data_review'
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.document_status is distinct from 'draft'
     or v_invoice.invoice_number is not null
     or v_invoice.seller_snapshot is not null
     or v_invoice.buyer_snapshot is not null
     or v_invoice.total is distinct from 0 then
    raise exception 'stale_company_finalize_changed_invoice';
  end if;

  select next_number into v_seq_after
  from public.company_invoice_sequences
  where company_id = '10000000-0000-0000-0000-0000000000a1'
    and sequence_year = 2026;
  if v_seq_before is not null and v_seq_after is distinct from v_seq_before then
    raise exception 'stale_company_finalize_changed_sequence';
  end if;
end;
$$;

reset role;
update public.companies
set address_line1 = 'Kerkstraat 1',
    vat_number = 'BE0111111113'
where id = '10000000-0000-0000-0000-0000000000a1';

select pg_temp.set_auth('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;

do $$
declare
  v_id uuid;
  v_number text;
  v_invoice public.invoices%rowtype;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-15',
    date '2026-12-29',
    jsonb_build_array(jsonb_build_object('description', 'Geslaagd', 'quantity', 1, 'unitPrice', 100, 'vatRate', 21, 'position', 1))
  );
  v_number := pg_temp.finalize_reviewed(v_id);
  select * into v_invoice from public.invoices where id = v_id;
  if v_number is null
     or v_invoice.document_status is distinct from 'finalized'
     or v_invoice.invoice_number is distinct from v_number
     or v_invoice.seller_snapshot ->> 'legal_name' is distinct from 'Oudste BV'
     or v_invoice.buyer_snapshot ->> 'name' is distinct from 'An Peeters' then
    raise exception 'matching_finalize_failed';
  end if;
  perform set_config('test.finalized_id', v_id::text, true);
end;
$$;

do $$
declare
  v_id uuid := current_setting('test.finalized_id')::uuid;
begin
  begin
    insert into public.invoice_lines (
      invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
    ) values (
      v_id, 9, 'Mag niet', 1, 10, 21, 'S', 0, 10
    );
    raise exception 'finalized_line_insert_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    update public.invoice_lines set description = 'Mag niet' where invoice_id = v_id;
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    delete from public.invoice_lines where invoice_id = v_id;
  exception
    when insufficient_privilege then
      null;
  end;

  if exists (
    select 1 from public.invoice_lines where invoice_id = v_id and description = 'Mag niet'
  ) or (select count(*) from public.invoice_lines where invoice_id = v_id) is distinct from 1 then
    raise exception 'finalized_lines_were_modified';
  end if;
end;
$$;

do $$
begin
  update public.invoice_lines
  set description = 'Inkomend gewijzigd',
      quantity = 2
  where invoice_id = '60000000-0000-0000-0000-0000000000f1';

  if (select description from public.invoice_lines where invoice_id = '60000000-0000-0000-0000-0000000000f1')
     is distinct from 'Inkomend gewijzigd' then
    raise exception 'incoming_line_update_failed';
  end if;

  insert into public.invoice_lines (
    invoice_id, position, description, quantity, unit_price, vat_rate, vat_category, discount_rate, line_net_amount
  ) values (
    '60000000-0000-0000-0000-0000000000f1',
    2, 'Inkomend extra', 1, 10, 21, 'S', 0, 10
  );

  begin
    delete from public.invoice_lines
    where invoice_id = '60000000-0000-0000-0000-0000000000f1'
      and position = 2;
    raise exception 'incoming_line_delete_succeeded';
  exception
    when insufficient_privilege then
      null;
  end;

  if (select count(*) from public.invoice_lines where invoice_id = '60000000-0000-0000-0000-0000000000f1') is distinct from 2 then
    raise exception 'incoming_line_delete_changed_rows';
  end if;
end;
$$;

select pg_temp.set_auth('00000000-0000-0000-0000-0000000000b2');
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    format(
      'select public.finalize_outgoing_invoice(%L, pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
      current_setting('test.finalized_id')
    ),
    'invoice_not_found'
  );
  perform pg_temp.expect_error(
    $sql$
      select public.update_outgoing_invoice_draft(
        current_setting('test.draft_id')::uuid,
        '11000000-0000-0000-0000-0000000000a1',
        date '2026-12-11',
        date '2026-12-25',
        jsonb_build_array(jsonb_build_object('description', 'Cross', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
        pg_catalog.now()
      )
    $sql$,
    'invoice_not_found'
  );
end;
$$;

select pg_temp.set_auth(null);
set local role authenticated;

do $$
begin
  perform pg_temp.expect_error(
    'select public.finalize_outgoing_invoice(''70000000-0000-0000-0000-0000000000d1'', pg_catalog.now(), pg_catalog.now(), pg_catalog.now())',
    'authentication_required'
  );
  perform pg_temp.expect_error(
    $sql$
      select public.create_outgoing_invoice_draft(
        '11000000-0000-0000-0000-0000000000a1',
        date '2026-12-10',
        date '2026-12-24',
        jsonb_build_array(jsonb_build_object('description', 'Anoniem', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
      )
    $sql$,
    'authentication_required'
  );
end;
$$;

reset role;
set local role anon;
do $$
begin
  begin
    perform public.finalize_outgoing_invoice(
      '70000000-0000-0000-0000-0000000000d1',
      pg_catalog.now(),
      pg_catalog.now(),
      pg_catalog.now()
    );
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
    perform public.finalize_outgoing_invoice(
      '70000000-0000-0000-0000-0000000000d1',
      pg_catalog.now(),
      pg_catalog.now(),
      pg_catalog.now()
    );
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
