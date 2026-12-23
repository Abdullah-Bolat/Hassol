"use client";

import { useState } from "react";
import { finalizeOutgoingDraft } from "@/lib/invoices/actions";

export function FinalizeInvoiceButton({
  invoiceId,
  reviewedUpdatedAt,
  reviewedCustomerUpdatedAt,
  reviewedCompanyUpdatedAt,
  customerName,
  amountLabel,
  disabled,
}: {
  invoiceId: string;
  reviewedUpdatedAt: string;
  reviewedCustomerUpdatedAt: string;
  reviewedCompanyUpdatedAt: string;
  customerName: string;
  amountLabel: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");

  const close = () => {
    if (pending) return;
    setOpen(false);
    setFormError("");
  };

  const confirm = async () => {
    if (pending || disabled) return;
    setPending(true);
    setFormError("");
    const result = await finalizeOutgoingDraft(
      invoiceId,
      reviewedUpdatedAt,
      reviewedCustomerUpdatedAt,
      reviewedCompanyUpdatedAt,
    );
    if (result && !result.ok) {
      setPending(false);
      setFormError(result.formError);
    }
  };

  return (
    <>
      <button type="button" className="primary-button" onClick={() => setOpen(true)} disabled={disabled || pending}>
        Finaliseren
      </button>
      {open && (
        <div className="dialog-backdrop">
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby={`finalize-title-${invoiceId}`}>
            <h2 id={`finalize-title-${invoiceId}`}>Factuur definitief finaliseren?</h2>
            <p>
              Klant: <b>{customerName}</b>
              <br />
              Preview brutobedrag: <b>{amountLabel}</b>
            </p>
            <p>Er wordt een definitief factuurnummer toegekend. Na finalisatie kan dit concept niet meer worden bewerkt.</p>
            {formError && (
              <p className="form-alert" role="alert">
                {formError}
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="secondary-button" onClick={close} disabled={pending}>
                Annuleren
              </button>
              <button type="button" className="primary-button" onClick={confirm} disabled={pending || disabled}>
                {pending ? "Bezig…" : "Definitief finaliseren"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
