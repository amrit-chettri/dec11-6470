import { z } from "zod";
import { adminOnly } from "../middleware/auth";
import { db } from "../database/backend";
import {
  closeSession,
  createTable,
  getSessionDetail,
  getTable,
  listArchivedTables,
  listTableSessions,
  listTableSummaries,
  removeTable,
  setSessionDiscount,
  setTableStatus,
} from "../services/tables";

export const adminTables = {
  list: adminOnly.handler(({ context }) => listTableSummaries(db, context.restaurantId)),

  archived: adminOnly.handler(({ context }) => listArchivedTables(db, context.restaurantId)),

  remove: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(({ input, context }) => removeTable(db, context.restaurantId, input.id)),

  get: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(async ({ input, context }) => {
      const rid = context.restaurantId;
      const table = await getTable(db, rid, input.id);
      const sessions = await listTableSessions(db, rid, input.id);
      const activeSessionId = table.activeSessionId;
      const current = activeSessionId ? await getSessionDetail(db, rid, activeSessionId) : null;
      return { table, sessions, current };
    }),

  create: adminOnly
    .input(z.object({ tableNumber: z.number().int().min(1).max(999) }))
    .handler(({ input, context }) => createTable(db, context.restaurantId, input)),

  /** Manual status change: available <-> reserved only. Occupied is derived from sessions. */
  update: adminOnly
    .input(
      z.object({
        id: z.number().int().positive(),
        status: z.enum(["available", "reserved"]),
      }),
    )
    .handler(({ input, context }) => setTableStatus(db, context.restaurantId, input)),

  sessions: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(({ input, context }) => listTableSessions(db, context.restaurantId, input.id)),
};

export const adminSessions = {
  get: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(({ input, context }) => getSessionDetail(db, context.restaurantId, input.id)),

  /** Full bill for printing / PDF. Same data as get, kept as its own endpoint for clarity. */
  bill: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(({ input, context }) => getSessionDetail(db, context.restaurantId, input.id)),

  close: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(({ input, context }) => closeSession(db, context.restaurantId, input.id)),

  setDiscount: adminOnly
    .input(
      z.object({
        id: z.number().int().positive(),
        discountCents: z.number().int().min(0).max(100_000_000),
      }),
    )
    .handler(({ input, context }) =>
      setSessionDiscount(db, context.restaurantId, { sessionId: input.id, discountCents: input.discountCents }),
    ),
};
