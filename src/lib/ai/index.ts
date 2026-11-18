// AI entry points. All calls are server-side, one short request each.
// In mock mode (MOCK_AI=1) canned responses are returned so the app runs without API spend.

import Anthropic from "@anthropic-ai/sdk";
import { estimateCostUsd, type TokenUsage } from "@/config/pricing";
import { config } from "../config";
import type { Assignment, CalibrationExample, MistakeGroup, RubricItem, RunResult, TestCase } from "../types";
import { buildAssignmentContext, buildSubmissionMessage, SYSTEM_PROMPT } from "./prompt";
import { GRADE_TOOL, GROUPS_TOOL, RUBRIC_TOOL, TESTS_TOOL } from "./tools";
import * as mock from "./mock";

export interface AiCallResult<T> {
  output: T | null;
  model: string;
  usage: TokenUsage;
  costUsd: number;
  error?: string;
  /** true when the failure is worth retrying (rate limit, overload, network) */
  retryable?: boolean;
}

export interface GradeRequest {
  model: string;
  assignment: Pick<Assignment, "title" | "instructions" | "rubric_items" | "tests" | "rules">;
  calibration?: CalibrationExample[] | null;
  anonLabel: string;
  files: Record<string, string>; // scrubbed of student names
  entryFile: string | null;
  results: RunResult[];
  mode: "ai" | "style_only";
  styleItems?: RubricItem[];
  escalated?: boolean;
}

let _client: Anthropic | null = null;
function client(): Anthropic {
  if (!_client) {
    // Short timeout: each request must fit in a serverless function's time limit.
    _client = new Anthropic({ apiKey: config.apiKey, timeout: 25_000, maxRetries: 1 });
  }
  return _client;
}

function emptyUsage(): TokenUsage {
  return { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
}

async function callTool<T>(opts: {
  model: string;
  system: Anthropic.TextBlockParam[];
  user: string;
  tool: Anthropic.Tool;
  maxTokens: number;
  effort: "low" | "medium" | "high";
}): Promise<AiCallResult<T>> {
  try {
    const resp = await client().messages.create({
      model: opts.model,
      max_tokens: opts.maxTokens,
      output_config: { effort: opts.effort },
      tools: [opts.tool],
      tool_choice: { type: "auto" },
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
    });
    const usage: TokenUsage = {
      input_tokens: resp.usage.input_tokens,
      output_tokens: resp.usage.output_tokens,
      cache_read_input_tokens: resp.usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: resp.usage.cache_creation_input_tokens ?? 0,
    };
    const costUsd = estimateCostUsd(opts.model, usage);
    if (resp.stop_reason === "refusal") {
      return { output: null, model: opts.model, usage, costUsd, error: "The model declined this request." };
    }
    const block = resp.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === opts.tool.name);
    if (!block) {
      return { output: null, model: opts.model, usage, costUsd, error: "The model didn't return structured output." };
    }
    return { output: block.input as T, model: opts.model, usage, costUsd };
  } catch (e) {
    const retryable =
      e instanceof Anthropic.RateLimitError ||
      e instanceof Anthropic.InternalServerError ||
      e instanceof Anthropic.APIConnectionError ||
      (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 408));
    const message =
      e instanceof Anthropic.AuthenticationError
        ? "The AI key is invalid."
        : e instanceof Anthropic.RateLimitError
          ? "The AI service is busy (rate limited)."
          : e instanceof Anthropic.APIConnectionError
            ? "Couldn't reach the AI service."
            : e instanceof Anthropic.APIError
              ? `AI service error (${e.status ?? "unknown"}).`
              : "Unexpected AI error.";
    return { output: null, model: opts.model, usage: emptyUsage(), costUsd: 0, error: message, retryable };
  }
}

export async function gradeSubmission(req: GradeRequest): Promise<AiCallResult<unknown>> {
  if (config.mockAi) return mock.gradeSubmission(req);
  const context = buildAssignmentContext(req.assignment, req.calibration);
  return callTool({
    model: req.model,
    // Shared parts first, cached: identical across every submission of this assignment.
    system: [
      { type: "text", text: SYSTEM_PROMPT },
      { type: "text", text: context, cache_control: { type: "ephemeral" } },
    ],
    user: buildSubmissionMessage({ ...req, tests: req.assignment.tests }),
    tool: GRADE_TOOL,
    maxTokens: 3000,
    effort: req.escalated ? "medium" : "low",
  });
}

export async function convertRubric(text: string, tests: TestCase[]): Promise<AiCallResult<{ rubric_items: Omit<RubricItem, "id">[] }>> {
  if (config.mockAi) return mock.convertRubric(text, tests);
  return callTool({
    model: config.modelDefault,
    system: [
      {
        type: "text",
        text: `Convert a free-text grading rubric for an intro Python assignment into structured rows.
- One row per gradable criterion. Keep the TA's wording, shortened to one clear sentence.
- points: the points stated; if none are stated, distribute sensibly.
- severity: "minor" for style, naming, comments, formatting; otherwise "implementation".
- linked_test_ids: ids of the existing tests (listed below) that check this criterion; [] if none.
- partial_credit_allowed: true unless the text says all-or-nothing.
Existing tests:
${tests.map((t) => `- ${t.id}: ${t.name}`).join("\n") || "(none yet)"}
Respond by calling submit_rubric.`,
      },
    ],
    user: text,
    tool: RUBRIC_TOOL,
    maxTokens: 3000,
    effort: "low",
  });
}

export async function draftTests(title: string, instructions: string): Promise<AiCallResult<{ tests: Omit<TestCase, "id">[] }>> {
  if (config.mockAi) return mock.draftTests(title, instructions);
  return callTool({
    model: config.modelDefault,
    system: [
      {
        type: "text",
        text: `You write input/output tests for intro Python console programs.
Write 3 to 6 tests from the assignment instructions: normal cases plus edge cases where relevant (0, negative numbers, non-numeric input, empty input).
- stdin_inputs: every value the program will read with input(), in order. Provide exactly as many as a correct program needs.
- expected: a short distinctive piece of output, not the whole transcript (prompts vary between students).
- match: prefer "contains"; "exact_normalized" only when the whole output is fixed; "regex" only when needed.
- case_insensitive: true unless case matters in the instructions.
- name: short plain language ("zero input").
Respond by calling submit_tests.`,
      },
    ],
    user: `Title: ${title}\n\nInstructions:\n${instructions}`,
    tool: TESTS_TOOL,
    maxTokens: 3000,
    effort: "low",
  });
}

export async function mergeIssueGroups(
  tags: { tag: string; count: number }[],
  rubric: RubricItem[],
): Promise<AiCallResult<{ groups: Omit<MistakeGroup, "id">[] }>> {
  if (config.mockAi) return mock.mergeIssueGroups(tags);
  return callTool({
    model: config.modelDefault,
    system: [
      {
        type: "text",
        text: `You merge mistake tags from grading many intro Python submissions into canonical groups.
- Merge tags that describe the same underlying mistake. Keep different mistakes separate.
- label: plain language a teacher would say, starting with a verb or noun ("Missed the zero case", "Loop runs 9 times instead of 10").
- tags: the exact input tags in that group. Every input tag must appear in exactly one group.
Rubric for context:
${rubric.map((r) => `- ${r.description}`).join("\n")}
Respond by calling submit_groups.`,
      },
    ],
    user: tags.map((t) => `${t.tag} (${t.count})`).join("\n"),
    tool: GROUPS_TOOL,
    maxTokens: 2000,
    effort: "low",
  });
}
