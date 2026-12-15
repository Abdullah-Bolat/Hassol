-- Extend onboarding so the signed-in user can store a complete Belgian company.
-- Replaces create_company_for_current_user(text, text). Do not edit 0001 after it has been applied.

drop function if exists public.create_company_for_current_user(text, text);

create unique index if not exists companies_vat_number_unique
  on public.companies (vat_number)
  where vat_number is not null;

create function public.create_company_for_current_user(
  p_legal_name text,
  p_vat_number text,
  p_enterprise_number text,
  p_address_line1 text,
  p_postal_code text,
  p_city text,
  p_country_code text,
  p_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_company_id uuid;
  v_name text := nullif(btrim(p_legal_name), '');
  v_vat text := upper(btrim(p_vat_number));
  v_enterprise text := btrim(p_enterprise_number);
  v_address text := nullif(btrim(p_address_line1), '');
  v_postal text := btrim(p_postal_code);
  v_city text := nullif(btrim(p_city), '');
  v_country text := upper(btrim(p_country_code));
  v_email text := lower(btrim(p_email));
  v_base integer;
  v_check integer;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext((select auth.uid())::text)::bigint);

  if exists (
    select 1
    from public.company_members
    where user_id = (select auth.uid())
  ) then
    raise exception 'already_has_company' using errcode = 'P0001';
  end if;

  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 200
    or v_vat !~ '^BE[0-9]{10}$'
    or v_enterprise !~ '^[0-9]{10}$'
    or v_enterprise <> substring(v_vat from 3)
    or v_address is null or char_length(v_address) > 200
    or v_postal !~ '^[1-9][0-9]{3}$'
    or v_city is null or char_length(v_city) > 120
    or v_country <> 'BE'
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(v_email) > 254
  then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  v_base := substring(v_enterprise from 1 for 8)::integer;
  v_check := substring(v_enterprise from 9 for 2)::integer;
  if v_check <> (97 - (v_base % 97)) then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  if exists (select 1 from public.companies where vat_number = v_vat) then
    raise exception 'vat_already_registered' using errcode = '23505';
  end if;

  insert into public.companies (
    legal_name,
    vat_number,
    enterprise_number,
    address_line1,
    postal_code,
    city,
    country_code,
    email
  )
  values (v_name, v_vat, v_enterprise, v_address, v_postal, v_city, v_country, v_email)
  returning id into new_company_id;

  insert into public.company_members (company_id, user_id, role)
  values (new_company_id, (select auth.uid()), 'owner');

  return new_company_id;
exception
  when unique_violation then
    raise exception 'vat_already_registered' using errcode = '23505';
end;
$$;

revoke all on function public.create_company_for_current_user(text, text, text, text, text, text, text, text) from public;
grant execute on function public.create_company_for_current_user(text, text, text, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
