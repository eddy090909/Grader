// Retention: student code, run results and names are deleted on export or after 30 days.

export interface SessionForCleanup {
  id: string;
  status: string;
  expires_at: string;
  purged_at: string | null;
}

/** Sessions whose student data must be deleted now. */
export function selectSessionsToPurge<T extends SessionForCleanup>(sessions: T[], now: Date = new Date()): T[] {
  return sessions.filter((s) => {
    if (s.purged_at) return false; // already done
    // Exported sessions are purged right away by the export flow when the TA agrees (default);
    // if they opted to keep the data, it still goes at expiry.
    return new Date(s.expires_at).getTime() <= now.getTime();
  });
}

export const RETENTION_DAYS = 30;
