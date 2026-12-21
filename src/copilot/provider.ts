export const intentNames = [
  "get_current_project",
  "get_correction_suggestions",
  "highlight_element",
  "select_room",
  "run_simulation",
  "check_accessibility",
  "preview_autofix",
  "generate_assessment",
] as const;

export type Intent = (typeof intentNames)[number];
// Only reviewed language may accompany the harness's measurements and findings.
export const guidanceNames = {
  overview: ["get_current_project", "Here’s where you left off."],
  next: ["get_correction_suggestions", "Let’s take one step at a time."],
  import_plan: [
    "get_correction_suggestions",
    "Start with a clear, flat drawing.",
  ],
  calibrate: [
    "get_correction_suggestions",
    "Use a distance you can verify on site.",
  ],
  inspect: [
    "highlight_element",
    "Compare the highlighted feature with the drawing.",
  ],
  destination: ["select_room", "Check that this is your intended destination."],
  routes: [
    "run_simulation",
    "Let’s test the paths from the entrance with your current chair.",
  ],
  checks: ["check_accessibility", "Here’s what the clearance checks found."],
  proposal: ["preview_autofix", "You can review the change before deciding."],
  document: [
    "generate_assessment",
    "Review any unconfirmed items before sharing.",
  ],
  none: ["decline", ""],
} as const;
export type Guidance = keyof typeof guidanceNames;
export function validGuidance(
  value: unknown,
  intent: string,
): value is Guidance {
  return (
    typeof value === "string" &&
    Object.hasOwn(guidanceNames, value) &&
    guidanceNames[value as Guidance][0] === intent
  );
}
export type IntentContext = {
  stage: string;
  rooms: number;
  doors: number;
  scale: string;
  selected: boolean;
  previous?: Intent;
};

declare const __COPILOT_PROVIDER__: boolean;
declare const __COPILOT_ENDPOINT__: string | undefined;
export const providerEnabled =
  typeof __COPILOT_PROVIDER__ !== "undefined" && __COPILOT_PROVIDER__ === true;

export function isIntent(value: unknown): value is Intent {
  return intentNames.some((name) => name === value);
}

export async function interpret(
  text: string,
  context: IntentContext,
  signal: AbortSignal,
): Promise<{ intent: Intent; guidance?: Guidance } | undefined> {
  if (!providerEnabled || signal.aborted) return;
  try {
    const endpoint =
      typeof __COPILOT_ENDPOINT__ === "string"
        ? __COPILOT_ENDPOINT__
        : "/api/copilot/intent";
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "origin",
      headers: {
        "Content-Type": "application/json",
        "X-Twin-Approval": "copilot-intent",
      },
      body: JSON.stringify({ text, context }),
      signal,
    });
    if (!response.ok) return;
    const value: unknown = await response.json();
    if (
      !signal.aborted &&
      value &&
      typeof value === "object" &&
      "intent" in value &&
      isIntent(value.intent)
    )
      return {
        intent: value.intent,
        guidance:
          "guidance" in value && validGuidance(value.guidance, value.intent)
            ? value.guidance
            : undefined,
      };
  } catch {
    // The local deterministic intent resolver remains available to the UI.
  }
}
