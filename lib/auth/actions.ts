"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { pathForMembership, findCompanyMembership } from "@/lib/company/membership";
import { createClient } from "@/lib/supabase/server";
import {
  fieldErrorsFromZod,
  loginSchema,
  mapAuthError,
  registerSchema,
  type AuthFormState,
} from "@/lib/auth/validation";

async function appOrigin(): Promise<string> {
  const headerStore = await headers();
  const origin = headerStore.get("origin");
  if (origin) return origin;
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  if (host) return `${proto}://${host}`;
  return "http://localhost:3000";
}

export async function login(_state: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    return { formError: mapAuthError(error) };
  }

  return redirectAfterAuth();
}

async function redirectAfterAuth(): Promise<never> {
  const supabase = await createClient();
  const membership = await findCompanyMembership(supabase);
  redirect(pathForMembership(membership.status));
}

export async function register(_state: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = registerSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const supabase = await createClient();
  const origin = await appOrigin();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    return { formError: mapAuthError(error) };
  }

  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return { formError: "Er bestaat al een account met dit e-mailadres." };
  }

  if (!data.session) {
    redirect("/login?notice=bevestig-email");
  }

  return redirectAfterAuth();
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
