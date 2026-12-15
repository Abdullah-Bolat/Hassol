import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loginSchema, mapAuthError, registerSchema } from "./validation";

describe("loginSchema", () => {
  it("accepts a valid email and password", () => {
    const parsed = loginSchema.safeParse({ email: "  jan@voorbeeld.be ", password: "wachtwoord" });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.equal(parsed.data.email, "jan@voorbeeld.be");
  });

  it("rejects an empty form in Dutch", () => {
    const parsed = loginSchema.safeParse({ email: "", password: "" });
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((issue) => issue.message);
      assert.ok(messages.includes("E-mailadres is verplicht."));
      assert.ok(messages.includes("Wachtwoord is verplicht."));
    }
  });
});

describe("registerSchema", () => {
  it("rejects mismatched passwords", () => {
    const parsed = registerSchema.safeParse({
      fullName: "Jan Peeters",
      email: "jan@voorbeeld.be",
      password: "wachtwoord",
      confirmPassword: "anderwachtwoord",
    });
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.equal(parsed.error.issues[0]?.message, "Wachtwoorden komen niet overeen.");
    }
  });
});

describe("mapAuthError", () => {
  it("hides provider wording for invalid credentials", () => {
    assert.equal(
      mapAuthError({ message: "Invalid login credentials", code: "invalid_credentials" }),
      "E-mailadres of wachtwoord is onjuist.",
    );
  });

  it("does not report success for an unknown failure", () => {
    assert.equal(mapAuthError({ message: "unexpected" }), "Er ging iets mis. Probeer het opnieuw.");
  });

  it("explains an unreachable Supabase project", () => {
    assert.equal(
      mapAuthError({ message: "Unexpected end of JSON input" }),
      "De verbinding met Supabase is mislukt. Controleer de project-URL en de anon key.",
    );
  });
});
