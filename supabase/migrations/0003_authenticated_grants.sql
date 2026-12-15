-- RLS policies do not grant table privileges. Authenticated users need
-- the privileges that match the policies from 0001, otherwise every read fails.

grant select, update on public.profiles to authenticated;
grant select, update on public.companies to authenticated;
grant select on public.company_members to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update on public.invoices to authenticated;
grant select, insert, update on public.invoice_lines to authenticated;
grant select, insert, delete on public.documents to authenticated;
grant select, insert on public.payments to authenticated;
grant select on public.peppol_messages to authenticated;
grant select on public.activity_logs to authenticated;
