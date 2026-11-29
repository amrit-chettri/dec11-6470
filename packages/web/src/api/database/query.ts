/** Shared query vocabulary. Turso receives Drizzle expressions; Mongo receives the
 * same structured predicates, never parsed or interpolated SQL. */
import * as d from "drizzle-orm";
import type { Column, SQL } from "drizzle-orm";

export type Expression =
  | { kind: "and" | "or"; nodes: Expression[] }
  | { kind: "eq" | "ne" | "gt" | "gte" | "lt" | "in" | "null" | "notNull"; column: Column; value?: unknown }
  | { kind: "sort"; column: Column; direction: 1 | -1 }
  | { kind: "count"; column?: Column };
const expressions = new WeakMap<SQL, Expression>();
function tag<T extends SQL>(query: T, expression: Expression): T {
  expressions.set(query, expression);
  return query;
}
export function expression(query: SQL): Expression {
  const node = expressions.get(query);
  if (!node) throw new Error("Unsupported database expression. Use database/query for portable queries.");
  return node;
}
export const eq: typeof d.eq = (column: d.SQLWrapper, value: unknown) => tag(d.eq(column, value), { kind: "eq", column: column as Column, value });
export const ne: typeof d.ne = (column: d.SQLWrapper, value: unknown) => tag(d.ne(column, value), { kind: "ne", column: column as Column, value });
export const gt: typeof d.gt = (column: d.SQLWrapper, value: unknown) => tag(d.gt(column, value), { kind: "gt", column: column as Column, value });
export const gte: typeof d.gte = (column: d.SQLWrapper, value: unknown) => tag(d.gte(column, value), { kind: "gte", column: column as Column, value });
export const lt: typeof d.lt = (column: d.SQLWrapper, value: unknown) => tag(d.lt(column, value), { kind: "lt", column: column as Column, value });
export const inArray: typeof d.inArray = (column: d.SQLWrapper, value: unknown) => tag(d.inArray(column, value as unknown[]), { kind: "in", column: column as Column, value });
export const isNull: typeof d.isNull = (column) => tag(d.isNull(column), { kind: "null", column: column as Column });
export const isNotNull: typeof d.isNotNull = (column) => tag(d.isNotNull(column), { kind: "notNull", column: column as Column });
export const asc: typeof d.asc = (column) => tag(d.asc(column), { kind: "sort", column: column as Column, direction: 1 });
export const desc: typeof d.desc = (column) => tag(d.desc(column), { kind: "sort", column: column as Column, direction: -1 });
function combine(kind: "and" | "or", nodes: (d.SQLWrapper | undefined)[]) {
  const query = kind === "and" ? d.and(...nodes) : d.or(...nodes);
  return query && tag(query, { kind, nodes: nodes.filter((x): x is SQL => x !== undefined).map(expression) });
}
export const and: typeof d.and = (...nodes) => combine("and", nodes);
export const or: typeof d.or = (...nodes) => combine("or", nodes);
export function count(column?: Column): SQL<number> {
  return tag(column ? d.sql<number>`count(${column})` : d.sql<number>`count(*)`, { kind: "count", column });
}
