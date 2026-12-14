# Supabase setup

1. Create a Supabase project.
2. Open SQL Editor.
3. Run `migrations/0001_initial_schema.sql`.
4. Enable Email authentication in Authentication > Providers.
5. For initial local development, create a user through Supabase Auth when the login flow is added.
6. Create a company using the `create_company_for_current_user` RPC after authentication.

Storage:
- Create a private bucket named `invoice-documents`.
- Do not make invoice documents public.
- Add storage object policies in a separate reviewed migration before connecting uploads.
