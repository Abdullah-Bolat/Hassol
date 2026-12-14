import { PageHeader } from "@/components/page-header";
import { InvoiceTable } from "@/components/invoice-table";
import { money, invoices } from "@/lib/demo-data";

export default function IncomingPage() {
  const rows = invoices.filter(x => x.type === "incoming");
  return <><PageHeader title="Inkomende facturen" description="Alle facturen die je onderneming ontvangt."/>
    <div className="mini-summary"><div><small>Totaal ontvangen</small><b>{rows.length} facturen</b></div><div><small>Openstaand bedrag</small><b>{money(1339.99)}</b></div><div><small>Vervallen</small><b className="danger-text">1 factuur</b></div></div>
    <section className="panel"><div className="panel-heading"><div><h2>Alle inkomende facturen</h2><p>Demo-overzicht · December 2026</p></div><div className="filter-pills"><button className="filter-active">Alle</button><button>Te betalen</button><button>Betaald</button><button>Vervallen</button></div></div><InvoiceTable type="incoming"/></section>
  </>;
}
