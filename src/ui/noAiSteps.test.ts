import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NoAiSteps from "./NoAiSteps";

// one sentence was not enough for a motion designer to connect an AI (#20)
describe("the steps when no AI is found", () => {
  it("shows numbered steps, a button per AI app, a way to look again and the website's guide", () => {
    const html = renderToStaticMarkup(createElement(NoAiSteps));
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html).toContain("Get Claude Code");
    expect(html).toContain("Get Antigravity");
    expect(html).toContain('data-name="look-again"');
    expect(html).toContain('data-name="connect-guide"');
    expect(html).not.toMatch(/\bCLI\b|command line/i);
  });
});
