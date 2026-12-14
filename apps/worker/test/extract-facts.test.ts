import { describe, expect, it } from "vitest";
import { extractFacts } from "../src/extract-facts";

describe("crawled fact extraction", () => {
  it("retains cited numeric fields and an explicit effective window", () => {
    const evidence =
      "The interest rate is 6.25% per annum. Effective from 2020-01-01. Valid until 2030-12-31.";
    expect(extractFacts("Fixed Deposit", "Rates", evidence)).toEqual([
      {
        product: "fixed_deposit",
        attribute: "interest_rate",
        value: "6.25% per annum",
        numeric: 6.25,
        unit: "%",
        qualifier: null,
        effectiveFrom: "2020-01-01",
        effectiveTo: "2030-12-31",
        evidence: "The interest rate is 6.25% per annum.",
      },
    ]);
  });

  it("requires a single product and an explicit canonical unit", () => {
    expect(
      extractFacts("Savings Accounts and Current Accounts", "", "The annual fee is ₹500."),
    ).toEqual([]);
    expect(extractFacts("Home Loans", "", "The processing fee is 500.")).toEqual([]);
    expect(extractFacts("Fixed Deposit", "", "The interest rate is 6% to 7%.")).toEqual([]);
  });

  it("normalizes group digits and retains the shown currency", () => {
    expect(
      extractFacts("Debit Cards", "ATM", "The daily ATM withdrawal limit is ₹25,000.")[0],
    ).toMatchObject({
      value: "₹25,000",
      numeric: 25000,
      unit: "INR",
      attribute: "atm_daily_limit",
    });
  });
});
