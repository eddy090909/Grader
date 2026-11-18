import type Anthropic from "@anthropic-ai/sdk";

export const GRADE_TOOL: Anthropic.Tool = {
  name: "submit_grade",
  description: "Submit the grade for one student submission.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["items", "deductions", "issue_tags", "confidence"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["rubric_item_id", "points_awarded"],
          properties: {
            rubric_item_id: { type: "string" },
            points_awarded: { type: "number" },
          },
        },
      },
      deductions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["rubric_item_id", "points", "severity", "evidence", "reason_ta", "hint_student", "issue_tag"],
          properties: {
            rubric_item_id: { type: "string" },
            points: { type: "number" },
            severity: { type: "string", enum: ["implementation", "minor"] },
            evidence: {
              type: "object",
              additionalProperties: false,
              required: ["type", "ref"],
              properties: {
                type: { type: "string", enum: ["line", "test", "error"] },
                ref: { type: "string", description: 'e.g. "main.py:12", a test name, or "ValueError in test X"' },
              },
            },
            reason_ta: { type: "string", description: "20 words max, for the TA" },
            hint_student: { type: "string", description: "Friendly, specific nudge. Never the solution." },
            issue_tag: { type: "string", description: "short normalized phrase, e.g. 'missing zero case'" },
          },
        },
      },
      issue_tags: { type: "array", items: { type: "string" } },
      confidence: { type: "number", description: "0 to 1" },
    },
  },
};

export const RUBRIC_TOOL: Anthropic.Tool = {
  name: "submit_rubric",
  description: "Submit the structured rubric rows.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["rubric_items"],
    properties: {
      rubric_items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["description", "points", "severity", "linked_test_ids", "partial_credit_allowed"],
          properties: {
            description: { type: "string" },
            points: { type: "number" },
            severity: { type: "string", enum: ["implementation", "minor"] },
            linked_test_ids: { type: "array", items: { type: "string" } },
            partial_credit_allowed: { type: "boolean" },
          },
        },
      },
    },
  },
};

export const TESTS_TOOL: Anthropic.Tool = {
  name: "submit_tests",
  description: "Submit the drafted tests.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["tests"],
    properties: {
      tests: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "stdin_inputs", "expected", "match", "case_insensitive"],
          properties: {
            name: { type: "string", description: "short plain-language name, e.g. 'zero input'" },
            stdin_inputs: { type: "array", items: { type: "string" } },
            expected: { type: "string" },
            match: { type: "string", enum: ["contains", "exact_normalized", "regex"] },
            case_insensitive: { type: "boolean" },
          },
        },
      },
    },
  },
};

export const GROUPS_TOOL: Anthropic.Tool = {
  name: "submit_groups",
  description: "Submit canonical mistake groups.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["groups"],
    properties: {
      groups: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["label", "tags"],
          properties: {
            label: { type: "string", description: "plain language, e.g. 'Missed the zero case'" },
            tags: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
};
