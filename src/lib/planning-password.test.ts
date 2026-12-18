import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluatePlanningPassword } from "./planning-password";

describe("password requirements for new planning accounts", () => {
  it("accepts common passwords when they meet the required character rules", () => {
    for (const password of ["Password123!", "Azerty123456!", "Cinemeccanica2026!"]) {
      assert.equal(evaluatePlanningPassword(password).accepted, true);
    }
  });
  it("requires at least 8 characters", () => {
    assert.equal(evaluatePlanningPassword("K9!vQ2#").accepted, false);
  });
  it("accepts an 8-character password with every required character class", () => {
    assert.equal(evaluatePlanningPassword("K9!vQ2#r").accepted, true);
  });
  it("requires an uppercase letter, a number and a special character", () => {
    assert.equal(evaluatePlanningPassword("k9!vq2#r").accepted, false);
    assert.equal(evaluatePlanningPassword("K!vQ#rZ@").accepted, false);
    assert.equal(evaluatePlanningPassword("K9vQ2rZ7").accepted, false);
  });
  it("still discounts company and email-related words in the entropy estimate", () => {
    assert.ok(evaluatePlanningPassword("ThomasBoileau2026!", "thomas.boileau@cinemeccanica.fr").entropyBits
      < evaluatePlanningPassword("ThomasBoileau2026!").entropyBits);
  });
  it("bounds analysis and rejects passwords longer than 128 characters", () => {
    assert.equal(evaluatePlanningPassword(`A1!${"x".repeat(126)}`).accepted, false);
  });
});