import { readFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import MatchCentre from "./MatchCentre";

describe("live match centre shell", () => {
  it("renders a real loading state while match data is being fetched", () => {
    const html = renderToStaticMarkup(<MemoryRouter><MatchCentre user={null} logout={() => undefined} /></MemoryRouter>);
    expect(html).toContain("Loading live match");
    expect(html).toContain("SIMULATED MATCH");
    expect(html).not.toContain("COMING SOON");
  });

  it("defines a mobile layout breakpoint for the match centre", async () => {
    const css = await readFile(new URL("./App.css", import.meta.url), "utf8");
    expect(css).toMatch(/@media\(max-width:760px\)/);
    expect(css).toContain(".centre-grid{grid-template-columns:1fr");
  });
});
