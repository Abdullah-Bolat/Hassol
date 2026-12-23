-- Disposable-database tests for update_outgoing_invoice_draft.
-- Not a migration. Do not run this against the hosted Supabase project.
-- Requires migrations 0001 through 0011, and auth.uid() reading
-- nullif(current_setting('app.user_id', true), '')::uuid.
-- The script inserts fixture rows and rolls them back.
-- Concurrent sessions are executed separately after this rollback.

begin;

insert into auth.users (id)
values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2')
on conflict (id) do nothing;

insert into public.companies (id, legal_name, country_code, vat_number, address_line1, postal_code, city, email)
values
  ('10000000-0000-0000-0000-0000000000a1', 'Oudste BV', 'BE', 'BE0111111113', 'Kerkstraat 1', '3500', 'Hasselt', 'a@example.be'),
  ('20000000-0000-0000-0000-0000000000b2', 'Nieuwere BV', 'BE', 'BE0222222226', 'Kerkstraat 2', '3500', 'Hasselt', 'b@example.be'),
  ('30000000-0000-0000-0000-0000000000c3', 'Andere BV', 'BE', 'BE0333333339', 'Kerkstraat 3', '3500', 'Hasselt', 'c@example.be');

insert into public.company_members (company_id, user_id, role, created_at)
values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner', '2026-01-01 00:00:00+00'),
  ('20000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 'owner', '2026-06-01 00:00:00+00'),
  ('30000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'owner', '2026-01-01 00:00:00+00');

insert into public.customers (
  id, company_id, customer_kind, name, first_name, last_name, country_code, address_line1, postal_code, city
) values
  (
    '11000000-0000-0000-0000-0000000000a1',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'An Peeters', 'An', 'Peeters', 'BE', 'Dorpsstraat 1', '3500', 'Hasselt'
  ),
  (
    '12000000-0000-0000-0000-0000000000a2',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Bert Claes', 'Bert', 'Claes', 'BE', 'Dorpsstraat 2', '3500', 'Hasselt'
  ),
  (
    '21000000-0000-0000-0000-0000000000b2',
    '20000000-0000-0000-0000-0000000000b2',
    'private', 'Bo Janssens', 'Bo', 'Janssens', 'BE', 'Dorpsstraat 3', '3500', 'Hasselt'
  ),
  (
    '31000000-0000-0000-0000-0000000000c3',
    '30000000-0000-0000-0000-0000000000c3',
    'private', 'Celine Maes', 'Celine', 'Maes', 'BE', 'Dorpsstraat 4', '3500', 'Hasselt'
  ),
  (
    '41000000-0000-0000-0000-0000000000d4',
    '10000000-0000-0000-0000-0000000000a1',
    'private', 'Daan Vos', 'Daan', 'Vos', 'BE', 'Dorpsstraat 5', '3500', 'Hasselt'
  );

update public.customers
set archived_at = '2026-12-01 00:00:00+00'
where id = '41000000-0000-0000-0000-0000000000d4';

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

select set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;

-- Successful edit: customer, dates, added/edited/deleted/reordered lines,
-- multiple VAT rates, line nets, zero header totals, no invoice number.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_invoice public.invoices%rowtype;
  v_line public.invoice_lines%rowtype;
  v_count integer;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(
      jsonb_build_object('description', 'Eerste', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1),
      jsonb_build_object('description', 'Tweede', 'quantity', 1, 'unitPrice', 20, 'vatRate', 6, 'position', 2)
    )
  );

  select updated_at into v_updated from public.invoices where id = v_id;

  perform public.update_outgoing_invoice_draft(
    v_id,
    '12000000-0000-0000-0000-0000000000a2',
    date '2026-12-11',
    date '2026-12-25',
    jsonb_build_array(
      jsonb_build_object('description', 'Tweede herschikt', 'quantity', 2, 'unitPrice', 10.1234, 'vatRate', 6, 'position', 1),
      jsonb_build_object('description', 'Nieuw', 'quantity', 1.005, 'unitPrice', 1, 'vatRate', 21, 'position', 2),
      jsonb_build_object('description', 'Nultarief', 'quantity', 1, 'unitPrice', 5, 'vatRate', 0, 'position', 3)
    ),
    v_updated
  );

  select * into v_invoice from public.invoices where id = v_id;
  if v_invoice.customer_id is distinct from '12000000-0000-0000-0000-0000000000a2'
     or v_invoice.issue_date is distinct from date '2026-12-11'
     or v_invoice.due_date is distinct from date '2026-12-25'
     or v_invoice.invoice_number is not null
     or v_invoice.document_status is distinct from 'draft'
     or v_invoice.payment_status is distinct from 'unpaid'
     or v_invoice.currency is distinct from 'EUR'
     or v_invoice.subtotal is distinct from 0
     or v_invoice.vat_total is distinct from 0
     or v_invoice.total is distinct from 0
     or v_invoice.seller_snapshot is not null
     or v_invoice.buyer_snapshot is not null
     or v_invoice.vat_breakdown is not null
     or v_invoice.finalized_at is not null
     or v_invoice.sent_at is not null
     or v_invoice.cancelled_at is not null
     or v_invoice.updated_at is not distinct from v_updated then
    raise exception 'successful_edit_header_mismatch';
  end if;

  select count(*) into v_count from public.invoice_lines where invoice_id = v_id;
  if v_count is distinct from 3 then
    raise exception 'successful_edit_line_count_mismatch';
  end if;

  select * into v_line from public.invoice_lines where invoice_id = v_id and position = 1;
  if v_line.description is distinct from 'Tweede herschikt'
     or v_line.quantity is distinct from 2
     or v_line.unit_price is distinct from 10.1234
     or v_line.vat_rate is distinct from 6
     or v_line.line_net_amount is distinct from 20.25
     or v_line.unit_code is distinct from 'C62'
     or v_line.vat_category is distinct from 'S'
     or v_line.discount_rate is distinct from 0 then
    raise exception 'reordered_line_mismatch';
  end if;

  select * into v_line from public.invoice_lines where invoice_id = v_id and position = 2;
  -- round(1.005 * 1, 2) is 1.01, half away from zero.
  if v_line.description is distinct from 'Nieuw'
     or v_line.line_net_amount is distinct from 1.01
     or v_line.vat_rate is distinct from 21 then
    raise exception 'edited_line_net_mismatch';
  end if;

  if exists (
    select 1 from public.invoice_lines
    where invoice_id = v_id and description = 'Eerste'
  ) then
    raise exception 'deleted_line_still_present';
  end if;
end;
$$;

-- Saving the same customer still re-checks archive status.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;
  perform set_config('test.invoice_id', v_id::text, true);
  perform set_config('test.updated_at', v_updated::text, true);
end;
$$;

reset role;
update public.customers
set archived_at = pg_catalog.now()
where id = '11000000-0000-0000-0000-0000000000a1';
set local role authenticated;

do $$
declare
  v_id uuid := current_setting('test.invoice_id')::uuid;
  v_updated timestamptz := current_setting('test.updated_at')::timestamptz;
begin
  begin
    perform public.update_outgoing_invoice_draft(
      v_id,
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      v_updated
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

reset role;
update public.customers
set archived_at = null
where id = '11000000-0000-0000-0000-0000000000a1';
set local role authenticated;

-- Archived customer chosen on save.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;

  begin
    perform public.update_outgoing_invoice_draft(
      v_id,
      '41000000-0000-0000-0000-0000000000d4',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      v_updated
    );
    raise exception 'expected_archived_customer_choice';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'archived_customer' then
        raise;
      end if;
  end;
end;
$$;

-- Cross-company customers are hidden or rejected.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_customer uuid;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;

  foreach v_customer in array array[
    '21000000-0000-0000-0000-0000000000b2'::uuid,
    '31000000-0000-0000-0000-0000000000c3'::uuid
  ]
  loop
    begin
      perform public.update_outgoing_invoice_draft(
        v_id,
        v_customer,
        date '2026-12-10',
        date '2026-12-24',
        jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
        v_updated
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

-- Missing invoice and another company's invoice.
do $$
declare
  v_other uuid;
  v_updated timestamptz;
begin
  perform set_config('app.user_id', '00000000-0000-0000-0000-0000000000b2', true);
  v_other := public.create_outgoing_invoice_draft(
    '31000000-0000-0000-0000-0000000000c3',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Andere', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_other;

  perform set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);

  begin
    perform public.update_outgoing_invoice_draft(
      '70000000-0000-0000-0000-000000000099',
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      pg_catalog.now()
    );
    raise exception 'expected_missing_invoice';
  exception
    when sqlstate 'P0002' then
      if sqlerrm is distinct from 'invoice_not_found' then
        raise;
      end if;
  end;

  begin
    perform public.update_outgoing_invoice_draft(
      v_other,
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      v_updated
    );
    raise exception 'expected_cross_company_invoice';
  exception
    when sqlstate 'P0002' then
      if sqlerrm is distinct from 'invoice_not_found' then
        raise;
      end if;
  end;
end;
$$;

-- Finalized, sent and cancelled invoices cannot be edited.
do $$
declare
  v_finalized uuid;
  v_sent uuid;
  v_cancelled uuid;
  v_updated timestamptz;
  v_status text;
begin
  v_finalized := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Final', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  v_sent := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Sent', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  v_cancelled := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Cancel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );

  perform set_config('test.finalized_id', v_finalized::text, true);
  perform set_config('test.sent_id', v_sent::text, true);
  perform set_config('test.cancelled_id', v_cancelled::text, true);
end;
$$;

reset role;
update public.invoices
set document_status = 'finalized',
    invoice_number = '2026-0001',
    finalized_at = pg_catalog.now()
where id = current_setting('test.finalized_id')::uuid;
update public.invoices
set document_status = 'sent',
    invoice_number = '2026-0002',
    finalized_at = pg_catalog.now(),
    sent_at = pg_catalog.now()
where id = current_setting('test.sent_id')::uuid;
update public.invoices
set document_status = 'cancelled',
    cancelled_at = pg_catalog.now()
where id = current_setting('test.cancelled_id')::uuid;
set local role authenticated;

do $$
declare
  v_finalized uuid := current_setting('test.finalized_id')::uuid;
  v_sent uuid := current_setting('test.sent_id')::uuid;
  v_cancelled uuid := current_setting('test.cancelled_id')::uuid;
  v_updated timestamptz;
  v_status text;
begin

  foreach v_status in array array['finalized', 'sent', 'cancelled']
  loop
    select updated_at into v_updated
    from public.invoices
    where id = case v_status
      when 'finalized' then v_finalized
      when 'sent' then v_sent
      else v_cancelled
    end;

    begin
      perform public.update_outgoing_invoice_draft(
        case v_status
          when 'finalized' then v_finalized
          when 'sent' then v_sent
          else v_cancelled
        end,
        '11000000-0000-0000-0000-0000000000a1',
        date '2026-12-12',
        date '2026-12-26',
        jsonb_build_array(jsonb_build_object('description', 'Mag niet', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
        v_updated
      );
      raise exception 'expected_outgoing_draft_required_%', v_status;
    exception
      when sqlstate '23514' then
        if sqlerrm is distinct from 'outgoing_draft_required' then
          raise;
        end if;
    end;
  end loop;

  if exists (
    select 1 from public.invoice_lines
    where invoice_id in (v_finalized, v_sent, v_cancelled)
      and description = 'Mag niet'
  ) then
    raise exception 'locked_invoice_was_edited';
  end if;
end;
$$;

-- Stale updated_at is rejected and leaves the first edit in place.
do $$
declare
  v_id uuid;
  v_original timestamptz;
  v_issue date;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_original from public.invoices where id = v_id;

  perform public.update_outgoing_invoice_draft(
    v_id,
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-11',
    date '2026-12-25',
    jsonb_build_array(jsonb_build_object('description', 'Eerste editor', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
    v_original
  );

  begin
    perform public.update_outgoing_invoice_draft(
      v_id,
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-12',
      date '2026-12-26',
      jsonb_build_array(jsonb_build_object('description', 'Tweede editor', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      v_original
    );
    raise exception 'expected_stale_invoice_edit';
  exception
    when sqlstate '40001' then
      if sqlerrm is distinct from 'stale_invoice_edit' then
        raise;
      end if;
  end;

  select issue_date into v_issue from public.invoices where id = v_id;
  if v_issue is distinct from date '2026-12-11' then
    raise exception 'stale_edit_overwrote_first_save';
  end if;
  if exists (
    select 1 from public.invoice_lines
    where invoice_id = v_id and description = 'Tweede editor'
  ) then
    raise exception 'stale_edit_replaced_lines';
  end if;
end;
$$;

-- Invalid JSON and line values leave the existing draft unchanged.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_case text;
  v_lines jsonb;
  v_expected text;
  v_description text;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Bewaard', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;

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

    begin
      perform public.update_outgoing_invoice_draft(
        v_id,
        '11000000-0000-0000-0000-0000000000a1',
        date '2026-12-18',
        date '2026-12-28',
        v_lines,
        v_updated
      );
      raise exception 'expected_failure_%', v_case;
    exception
      when sqlstate '23514' then
        if sqlerrm is distinct from v_expected then
          raise exception 'unexpected_error_%: %', v_case, sqlerrm;
        end if;
    end;

    select description into v_description
    from public.invoice_lines
    where invoice_id = v_id and position = 1;
    if v_description is distinct from 'Bewaard' then
      raise exception 'invalid_case_changed_draft_%', v_case;
    end if;
  end loop;
end;
$$;

-- Overflow is rejected and the original line stays.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_description text;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Bewaard', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;

  begin
    perform public.update_outgoing_invoice_draft(
      v_id,
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Te groot', 'quantity', 1000000, 'unitPrice', 1000000, 'vatRate', 21, 'position', 1)),
      v_updated
    );
    raise exception 'expected_draft_amount_overflow';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'draft_amount_overflow' then
        raise;
      end if;
  end;

  select description into v_description
  from public.invoice_lines
  where invoice_id = v_id and position = 1;
  if v_description is distinct from 'Bewaard' then
    raise exception 'overflow_changed_draft';
  end if;
end;
$$;

-- A later invalid line rolls back the header and the original lines.
do $$
declare
  v_id uuid;
  v_updated timestamptz;
  v_issue date;
  v_description text;
begin
  v_id := public.create_outgoing_invoice_draft(
    '11000000-0000-0000-0000-0000000000a1',
    date '2026-12-10',
    date '2026-12-24',
    jsonb_build_array(jsonb_build_object('description', 'Origineel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
  );
  select updated_at into v_updated from public.invoices where id = v_id;

  begin
    perform public.update_outgoing_invoice_draft(
      v_id,
      '12000000-0000-0000-0000-0000000000a2',
      date '2026-12-19',
      date '2026-12-29',
      jsonb_build_array(
        jsonb_build_object('description', 'Eerste', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1),
        jsonb_build_object('description', 'Te veel decimalen', 'quantity', 1.2345, 'unitPrice', 10, 'vatRate', 21, 'position', 2)
      ),
      v_updated
    );
    raise exception 'expected_later_line_invalid';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'draft_line_invalid' then
        raise;
      end if;
  end;

  select issue_date into v_issue from public.invoices where id = v_id;
  select description into v_description from public.invoice_lines where invoice_id = v_id and position = 1;
  if v_issue is distinct from date '2026-12-10'
     or v_description is distinct from 'Origineel' then
    raise exception 'later_invalid_line_did_not_rollback';
  end if;
end;
$$;

-- Incoming invoices are not edited by this function.
do $$
declare
  v_updated timestamptz;
  v_status public.invoice_document_status;
  v_description text;
begin
  select updated_at into v_updated
  from public.invoices
  where id = '60000000-0000-0000-0000-0000000000f1';

  begin
    perform public.update_outgoing_invoice_draft(
      '60000000-0000-0000-0000-0000000000f1',
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-12',
      date '2026-12-26',
      jsonb_build_array(jsonb_build_object('description', 'Mag niet', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      v_updated
    );
    raise exception 'expected_incoming_rejected';
  exception
    when sqlstate '23514' then
      if sqlerrm is distinct from 'outgoing_draft_required' then
        raise;
      end if;
  end;

  select document_status into v_status
  from public.invoices
  where id = '60000000-0000-0000-0000-0000000000f1';
  select description into v_description
  from public.invoice_lines
  where invoice_id = '60000000-0000-0000-0000-0000000000f1';
  if v_status is distinct from 'received' or v_description is distinct from 'Inkomend' then
    raise exception 'incoming_invoice_changed';
  end if;
end;
$$;

-- Unauthenticated call.
do $$
begin
  perform set_config('app.user_id', '', true);
  begin
    perform public.update_outgoing_invoice_draft(
      '70000000-0000-0000-0000-000000000099',
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      pg_catalog.now()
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

do $$
begin
  if not has_function_privilege(
    'authenticated',
    'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)',
    'EXECUTE'
  ) then
    raise exception 'authenticated_cannot_execute';
  end if;

  if has_function_privilege(
    'anon',
    'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)',
    'EXECUTE'
  ) then
    raise exception 'anon_can_execute';
  end if;

  if has_function_privilege(
    'service_role',
    'public.update_outgoing_invoice_draft(uuid, uuid, date, date, jsonb, timestamptz)',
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
    perform public.update_outgoing_invoice_draft(
      '70000000-0000-0000-0000-000000000099',
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      pg_catalog.now()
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
    perform public.update_outgoing_invoice_draft(
      '70000000-0000-0000-0000-000000000099',
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'Regel', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1)),
      pg_catalog.now()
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

rollback;
