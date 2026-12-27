export function externalSnapshotFacts(external: Record<string, unknown>, teams: unknown) {
  return {
    competition: external.competition, status: external.status, statusText: external.statusText, teams,
    homeScore: external.homeScore, awayScore: external.awayScore,
    result: external.result, scorecard: external.scorecard,
  };
}

export function externalSnapshotSignature(external: Record<string, unknown>, teams: unknown) {
  return JSON.stringify(externalSnapshotFacts(external, teams));
}

export function shouldQueueExternalSnapshotUpdate(previous: string | null, next: string, generated?: string) {
  // Treat first import as the baseline, not an update event. Subsequent score,
  // innings or status changes can trigger work; a stale generated signature
  // allows a bounded retry after a provider/quota failure cooldown.
  return previous !== null && (previous !== next || (generated !== undefined && generated !== next));
}
