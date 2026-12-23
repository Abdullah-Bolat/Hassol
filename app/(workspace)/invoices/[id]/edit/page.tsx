import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { NewInvoiceForm } from "@/components/invoices/new-invoice-form";
import { listActiveCustomerOptions, loadOutgoingDraft } from "@/lib/invoices/queries";

export default async function EditInvoiceDraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [customers, loaded] = await Promise.all([listActiveCustomerOptions(), loadOutgoingDraft(id)]);

  if (loaded.status === "not_found") {
    return (
      <>
        <PageHeader title="Concept bewerken" description="Pas een bestaand uitgaand concept aan." />
        <p className="form-alert">Dit concept is niet gevonden.</p>
      </>
    );
  }

  if (loaded.status === "not_editable") {
    return (
      <>
        <PageHeader title="Concept bewerken" description="Pas een bestaand uitgaand concept aan." />
        <p className="form-alert">Alleen een uitgaand concept kan worden bewerkt.</p>
      </>
    );
  }

  if (loaded.status !== "ok" || !customers) {
    return (
      <>
        <PageHeader title="Concept bewerken" description="Pas een bestaand uitgaand concept aan." />
        <p className="form-alert">Het concept kon niet worden geladen.</p>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Concept bewerken" description="Pas de klant, datums en factuurregels van dit concept aan." />
      <p className="invoice-actions">
        <Link href={`/invoices/${loaded.draft.invoiceId}/review`} className="text-link">
          Controleren
        </Link>
      </p>
      <NewInvoiceForm customers={customers} draft={loaded.draft} />
    </>
  );
}
