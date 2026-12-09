import { Router, type IRouter } from "express";
import { eq, ilike, or, and, isNull, type SQL } from "drizzle-orm";
import { db, tasksTable, taskHistoryTable } from "@workspace/db";
import {
  CreateTaskBody,
  UpdateTaskBody,
  GetTaskParams,
  UpdateTaskParams,
  DeleteTaskParams,
  ListTasksResponse,
  GetTaskResponse,
  UpdateTaskResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

// Fields to track in history
const TRACKED_FIELDS = [
  "title",
  "priority",
  "status",
  "estimateMinutes",
  "iconEmoji",
  "iconBgColor",
  "outcomeTitle",
  "momentumText",
  "dueDate",
  "scheduledStart",
  "notes",
] as const;

type TrackedField = (typeof TRACKED_FIELDS)[number];

function toHistoryString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

// GET /tasks — list with optional search/filter (scoped to profile, excludes soft-deleted)
router.get("/tasks", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const { search, status, priority, clientName, projectName, channel } =
    req.query as {
      search?: string;
      status?: string;
      priority?: string;
      clientName?: string;
      projectName?: string;
      channel?: string;
    };

  const conditions: SQL<unknown>[] = [
    eq(tasksTable.profileId, profileId) as SQL<unknown>,
    isNull(tasksTable.deletedAt) as SQL<unknown>,
  ];

  if (status) conditions.push(eq(tasksTable.status, status));
  if (priority) conditions.push(eq(tasksTable.priority, priority));
  if (clientName)
    conditions.push(ilike(tasksTable.clientName, `%${clientName}%`) as SQL<unknown>);
  if (projectName)
    conditions.push(ilike(tasksTable.projectName, `%${projectName}%`) as SQL<unknown>);
  if (channel)
    conditions.push(ilike(tasksTable.channel, `%${channel}%`) as SQL<unknown>);
  if (search) {
    conditions.push(
      or(
        ilike(tasksTable.title, `%${search}%`),
        ilike(tasksTable.notes, `%${search}%`) as SQL<unknown>,
        ilike(tasksTable.clientName, `%${search}%`) as SQL<unknown>,
        ilike(tasksTable.projectName, `%${search}%`) as SQL<unknown>,
        ilike(tasksTable.channel, `%${search}%`) as SQL<unknown>,
        ilike(tasksTable.outcomeTitle, `%${search}%`) as SQL<unknown>,
        ilike(tasksTable.momentumText, `%${search}%`) as SQL<unknown>,
      ) as SQL<unknown>,
    );
  }

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(and(...conditions))
    .orderBy(tasksTable.createdAt);

  // ListTasksResponse Zod schema strips profileId and deletedAt (not in OpenAPI spec)
  res.json(ListTasksResponse.parse(tasks));
});

// POST /tasks — create (owned by current profile)
router.post("/tasks", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ err: parsed.error.message }, "Invalid task body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;

  const status = data.status ?? "inbox";
  const estimateMinutes = data.estimateMinutes ?? 30;
  const dueDate = data.dueDate
    ? (data.dueDate instanceof Date
        ? data.dueDate.toISOString().split("T")[0]
        : String(data.dueDate))
    : null;

  let scheduledEnd: Date | null = null;
  if (data.scheduledStart && estimateMinutes) {
    scheduledEnd = new Date(
      data.scheduledStart.getTime() + estimateMinutes * 60_000,
    );
  }

  const [task] = await db
    .insert(tasksTable)
    .values({ ...data, status, estimateMinutes, dueDate, scheduledEnd, profileId })
    .returning();

  // Write creation history entry
  await db.insert(taskHistoryTable).values({
    taskId: task.id,
    fieldName: "task",
    oldValue: null,
    newValue: task.title,
    verb: "created",
  });

  req.log.info({ taskId: task.id }, "Task created");
  res.status(201).json(GetTaskResponse.parse(task));
});

// GET /tasks/:id
router.get("/tasks/:id", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const params = GetTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [task] = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, params.data.id),
        eq(tasksTable.profileId, profileId) as SQL<unknown>,
        isNull(tasksTable.deletedAt) as SQL<unknown>,
      ),
    );

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  res.json(GetTaskResponse.parse(task));
});

// GET /tasks/:id/history
router.get("/tasks/:id/history", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const params = GetTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  // Verify ownership before returning history
  const [task] = await db
    .select({ id: tasksTable.id })
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, params.data.id),
        eq(tasksTable.profileId, profileId) as SQL<unknown>,
      ),
    );

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  const history = await db
    .select()
    .from(taskHistoryTable)
    .where(eq(taskHistoryTable.taskId, params.data.id))
    .orderBy(taskHistoryTable.changedAt);

  res.json(history);
});

// PATCH /tasks/:id
router.patch("/tasks/:id", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const params = UpdateTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ err: parsed.error.message }, "Invalid task update body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;

  // Fetch current state — scoped to profile + not deleted
  const [current] = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, params.data.id),
        eq(tasksTable.profileId, profileId) as SQL<unknown>,
        isNull(tasksTable.deletedAt) as SQL<unknown>,
      ),
    );

  if (!current) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  // dueDate: convert Date→YYYY-MM-DD string for drizzle `date` column
  const dueDateStr =
    data.dueDate !== undefined
      ? data.dueDate instanceof Date
        ? data.dueDate.toISOString().split("T")[0]
        : data.dueDate === null
          ? null
          : String(data.dueDate)
      : undefined;

  // Recalculate scheduledEnd if scheduling fields changed
  let scheduledEndOverride: Date | null | undefined;
  if (data.scheduledStart !== undefined || data.estimateMinutes !== undefined) {
    const start =
      data.scheduledStart !== undefined ? data.scheduledStart : current.scheduledStart;
    const minutes =
      data.estimateMinutes !== undefined ? data.estimateMinutes : current.estimateMinutes;

    scheduledEndOverride = start && minutes
      ? new Date(start.getTime() + minutes * 60_000)
      : null;
  }

  const updatePayload: Record<string, unknown> = { ...data };
  delete updatePayload.completedAt;
  if (dueDateStr !== undefined) updatePayload.dueDate = dueDateStr;
  if (scheduledEndOverride !== undefined) updatePayload.scheduledEnd = scheduledEndOverride;

  // Server-side completedAt: set when status → "done", clear when status ← "done"
  if (data.status !== undefined && data.status !== current.status) {
    if (data.status === "done") {
      updatePayload.completedAt = new Date();
    } else if (current.status === "done") {
      updatePayload.completedAt = null;
    }
  }

  // Compute history rows
  const historyRows: {
    taskId: number;
    fieldName: string;
    oldValue: string | null;
    newValue: string | null;
    verb: string;
  }[] = [];

  for (const field of TRACKED_FIELDS) {
    if (!(field in data)) continue;

    const rawOld = current[field as keyof typeof current];
    const rawNew =
      field === "dueDate" && dueDateStr !== undefined
        ? dueDateStr
        : data[field as keyof typeof data];

    const oldStr = toHistoryString(rawOld);
    const newStr = toHistoryString(rawNew as unknown);

    if (oldStr === newStr) continue;

    const isFinished = field === "status" && newStr === "done";
    historyRows.push({
      taskId: params.data.id,
      fieldName: field,
      oldValue: oldStr,
      newValue: newStr,
      verb: isFinished ? "finished" : "set",
    });
  }

  // Transactional update + history
  const [task] = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(tasksTable)
      .set(updatePayload)
      .where(eq(tasksTable.id, params.data.id))
      .returning();

    if (historyRows.length > 0) {
      await tx.insert(taskHistoryTable).values(historyRows);
    }

    return [updated];
  });

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  req.log.info({ taskId: task.id, historyCount: historyRows.length }, "Task updated");
  res.json(UpdateTaskResponse.parse(task));
});

// DELETE /tasks/:id — soft delete (sets deletedAt, never hard-removes the row)
router.delete("/tasks/:id", async (req, res): Promise<void> => {
  const profileId = req.profileId;
  if (!profileId) {
    res.status(401).json({ error: "No authenticated session" });
    return;
  }

  const params = DeleteTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [task] = await db
    .update(tasksTable)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(tasksTable.id, params.data.id),
        eq(tasksTable.profileId, profileId) as SQL<unknown>,
        isNull(tasksTable.deletedAt) as SQL<unknown>,
      ),
    )
    .returning({ id: tasksTable.id });

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  req.log.info({ taskId: params.data.id }, "Task soft-deleted");
  res.sendStatus(204);
});

export default router;
