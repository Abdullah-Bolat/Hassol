"use client";

import { useActionState } from "react";
import Link from "next/link";
import { register } from "@/lib/auth/actions";
import type { AuthFormState } from "@/lib/auth/validation";

const initialState: AuthFormState = {};

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, initialState);

  return (
    <form action={action} className="auth-form" noValidate>
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      <label>
        Volledige naam
        <input
          name="fullName"
          type="text"
          autoComplete="name"
          required
          aria-invalid={Boolean(state.fieldErrors?.fullName)}
          className={state.fieldErrors?.fullName ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.fullName && <span className="field-error">{state.fieldErrors.fullName}</span>}
      </label>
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
          autoComplete="new-password"
          required
          aria-invalid={Boolean(state.fieldErrors?.password)}
          className={state.fieldErrors?.password ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.password && <span className="field-error">{state.fieldErrors.password}</span>}
      </label>
      <label>
        Wachtwoord bevestigen
        <input
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={Boolean(state.fieldErrors?.confirmPassword)}
          className={state.fieldErrors?.confirmPassword ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.confirmPassword && <span className="field-error">{state.fieldErrors.confirmPassword}</span>}
      </label>
      <button className="primary-button" type="submit" disabled={pending}>
        {pending ? "Account wordt aangemaakt…" : "Account aanmaken"}
      </button>
      <p className="auth-switch">
        Al een account? <Link href="/login">Aanmelden</Link>
      </p>
    </form>
  );
}
