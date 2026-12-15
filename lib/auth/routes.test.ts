import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authRedirectTarget } from "./routes";
import { sessionUserFromAuth } from "./session-user";

describe("authRedirectTarget", () => {
  it("sends guests away from private routes", () => {
    assert.equal(authRedirectTarget("/dashboard", "anonymous"), "/login");
    assert.equal(authRedirectTarget("/onboarding", "anonymous"), "/login");
    assert.equal(authRedirectTarget("/invoices/new", "anonymous"), "/login");
    assert.equal(authRedirectTarget("/", "anonymous"), "/login");
  });

  it("leaves public auth routes open for guests", () => {
    assert.equal(authRedirectTarget("/login", "anonymous"), null);
    assert.equal(authRedirectTarget("/register/", "anonymous"), null);
    assert.equal(authRedirectTarget("/auth/callback", "anonymous"), null);
  });

  it("sends a user without a company to onboarding and keeps them there", () => {
    assert.equal(authRedirectTarget("/dashboard", "needs_company"), "/onboarding");
    assert.equal(authRedirectTarget("/login", "needs_company"), "/onboarding");
    assert.equal(authRedirectTarget("/onboarding", "needs_company"), null);
  });

  it("sends a user with a company to the dashboard and blocks onboarding", () => {
    assert.equal(authRedirectTarget("/login", "has_company"), "/dashboard");
    assert.equal(authRedirectTarget("/register", "has_company"), "/dashboard");
    assert.equal(authRedirectTarget("/onboarding", "has_company"), "/dashboard");
    assert.equal(authRedirectTarget("/dashboard", "has_company"), null);
  });
});

describe("sessionUserFromAuth", () => {
  it("uses the registered full name", () => {
    const user = sessionUserFromAuth({
      email: "jan@voorbeeld.be",
      user_metadata: { full_name: "jan peeters" },
    });
    assert.equal(user.fullName, "jan peeters");
    assert.equal(user.initial, "J");
    assert.equal(user.email, "jan@voorbeeld.be");
  });
});
