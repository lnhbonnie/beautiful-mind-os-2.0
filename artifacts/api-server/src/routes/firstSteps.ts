import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, tasksTable } from "@workspace/db";
import { openai, isOpenAIConfigured } from "@workspace/integrations-openai-ai-server";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// gpt-5-mini is retired by OpenAI on Dec 11, 2026. Override with OPENAI_MODEL if needed.
const MODEL = process.env.OPENAI_MODEL ?? "gpt-6-luna";

const SYSTEM_PROMPT = `Break this task into exactly 3 tiny actionable next steps.

Rules:
- Each step must take under 7 minutes to complete
- Each step must describe one specific physical action — open an app, click a specific button, type a specific thing
- Steps must be so small and concrete that the user can start without thinking
- No motivational language, no advice, no tips
- No generic steps like "start working on it" or "make progress"
- No step that requires a decision — only physical actions
- Maximum 15 words per step

Examples of correct output:

Task: Write email.
1. Open your email client and click "Compose New Email."
2. Type the recipient's email address in the "To" field.
3. Write a one-sentence subject line.

Task: Finish Airtable.
1. Open Airtable and locate the relevant base.
2. Click into the Task field to review its contents.
3. Write the first actionable step for the task.

Task: Prepare for meeting.
1. Open your calendar and find the meeting details.
2. Open a blank document and write the meeting title at the top.
3. Write the one thing you want to accomplish in this meeting.

Return only valid JSON: an array of exactly 3 strings, e.g. ["Open the file", "Find the section", "Edit one line"]. Do not include explanations, numbering, markdown, or any text outside the JSON array.`;

function buildUserPrompt(
  title: string,
  priority: string | null,
  estimateMinutes: number | null,
  notes: string | null,
  dayContext: string,
): string {
  return [
    `Task title: ${title}`,
    `Task priority: ${priority ?? "medium"}`,
    `Task planned duration: ${estimateMinutes ? `${estimateMinutes} minutes` : "unknown"}`,
    `Task notes/context: ${notes ?? ""}`,
    `Today's task context: ${dayContext}`,
    `Return: ["step one", "step two", "step three"]`,
  ].join("\n");
}

function isValidStep(s: unknown): boolean {
  if (typeof s !== "string") return false;
  const trimmed = s.trim();
  // Must match the prompt: short, concrete, one action. The old check capped
  // steps at 7 words / 60 characters while the prompt allowed 30 words, so
  // every real AI answer was rejected and users only ever saw fallback steps.
  if (trimmed.length < 3 || trimmed.length > 160) return false;
  const words = trimmed.split(/\s+/);
  if (words.length < 2 || words.length > 20) return false;
  if (!/^[A-Za-z]/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (lower.includes("complete task") || lower.includes("start working on it") || lower.includes("make progress")) return false;
  return true;
}

function isValidSteps(steps: unknown): steps is string[] {
  return Array.isArray(steps) && steps.length === 3 && steps.every(isValidStep);
}

function fallbackSteps(title: string): string[] {
  const t = title.toLowerCase();
  if (t.includes("build") || t.includes("prototype") || t.includes("code") || t.includes("app") || t.includes("page") || t.includes("replit") || t.includes("homepage")) {
    return ["Open project", "Find main file", "Edit one section"];
  }
  if (t.includes("submit") || t.includes("application")) {
    return ["Open job page", "Attach resume", "Find submit button"];
  }
  if (t.includes("email") || t.includes("message") || t.includes("reply")) {
    return ["Open inbox", "Find thread", "Write first line"];
  }
  if (t.includes("polish") || t.includes("edit") || t.includes("revise") || t.includes("resume") || t.includes("cv")) {
    return ["Open file", "Find first section", "Edit one line"];
  }
  if (t.includes("clean") || t.includes("tidy") || t.includes("kitchen") || t.includes("room")) {
    return ["Stand up", "Clear one surface", "Start dishwasher"];
  }
  if (t.includes("write") || t.includes("draft") || t.includes("blog") || t.includes("article")) {
    return ["Open the document", "Write first sentence", "Set a timer"];
  }
  if (t.includes("read") || t.includes("review") || t.includes("study")) {
    return ["Open the document", "Read first paragraph", "Note one idea"];
  }
  return ["Open the related doc or app", "Write the task title at the top", "Do the first 5 minutes"];
}

async function callAI(
  title: string,
  priority: string | null,
  estimateMinutes: number | null,
  notes: string | null,
  dayContext: string,
): Promise<{ steps: string[]; source: "ai" | "fallback" }> {
  if (!isOpenAIConfigured) {
    return { steps: fallbackSteps(title), source: "fallback" };
  }
  try {
    const userPrompt = buildUserPrompt(title, priority, estimateMinutes, notes, dayContext);

    // First attempt
    const res1 = await openai.chat.completions.create({
      model: MODEL,
      max_completion_tokens: 1500,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    });

    const raw1 = res1.choices[0]?.message?.content?.trim() ?? "";
    logger.debug({ raw: raw1 }, "AI first attempt raw output");
    try {
      // Strip markdown code fences if present
      const clean1 = raw1.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed1 = JSON.parse(clean1);
      if (isValidSteps(parsed1)) return { steps: parsed1, source: "ai" };
      logger.debug({ parsed: parsed1 }, "AI first attempt failed validation");
    } catch {
      // parse failed, try again
    }

    // Second attempt with stricter prompt
    const res2 = await openai.chat.completions.create({
      model: MODEL,
      max_completion_tokens: 1500,
      messages: [
        { role: "system", content: SYSTEM_PROMPT + " IMPORTANT: Return ONLY the raw JSON array. No markdown, no explanation. Example: [\"Open file\", \"Find section\", \"Edit line\"]" },
        { role: "user", content: userPrompt },
      ],
    });

    const raw2 = res2.choices[0]?.message?.content?.trim() ?? "";
    logger.debug({ raw: raw2 }, "AI second attempt raw output");
    try {
      const clean2 = raw2.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed2 = JSON.parse(clean2);
      if (isValidSteps(parsed2)) return { steps: parsed2, source: "ai" };
      logger.debug({ parsed: parsed2 }, "AI second attempt failed validation");
    } catch {
      // fall through to fallback
    }

    logger.warn({ title }, "AI steps failed validation twice, using fallback");
    return { steps: fallbackSteps(title), source: "fallback" };
  } catch (err) {
    logger.warn({ err, title }, "AI generation error, using fallback");
    return { steps: fallbackSteps(title), source: "fallback" };
  }
}

// POST /tasks/:id/first-steps — generate or regenerate AI first steps
router.post("/tasks/:id/first-steps", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid task id" });
    return;
  }

  const [task] = await db.select().from(tasksTable).where(eq(tasksTable.id, id));
  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  const dayContext = typeof req.body?.dayContext === "string" ? req.body.dayContext : "";
  const force = req.body?.force === true;

  // Reuse saved AI steps for the same title, so page loads don't pay for a new
  // AI call. "Regenerate" sends force: true and always asks the AI again.
  if (
    !force &&
    task.firstStepsSource === "ai" &&
    task.firstStepsTaskSnapshot === task.title &&
    Array.isArray(task.firstSteps) &&
    task.firstSteps.length === 3
  ) {
    res.json({ steps: task.firstSteps, source: "ai" });
    return;
  }

  const { steps, source } = await callAI(
    task.title,
    task.priority,
    task.estimateMinutes,
    task.notes ?? null,
    dayContext,
  );

  // Save steps back to the task
  await db
    .update(tasksTable)
    .set({
      firstSteps: steps,
      firstStepsSource: source,
      firstStepsGeneratedAt: new Date(),
      firstStepsTaskSnapshot: task.title,
    })
    .where(eq(tasksTable.id, id));

  req.log.info({ taskId: id, source }, "First steps generated");
  res.json({ steps, source });
});

export default router;
