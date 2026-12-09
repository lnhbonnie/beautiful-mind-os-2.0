import {
  pgTable,
  text,
  serial,
  timestamp,
  integer,
  date,
  boolean,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { profilesTable } from "./profile";

export * from "./profile";
export * from "./sessions";

// ─── Objectives ───────────────────────────────────────────────────────────────

export const objectivesTable = pgTable("objectives", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertObjectiveSchema = createInsertSchema(objectivesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertObjective = z.infer<typeof insertObjectiveSchema>;
export type Objective = typeof objectivesTable.$inferSelect;

// ─── Unlocks ──────────────────────────────────────────────────────────────────

export const unlocksTable = pgTable("unlocks", {
  id: serial("id").primaryKey(),
  objectiveId: integer("objective_id").references(() => objectivesTable.id),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertUnlockSchema = createInsertSchema(unlocksTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertUnlock = z.infer<typeof insertUnlockSchema>;
export type Unlock = typeof unlocksTable.$inferSelect;

// ─── Tasks ────────────────────────────────────────────────────────────────────

export const tasksTable = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  notes: text("notes"),
  clientName: text("client_name"),
  projectName: text("project_name"),
  channel: text("channel"),
  tags: text("tags").array(),
  estimateMinutes: integer("estimate_minutes"),
  // status: inbox | today | active | done
  status: text("status").notNull().default("inbox"),
  // priority: high | medium | low | brain_dump
  priority: text("priority").notNull().default("medium"),
  // Due date — when the task must be completed by
  dueDate: date("due_date"),
  // Outcome + Momentum (the "why" behind the task)
  outcomeTitle: text("outcome_title"),
  momentumText: text("momentum_text"),
  // Scheduling
  scheduledStart: timestamp("scheduled_start", { withTimezone: true }),
  scheduledEnd: timestamp("scheduled_end", { withTimezone: true }),
  // Task icon (user-chosen emoji + background color)
  iconEmoji: text("icon_emoji").default("📋"),
  iconBgColor: text("icon_bg_color").default("#FFE4C8"),
  // Completion timestamp
  completedAt: timestamp("completed_at", { withTimezone: true }),
  // AI-generated first steps (cold-start assistant)
  firstSteps: text("first_steps").array(),
  firstStepsSource: text("first_steps_source"), // "ai" | "manual" | "fallback"
  firstStepsGeneratedAt: timestamp("first_steps_generated_at", { withTimezone: true }),
  firstStepsTaskSnapshot: text("first_steps_task_snapshot"),
  // Persistent manual ordering within a priority bucket (lower = earlier)
  sortOrder: integer("sort_order"),
  // Soft-delete timestamp — NULL means active, non-NULL means deleted
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  // Profile ownership — NOT NULL + FK (added in Step 11 after backfill)
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profilesTable.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertTaskSchema = createInsertSchema(tasksTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasksTable.$inferSelect;

// ─── Task History ──────────────────────────────────────────────────────────────

export const taskHistoryTable = pgTable("task_history", {
  id: serial("id").primaryKey(),
  taskId: integer("task_id").notNull(),
  fieldName: text("field_name").notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  // verb: "created" | "set" | "finished"
  verb: text("verb").notNull().default("set"),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertTaskHistorySchema = createInsertSchema(taskHistoryTable).omit({
  id: true,
  changedAt: true,
});
export type InsertTaskHistory = z.infer<typeof insertTaskHistorySchema>;
export type TaskHistory = typeof taskHistoryTable.$inferSelect;
