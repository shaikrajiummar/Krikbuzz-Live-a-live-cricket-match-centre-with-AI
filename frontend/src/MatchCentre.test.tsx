import { readFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import MatchCentre from "./MatchCentre";
import PredictionsPanel from "./PredictionsPanel";
import AiMatchPanel from "./AiMatchPanel";
import AdminDashboard from "./AdminDashboard";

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

  it("ships an installable manifest and keeps offline API caching public-only", async () => {
    const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8")) as { name: string; display: string };
    const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
    expect(manifest.name).toBe("Krikbuzz Live");
    expect(manifest.display).toBe("standalone");
    expect(worker).toContain("scorecard$/.test(url.pathname)");
    expect(worker).not.toContain("/api/auth");
  });

  it("renders accessible voice Ask controls and editable text inputs", () => {
    const html = renderToStaticMarkup(<AiMatchPanel user={null} event={null} />);
    expect(html).toContain('aria-label="Ask by voice"');
    expect(html).toContain('id="match-question"');
    expect(html).toContain("Question about the match");
  });

  it("renders a distinct operations navigation instead of the fan match centre", () => {
    const html = renderToStaticMarkup(<MemoryRouter initialEntries={["/admin"]}><AdminDashboard /></MemoryRouter>);
    expect(html).toContain("OPERATIONS");
    expect(html).toContain("Chat moderation");
    expect(html).toContain("Registered users");
    expect(html).not.toContain("Predict the over");
  });
});
