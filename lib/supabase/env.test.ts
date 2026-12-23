import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertSafeSupabaseEnv } from "./env";

describe("assertSafeSupabaseEnv", () => {
  it("accepts the local development URL", () => {
    assert.doesNotThrow(() => {
      assertSafeSupabaseEnv("http://127.0.0.1:54321", "local-anon-key", "development");
    });
  });

  it("rejects a local URL on the wrong port during development", () => {
    assert.throws(
      () => {
        assertSafeSupabaseEnv("http://127.0.0.1:54322", "local-anon-key", "development");
      },
      /Lokale development mag alleen/,
    );
  });

  it("rejects a hosted URL during local development", () => {
    assert.throws(
      () => {
        assertSafeSupabaseEnv(
          "https://depbrdzbrrbciulfeyyh.supabase.co",
          "local-anon-key",
          "development",
        );
      },
      /Lokale development mag alleen/,
    );
  });

  it("rejects a service-role key", () => {
    assert.throws(
      () => {
        assertSafeSupabaseEnv("http://127.0.0.1:54321", "service_role_example", "development");
      },
      /service_role/,
    );
  });
});
