export const ENTITY_EXPERIENCE_REVIEW_MIN_CHARS = 20;
export const ENTITY_EXPERIENCE_REVIEW_MAX_CHARS = 5_000;

export type EntityExperienceDimensionId =
  | "task-clarity"
  | "accessibility"
  | "mobile-layout"
  | "error-and-loading"
  | "privacy-and-consent"
  | "evidence-and-risk-disclosure";

export interface EntityExperienceDimension {
  id: EntityExperienceDimensionId;
  label: string;
  coverage: "mentioned" | "not-mentioned";
  evidenceQuote: string | null;
  reviewPrompt: string;
}

export interface EntityExperienceReview {
  reviewType: "user-supplied-first-party-observation-index";
  generatedAt: string;
  characterCount: number;
  dimensions: EntityExperienceDimension[];
  caveats: string[];
}

interface DimensionDefinition {
  id: EntityExperienceDimensionId;
  label: string;
  patterns: RegExp;
  reviewPrompt: string;
}

const DIMENSIONS: readonly DimensionDefinition[] = Object.freeze([
  {
    id: "task-clarity",
    label: "Task clarity and next action",
    patterns: /\b(?:primary action|next step|button|call to action|label|navigation|form|workflow|task flow|instruction)\b/i,
    reviewPrompt: "Check whether the user can identify the goal, the primary action and what happens next.",
  },
  {
    id: "accessibility",
    label: "Accessibility and input support",
    patterns: /\b(?:accessibility|keyboard|focus|screen reader|contrast|alt text|semantic|tab order|captions|font size)\b/i,
    reviewPrompt: "Check keyboard operation, focus visibility, semantics, contrast and assistive-technology descriptions.",
  },
  {
    id: "mobile-layout",
    label: "Mobile and responsive layout",
    patterns: /\b(?:mobile|phone|responsive|viewport|small screen|touch target|tablet|horizontal scroll|breakpoint)\b/i,
    reviewPrompt: "Check narrow viewports, touch target sizes, content reflow and horizontal overflow.",
  },
  {
    id: "error-and-loading",
    label: "Errors, loading and empty states",
    patterns: /\b(?:error|loading|empty state|no results|retry|timeout|failed|failure|offline|progress|skeleton)\b/i,
    reviewPrompt: "Check whether progress, failure recovery and empty states explain what happened and what the user can do.",
  },
  {
    id: "privacy-and-consent",
    label: "Privacy, permission and consent",
    patterns: /\b(?:privacy|permission|consent|personal data|account data|storage|retention|delete|sign out|upload|sharing)\b/i,
    reviewPrompt: "Check whether data access, storage, sharing and retention are disclosed and controlled.",
  },
  {
    id: "evidence-and-risk-disclosure",
    label: "Evidence, uncertainty and risk disclosure",
    patterns: /\b(?:source|evidence|verified|unverified|uncertainty|risk|warning|disclosure|timestamp|freshness|assumption|confidence)\b/i,
    reviewPrompt: "Check whether source, freshness, uncertainty, assumptions and risk are visible before a consequential decision.",
  },
]);

function sentenceContaining(text: string, index: number): string | null {
  const boundaries = /[.!?\n]+/g;
  let start = 0;
  for (const match of text.matchAll(boundaries)) {
    const end = match.index ?? text.length;
    if (index >= start && index <= end) {
      return text.slice(start, end).trim().slice(0, 260) || null;
    }
    start = end + match[0].length;
  }
  return text.slice(start).trim().slice(0, 260) || null;
}

export function normalizeEntityExperienceObservation(value: unknown): string {
  if (typeof value !== "string") throw new Error("Experience observations must be text.");
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
  if (text.length < ENTITY_EXPERIENCE_REVIEW_MIN_CHARS || text.length > ENTITY_EXPERIENCE_REVIEW_MAX_CHARS) {
    throw new Error(`Enter ${ENTITY_EXPERIENCE_REVIEW_MIN_CHARS} to ${ENTITY_EXPERIENCE_REVIEW_MAX_CHARS.toLocaleString("en-US")} characters of first-party product observations.`);
  }
  if (/\b(?:password|passcode|api[\s-]?key|secret|bearer token|access token|private key)\b/i.test(text)
    || /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)
    || /\b(?:\+?\d[\d ()-]{8,}\d)\b/.test(text)) {
    throw new Error("Remove credentials, contact details and personal account information before reviewing product observations.");
  }
  return text;
}

/**
 * Build a coverage index from text explicitly supplied by the user.
 * This is not an automated website audit, telemetry query, accessibility
 * conformance test or product score. It only reports whether each topic
 * appears in the supplied observation and gives a verbatim excerpt.
 */
export function reviewFirstPartyExperience(
  input: unknown,
  now = new Date(),
): EntityExperienceReview {
  const text = normalizeEntityExperienceObservation(input);
  const dimensions = DIMENSIONS.map((dimension): EntityExperienceDimension => {
    const match = dimension.patterns.exec(text);
    return {
      id: dimension.id,
      label: dimension.label,
      coverage: match ? "mentioned" : "not-mentioned",
      evidenceQuote: match ? sentenceContaining(text, match.index) : null,
      reviewPrompt: dimension.reviewPrompt,
    };
  });
  return {
    reviewType: "user-supplied-first-party-observation-index",
    generatedAt: now.toISOString(),
    characterCount: text.length,
    dimensions,
    caveats: [
      "This report indexes only the text supplied by the user; it did not inspect the live website, DOM, screenshots, telemetry, user accounts or external analytics.",
      "Mentioned means only that a matching topic appears in the text. It does not mean the experience passes that criterion.",
      "Not mentioned means the submitted text contains no matching evidence. It is not proof that the product lacks the feature.",
      "Use the prompts as a human review checklist. This is not a WCAG conformance result, usability study or product score.",
      "The submitted observation text is not saved to Entity Core memory by this review action.",
    ],
  };
}
