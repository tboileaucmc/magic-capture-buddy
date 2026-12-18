import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluatePlanningPassword } from "./planning-password";

describe("strong passwords for new planning accounts", () => {
  it("rejects common passwords even with uppercase, numbers and punctuation", () => {
    for (const password of ["Password123!", "Azerty123456!", "aaaaaaaaaaaaaaaaaaaa"]) {
      assert.equal(evaluatePlanningPassword(password).accepted, false);
    }
  });
  it("requires at least 8 characters", () => {
    assert.equal(evaluatePlanningPassword("K9!vQ2#").accepted, false);
  });
  it("accepts a non-common 8-character password with every required character class", () => {
    const result = evaluatePlanningPassword("K9!vQ2#r");
    assert.equal(result.accepted, true);
    assert.ok(result.entropyBits >= 25);
  });
  it("requires an uppercase letter, a number and a special character", () => {
    assert.equal(evaluatePlanningPassword("k9!vq2#r").accepted, false);
    assert.equal(evaluatePlanningPassword("K!vQ#rZ@").accepted, false);
    assert.equal(evaluatePlanningPassword("K9vQ2rZ7").accepted, false);
  });
  it("discounts company and email-related words", () => {
    assert.equal(evaluatePlanningPassword("Cinemeccanica2026!", "thomas@cinemeccanica.fr").accepted, false);
    assert.ok(evaluatePlanningPassword("ThomasBoileau2026!", "thomas.boileau@cinemeccanica.fr").entropyBits
      < evaluatePlanningPassword("ThomasBoileau2026!").entropyBits);
  });
  it("bounds analysis and rejects passwords longer than 128 characters", () => {
    assert.equal(evaluatePlanningPassword("x".repeat(129)).accepted, false);
  });
});