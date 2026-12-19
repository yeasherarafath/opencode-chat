import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { modelMetaFrom, agentMetaFrom, keepVariant, toolHeadline } from "../src/ReasoningUtils";

describe("modelMetaFrom", () => {
  it("reads v2 variant lists", () => {
    const meta = modelMetaFrom({
      variants: [{ id: "low", settings: {} }, { id: "high", settings: {} }, { id: "max", settings: {} }],
      limit: { context: 128000 },
    });
    assert.deepEqual(meta, { variants: ["low", "high", "max"], context: 128000 });
  });

  it("reads v1 variant maps and skips disabled ones", () => {
    const meta = modelMetaFrom({ variants: { high: {}, max: { disabled: true }, low: {} } });
    assert.deepEqual(meta, { variants: ["high", "low"] });
  });

  it("returns no variants when the model has none", () => {
    assert.deepEqual(modelMetaFrom({ id: "x" }), { variants: [] });
    assert.deepEqual(modelMetaFrom(null), { variants: [] });
  });
});

describe("keepVariant", () => {
  it("keeps the effort level the new model also offers", () => {
    assert.equal(keepVariant("high", ["low", "high"]), "high");
  });
  it("falls back to the model default when the level is missing", () => {
    assert.equal(keepVariant("medium", ["low", "high", "max"]), "");
    assert.equal(keepVariant("high", undefined), "");
  });
});

describe("agentMetaFrom", () => {
  it("keeps description and colour", () => {
    assert.deepEqual(agentMetaFrom({ description: " Read-only ", color: "#ff0" }), { description: "Read-only", color: "#ff0" });
    assert.deepEqual(agentMetaFrom({}), { description: "" });
  });
});

describe("toolHeadline", () => {
  it("summarizes reads with a line range", () => {
    const h = toolHeadline("read", { filePath: "C:\\repo\\src\\app.ts", offset: 1037, limit: 80 });
    assert.deepEqual(h, { verb: "Read", target: "app.ts", detail: "L1037–1117", icon: "read" });
  });
  it("summarizes edits, searches and shell commands", () => {
    assert.equal(toolHeadline("edit", { filePath: "/a/b.ts" }).verb, "Edited");
    assert.equal(toolHeadline("write", { filePath: "/a/b.ts" }).verb, "Wrote");
    const g = toolHeadline("grep", { pattern: "atMenuEl" }, "Found 6 matches");
    assert.equal(g.target, "atMenuEl");
    assert.equal(g.detail, "6 matches");
    assert.equal(toolHeadline("bash", { command: "npm test\nnpm run lint" }).target, "npm test");
  });
  it("names the skill that was used", () => {
    assert.deepEqual(toolHeadline("skill", { name: "caveman" }), { verb: "Used skill", target: "caveman", detail: "", icon: "tool" });
  });
  it("falls back to the tool name", () => {
    assert.equal(toolHeadline("mystery", {}).verb, "mystery");
  });
});
