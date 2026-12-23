import assert from "node:assert/strict";
import test from "node:test";
import { findCompanyMembership } from "./membership";

test("membership lookup orders by created_at and then company_id", async () => {
  const orders: string[] = [];
  const supabase = {
    from() {
      return this;
    },
    select() {
      return this;
    },
    order(column: string, options: { ascending: boolean }) {
      orders.push(`${column}:${options.ascending ? "asc" : "desc"}`);
      return this;
    },
    async limit() {
      return {
        data: [{ company_id: "40000000-0000-0000-0000-0000000000e4", companies: { legal_name: "Lagere id BV" } }],
        error: null,
      };
    },
  };

  const result = await findCompanyMembership(supabase as never);

  assert.deepEqual(orders, ["created_at:asc", "company_id:asc"]);
  assert.equal(result.status, "found");
  if (result.status === "found") {
    assert.equal(result.companyId, "40000000-0000-0000-0000-0000000000e4");
  }
});
