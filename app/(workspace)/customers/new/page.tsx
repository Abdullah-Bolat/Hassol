import { CustomerForm } from "@/components/customers/customer-form";
import { PageHeader } from "@/components/page-header";

export default function NewCustomerPage() {
  return (
    <>
      <PageHeader title="Klant toevoegen" description="Bewaar een zakelijke klant of een particulier." />
      <section className="panel form-panel">
        <CustomerForm mode="create" />
      </section>
    </>
  );
}
