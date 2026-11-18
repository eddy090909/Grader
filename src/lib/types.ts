// Shared domain types. These mirror the jsonb shapes stored in Postgres.

export type Severity = "implementation" | "minor";

export interface RubricItem {
  id: string;
  description: string;
  points: number;
  severity: Severity;
  linked_test_ids: string[];
  partial_credit_allowed: boolean;
}

export type MatchMode = "contains" | "exact_normalized" | "regex";

export interface TestCase {
  id: string;
  name: string;
  stdin_inputs: string[];
  expected: string;
  match: MatchMode;
  case_insensitive: boolean;
}

/** Assignment rule (phase 2): shared grading guidance learned from TA overrides. */
export interface AssignmentRule {
  id: string;
  match: string; // plain-language description of the mistake, e.g. "spacing / style"
  action?: "never deduct";
  points?: number; // fixed deduction for this mistake
  rubric_item_id?: string;
  note?: string;
  created_by?: string;
  created_at?: string;
}

export interface Assignment {
  id: string;
  title: string;
  instructions: string;
  entry_filename: string | null;
  rubric_items: RubricItem[];
  tests: TestCase[];
  rules: AssignmentRule[];
  created_by: string | null;
  created_at?: string;
  updated_at: string;
}

export interface ExceptionInfo {
  type: string;
  message: string;
  line: number | null;
  file?: string | null;
}

export interface RunResult {
  test_id: string;
  stdout: string;
  stderr: string;
  exception: ExceptionInfo | null;
  timed_out: boolean;
  passed: boolean;
  duration_ms: number;
  note?: string | null;
}

export type EvidenceType = "line" | "test" | "error";

export interface Evidence {
  type: EvidenceType;
  ref: string;
}

export interface Deduction {
  id: string;
  rubric_item_id: string;
  points: number;
  severity: Severity;
  evidence: Evidence;
  reason_ta: string;
  hint_student: string;
  issue_tag?: string;
  /** set by the system when it synthesised the deduction (e.g. from a failed test) */
  source?: "ai" | "tests" | "system";
  /** TA review state */
  removed?: boolean;
  /** minor deductions only: TA ticked "deduct" */
  applied?: boolean;
  /** TA-edited points / reason */
  override_points?: number | null;
  override_reason?: string | null;
}

export interface ItemScore {
  rubric_item_id: string;
  points_awarded: number | null; // null = left for the TA (tests-only mode, non-test item)
  max_points: number;
}

export type QueueColor = "green" | "yellow" | "red";

export type GradingMode = "ai" | "style_only" | "tests_only" | "escalated" | "deterministic";

export interface Flag {
  type:
    | "crash"
    | "timeout"
    | "grading_error"
    | "needs_ta_score"
    | "entry_guessed"
    | "parse"
    | "similar"
    | "syntax_error"
    | "low_confidence"
    | "empty";
  message: string;
  /** private to the TA, never exported */
  private?: boolean;
}

export interface Grade {
  id: string;
  submission_id: string;
  status: "pending" | "done" | "error";
  error: string | null;
  ai_score: number | null;
  max_score: number | null;
  items: ItemScore[];
  deductions: Deduction[];
  issue_tags: string[];
  confidence: number | null;
  queue_color: QueueColor | null;
  flags: Flag[];
  final_score: number | null;
  approved: boolean;
  approved_at: string | null;
  ta_comment: string | null;
  student_comment: string | null;
  model_used: string | null;
  grading_mode: GradingMode | null;
  history: unknown[];
  validation_failures: number;
  pending_step?: "escalate" | null;
  canvas_posted_at?: string | null;
  counted_in_usage?: boolean;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface Submission {
  id: string;
  session_id: string;
  anon_label: string;
  student_name: string;
  canvas_user_id: string | null;
  canvas_submission_id: string | null;
  is_late: boolean;
  files: Record<string, string>;
  parse_flags: string[];
  entry_file: string | null;
}

export interface MistakeGroup {
  id: string;
  label: string;
  tags: string[];
}

export interface GradingSession {
  id: string;
  ta_id: string;
  assignment_id: string | null;
  assignment_title: string | null;
  status: "uploading" | "grading" | "reviewing" | "exported" | "purged";
  entry_choice: string | null;
  mistake_groups: MistakeGroup[] | null;
  calibration: SessionCalibration | null;
  comment_tone: "encouraging" | "brief";
  canvas_course_id?: string | null;
  canvas_assignment_id?: string | null;
  canvas_assignment_name?: string | null;
  session_cost_usd: number;
  created_at: string;
  expires_at: string;
  purged_at: string | null;
}

/** Phase 2: "Grade 2 yourself first". `requested` pauses AI grading until two examples are saved. */
export interface SessionCalibration {
  requested: boolean;
  examples: CalibrationExample[];
}

/** Phase 2: a submission the TA graded by hand before AI grading ran. */
export interface CalibrationExample {
  submission_id: string;
  anon_label: string;
  items: { rubric_item_id: string; points_awarded: number; note?: string }[];
  comment?: string;
  /** filled in on the server when building the prompt (scrubbed, numbered code + test summary) */
  code?: string;
  results?: string;
}

/** Raw shape the model must return through the submit_grade tool. */
export interface AiGradeOutput {
  items: { rubric_item_id: string; points_awarded: number }[];
  deductions: {
    rubric_item_id: string;
    points: number;
    severity: Severity;
    evidence: Evidence;
    reason_ta: string;
    hint_student: string;
    issue_tag?: string;
  }[];
  issue_tags: string[];
  confidence: number;
}
