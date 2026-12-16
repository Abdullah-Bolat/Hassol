-- Correct create_company_for_current_user after 0002 was applied.
-- Does not edit 0001. Safe to run on the existing database: same 8-argument
-- signature, no table rewrite, and the unique index is created only if missing.

create unique index if not exists companies_vat_number_unique
  on public.companies (vat_number)
  where vat_number is not null;

create or replace function public.create_company_for_current_user(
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
set search_path = pg_catalog, pg_temp
as $$
declare
  new_company_id uuid;
  v_user_id uuid := (select auth.uid());
  v_name text;
  v_vat text;
  v_enterprise text;
  v_address text;
  v_postal text;
  v_city text;
  v_country text;
  v_email text;
  v_base integer;
  v_check integer;
  v_constraint text;
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- btrim(NULL) is NULL, and NULL !~ pattern is not true, so a regex check
  -- would accept NULL. Reject NULL and whitespace-only values explicitly.
  if p_legal_name is null or nullif(pg_catalog.btrim(p_legal_name), '') is null
    or p_vat_number is null or nullif(pg_catalog.btrim(p_vat_number), '') is null
    or p_enterprise_number is null or nullif(pg_catalog.btrim(p_enterprise_number), '') is null
    or p_address_line1 is null or nullif(pg_catalog.btrim(p_address_line1), '') is null
    or p_postal_code is null or nullif(pg_catalog.btrim(p_postal_code), '') is null
    or p_city is null or nullif(pg_catalog.btrim(p_city), '') is null
    or p_country_code is null or nullif(pg_catalog.btrim(p_country_code), '') is null
    or p_email is null or nullif(pg_catalog.btrim(p_email), '') is null
  then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  v_name := pg_catalog.btrim(p_legal_name);
  v_vat := pg_catalog.upper(pg_catalog.btrim(p_vat_number));
  v_enterprise := pg_catalog.btrim(p_enterprise_number);
  v_address := pg_catalog.btrim(p_address_line1);
  v_postal := pg_catalog.btrim(p_postal_code);
  v_city := pg_catalog.btrim(p_city);
  v_country := pg_catalog.upper(pg_catalog.btrim(p_country_code));
  v_email := pg_catalog.lower(pg_catalog.btrim(p_email));

  if pg_catalog.char_length(v_name) < 2 or pg_catalog.char_length(v_name) > 200
    or v_vat !~ '^BE[0-9]{10}$'
    or v_enterprise !~ '^[0-9]{10}$'
    or v_enterprise <> pg_catalog.substr(v_vat, 3, 10)
    or pg_catalog.char_length(v_address) > 200
    or v_postal !~ '^[1-9][0-9]{3}$'
    or pg_catalog.char_length(v_city) > 120
    or v_country <> 'BE'
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or pg_catalog.char_length(v_email) > 254
  then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  v_base := pg_catalog.substr(v_enterprise, 1, 8)::integer;
  v_check := pg_catalog.substr(v_enterprise, 9, 2)::integer;
  if v_check <> (97 - (v_base % 97)) then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_user_id::text)::bigint);

  if exists (
    select 1
    from public.company_members
    where user_id = v_user_id
  ) then
    raise exception 'already_has_company' using errcode = 'P0001';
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
  values (new_company_id, v_user_id, 'owner'::public.company_role);

  return new_company_id;
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'companies_vat_number_unique' then
      raise exception 'vat_already_registered' using errcode = '23505';
    end if;
    raise;
end;
$$;

-- Exact 8-argument signature. Do not drop or add a text type here.
revoke all on function public.create_company_for_current_user(
  text, text, text, text, text, text, text, text
) from public;

revoke all on function public.create_company_for_current_user(
  text, text, text, text, text, text, text, text
) from anon;

grant execute on function public.create_company_for_current_user(
  text, text, text, text, text, text, text, text
) to authenticated;

notify pgrst, 'reload schema';
