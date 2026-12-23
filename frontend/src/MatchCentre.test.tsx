import { readFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import MatchCentre from "./MatchCentre";
import PredictionsPanel from "./PredictionsPanel";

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
    expect(css).toContain(".prediction-layout{grid-template-columns:1fr");
  });

  it("renders prediction and leaderboard loading states from backend-backed panels", () => {
    const html = renderToStaticMarkup(<PredictionsPanel user={null} event={null} />);
    expect(html).toContain("FAN PREDICTIONS");
    expect(html).toContain("Loading leaderboard");
    expect(html).not.toContain("Submit prediction");
  });
});
