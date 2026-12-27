export function mergeExternalSnapshot<T extends { scorecard: unknown[]; scorecardSyncedAt: string | null }>(next: T, previous: Record<string, unknown>, syncedAt: Date): T & { aiSnapshotUpdate?: unknown } {
  const merged = { ...next } as T & { aiSnapshotUpdate?: unknown };
  if (next.scorecard.length) merged.scorecardSyncedAt = syncedAt.toISOString();
  else {
    merged.scorecard = Array.isArray(previous.scorecard) ? previous.scorecard : [];
    merged.scorecardSyncedAt = typeof previous.scorecardSyncedAt === "string" ? previous.scorecardSyncedAt : null;
  }
  if (previous.aiSnapshotUpdate) merged.aiSnapshotUpdate = previous.aiSnapshotUpdate;
  return merged;
}
