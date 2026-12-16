import { notFound } from "next/navigation";
import { ArchiveCustomerButton } from "@/components/customers/archive-customer-button";
import { CustomerForm } from "@/components/customers/customer-form";
import { RestoreCustomerButton } from "@/components/customers/restore-customer-button";
import { PageHeader } from "@/components/page-header";
import { getCustomer } from "@/lib/customers/queries";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const customer = await getCustomer(id);
  if (!customer) notFound();

  return (
    <>
      <PageHeader title="Klant bewerken" description={customer.archived ? `${customer.name} is gearchiveerd.` : customer.name} />
      <section className="panel form-panel">
        <CustomerForm mode="edit" customer={customer} />
        <div className="customer-archive">
          {customer.archived ? (
            <RestoreCustomerButton customerId={customer.id} customerName={customer.name} />
          ) : (
            <ArchiveCustomerButton customerId={customer.id} customerName={customer.name} />
          )}
        </div>
      </section>
    </>
  );
}
