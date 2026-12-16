-- Customer kinds and archiving. Does not edit earlier migrations.
-- Invoices reference customers with ON DELETE SET NULL, so a hard delete
-- would detach historical invoices. The app archives rows instead.

create type public.customer_kind as enum ('business', 'private');

alter table public.customers
  add column customer_kind public.customer_kind not null default 'business',
  add column first_name text,
  add column last_name text,
  add column enterprise_number text,
  add column archived_at timestamptz;

alter table public.customers
  add constraint customers_identity_check check (
    (
      customer_kind = 'business'
      and btrim(name) <> ''
      and first_name is null
      and last_name is null
    )
    or (
      customer_kind = 'private'
      and first_name is not null
      and btrim(first_name) <> ''
      and last_name is not null
      and btrim(last_name) <> ''
      and vat_number is null
      and enterprise_number is null
    )
  );

alter table public.customers
  add constraint customers_vat_check check (
    vat_number is null
    or (
      vat_number !~ '^BE'
      and char_length(vat_number) between 2 and 32
      and vat_number = upper(vat_number)
    )
    or (
      vat_number ~ '^BE[0-9]{10}$'
      and substring(vat_number from 11 for 2)::integer
        = (97 - (substring(vat_number from 3 for 8)::integer % 97))
    )
  );

alter table public.customers
  add constraint customers_enterprise_check check (
    enterprise_number is null
    or (
      enterprise_number ~ '^[0-9]{10}$'
      and substring(enterprise_number from 9 for 2)::integer
        = (97 - (substring(enterprise_number from 1 for 8)::integer % 97))
      and (
        vat_number is null
        or vat_number !~ '^BE'
        or enterprise_number = substring(vat_number from 3 for 10)
      )
    )
  );

create index customers_company_active_idx
  on public.customers (company_id, name)
  where archived_at is null;
