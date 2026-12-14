"use client";

import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Plus, Trash2, ArrowLeft, Info } from "lucide-react";
import { formatEurFromCents } from "@/lib/format/be";
import { validateInvoiceDraft, type InvoiceDraftInput } from "@/lib/invoicing/validate-draft";
import type { BelgianVatRate } from "@/lib/invoicing/calculate-invoice";

type Line = { description: string; quantity: string; price: string; vat: BelgianVatRate };

const customers = ["ABC Consulting", "Office Supplies BV", "Client Solutions"];
const emptyLine = (): Line => ({ description: "", quantity: "1", price: "0", vat: 21 });

function parseAmount(value: string): number {
  const normalised = value.trim().replace(",", ".");
  if (normalised === "") return Number.NaN;
  return Number(normalised);
}

export default function NewInvoicePage() {
  const [customer, setCustomer] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("2026-0043");
  const [issueDate, setIssueDate] = useState("2026-12-10");
  const [dueDate, setDueDate] = useState("2026-12-24");
  const [lines, setLines] = useState<Line[]>([{ description: "Consultancy", quantity: "1", price: "850", vat: 21 }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [review, setReview] = useState("");

  const updateLine = (index: number, patch: Partial<Line>) => {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
    setReview("");
  };

  const draftInput = (): InvoiceDraftInput => ({
    customerName: customer,
    invoiceNumber,
    issueDate,
    dueDate,
    lines: lines.map((line) => ({
      description: line.description,
      quantity: parseAmount(line.quantity),
      unitPrice: parseAmount(line.price),
      vatRate: line.vat,
    })),
  });

  const checked = validateInvoiceDraft(draftInput());
  const totals = checked.ok ? checked.totals : null;

  const checkDraft = () => {
    const result = validateInvoiceDraft(draftInput());
    if (!result.ok) {
      setErrors(result.errors);
      setReview("");
      return;
    }
    setErrors({});
    setReview("Concept is geldig. De factuur is niet opgeslagen en niet verzonden.");
  };

  return (
    <>
      <PageHeader title="Nieuwe factuur" description="Maak een factuur aan voor je klant." />
      <div className="demo-callout">
        <Info size={17} />
        Controle berekent de Belgische totalen. Opslaan en Peppol-verzending zijn nog niet aangesloten.
      </div>
      <section className="panel form-panel">
        <div className="step-heading">
          <span>01</span>
          <div>
            <h2>Klant en factuurgegevens</h2>
            <p>Selecteer de klant en bepaal de factuurdata.</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            Klant
            <select
              value={customer}
              aria-invalid={Boolean(errors.customerName)}
              className={errors.customerName ? "input-invalid" : undefined}
              onChange={(event) => {
                setCustomer(event.target.value);
                setReview("");
              }}
            >
              <option value="">Selecteer een klant</option>
              {customers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            {errors.customerName && <span className="field-error">{errors.customerName}</span>}
          </label>
          <label>
            Factuurdatum
            <input
              type="date"
              value={issueDate}
              aria-invalid={Boolean(errors.issueDate)}
              className={errors.issueDate ? "input-invalid" : undefined}
              onChange={(event) => {
                setIssueDate(event.target.value);
                setReview("");
              }}
            />
            {errors.issueDate && <span className="field-error">{errors.issueDate}</span>}
          </label>
          <label>
            Vervaldatum
            <input
              type="date"
              value={dueDate}
              aria-invalid={Boolean(errors.dueDate)}
              className={errors.dueDate ? "input-invalid" : undefined}
              onChange={(event) => {
                setDueDate(event.target.value);
                setReview("");
              }}
            />
            {errors.dueDate && <span className="field-error">{errors.dueDate}</span>}
          </label>
          <label>
            Factuurnummer
            <input
              value={invoiceNumber}
              aria-invalid={Boolean(errors.invoiceNumber)}
              className={errors.invoiceNumber ? "input-invalid" : undefined}
              onChange={(event) => {
                setInvoiceNumber(event.target.value);
                setReview("");
              }}
            />
            {errors.invoiceNumber && <span className="field-error">{errors.invoiceNumber}</span>}
          </label>
        </div>
      </section>
      <section className="panel form-panel">
        <div className="step-heading">
          <span>02</span>
          <div>
            <h2>Factuurregels</h2>
            <p>Voeg de producten of diensten toe. Btw wordt per tarief berekend.</p>
          </div>
        </div>
        {lines.map((line, index) => (
          <div className="invoice-line" key={index}>
            <label>
              Omschrijving
              <input
                value={line.description}
                aria-invalid={Boolean(errors[`lines.${index}.description`])}
                className={errors[`lines.${index}.description`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { description: event.target.value })}
              />
              {errors[`lines.${index}.description`] && <span className="field-error">{errors[`lines.${index}.description`]}</span>}
            </label>
            <label>
              Aantal
              <input
                type="text"
                inputMode="decimal"
                value={line.quantity}
                aria-invalid={Boolean(errors[`lines.${index}.quantity`])}
                className={errors[`lines.${index}.quantity`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { quantity: event.target.value })}
              />
              {errors[`lines.${index}.quantity`] && <span className="field-error">{errors[`lines.${index}.quantity`]}</span>}
            </label>
            <label>
              Prijs (€)
              <input
                type="text"
                inputMode="decimal"
                value={line.price}
                aria-invalid={Boolean(errors[`lines.${index}.unitPrice`])}
                className={errors[`lines.${index}.unitPrice`] ? "input-invalid" : undefined}
                onChange={(event) => updateLine(index, { price: event.target.value })}
              />
              {errors[`lines.${index}.unitPrice`] && <span className="field-error">{errors[`lines.${index}.unitPrice`]}</span>}
            </label>
            <label>
              Btw
              <select
                value={line.vat}
                onChange={(event) => updateLine(index, { vat: Number(event.target.value) as BelgianVatRate })}
              >
                <option value={21}>21%</option>
                <option value={12}>12%</option>
                <option value={6}>6%</option>
                <option value={0}>0%</option>
              </select>
              {errors[`lines.${index}.vatRate`] && <span className="field-error">{errors[`lines.${index}.vatRate`]}</span>}
            </label>
            <button
              className="icon-button remove-line"
              type="button"
              onClick={() => {
                setLines((current) => current.filter((_, i) => i !== index));
                setReview("");
              }}
              aria-label="Regel verwijderen"
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        {errors.lines && <p className="field-error">{errors.lines}</p>}
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            setLines((current) => [...current, emptyLine()]);
            setReview("");
          }}
        >
          <Plus size={16} /> Regel toevoegen
        </button>
        <div className="totals">
          <div>
            <span>Subtotaal</span>
            <b>{totals ? formatEurFromCents(totals.subtotalCents) : "—"}</b>
          </div>
          {totals?.vatByRate.map((row) => (
            <div className="vat-row" key={row.rate}>
              <span>Btw {row.rate}% op {formatEurFromCents(row.taxableCents)}</span>
              <b>{formatEurFromCents(row.vatCents)}</b>
            </div>
          ))}
          <div>
            <span>Btw</span>
            <b>{totals ? formatEurFromCents(totals.vatTotalCents) : "—"}</b>
          </div>
          <div className="grand-total">
            <span>Totaal</span>
            <strong>{totals ? formatEurFromCents(totals.totalCents) : "—"}</strong>
          </div>
        </div>
      </section>
      <div className="form-actions">
        <Link href="/outgoing" className="secondary-button">
          <ArrowLeft size={16} /> Annuleren
        </Link>
        <button className="primary-button" type="button" onClick={checkDraft}>
          Factuur controleren
        </button>
      </div>
      {review && <div className="demo-callout review-ok">{review}</div>}
    </>
  );
}
