"use client";

import { useActionState } from "react";
import Link from "next/link";
import { login } from "@/lib/auth/actions";
import type { AuthFormState } from "@/lib/auth/validation";

const initialState: AuthFormState = {};

export function LoginForm({ notice, initialError }: { notice?: string; initialError?: string }) {
  const [state, action, pending] = useActionState(login, initialState);

  return (
    <form action={action} className="auth-form" noValidate>
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      {!state.formError && initialError && (
        <p className="form-alert" role="alert">
          {initialError}
        </p>
      )}
      {!state.formError && !initialError && notice && <p className="form-notice">{notice}</p>}
      <label>
        E-mailadres
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-invalid={Boolean(state.fieldErrors?.email)}
          className={state.fieldErrors?.email ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.email && <span className="field-error">{state.fieldErrors.email}</span>}
      </label>
      <label>
        Wachtwoord
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={Boolean(state.fieldErrors?.password)}
          className={state.fieldErrors?.password ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.password && <span className="field-error">{state.fieldErrors.password}</span>}
      </label>
      <button className="primary-button" type="submit" disabled={pending}>
        {pending ? "Bezig met aanmelden…" : "Aanmelden"}
      </button>
      <p className="auth-switch">
        Nog geen account? <Link href="/register">Registreer</Link>
      </p>
    </form>
  );
}
