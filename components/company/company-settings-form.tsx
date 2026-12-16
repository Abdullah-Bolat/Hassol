"use client";

import { useActionState, useState } from "react";
import { updateCompanySettings } from "@/lib/company/settings-actions";
import { invoicePrefixLetters, paymentTerms, previewInvoiceNumber, vatRates, type CompanySettingsState, type CompanySettingsValues } from "@/lib/company/settings";

const initialState: CompanySettingsState = {};

export function CompanySettingsForm({ values, canEditSensitive }: { values: CompanySettingsValues; canEditSensitive: boolean }) {
  const [state, formAction, pending] = useActionState(updateCompanySettings, initialState);
  const current = state.values ?? values;
  const [prefix, setPrefix] = useState(current.invoicePrefix);
  const [includeYear, setIncludeYear] = useState(current.includeYear);
  const [nextNumber, setNextNumber] = useState(current.nextNumber);
  const previewNumber = Number(nextNumber);
  const preview = Number.isInteger(previewNumber) && previewNumber > 0 ? previewInvoiceNumber(invoicePrefixLetters(prefix) || "F", includeYear, previewNumber) : "";

  return (
    <form key={state.revision ?? "settings"} action={formAction} className="customer-form" noValidate>
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      <h2>Bedrijfsgegevens</h2>
      <div className="form-grid">
        <label>
          Bedrijfsnaam
          <input name="legalName" defaultValue={current.legalName} required readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.legalName)} className={state.fieldErrors?.legalName ? "input-invalid" : undefined} />
          {state.fieldErrors?.legalName && <span className="field-error">{state.fieldErrors.legalName}</span>}
        </label>
        <label>
          E-mailadres
          <input name="email" type="email" defaultValue={current.email} required aria-invalid={Boolean(state.fieldErrors?.email)} className={state.fieldErrors?.email ? "input-invalid" : undefined} />
          {state.fieldErrors?.email && <span className="field-error">{state.fieldErrors.email}</span>}
        </label>
        <label>
          Btw-nummer
          <input name="vatNumber" defaultValue={current.vatNumber} required readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.vatNumber)} className={state.fieldErrors?.vatNumber ? "input-invalid" : undefined} />
          {state.fieldErrors?.vatNumber && <span className="field-error">{state.fieldErrors.vatNumber}</span>}
        </label>
        <label>
          Ondernemingsnummer
          <input name="enterpriseNumber" defaultValue={current.enterpriseNumber} readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.enterpriseNumber)} className={state.fieldErrors?.enterpriseNumber ? "input-invalid" : undefined} />
          <span className="muted">Laat leeg om het nummer uit het btw-nummer af te leiden.</span>
          {state.fieldErrors?.enterpriseNumber && <span className="field-error">{state.fieldErrors.enterpriseNumber}</span>}
        </label>
        <label>
          Telefoon
          <input name="phone" type="tel" defaultValue={current.phone} aria-invalid={Boolean(state.fieldErrors?.phone)} className={state.fieldErrors?.phone ? "input-invalid" : undefined} />
          {state.fieldErrors?.phone && <span className="field-error">{state.fieldErrors.phone}</span>}
        </label>
        <label>
          Website
          <input name="website" defaultValue={current.website} placeholder="https://" readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.website)} className={state.fieldErrors?.website ? "input-invalid" : undefined} />
          {state.fieldErrors?.website && <span className="field-error">{state.fieldErrors.website}</span>}
        </label>
        <label>
          Straat en huisnummer
          <input name="addressLine1" defaultValue={current.addressLine1} required aria-invalid={Boolean(state.fieldErrors?.addressLine1)} className={state.fieldErrors?.addressLine1 ? "input-invalid" : undefined} />
          {state.fieldErrors?.addressLine1 && <span className="field-error">{state.fieldErrors.addressLine1}</span>}
        </label>
        <label>
          Postcode
          <input name="postalCode" defaultValue={current.postalCode} required aria-invalid={Boolean(state.fieldErrors?.postalCode)} className={state.fieldErrors?.postalCode ? "input-invalid" : undefined} />
          {state.fieldErrors?.postalCode && <span className="field-error">{state.fieldErrors.postalCode}</span>}
        </label>
        <label>
          Gemeente
          <input name="city" defaultValue={current.city} required aria-invalid={Boolean(state.fieldErrors?.city)} className={state.fieldErrors?.city ? "input-invalid" : undefined} />
          {state.fieldErrors?.city && <span className="field-error">{state.fieldErrors.city}</span>}
        </label>
        <label>
          Land
          {!canEditSensitive && <input type="hidden" name="countryCode" value="BE" />}
          <select name={canEditSensitive ? "countryCode" : undefined} defaultValue="BE" disabled={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.countryCode)}>
            <option value="BE">België</option>
          </select>
          {state.fieldErrors?.countryCode && <span className="field-error">{state.fieldErrors.countryCode}</span>}
        </label>
      </div>

      <h2>Factuurinstellingen</h2>
      <p className="muted">
        {canEditSensitive
          ? "Deze standaarden worden later gebruikt bij nieuwe facturen. Er wordt nu nog geen factuur gemaakt."
          : "Alleen een eigenaar of beheerder kan de bedrijfsnaam, het btw-nummer, het land, de factuurinstellingen of het logo wijzigen. Adres en contactgegevens kun je wel opslaan."}
      </p>
      <div className="form-grid">
        {!canEditSensitive && <input type="hidden" name="paymentTermDays" value={current.paymentTermDays} />}
        <label>
          Standaard betalingstermijn
          <select name={canEditSensitive ? "paymentTermDays" : undefined} defaultValue={current.paymentTermDays} disabled={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.paymentTermDays)}>
            {paymentTerms.map((term) => (
              <option key={term} value={term}>
                {term} dagen
              </option>
            ))}
          </select>
          {state.fieldErrors?.paymentTermDays && <span className="field-error">{state.fieldErrors.paymentTermDays}</span>}
        </label>
        <label>
          Munteenheid
          <input name="currency" value="EUR" readOnly />
        </label>
        {!canEditSensitive && <input type="hidden" name="vatRate" value={current.vatRate} />}
        <label>
          Standaard btw-tarief
          <select name={canEditSensitive ? "vatRate" : undefined} defaultValue={current.vatRate} disabled={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.vatRate)}>
            {vatRates.map((rate) => (
              <option key={rate} value={rate}>
                {rate}%
              </option>
            ))}
          </select>
          {state.fieldErrors?.vatRate && <span className="field-error">{state.fieldErrors.vatRate}</span>}
        </label>
        <label>
          Voorvoegsel factuurnummer
          <input name="invoicePrefix" value={prefix} onChange={(event) => setPrefix(event.target.value)} readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.invoicePrefix)} className={state.fieldErrors?.invoicePrefix ? "input-invalid" : undefined} />
          {state.fieldErrors?.invoicePrefix && <span className="field-error">{state.fieldErrors.invoicePrefix}</span>}
        </label>
        <label>
          Startnummer van de eerste reeks
          <input name="nextNumber" inputMode="numeric" value={nextNumber} onChange={(event) => setNextNumber(event.target.value)} readOnly={!canEditSensitive} aria-invalid={Boolean(state.fieldErrors?.nextNumber)} className={state.fieldErrors?.nextNumber ? "input-invalid" : undefined} />
          {state.fieldErrors?.nextNumber && <span className="field-error">{state.fieldErrors.nextNumber}</span>}
        </label>
        <label className="kind-choice">
          {!canEditSensitive && includeYear ? <input type="hidden" name="includeYear" value="on" /> : null}
          <input type="checkbox" name={canEditSensitive ? "includeYear" : undefined} checked={includeYear} disabled={!canEditSensitive} onChange={(event) => setIncludeYear(event.target.checked)} />
          Jaartal in het factuurnummer
        </label>
      </div>
      {preview && <p className="muted">Dit nummer geldt alleen zolang er nog geen reeks bestaat. Elke volgende jaarreeks begint bij 1. Een bestaande reeks verandert niet.</p>}
      <div className="form-actions">
        <button className="primary-button" type="submit" disabled={pending}>
          {pending ? "Gegevens worden opgeslagen…" : "Bedrijfsgegevens opslaan"}
        </button>
      </div>
    </form>
  );
}
