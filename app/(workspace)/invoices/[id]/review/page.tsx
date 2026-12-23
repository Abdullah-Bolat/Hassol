import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { InvoiceReview } from "@/components/invoices/invoice-review";
import { loadOutgoingReview } from "@/lib/invoices/queries";

export default async function ReviewInvoiceDraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadOutgoingReview(id);

  if (loaded.status === "not_reviewable") redirect(`/invoices/${id}`);

  if (loaded.status === "not_found") {
    return (
      <>
        <PageHeader title="Concept controleren" description="Controleer een uitgaand concept voordat je het finaliseert." />
        <p className="form-alert">Deze factuur werd niet gevonden of je hebt geen toegang.</p>
      </>
    );
  }

  if (loaded.status !== "ok") {
    return (
      <>
        <PageHeader title="Concept controleren" description="Controleer een uitgaand concept voordat je het finaliseert." />
        <p className="form-alert">Het concept kon niet worden geladen.</p>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Concept controleren" description="Controleer verkoper, koper, regels en previewtotalen voordat je finaliseert." />
      <InvoiceReview review={loaded.review} />
    </>
  );
}
