import { describe, expect, it, vi } from "vitest";
import { OpenAiCompatibleChatProvider } from "../src/openai-compatible";
import type { GenerationRequest } from "../src/types";
import { GenerationAssembler, parseGenerationText } from "../src/stream";

const request: GenerationRequest = {
  message: "minimum balance?",
  lang: "en",
  chunks: [
    {
      id: "savings.balance",
      title: "Savings — Balance",
      url: "https://www.au.bank.in/savings",
      text: "The average monthly balance is ₹2,500 in metro branches.",
      score: 1,
    },
  ],
};

describe("generation assembler", () => {
  it("releases a segment before the rest of the output arrives", () => {
    const assembler = new GenerationAssembler(request);
    const first = assembler.push('{"text":"Metro minimum is ₹2,500.","citations":["savings.balance"]}\n');

    expect(first).toHaveLength(1);
    expect(first[0]?.text).toBe("Metro minimum is ₹2,500.");
    expect(assembler.push('{"text":"Second part","citations":["savings.balance"]}')).toHaveLength(0);
  });

  it("survives arbitrary transport chunking, including mid-token splits", () => {
    const raw = [
      '{"text":"Metro minimum is ₹2,500.","citations":["savings.balance"]}',
      '{"text":"Semi-urban minimum is ₹1,000.","citations":["savings.balance"]}',
      '{"followUps":["What documents are needed?"],"confidence":0.81}',
    ].join("\n");

    const assembler = new GenerationAssembler(request);
    const emitted: string[] = [];
    for (let index = 0; index < raw.length; index += 7) {
      for (const segment of assembler.push(raw.slice(index, index + 7))) {
        emitted.push(segment.text);
      }
    }
    const result = assembler.finish();

    expect(emitted).toHaveLength(2);
    expect(result.segments).toHaveLength(2);
    expect(result.confidence).toBe(0.81);
    expect(result.followUps).toEqual(["What documents are needed?"]);
  });

  it("drops citation ids that were not retrieved", () => {
    const assembler = new GenerationAssembler(request);
    const segments = assembler.push(
      '{"text":"Invented citation","citations":["made.up"]}\n{"text":"Real","citations":["savings.balance"]}\n',
    );

    expect(segments).toHaveLength(1);
    expect(segments[0]?.citations).toEqual(["savings.balance"]);
  });

  it("still accepts a model that returns one JSON document", () => {
    const result = parseGenerationText(
      JSON.stringify({
        segments: [{ text: "Metro minimum is ₹2,500.", citations: ["savings.balance"] }],
        followUps: ["And semi-urban?"],
        confidence: 0.7,
      }),
      request,
    );

    expect(result.segments).toHaveLength(1);
    expect(result.followUps).toEqual(["And semi-urban?"]);
    expect(result.confidence).toBe(0.7);
  });

  it("returns an empty answer when the model declines", () => {
    const result = parseGenerationText('{"segments": []}', request);
    expect(result.segments).toHaveLength(0);
    expect(result.confidence).toBe(0);
  });
});

it("asks for a single structured document when JSON mode is enabled", async () => {
  const response = {
    segments: [{ text: "Metro minimum is ₹2,500.", citations: ["savings.balance"] }],
    followUps: [],
    confidence: 0.9,
  };
  const fetchResponse = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] }),
  );
  try {
    const chat = new OpenAiCompatibleChatProvider({
      label: "local",
      apiKey: "local",
      baseUrl: "http://localhost/v1",
      chatModel: "local-model",
      embeddingDimensions: 1024,
      timeoutMs: 1000,
    });
    const result = await chat.generate(request);
    expect(result.segments).toEqual(response.segments);
    const body = JSON.parse(fetchResponse.mock.calls[0]?.[1]?.body as string);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].content).toContain("one JSON object with a segments array");
  } finally {
    fetchResponse.mockRestore();
  }
});

it("uses retrieved IDs as the allowed citations in schema mode", async () => {
  const segment = { text: "Metro minimum is ₹2,500.", citations: ["savings.balance"] };
  const fetchResponse = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ choices: [{ message: { content: JSON.stringify({ segments: [segment] }) } }] }),
  );
  try {
    const chat = new OpenAiCompatibleChatProvider({
      label: "local",
      apiKey: "local",
      baseUrl: "http://localhost/v1",
      chatModel: "local-model",
      embeddingDimensions: 1024,
      timeoutMs: 1000,
      jsonSchema: true,
    });
    const emit = vi.fn();
    await chat.generateStream(request, emit);
    expect(emit.mock.calls).toEqual([[segment, 0]]);
    const body = JSON.parse(fetchResponse.mock.calls[0]?.[1]?.body as string);
    expect(body.stream).toBe(false);
    const citationItems =
      body.response_format.json_schema.schema.properties.segments.items.properties.citations.items;
    expect(citationItems.enum).toEqual(["savings.balance"]);
  } finally {
    fetchResponse.mockRestore();
  }
});
