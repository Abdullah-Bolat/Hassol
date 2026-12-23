import { PageHeader } from "@/components/page-header";
import { NewInvoiceForm } from "@/components/invoices/new-invoice-form";
import { listActiveCustomerOptions } from "@/lib/invoices/queries";

export default async function NewInvoicePage() {
  const customers = await listActiveCustomerOptions();

  return (
    <>
      <PageHeader title="Nieuwe factuur" description="Maak een factuur aan voor je klant." />
      {customers ? (
        <NewInvoiceForm customers={customers} />
      ) : (
        <p className="form-alert">De klanten konden niet worden geladen.</p>
      )}
    </>
  );
}
