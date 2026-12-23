import { PageHeader } from "@/components/page-header";
import { InvoiceDetail } from "@/components/invoices/invoice-detail";
import { loadOutgoingInvoice } from "@/lib/invoices/queries";

export default async function OutgoingInvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadOutgoingInvoice(id);

  if (loaded.status === "not_found") {
    return (
      <>
        <PageHeader title="Factuur" description="Bekijk een uitgaande factuur." />
        <p className="form-alert">Deze factuur werd niet gevonden of je hebt geen toegang.</p>
      </>
    );
  }

  if (loaded.status !== "ok") {
    return (
      <>
        <PageHeader title="Factuur" description="Bekijk een uitgaande factuur." />
        <p className="form-alert">De factuur kon niet worden geladen.</p>
      </>
    );
  }

  const invoice = loaded.invoice;
  const title = invoice.invoiceNumber ?? (invoice.documentStatus === "cancelled" ? "Geannuleerd concept" : "Conceptfactuur");

  return (
    <>
      <PageHeader title={title} description="Bekijk de gegevens van deze uitgaande factuur." />
      <InvoiceDetail invoice={invoice} />
    </>
  );
}
