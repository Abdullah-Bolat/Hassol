export type InvoiceStatus = "Te betalen" | "Betaald" | "Vervallen" | "Afgeleverd" | "Concept" | "Geweigerd";

export type Invoice = {
  id: string;
  number: string;
  party: string;
  date: string;
  dueDate: string;
  amount: number;
  status: InvoiceStatus;
  type: "incoming" | "outgoing";
};

export const invoices: Invoice[] = [
  { id: "1", number: "2026-0042", party: "ABC Consulting", date: "08/12/2026", dueDate: "22/12/2026", amount: 1250, status: "Te betalen", type: "incoming" },
  { id: "2", number: "2026-0041", party: "Office Supplies BV", date: "06/12/2026", dueDate: "20/12/2026", amount: 284.5, status: "Betaald", type: "incoming" },
  { id: "3", number: "2026-0040", party: "Telecom Belgium", date: "05/12/2026", dueDate: "19/12/2026", amount: 89.99, status: "Vervallen", type: "incoming" },
  { id: "4", number: "2026-0039", party: "Client Solutions", date: "04/12/2026", dueDate: "18/12/2026", amount: 2100, status: "Afgeleverd", type: "outgoing" },
  { id: "5", number: "2026-0038", party: "De Smet Architectuur", date: "02/12/2026", dueDate: "16/12/2026", amount: 875, status: "Te betalen", type: "outgoing" },
  { id: "6", number: "2026-0037", party: "Studio Noord", date: "28/11/2026", dueDate: "12/12/2026", amount: 640, status: "Concept", type: "outgoing" }
];

export const customers = [
  { id: "1", name: "ABC Consulting", vat: "BE0123.456.789", email: "finance@abc.example", city: "Antwerpen" },
  { id: "2", name: "Office Supplies BV", vat: "BE0456.789.123", email: "info@officesupplies.example", city: "Mechelen" },
  { id: "3", name: "Client Solutions", vat: "BE0789.123.456", email: "admin@client.example", city: "Leuven" }
];

export { formatEur as money } from "@/lib/format/be";
