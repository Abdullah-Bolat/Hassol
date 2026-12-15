import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authRedirectTarget } from "./routes";
import { sessionUserFromAuth } from "./session-user";

describe("authRedirectTarget", () => {
  it("sends guests away from private routes", () => {
    assert.equal(authRedirectTarget("/dashboard", false), "/login");
    assert.equal(authRedirectTarget("/invoices/new", false), "/login");
    assert.equal(authRedirectTarget("/", false), "/login");
  });

  it("leaves public auth routes open for guests", () => {
    assert.equal(authRedirectTarget("/login", false), null);
    assert.equal(authRedirectTarget("/register/", false), null);
    assert.equal(authRedirectTarget("/auth/callback", false), null);
  });

  it("sends signed-in users away from login and registration", () => {
    assert.equal(authRedirectTarget("/login", true), "/dashboard");
    assert.equal(authRedirectTarget("/register", true), "/dashboard");
    assert.equal(authRedirectTarget("/dashboard", true), null);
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
