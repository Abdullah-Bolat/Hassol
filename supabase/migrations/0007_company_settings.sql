-- Company profile extras and invoice defaults. Does not edit earlier migrations.
-- Existing company columns stay as they are. New columns have defaults, so
-- current rows remain valid. Apply this before using the settings page.

alter table public.companies
  add column if not exists website text,
  add column if not exists logo_path text,
  add column if not exists default_payment_term_days integer not null default 30,
  add column if not exists default_currency char(3) not null default 'EUR',
  add column if not exists default_vat_rate numeric(5,2) not null default 21,
  add column if not exists invoice_number_prefix text not null default 'F',
  add column if not exists invoice_number_include_year boolean not null default true,
  add column if not exists invoice_next_number integer not null default 1;

alter table public.companies drop constraint if exists companies_website_check;
alter table public.companies
  add constraint companies_website_check check (
    website is null
    or (
      char_length(website) between 12 and 200
      and website ~ '^https://'
    )
  );

alter table public.companies drop constraint if exists companies_logo_path_check;
alter table public.companies
  add constraint companies_logo_path_check check (
    logo_path is null
    or logo_path = id::text || '/logo.png'
    or logo_path = id::text || '/logo.jpg'
    or logo_path = id::text || '/logo.jpeg'
    or logo_path = id::text || '/logo.webp'
  );

alter table public.companies drop constraint if exists companies_payment_term_check;
alter table public.companies
  add constraint companies_payment_term_check check (default_payment_term_days in (14, 30, 60));

alter table public.companies drop constraint if exists companies_currency_check;
alter table public.companies
  add constraint companies_currency_check check (default_currency = 'EUR');

-- default_vat_rate is a suggestion for a later invoice draft. It does not
-- decide the VAT rate of an existing or future invoice line.
alter table public.companies drop constraint if exists companies_default_vat_check;
alter table public.companies
  add constraint companies_default_vat_check check (default_vat_rate in (0, 6, 12, 21));

alter table public.companies drop constraint if exists companies_invoice_prefix_check;
alter table public.companies
  add constraint companies_invoice_prefix_check check (invoice_number_prefix ~ '^[A-Z0-9]{1,8}$');

-- invoice_next_number is stored configuration only. This migration does not
-- allocate invoice numbers and does not lock the counter.
alter table public.companies drop constraint if exists companies_invoice_next_number_check;
alter table public.companies
  add constraint companies_invoice_next_number_check check (invoice_next_number between 1 and 999999);

-- Belgian companies only. Existing rows are not rewritten. If any row is not
-- BE, this stops before the constraint is added.
do $$
begin
  if exists (
    select 1
    from public.companies
    where country_code is distinct from 'BE'
  ) then
    raise exception 'companies_country_not_be' using errcode = '23514';
  end if;
end;
$$;

alter table public.companies drop constraint if exists companies_country_code_check;
alter table public.companies
  add constraint companies_country_code_check check (country_code = 'BE');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'company-logos',
  'company-logos',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Returns a company id only when the object name is exactly
-- {uuid}/logo.png|jpg|jpeg|webp. The cast sits in the CASE branch that
-- already proved the folder is a UUID, so a bad name yields null.
create or replace function public.company_id_from_storage_folder(object_name text)
returns uuid
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select case
    when coalesce(array_length(storage.foldername(object_name), 1), 0) = 1
      and (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and storage.filename(object_name) in ('logo.png', 'logo.jpg', 'logo.jpeg', 'logo.webp')
    then (storage.foldername(object_name))[1]::uuid
    else null
  end;
$$;

-- Authenticated needs EXECUTE because the storage policies call this function
-- as the signed-in user. The function only parses a path; it does not read
-- company data. Revoking this grant would make those policies fail.
revoke all on function public.company_id_from_storage_folder(text) from public;
revoke all on function public.company_id_from_storage_folder(text) from anon;
grant execute on function public.company_id_from_storage_folder(text) to authenticated;

-- Read: any member of that company. Upload, replace and delete: owner or admin.
-- Permissive policies are OR-combined, so drop every existing company-logos
-- policy before creating these four. Policies for other buckets stay.
do $$
declare
  policy_name text;
begin
  for policy_name in
    select pol.polname
    from pg_catalog.pg_policy pol
    where pol.polrelid = 'storage.objects'::regclass
      and (
        coalesce(pg_catalog.pg_get_expr(pol.polqual, pol.polrelid), '') ilike '%company-logos%'
        or coalesce(pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid), '') ilike '%company-logos%'
      )
  loop
    execute format('drop policy %I on storage.objects', policy_name);
  end loop;
end;
$$;

drop policy if exists "Members read own company logos" on storage.objects;
create policy "Members read own company logos"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'company-logos'
  and public.is_company_member(public.company_id_from_storage_folder(name))
);

drop policy if exists "Members upload own company logos" on storage.objects;
drop policy if exists "Editors upload own company logos" on storage.objects;
create policy "Editors upload own company logos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'company-logos'
  and exists (
    select 1
    from public.company_members cm
    where cm.company_id = public.company_id_from_storage_folder(name)
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner'::public.company_role, 'admin'::public.company_role)
  )
);

drop policy if exists "Members replace own company logos" on storage.objects;
drop policy if exists "Editors replace own company logos" on storage.objects;
create policy "Editors replace own company logos"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'company-logos'
  and exists (
    select 1
    from public.company_members cm
    where cm.company_id = public.company_id_from_storage_folder(name)
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner'::public.company_role, 'admin'::public.company_role)
  )
)
with check (
  bucket_id = 'company-logos'
  and exists (
    select 1
    from public.company_members cm
    where cm.company_id = public.company_id_from_storage_folder(name)
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner'::public.company_role, 'admin'::public.company_role)
  )
);

drop policy if exists "Members delete own company logos" on storage.objects;
drop policy if exists "Editors delete own company logos" on storage.objects;
create policy "Editors delete own company logos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'company-logos'
  and exists (
    select 1
    from public.company_members cm
    where cm.company_id = public.company_id_from_storage_folder(name)
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner'::public.company_role, 'admin'::public.company_role)
  )
);

-- Members may still update address_line1, postal_code, city, email and phone
-- through the existing "Members can update their companies" policy. This
-- trigger does not replace that policy. Country, legal identity, Peppol id,
-- website, invoice defaults and the logo can be changed only by an owner, an
-- admin, postgres, or supabase_admin.
-- service_role is not in that list. The trigger still runs for service_role,
-- and with no auth.uid() the membership check fails closed.
--
-- The membership lookup is safe under RLS. company_members allows select
-- when is_company_member(company_id) is true, and that helper is security
-- definer, so this invoker function can read the caller's own role without
-- recursion. A caller who cannot see a matching owner/admin row is denied.
-- There is no authenticated update policy on company_members, so a member
-- cannot change their own role to pass this check.
create or replace function public.protect_company_logo_path()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.legal_name is not distinct from old.legal_name
     and new.vat_number is not distinct from old.vat_number
     and new.enterprise_number is not distinct from old.enterprise_number
     and new.country_code is not distinct from old.country_code
     and new.peppol_participant_id is not distinct from old.peppol_participant_id
     and new.logo_path is not distinct from old.logo_path
     and new.website is not distinct from old.website
     and new.default_payment_term_days is not distinct from old.default_payment_term_days
     and new.default_currency is not distinct from old.default_currency
     and new.default_vat_rate is not distinct from old.default_vat_rate
     and new.invoice_number_prefix is not distinct from old.invoice_number_prefix
     and new.invoice_number_include_year is not distinct from old.invoice_number_include_year
     and new.invoice_next_number is not distinct from old.invoice_next_number
  then
    return new;
  end if;

  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if exists (
    select 1
    from public.company_members cm
    where cm.company_id = old.id
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner'::public.company_role, 'admin'::public.company_role)
  ) then
    return new;
  end if;

  raise exception 'settings_editor_required' using errcode = '42501';
end;
$$;

drop trigger if exists companies_protect_logo_path on public.companies;
drop trigger if exists companies_protect_sensitive_settings on public.companies;
create trigger companies_protect_sensitive_settings
  before update of legal_name, vat_number, enterprise_number, country_code, peppol_participant_id, logo_path, website, default_payment_term_days, default_currency, default_vat_rate, invoice_number_prefix, invoice_number_include_year, invoice_next_number
  on public.companies
  for each row execute function public.protect_company_logo_path();

revoke all on function public.protect_company_logo_path() from public;
revoke all on function public.protect_company_logo_path() from anon;
revoke all on function public.protect_company_logo_path() from authenticated;
revoke all on function public.protect_company_logo_path() from service_role;
