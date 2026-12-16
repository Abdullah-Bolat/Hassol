-- Replace the customer checks from 0005. Does not edit earlier migrations.
-- Safe to apply after 0005: columns and the enum already exist.
-- CHECK constraints pass when the expression is NULL, so every required
-- field is tested with IS NOT NULL and the result is only true or false.

alter table public.customers drop constraint if exists customers_vat_check;
alter table public.customers drop constraint if exists customers_enterprise_check;
alter table public.customers drop constraint if exists customers_identity_check;

alter table public.customers
  add constraint customers_vat_check check (
    case
      when vat_number is null then true
      when vat_number ~ '^BE[0-9]{10}$' then
        substring(vat_number from 11 for 2)::integer
          = (97 - (substring(vat_number from 3 for 8)::integer % 97))
      when char_length(vat_number) between 2 and 32
        and vat_number = upper(vat_number)
        and substring(vat_number from 1 for 2) <> 'BE'
        then true
      else false
    end
  );

alter table public.customers
  add constraint customers_enterprise_check check (
    case
      when enterprise_number is null then true
      when enterprise_number ~ '^[0-9]{10}$' then
        substring(enterprise_number from 9 for 2)::integer
          = (97 - (substring(enterprise_number from 1 for 8)::integer % 97))
        and case
          when vat_number ~ '^BE[0-9]{10}$' then
            enterprise_number = substring(vat_number from 3 for 10)
          else true
        end
      else false
    end
  );

alter table public.customers
  add constraint customers_identity_check check (
    case
      when customer_kind = 'business' then
        name is not null
        and btrim(name) <> ''
        and first_name is null
        and last_name is null
      when customer_kind = 'private' then
        name is not null
        and first_name is not null
        and last_name is not null
        and btrim(first_name) <> ''
        and btrim(last_name) <> ''
        and btrim(name) = btrim(first_name) || ' ' || btrim(last_name)
        and vat_number is null
        and enterprise_number is null
      else false
    end
  );

create index if not exists customers_company_active_idx
  on public.customers (company_id, name)
  where archived_at is null;

-- SECURITY INVOKER on purpose. The SQL editor creates this as postgres.
-- Trigger functions are not called through the Data API: they return trigger,
-- and EXECUTE is revoked from the API roles below.
create or replace function public.reject_archived_invoice_customer()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_archived timestamptz;
  v_company uuid;
begin
  if new.customer_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.customer_id is not distinct from old.customer_id
    and new.company_id is not distinct from old.company_id
  then
    return new;
  end if;

  select c.archived_at, c.company_id
    into v_archived, v_company
  from public.customers c
  where c.id = new.customer_id;

  if not found then
    raise exception 'customer_not_found' using errcode = '23503';
  end if;

  if v_company is distinct from new.company_id then
    raise exception 'customer_company_mismatch' using errcode = '23514';
  end if;

  if v_archived is not null then
    raise exception 'archived_customer' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists invoices_reject_archived_customer on public.invoices;
create trigger invoices_reject_archived_customer
  before insert or update on public.invoices
  for each row execute function public.reject_archived_invoice_customer();

-- Default deny. Only the database owner and Supabase admin may hard-delete.
-- service_role is an API role and must archive, the same as anon and authenticated.
create or replace function public.prevent_customer_hard_delete()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return old;
  end if;

  raise exception 'customer_archive_required' using errcode = '42501';
end;
$$;

drop trigger if exists customers_prevent_hard_delete on public.customers;
create trigger customers_prevent_hard_delete
  before delete on public.customers
  for each row execute function public.prevent_customer_hard_delete();

-- Creating a trigger requires EXECUTE for its owner. Firing a trigger does not
-- grant the API a way to call the function, and these functions return trigger
-- so PostgREST cannot expose them. Revoke the default PUBLIC and Supabase grants.
revoke all on function public.reject_archived_invoice_customer() from public;
revoke all on function public.reject_archived_invoice_customer() from anon;
revoke all on function public.reject_archived_invoice_customer() from authenticated;
revoke all on function public.reject_archived_invoice_customer() from service_role;

revoke all on function public.prevent_customer_hard_delete() from public;
revoke all on function public.prevent_customer_hard_delete() from anon;
revoke all on function public.prevent_customer_hard_delete() from authenticated;
revoke all on function public.prevent_customer_hard_delete() from service_role;
