import { describe, expect, it } from "vitest";
import {
  GROUNDED_JSON_SYSTEM_PROMPT,
  GROUNDED_SYSTEM_PROMPT,
  buildUserPrompt,
  type GenerationRequest,
} from "../src";

const request: GenerationRequest = {
  message:
    "How much extra interest do senior citizens get on an FD, and what is the rate for 2 to 3 years?",
  lang: "en",
  chunks: [
    {
      id: "fd.rates",
      title: "Fixed Deposit — Rate card",
      url: "https://www.au.bank.in/fixed-deposit#rates",
      text: "7.50% per annum for 2 to 3 years. Senior citizens receive an additional 0.50% per annum.",
      score: 0.92,
    },
  ],
  facts: [
    "AU Fixed Deposit / Rate for 2–3 years: 7.50% p.a. [fd.rates]",
    "AU Fixed Deposit / Senior-citizen addition: 0.50% p.a. extra [fd.rates]",
  ],
  parts: ["extra interest for senior citizens", "rate for 2 to 3 years"],
};

describe("grounded generation prompt", () => {
  it("sends the question, its parts, typed facts and cited chunk text to the model", () => {
    const prompt = buildUserPrompt(request);
    expect(prompt).toContain("QUESTION PARTS (answer all, in this order):");
    expect(prompt).toContain("1. extra interest for senior citizens");
    expect(prompt).toContain("2. rate for 2 to 3 years");
    expect(prompt).toContain("AU Fixed Deposit / Rate for 2–3 years: 7.50% p.a. [fd.rates]");
    expect(prompt).toContain('<chunk id="fd.rates"');
    expect(prompt).toContain("Senior citizens receive an additional 0.50% per annum.");
  });

  it("omits the parts block when there is only one question", () => {
    const prompt = buildUserPrompt({ ...request, parts: undefined });
    expect(prompt).not.toContain("QUESTION PARTS");
    expect(prompt).toContain("USER QUESTION:");
    expect(prompt).toContain('<chunk id="fd.rates"');
  });

  it("instructs the model to keep every relevant supported figure and part", () => {
    for (const system of [GROUNDED_SYSTEM_PROMPT, GROUNDED_JSON_SYSTEM_PROMPT]) {
      expect(system).toContain("Use every relevant value from FACTS");
      expect(system).toContain("answer every part in the order asked");
      expect(system).toContain("Never invent rates");
      expect(system).toContain("If the sources do not support an answer");
      expect(system).toContain("both sides of the pair or range");
      expect(system).toContain("restate the earlier fact");
      expect(system).toContain("fraud, scam, lost-card or unauthorised-transaction");
    }
  });
});
