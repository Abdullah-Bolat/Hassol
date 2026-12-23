"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2, ArrowLeft, ArrowDown, ArrowUp, Info } from "lucide-react";
import { saveOutgoingDraft, updateOutgoingDraft } from "@/lib/invoices/actions";
import {
  ARCHIVED_DRAFT_CUSTOMER_MESSAGE,
  addDraftLine,
  customerOptionsForDraft,
  draftInputFromForm,
  emptyDraftLine,
  moveDraftLine,
  removeDraftLine,
  updateDraftLine,
  type DraftFormLine,
  type OutgoingDraftFormValues,
} from "@/lib/invoices/draft-form";
import type { CustomerOption } from "@/lib/invoices/queries";
import { formatEurFromCents } from "@/lib/format/be";
import { calculateInvoiceTotals, type BelgianVatRate } from "@/lib/invoicing/calculate-invoice";
import { validateInvoiceDraft } from "@/lib/invoicing/validate-draft";

export function NewInvoiceForm({
  customers,
  draft,
}: {
  customers: CustomerOption[];
  draft?: OutgoingDraftFormValues;
}) {
  const router = useRouter();
  const editing = Boolean(draft);
  const options = customerOptionsForDraft(customers, draft?.archivedCustomer ?? null);
  const [customerId, setCustomerId] = useState(draft?.customerId ?? "");
  const [issueDate, setIssueDate] = useState(draft?.issueDate ?? "2026-12-10");
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? "2026-12-24");
  const [lines, setLines] = useState<DraftFormLine[]>(draft?.lines ?? [{ description: "Consultancy", quantity: "1", price: "850", vat: 21 }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [review, setReview] = useState("");
  const [pending, setPending] = useState(false);
  const archivedSelected = Boolean(draft?.archivedCustomer && customerId === draft.archivedCustomer.id);

  const updateLine = (index: number, patch: Partial<DraftFormLine>) => {
    setLines((current) => updateDraftLine(current, index, patch));
    setReview("");
  };

  const draftInput = () => draftInputFromForm(customerId, issueDate, dueDate, lines);

  const checked = validateInvoiceDraft(draftInput());
  const totals = checked.ok ? calculateInvoiceTotals(checked.draft.lines) : null;

  const checkDraft = () => {
    const result = validateInvoiceDraft(draftInput());
    if (!result.ok) {
      setErrors(result.errors);
      setFormError("");
      setReview("");
      return;
    }
    if (archivedSelected) {
      setErrors({});
      setFormError(ARCHIVED_DRAFT_CUSTOMER_MESSAGE);
      setReview("");
      return;
    }
    setErrors({});
    setFormError("");
    setReview("Concept is geldig. Het factuurnummer wordt pas bij finalisatie toegekend.");
  };

  const saveDraft = async () => {
    const result = validateInvoiceDraft(draftInput());
    if (!result.ok) {
      setErrors(result.errors);
      setFormError("");
      setReview("");
      return;
    }
    if (archivedSelected) {
      setErrors({});
      setFormError(ARCHIVED_DRAFT_CUSTOMER_MESSAGE);
      setReview("");
      return;
    }

    setPending(true);
    setErrors({});
    setFormError("");
    setReview("");
    const saved = draft
      ? await updateOutgoingDraft(draft.invoiceId, draft.expectedUpdatedAt, draftInput())
      : await saveOutgoingDraft(draftInput());
    if (!saved.ok) {
      setPending(false);
      setErrors(saved.errors ?? {});
      setFormError(saved.formError ?? "");
      return;
    }
    router.push("/outgoing");
    router.refresh();
  };

  return (
    <>
      <div className="demo-callout">
        <Info size={17} />
        Een concept krijgt nog geen factuurnummer. De totalen worden berekend uit de factuurregels.
      </div>
      {options.length === 0 && (
        <p className="form-alert">
          Voeg eerst een actieve klant toe. <Link href="/customers/new">Klant toevoegen</Link>
        </p>
      )}
      {archivedSelected && (
        <p className="form-alert" role="alert">
          {ARCHIVED_DRAFT_CUSTOMER_MESSAGE}
        </p>
      )}
      {formError && (
        <p className="form-alert" role="alert">
          {formError}
        </p>
      )}
      <section className="panel form-panel">
        <div className="step-heading">
          <span>01</span>
          <div>
            <h2>Klant en factuurgegevens</h2>
            <p>Selecteer de klant en bepaal de factuurdata.</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            Klant
            <select
              value={customerId}
              aria-invalid={Boolean(errors.customerId)}
              className={errors.customerId ? "input-invalid" : undefined}
              onChange={(event) => {
                setCustomerId(event.target.value);
                setReview("");
              }}
            >
              <option value="">Selecteer een klant</option>
              {options.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
            {errors.customerId && <span className="field-error">{errors.customerId}</span>}
          </label>
          <label>
            Factuurdatum
            <input
              type="date"
              value={issueDate}
              aria-invalid={Boolean(errors.issueDate)}
              className={errors.issueDate ? "input-invalid" : undefined}
              onChange={(event) => {
                setIssueDate(event.target.value);
                setReview("");
              }}
            />
            {errors.issueDate && <span className="field-error">{errors.issueDate}</span>}
          </label>
          <label>
            Vervaldatum
            <input
              type="date"
              value={dueDate}
              aria-invalid={Boolean(errors.dueDate)}
              className={errors.dueDate ? "input-invalid" : undefined}
              onChange={(event) => {
                setDueDate(event.target.value);
                setReview("");
              }}
            />
            {errors.dueDate && <span className="field-error">{errors.dueDate}</span>}
          </label>
        </div>
      </section>
      <section className="panel form-panel">
        <div className="step-heading">
          <span>02</span>
          <div>
            <h2>Factuurregels</h2>
            <p>Voeg de producten of diensten toe. Btw wordt per tarief berekend.</p>
          </div>
        </div>
        {lines.map((line, index) => (
          <div className="invoice-line" key={index}>
            <label>
              Omschrijving
              <input
                value={line.description}
                aria-invalid={Boolean(errors[`lines.${index}.description`])}
                className={errors[`lines.${index}.description`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { description: event.target.value })}
              />
              {errors[`lines.${index}.description`] && <span className="field-error">{errors[`lines.${index}.description`]}</span>}
            </label>
            <label>
              Aantal
              <input
                type="text"
                inputMode="decimal"
                value={line.quantity}
                aria-invalid={Boolean(errors[`lines.${index}.quantity`])}
                className={errors[`lines.${index}.quantity`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { quantity: event.target.value })}
              />
              {errors[`lines.${index}.quantity`] && <span className="field-error">{errors[`lines.${index}.quantity`]}</span>}
            </label>
            <label>
              Prijs (€)
              <input
                type="text"
                inputMode="decimal"
                value={line.price}
                aria-invalid={Boolean(errors[`lines.${index}.unitPrice`])}
                className={errors[`lines.${index}.unitPrice`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { price: event.target.value })}
              />
              {errors[`lines.${index}.unitPrice`] && <span className="field-error">{errors[`lines.${index}.unitPrice`]}</span>}
            </label>
            <label>
              Btw
              <select value={line.vat} onChange={(event) => updateLine(index, { vat: Number(event.target.value) as BelgianVatRate })}>
                <option value={21}>21%</option>
                <option value={12}>12%</option>
                <option value={6}>6%</option>
                <option value={0}>0%</option>
              </select>
              {errors[`lines.${index}.vatRate`] && <span className="field-error">{errors[`lines.${index}.vatRate`]}</span>}
            </label>
            <div className="line-actions">
              <button
                className="icon-button"
                type="button"
                onClick={() => {
                  setLines((current) => moveDraftLine(current, index, -1));
                  setReview("");
                }}
                disabled={index === 0}
                aria-label="Regel omhoog"
              >
                <ArrowUp size={17} />
              </button>
              <button
                className="icon-button"
                type="button"
                onClick={() => {
                  setLines((current) => moveDraftLine(current, index, 1));
                  setReview("");
                }}
                disabled={index === lines.length - 1}
                aria-label="Regel omlaag"
              >
                <ArrowDown size={17} />
              </button>
              <button
                className="icon-button remove-line"
                type="button"
                onClick={() => {
                  setLines((current) => removeDraftLine(current, index));
                  setReview("");
                }}
                aria-label="Regel verwijderen"
              >
                <Trash2 size={17} />
              </button>
            </div>
          </div>
        ))}
        {errors.lines && <p className="field-error">{errors.lines}</p>}
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            setLines((current) => addDraftLine(current));
            setReview("");
          }}
        >
          <Plus size={16} /> Regel toevoegen
        </button>
        <div className="totals">
          <div>
            <span>Subtotaal</span>
            <b>{totals ? formatEurFromCents(totals.subtotalCents) : "—"}</b>
          </div>
          {totals?.vatByRate.map((row) => (
            <div className="vat-row" key={row.rate}>
              <span>
                Btw {row.rate}% op {formatEurFromCents(row.taxableCents)}
              </span>
              <b>{formatEurFromCents(row.vatCents)}</b>
            </div>
          ))}
          <div>
            <span>Btw</span>
            <b>{totals ? formatEurFromCents(totals.vatTotalCents) : "—"}</b>
          </div>
          <div className="grand-total">
            <span>Totaal</span>
            <strong>{totals ? formatEurFromCents(totals.totalCents) : "—"}</strong>
          </div>
        </div>
      </section>
      <div className="form-actions">
        <Link href="/outgoing" className="secondary-button">
          <ArrowLeft size={16} /> Annuleren
        </Link>
        <button className="secondary-button" type="button" onClick={checkDraft} disabled={pending}>
          Factuur controleren
        </button>
        <button className="primary-button" type="button" onClick={saveDraft} disabled={pending || options.length === 0 || archivedSelected}>
          {pending ? (editing ? "Wijzigingen worden opgeslagen…" : "Concept wordt opgeslagen…") : editing ? "Wijzigingen opslaan" : "Concept opslaan"}
        </button>
      </div>
      {review && <div className="demo-callout review-ok">{review}</div>}
    </>
  );
}

export { emptyDraftLine };
