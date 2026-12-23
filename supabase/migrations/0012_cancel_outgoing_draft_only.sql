-- Restrict ordinary outgoing cancellation to drafts.
-- Does not edit migrations 0001 through 0011.
-- Does not change finalize_outgoing_invoice or mark_outgoing_invoice_sent.
--
-- CREATE OR REPLACE keeps existing grants, so every grantee is revoked
-- before authenticated receives EXECUTE again.

create or replace function public.cancel_outgoing_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_invoice public.invoices%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if not public.is_company_member(v_invoice.company_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;

  if v_invoice.invoice_type is distinct from 'outgoing' then
    raise exception 'invoice_not_outgoing' using errcode = '23514';
  end if;

  if v_invoice.document_status is distinct from 'draft' then
    raise exception 'invoice_cancel_not_allowed' using errcode = '23514';
  end if;

  update public.invoices
  set document_status = 'cancelled',
      cancelled_at = pg_catalog.now()
  where id = p_invoice_id
    and document_status = 'draft';

  if not found then
    raise exception 'invoice_cancel_not_allowed' using errcode = '23514';
  end if;
end;
$$;

alter function public.cancel_outgoing_invoice(uuid) owner to postgres;

do $$
declare
  fn_signature text := 'public.cancel_outgoing_invoice(uuid)';
  grantee_oid oid;
  role_name text;
  grantees oid[];
begin
  execute format('revoke all on function %s from public', fn_signature);
  execute format('revoke all on function %s from anon', fn_signature);
  execute format('revoke all on function %s from authenticated', fn_signature);
  execute format('revoke all on function %s from service_role', fn_signature);

  select coalesce(array_agg(distinct acl.grantee), '{}'::oid[])
    into grantees
  from pg_proc as proc
  join pg_namespace as ns on ns.oid = proc.pronamespace
  cross join lateral aclexplode(proc.proacl) as acl
  where ns.nspname = 'public'
    and proc.proname = 'cancel_outgoing_invoice'
    and proc.pronargs = 1;

  foreach grantee_oid in array grantees
  loop
    if grantee_oid = 0 then
      execute format('revoke all on function %s from public', fn_signature);
    else
      select pg_roles.rolname into role_name
      from pg_roles
      where pg_roles.oid = grantee_oid;
      if role_name is not null then
        execute format('revoke all on function %s from %I', fn_signature, role_name);
      end if;
    end if;
  end loop;

  execute format('grant execute on function %s to authenticated', fn_signature);
end;
$$;
