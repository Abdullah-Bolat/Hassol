"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { createCustomer, updateCustomer } from "@/lib/customers/actions";
import { customerCountries, type CustomerFormState, type CustomerFormValues, type CustomerKind } from "@/lib/customers/customers";

const initialState: CustomerFormState = {};

export function CustomerForm({ mode, customer }: { mode: "create" | "edit"; customer?: CustomerFormValues & { id: string; archived?: boolean } }) {
  const action = mode === "create" ? createCustomer : updateCustomer;
  const [state, formAction, pending] = useActionState(action, initialState);
  const values = state.values ?? customer;
  const [kind, setKind] = useState<CustomerKind>(values?.customerKind ?? "business");

  return (
    <form key={state.revision ?? "initial"} action={formAction} className="customer-form" noValidate>
      {mode === "edit" && customer && <input type="hidden" name="customerId" value={customer.id} />}
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      {mode === "edit" ? (
        <fieldset className="kind-choice">
          <legend>Type klant</legend>
          <input type="hidden" name="customerKind" value={customer?.customerKind ?? kind} />
          <p>{customer?.customerKind === "private" ? "Particulier" : "Zakelijk"}</p>
          <span className="muted">Het klanttype blijft behouden.</span>
        </fieldset>
      ) : (
        <fieldset className="kind-choice">
          <legend>Type klant</legend>
          <label>
            <input type="radio" name="customerKind" value="business" checked={kind === "business"} onChange={() => setKind("business")} />
            Zakelijk
          </label>
          <label>
            <input type="radio" name="customerKind" value="private" checked={kind === "private"} onChange={() => setKind("private")} />
            Particulier
          </label>
        </fieldset>
      )}
      <div className="form-grid">
        {kind === "business" ? (
          <label>
            Bedrijfsnaam
            <input name="legalName" defaultValue={values?.legalName ?? ""} required aria-invalid={Boolean(state.fieldErrors?.legalName)} className={state.fieldErrors?.legalName ? "input-invalid" : undefined} />
            {state.fieldErrors?.legalName && <span className="field-error">{state.fieldErrors.legalName}</span>}
          </label>
        ) : (
          <>
            <label>
              Voornaam
              <input name="firstName" autoComplete="given-name" defaultValue={values?.firstName ?? ""} required aria-invalid={Boolean(state.fieldErrors?.firstName)} className={state.fieldErrors?.firstName ? "input-invalid" : undefined} />
              {state.fieldErrors?.firstName && <span className="field-error">{state.fieldErrors.firstName}</span>}
            </label>
            <label>
              Achternaam
              <input name="lastName" autoComplete="family-name" defaultValue={values?.lastName ?? ""} required aria-invalid={Boolean(state.fieldErrors?.lastName)} className={state.fieldErrors?.lastName ? "input-invalid" : undefined} />
              {state.fieldErrors?.lastName && <span className="field-error">{state.fieldErrors.lastName}</span>}
            </label>
          </>
        )}
        {kind === "business" && (
          <>
            <label>
              Btw-nummer
              <input name="vatNumber" placeholder="BE0123456749" defaultValue={values?.vatNumber ?? ""} aria-invalid={Boolean(state.fieldErrors?.vatNumber)} className={state.fieldErrors?.vatNumber ? "input-invalid" : undefined} />
              <span className="muted">Optioneel als de klant niet btw-plichtig is.</span>
              {state.fieldErrors?.vatNumber && <span className="field-error">{state.fieldErrors.vatNumber}</span>}
            </label>
            <label>
              Ondernemingsnummer
              <input name="enterpriseNumber" placeholder="0123456749" defaultValue={values?.enterpriseNumber ?? ""} aria-invalid={Boolean(state.fieldErrors?.enterpriseNumber)} className={state.fieldErrors?.enterpriseNumber ? "input-invalid" : undefined} />
              <span className="muted">Wordt afgeleid van een Belgisch btw-nummer.</span>
              {state.fieldErrors?.enterpriseNumber && <span className="field-error">{state.fieldErrors.enterpriseNumber}</span>}
            </label>
          </>
        )}
        <label>
          E-mailadres
          <input name="email" type="email" autoComplete="email" defaultValue={values?.email ?? ""} aria-invalid={Boolean(state.fieldErrors?.email)} className={state.fieldErrors?.email ? "input-invalid" : undefined} />
          {state.fieldErrors?.email && <span className="field-error">{state.fieldErrors.email}</span>}
        </label>
        <label>
          Telefoon
          <input name="phone" type="tel" autoComplete="tel" defaultValue={values?.phone ?? ""} aria-invalid={Boolean(state.fieldErrors?.phone)} className={state.fieldErrors?.phone ? "input-invalid" : undefined} />
          {state.fieldErrors?.phone && <span className="field-error">{state.fieldErrors.phone}</span>}
        </label>
        <label>
          Straat en huisnummer
          <input name="addressLine1" autoComplete="street-address" defaultValue={values?.addressLine1 ?? ""} required aria-invalid={Boolean(state.fieldErrors?.addressLine1)} className={state.fieldErrors?.addressLine1 ? "input-invalid" : undefined} />
          {state.fieldErrors?.addressLine1 && <span className="field-error">{state.fieldErrors.addressLine1}</span>}
        </label>
        <label>
          Postcode
          <input name="postalCode" autoComplete="postal-code" defaultValue={values?.postalCode ?? ""} required aria-invalid={Boolean(state.fieldErrors?.postalCode)} className={state.fieldErrors?.postalCode ? "input-invalid" : undefined} />
          {state.fieldErrors?.postalCode && <span className="field-error">{state.fieldErrors.postalCode}</span>}
        </label>
        <label>
          Gemeente
          <input name="city" autoComplete="address-level2" defaultValue={values?.city ?? ""} required aria-invalid={Boolean(state.fieldErrors?.city)} className={state.fieldErrors?.city ? "input-invalid" : undefined} />
          {state.fieldErrors?.city && <span className="field-error">{state.fieldErrors.city}</span>}
        </label>
        <label>
          Land
          <select name="countryCode" defaultValue={values?.countryCode || "BE"} aria-invalid={Boolean(state.fieldErrors?.countryCode)}>
            {customerCountries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.label}
              </option>
            ))}
          </select>
          {state.fieldErrors?.countryCode && <span className="field-error">{state.fieldErrors.countryCode}</span>}
        </label>
      </div>
      <div className="form-actions">
        <Link href={customer && "archived" in customer && customer.archived ? "/customers?status=gearchiveerd" : "/customers"} className="secondary-button">
          Annuleren
        </Link>
        <button className="primary-button" type="submit" disabled={pending}>
          {pending ? "Klant wordt opgeslagen…" : mode === "create" ? "Klant opslaan" : "Wijzigingen opslaan"}
        </button>
      </div>
    </form>
  );
}
