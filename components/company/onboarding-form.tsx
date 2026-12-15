"use client";

import { useActionState } from "react";
import { createCompany } from "@/lib/company/actions";
import type { CompanyFormState } from "@/lib/company/onboarding";

const initialState: CompanyFormState = {};

export function OnboardingForm({ defaultEmail }: { defaultEmail: string }) {
  const [state, action, pending] = useActionState(createCompany, initialState);
  const values = state.values;

  return (
    <form key={state.revision ?? "initial"} action={action} className="auth-form" noValidate>
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      <label>
        Bedrijfsnaam
        <input
          name="legalName"
          type="text"
          autoComplete="organization"
          required
          defaultValue={values?.legalName ?? ""}
          aria-invalid={Boolean(state.fieldErrors?.legalName)}
          className={state.fieldErrors?.legalName ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.legalName && <span className="field-error">{state.fieldErrors.legalName}</span>}
      </label>
      <label>
        BTW-nummer / ondernemingsnummer
        <input
          name="vatNumber"
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="BE0123456749"
          required
          defaultValue={values?.vatNumber ?? ""}
          aria-invalid={Boolean(state.fieldErrors?.vatNumber)}
          className={state.fieldErrors?.vatNumber ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.vatNumber && <span className="field-error">{state.fieldErrors.vatNumber}</span>}
      </label>
      <label>
        Straat en huisnummer
        <input
          name="addressLine1"
          type="text"
          autoComplete="street-address"
          required
          defaultValue={values?.addressLine1 ?? ""}
          aria-invalid={Boolean(state.fieldErrors?.addressLine1)}
          className={state.fieldErrors?.addressLine1 ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.addressLine1 && <span className="field-error">{state.fieldErrors.addressLine1}</span>}
      </label>
      <div className="auth-form-row">
        <label>
          Postcode
          <input
            name="postalCode"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            required
            defaultValue={values?.postalCode ?? ""}
            aria-invalid={Boolean(state.fieldErrors?.postalCode)}
            className={state.fieldErrors?.postalCode ? "input-invalid" : undefined}
          />
          {state.fieldErrors?.postalCode && <span className="field-error">{state.fieldErrors.postalCode}</span>}
        </label>
        <label>
          Gemeente
          <input
            name="city"
            type="text"
            autoComplete="address-level2"
            required
            defaultValue={values?.city ?? ""}
            aria-invalid={Boolean(state.fieldErrors?.city)}
            className={state.fieldErrors?.city ? "input-invalid" : undefined}
          />
          {state.fieldErrors?.city && <span className="field-error">{state.fieldErrors.city}</span>}
        </label>
      </div>
      <label>
        Land
        <select
          name="countryCode"
          defaultValue={values?.countryCode || "BE"}
          aria-invalid={Boolean(state.fieldErrors?.countryCode)}
        >
          <option value="BE">België</option>
        </select>
        {state.fieldErrors?.countryCode && <span className="field-error">{state.fieldErrors.countryCode}</span>}
      </label>
      <label>
        Contact-e-mailadres
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={values?.email ?? defaultEmail}
          aria-invalid={Boolean(state.fieldErrors?.email)}
          className={state.fieldErrors?.email ? "input-invalid" : undefined}
        />
        {state.fieldErrors?.email && <span className="field-error">{state.fieldErrors.email}</span>}
      </label>
      <button className="primary-button" type="submit" disabled={pending}>
        {pending ? "Onderneming wordt opgeslagen…" : "Onderneming opslaan"}
      </button>
    </form>
  );
}
