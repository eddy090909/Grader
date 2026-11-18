// Server-side configuration from environment variables.

export const config = {
  get mockAi(): boolean {
    return process.env.MOCK_AI === "1" || process.env.MOCK_AI === "true";
  },
  get apiKey(): string | undefined {
    return process.env.ANTHROPIC_API_KEY || undefined;
  },
  get aiAvailable(): boolean {
    return this.mockAi || Boolean(this.apiKey);
  },
  get modelDefault(): string {
    if (this.mockAi) return "mock-default";
    return process.env.ANTHROPIC_MODEL_DEFAULT || "claude-haiku-5-5";
  },
  get modelEscalation(): string {
    if (this.mockAi) return "mock-escalation";
    return process.env.ANTHROPIC_MODEL_ESCALATION || "claude-sonnet-5-5";
  },
  get defaultMonthlyCap(): number {
    const n = Number(process.env.DEFAULT_MONTHLY_CAP);
    return Number.isFinite(n) && n >= 0 && process.env.DEFAULT_MONTHLY_CAP !== "" && process.env.DEFAULT_MONTHLY_CAP !== undefined ? n : 200;
  },
  get adminEmails(): string[] {
    return (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },
  get cronSecret(): string | undefined {
    return process.env.CRON_SECRET || undefined;
  },
};

export function monthKey(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
