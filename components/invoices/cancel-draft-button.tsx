"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cancelOutgoingDraft } from "@/lib/invoices/actions";

export function CancelDraftButton({
  invoiceId,
  customerName,
  amountLabel,
}: {
  invoiceId: string;
  customerName: string;
  amountLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");

  const close = () => {
    if (pending) return;
    setOpen(false);
    setFormError("");
  };

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    setFormError("");
    const result = await cancelOutgoingDraft(invoiceId);
    if (!result.ok) {
      setPending(false);
      setFormError(result.formError);
      return;
    }
    router.push("/outgoing?notice=geannuleerd");
    router.refresh();
  };

  return (
    <>
      <button type="button" className="text-link danger-text" onClick={() => setOpen(true)}>
        Annuleren
      </button>
      {open && (
        <div className="dialog-backdrop">
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby={`cancel-title-${invoiceId}`}>
            <h2 id={`cancel-title-${invoiceId}`}>Concept annuleren?</h2>
            <p>
              Klant: <b>{customerName}</b>
              <br />
              Berekend bedrag: <b>{amountLabel}</b>
            </p>
            <p>Deze annulering kan in de applicatie niet ongedaan worden gemaakt.</p>
            {formError && (
              <p className="form-alert" role="alert">
                {formError}
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="secondary-button" onClick={close} disabled={pending}>
                Terug
              </button>
              <button type="button" className="primary-button danger" onClick={confirm} disabled={pending}>
                {pending ? "Bezig…" : "Concept annuleren"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
