-- Disposable-database tests for create_outgoing_invoice_draft.
-- Not a migration. Do not run this against the hosted Supabase project.
-- Requires migrations 0001 through 0010, and auth.uid() reading
-- nullif(current_setting('app.user_id', true), '')::uuid.
-- The script inserts fixture rows and rolls them back.

begin;

insert into auth.users (id)
values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000e5')
on conflict (id) do nothing;

insert into public.companies (id, legal_name, country_code)
values
  ('10000000-0000-0000-0000-0000000000a1', 'Oudste BV', 'BE'),
  ('20000000-0000-0000-0000-0000000000b2', 'Nieuwere BV', 'BE'),
  ('30000000-0000-0000-0000-0000000000c3', 'Andere BV', 'BE'),
  ('50000000-0000-0000-0000-0000000000e5', 'Hogere id BV', 'BE'),
  ('40000000-0000-0000-0000-0000000000e4', 'Lagere id BV', 'BE');

insert into public.company_members (company_id, user_id, role, created_at)
values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner', '2026-01-01 00:00:00+00'),
  ('20000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 'owner', '2026-06-01 00:00:00+00'),
  ('30000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'owner', '2026-01-01 00:00:00+00'),
  -- Insert the higher company_id first so row order cannot decide the tie.
  ('50000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000e5', 'owner', '2026-03-01 00:00:00+00'),
  ('40000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000e5', 'owner', '2026-03-01 00:00:00+00');

insert into public.customers (
  id, company_id, customer_kind, name, first_name, last_name, country_code
) values
  (
    '11000000-0000-0000-0000-0000000000a1',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'An Peeters', 'An', 'Peeters', 'BE'
  ),
  (
    '21000000-0000-0000-0000-0000000000b2',
    '20000000-0000-0000-0000-0000000000b2',
    'private', 'Bo Janssens', 'Bo', 'Janssens', 'BE'
  ),
  (
    '31000000-0000-0000-0000-0000000000c3',
    '30000000-0000-0000-0000-0000000000c3',
    'private', 'Celine Maes', 'Celine', 'Maes', 'BE'
  ),
  (
    '41000000-0000-0000-0000-0000000000d4',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Daan Vos', 'Daan', 'Vos', 'BE'
  ),
  (
    '51000000-0000-0000-0000-0000000000e5',
    '50000000-0000-0000-0000-0000000000e5',
    'private', 'Eva Hoog', 'Eva', 'Hoog', 'BE'
  ),
  (
    '41000000-0000-0000-0000-0000000000e4',
    '40000000-0000-0000-0000-0000000000e4',
    'private', 'Fien Laag', 'Fien', 'Laag', 'BE'
  );

update public.customers
set archived_at = '2026-12-01 00:00:00+00'
where id = '41000000-0000-0000-0000-0000000000d4';

select set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;

-- Valid draft. Oldest membership is Oudste BV. Header totals stay 0.
do $$
declare
  v_id uuid;
  v_invoice public.invoices%rowtype;
  v_line public.invoice_lines%rowtype;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(
      jsonb_build_object(
        'description', 'Consultancy',
        'quantity', 1.005,
        'unitPrice', 1,
        'vatRate', 21,
        'position', 1
      ),
      jsonb_build_object(
        'description', 'Materiaal',
        'quantity', 2,
        'unitPrice', 10.1234,
        'vatRate', 6,
        'position', 2
      )
    )
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.company_id is distinct from '10000000-0000-0000-0000-0000000000a1'
     or v_invoice.invoice_number is not null
     or v_invoice.document_status is distinct from 'draft'
     or v_invoice.payment_status is distinct from 'unpaid'
     or v_invoice.subtotal is distinct from 0
     or v_invoice.vat_total is distinct from 0
     or v_invoice.total is distinct from 0
     or v_invoice.seller_snapshot is not null
     or v_invoice.buyer_snapshot is not null
     or v_invoice.vat_breakdown is not null
     or v_invoice.finalized_at is not null
     or v_invoice.sent_at is not null
     or v_invoice.cancelled_at is not null then
    raise exception 'valid_draft_header_mismatch';
  end if;

  select * into v_line
  from public.invoice_lines
  where invoice_id = v_id and position = 1;
  -- round(1.005 * 1, 2) is 1.01, half away from zero.
  if v_line.quantity is distinct from 1.005
     or v_line.line_net_amount is distinct from 1.01
     or v_line.vat_category is distinct from 'S'
     or v_line.discount_rate is distinct from 0
     or v_line.vat_rate is distinct from 21 then
    raise exception 'valid_draft_line_mismatch';
  end if;

  select * into v_line
  from public.invoice_lines
  where invoice_id = v_id and position = 2;
  if v_line.unit_price is distinct from 10.1234
     or v_line.line_net_amount is distinct from 20.25 then
    raise exception 'valid_draft_price_scale_mismatch';
  end if;
end;
$$;

-- A failing later line removes the header as well.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select count(*) into v_before from public.invoices;

  begin
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(
        jsonb_build_object('description', 'Eerste', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1),
        jsonb_build_object('description', 'Te veel decimalen', 'quantity', 1.2345, 'unitPrice', 10, 'vatRate', 21, 'position', 2)
      )
    );
    raise exception 'expected_draft_line_invalid';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'draft_line_invalid' then
        raise;
      end if;
  end;

  select count(*) into v_after from public.invoices;
  if v_after is distinct from v_before then
    raise exception 'rollback_left_orphan_header';
  end if;

  if exists (
    select 1 from public.invoice_lines where description = 'Eerste'
  ) then
    raise exception 'rollback_left_orphan_line';
  end if;
end;
$$;

-- Invalid shapes and values. None of these may insert a row.
do $$
declare
  v_case text;
  v_customer uuid := '11000000-0000-0000-0000-0000000000a1';
  v_lines jsonb;
  v_before integer;
  v_after integer;
  v_expected text;
begin
  foreach v_case in array array[
    'null_lines',
    'object_lines',
    'empty_lines',
    'too_many_lines',
    'non_object',
    'missing_quantity',
    'string_quantity',
    'quantity_scale',
    'price_scale',
    'vat_rounded',
    'vat_nine',
    'zero_quantity',
    'negative_price',
    'duplicate_position',
    'position_fraction',
    'blank_description'
  ]
  loop
    v_expected := 'draft_line_invalid';
    v_lines := jsonb_build_array(
      jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)
    );

    if v_case = 'null_lines' then
      v_lines := null;
      v_expected := 'draft_lines_required';
    elsif v_case = 'object_lines' then
      v_lines := '{"description":"Regel"}'::jsonb;
      v_expected := 'draft_lines_required';
    elsif v_case = 'empty_lines' then
      v_lines := '[]'::jsonb;
      v_expected := 'draft_lines_required';
    elsif v_case = 'too_many_lines' then
      v_lines := (select jsonb_agg(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 1, 'vatRate', 0, 'position', g)) from generate_series(1, 101) as g);
      v_expected := 'draft_lines_required';
    elsif v_case = 'non_object' then
      v_lines := '[1]'::jsonb;
    elsif v_case = 'missing_quantity' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'unitPrice', 10, 'vatRate', 21, 'position', 1));
    elsif v_case = 'string_quantity' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', '1.2345', 'unitPrice', 10, 'vatRate', 21, 'position', 1));
    elsif v_case = 'quantity_scale' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1.2345, 'unitPrice', 10, 'vatRate', 21, 'position', 1));
    elsif v_case = 'price_scale' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10.12345, 'vatRate', 21, 'position', 1));
    elsif v_case = 'vat_rounded' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21.001, 'position', 1));
    elsif v_case = 'vat_nine' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 9, 'position', 1));
    elsif v_case = 'zero_quantity' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 0, 'unitPrice', 10, 'vatRate', 21, 'position', 1));
    elsif v_case = 'negative_price' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', -1, 'vatRate', 21, 'position', 1));
    elsif v_case = 'duplicate_position' then
      v_lines := jsonb_build_array(
        jsonb_build_object('description', 'A', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1),
        jsonb_build_object('description', 'B', 'quantity', 1, 'unitPrice', 10, 'vatRate', 6, 'position', 1)
      );
    elsif v_case = 'position_fraction' then
      v_lines := jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1.234, 'unitPrice', 10.1234, 'vatRate', 12, 'position', 1.5));
    elsif v_case = 'blank_description' then
      v_lines := jsonb_build_array(jsonb_build_object('description', '   ', 'quantity', 1, 'unitPrice', 10, 'vatRate', 0, 'position', 1));
    end if;

    select count(*) into v_before from public.invoices;
    begin
      perform public.create_outgoing_invoice_draft(v_customer, date '2026-12-10', date '2026-12-24', v_lines);
      raise exception 'expected_failure_%', v_case;
    exception
      when sqlstate '23514' then
        if sqlerrm is distinct from v_expected then
          raise exception 'unexpected_error_%: %', v_case, sqlerrm;
        end if;
    end;
    select count(*) into v_after from public.invoices;
    if v_after is distinct from v_before then
      raise exception 'invalid_case_inserted_%', v_case;
    end if;
  end loop;
end;
$$;

-- Amount that fits the inputs but not numeric(14,2) must not be stored.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select count(*) into v_before from public.invoices;
  begin
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(
        jsonb_build_object('description', 'Te groot', 'quantity', 1000000, 'unitPrice', 1000000, 'vatRate', 21, 'position', 1)
      )
    );
    raise exception 'expected_draft_amount_overflow';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'draft_amount_overflow' then
        raise;
      end if;
  end;
  select count(*) into v_after from public.invoices;
  if v_after is distinct from v_before then
    raise exception 'overflow_left_a_draft';
  end if;
end;
$$;

-- Archived customer of the oldest company.
do $$
begin
  begin
    perform public.create_outgoing_invoice_draft(
      '41000000-0000-0000-0000-0000000000d4',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'expected_archived_customer';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'archived_customer' then
        raise;
      end if;
  end;
end;
$$;

-- Customer of the newer membership is not the session company.
-- Customer of another user is hidden by RLS and reported as not found.
-- Both are customer_not_found. The function does not reveal which one.
do $$
declare
  v_customer uuid;
begin
  foreach v_customer in array array[
    '21000000-0000-0000-0000-0000000000b2'::uuid,
    '31000000-0000-0000-0000-0000000000c3'::uuid
  ]
  loop
    begin
      perform public.create_outgoing_invoice_draft(
        v_customer,
        date '2026-12-10',
        date '2026-12-24',
        jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
      );
      raise exception 'expected_customer_not_found';
    exception
      when sqlstate '23503' then
        if sqlerrm is distinct from 'customer_not_found' then
          raise;
        end if;
    end;
  end loop;
end;
$$;

-- Due date and missing authentication inputs.
do $$
begin
  begin
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-24',
      date '2026-12-10',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'expected_due_date_before_issue';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'due_date_before_issue' then
        raise;
      end if;
  end;
end;
$$;

-- Identical created_at values: both the helper ordering and the function
-- choose the lowest company_id. The higher company_id was inserted first.
do $$
declare
  v_helper_company uuid;
  v_invoice_id uuid;
  v_invoice_company uuid;
begin
  perform set_config('app.user_id', '00000000-0000-0000-0000-0000000000e5', true);

  select member.company_id
    into v_helper_company
  from public.company_members as member
  where member.user_id = '00000000-0000-0000-0000-0000000000e5'
  order by member.created_at asc, member.company_id asc
  limit 1;

  if v_helper_company is distinct from '40000000-0000-0000-0000-0000000000e4' then
    raise exception 'helper_order_selected_wrong_company';
  end if;

  v_invoice_id := public.create_outgoing_invoice_draft(
    '41000000-0000-0000-0000-0000000000e4',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );

  select company_id into v_invoice_company
  from public.invoices
  where id = v_invoice_id;

  if v_invoice_company is distinct from v_helper_company then
    raise exception 'function_company_differs_from_helper_order';
  end if;

  begin
    perform public.create_outgoing_invoice_draft(
      '51000000-0000-0000-0000-0000000000e5',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'expected_higher_company_customer_not_found';
  exception
    when sqlstate '23503' then
      if sqlerrm is distinct from 'customer_not_found' then
        raise;
      end if;
  end;

  perform set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
end;
$$;

-- Unauthenticated call: the authenticated role can execute, but auth.uid() is empty.
do $$
begin
  perform set_config('app.user_id', '', true);
  begin
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'expected_authentication_required';
  exception
    when sqlstate '42501' then
      if sqlerrm is distinct from 'authentication_required' then
        raise;
      end if;
  end;
  perform set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
end;
$$;

reset role;

-- authenticated can execute. The valid draft above already calls the function
-- as authenticated. These checks confirm the grant itself.
do $$
begin
  if not has_function_privilege(
    'authenticated',
    'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)',
    'EXECUTE'
  ) then
    raise exception 'authenticated_cannot_execute';
  end if;

  if has_function_privilege(
    'anon',
    'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)',
    'EXECUTE'
  ) then
    raise exception 'anon_can_execute';
  end if;

  if has_function_privilege(
    'service_role',
    'public.create_outgoing_invoice_draft(uuid, date, date, jsonb)',
    'EXECUTE'
  ) then
    raise exception 'service_role_can_execute';
  end if;
end;
$$;

set local role anon;

do $$
begin
  begin
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'anon_executed_function';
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
    perform public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    raise exception 'service_role_executed_function';
  exception
    when insufficient_privilege then
      if sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
end;
$$;

reset role;

-- Concurrent archive. Run these two sessions on the disposable database
-- after this transaction is rolled back and the fixtures are committed
-- separately. Do not run them on the hosted project.
--
-- Session A:
--   begin;
--   select id from public.customers
--   where id = '11000000-0000-0000-0000-0000000000a1'
--   for update;
--
-- Session B, as authenticated user A:
--   select public.create_outgoing_invoice_draft(
--     '11000000-0000-0000-0000-0000000000a1',
--     date '2026-12-10', date '2026-12-24',
--     jsonb_build_array(jsonb_build_object(
--       'description', 'Regel', 'quantity', 1, 'unitPrice', 10,
--       'vatRate', 21, 'position', 1
--     ))
--   );
--   -- This waits on session A's row lock.
--
-- Session A:
--   update public.customers
--   set archived_at = now()
--   where id = '11000000-0000-0000-0000-0000000000a1';
--   commit;
--
-- Session B then receives archived_customer.
-- select count(*) from public.invoices
-- where customer_id = '11000000-0000-0000-0000-0000000000a1';
-- Expected: 0.
--
-- Reverse order: session B calls the function first and holds the customer
-- lock until it commits. Session A's archive waits. After B commits, the
-- draft exists and A can archive the customer afterwards.

rollback;
