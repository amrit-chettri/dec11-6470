import { ORPCError } from "@orpc/server";
import { Column, getTableColumns, getTableName, is, SQL, type Table } from "drizzle-orm";
import { MongoServerError, type ClientSession, type Db, type Document, type MongoClient } from "mongodb";
import type { DB } from "./db-type";
import { COUNTERS, field, META, usesSequence } from "./mongo-schema";
import { expression, type Expression } from "./query";

type Shape = { [key: string]: Column | SQL | Shape };
type Path = (column: Column) => string;
type Conflict = { target: Column | Column[]; set: Document; setWhere?: SQL };
const isColumn = (value: unknown): value is Column => is(value, Column);
const tableName = (table: Table) => getTableName(table);

function filterOf(node: Expression, path: Path): Document {
  if (node.kind === "and" || node.kind === "or") {
    return { [node.kind === "and" ? "$and" : "$or"]: node.nodes.map((n) => filterOf(n, path)) };
  }
  if (node.kind === "sort" || node.kind === "count" || !("column" in node)) throw new Error("Expected a database predicate.");
  const key = path(node.column);
  if (node.kind === "null") return { [key]: null };
  if (node.kind === "notNull") return { [key]: { $ne: null } };
  if (isColumn(node.value)) throw new Error("Field comparisons are supported only in equality joins.");
  if (node.kind === "eq") return { [key]: { $eq: node.value } };
  if (node.kind === "ne") return { [key]: { $nin: [null, node.value] } };
  return { [key]: { [`$${node.kind}`]: node.value } };
}
function dbFilter(where: SQL | undefined, path: Path): Document {
  return where ? filterOf(expression(where), path) : {};
}
function plainFields(table: Table): Shape { return getTableColumns(table); }
function readRow(document: Document, table: Table, shape = plainFields(table)): Document {
  return Object.fromEntries(Object.entries(shape).map(([key, value]) => {
    if (!isColumn(value) || value.table !== table) throw new Error("Write results must select columns of the written collection.");
    return [key, document[field(value)] ?? null];
  }));
}
function writes(table: Table, values: Document, insert: boolean): Document {
  const doc: Document = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    let value: unknown = values[key];
    if (value === undefined && insert) {
      if (column.defaultFn) value = column.defaultFn();
      else if (column.default !== undefined && !is(column.default, SQL)) value = column.default;
      else if (column.onUpdateFn) value = column.onUpdateFn();
      else if (is(column.default, SQL) && (key === "createdAt" || key === "updatedAt")) value = new Date();
      else if (!column.notNull) value = null;
    } else if (value === undefined && column.onUpdateFn) value = column.onUpdateFn();
    if (value === undefined && !insert) continue;
    if (value === undefined || (value === null && column.notNull) || is(value, SQL)) throw new Error(`Invalid value for ${tableName(table)}.${key}.`);
    doc[field(column)] = value;
  }
  return doc;
}

/** A small, fail-closed subset of the app's typed Drizzle query shapes. Mongo uses
 * real collections, indexes and sessions; no SQL parsing or SQLite emulation. */
class Query<T> implements PromiseLike<T> {
  constructor(private readonly run: () => Promise<T>) {}
  // oxlint-disable-next-line unicorn/no-thenable -- Matches Drizzle’s lazy, awaitable query builders.
  then<A = T, B = never>(resolve?: ((value: T) => A | PromiseLike<A>) | null, reject?: ((err: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(resolve, reject);
  }
}
class Select extends Query<Document[]> {
  private whereClause?: SQL;
  private sort: (Column | SQL)[] = [];
  private max?: number;
  private group?: Column;
  private joins: { table: Table; condition: SQL }[] = [];
  constructor(private store: MongoStore, private table: Table, private shape: Shape = plainFields(table)) { super(() => this.execute()); }
  where(clause?: SQL) { this.whereClause = clause; return this; }
  orderBy(...sort: (Column | SQL)[]) { this.sort = sort; return this; }
  limit(max: number) { this.max = max; return this; }
  groupBy(column: Column) { this.group = column; return this; }
  innerJoin(table: Table, condition: SQL) { this.joins.push({ table, condition }); return this; }

  private async execute() {
    const { table, shape, joins } = this;
    const path: Path = (column) => {
      if (column.table === table) return field(column);
      const join = joins.findIndex((j) => j.table === column.table);
      if (join < 0) throw new Error("Column is outside this query's collections.");
      return `join_${join}.${field(column)}`;
    };
    const pipeline: Document[] = [];
    const predicate = this.whereClause && expression(this.whereClause);
    // Apply base-only conjuncts before $lookup, so indexed tenant filters stay selective.
    const inBase = (node: Expression): boolean => "nodes" in node
      ? node.nodes.every(inBase) : "column" in node && node.column?.table === table;
    const filters = predicate ? predicate.kind === "and" ? predicate.nodes : [predicate] : [];
    for (const node of filters.filter(inBase)) pipeline.push({ $match: filterOf(node, path) });
    for (const [{ table: foreign, condition }, index] of joins.map((join, i) => [join, i] as const)) {
      const node = expression(condition);
      if (node.kind !== "eq" || !("column" in node) || !isColumn(node.value)) throw new Error("Only column equality joins are supported.");
      const [remote, local] = node.column.table === foreign ? [node.column, node.value] : [node.value, node.column];
      if (remote.table !== foreign) throw new Error("Invalid join target.");
      pipeline.push({ $lookup: { from: tableName(foreign), localField: path(local), foreignField: field(remote), as: `join_${index}` } }, { $unwind: `$join_${index}` });
    }
    for (const node of filters.filter((n) => !inBase(n))) pipeline.push({ $match: filterOf(node, path) });
    if (this.sort.length) {
      const by = Object.fromEntries(this.sort.map((value) => {
        if (isColumn(value)) return [path(value), 1];
        const node = expression(value);
        if (node.kind !== "sort") throw new Error("Expected a database sort.");
        return [path(node.column), node.direction];
      }));
      pipeline.push({ $sort: by });
    }
    if (this.max !== undefined) {
      if (!Number.isSafeInteger(this.max) || this.max < 0) throw new Error("Invalid result limit.");
      if (!this.max) return [];
      pipeline.push({ $limit: this.max });
    }
    const counts = Object.entries(shape).filter(([, value]) => is(value, SQL));
    if (counts.length || this.group) {
      const group: Document = { _id: this.group ? `$${path(this.group)}` : null };
      const result: Document = { _id: 0 };
      for (const [key, value] of Object.entries(shape)) {
        if (is(value, SQL)) {
          const node = expression(value);
          if (node.kind !== "count") throw new Error("Expected a supported aggregate.");
          group[key] = { $sum: node.column ? { $cond: [{ $ne: [{ $ifNull: [`$${path(node.column)}`, null] }, null] }, 1, 0] } : 1 };
          result[key] = 1;
        } else if (value === this.group) result[key] = "$_id";
        else throw new Error("Unsupported grouped projection.");
      }
      pipeline.push({ $group: group }, { $project: result });
    } else {
      const project = (columns: Shape): Document => Object.fromEntries(Object.entries(columns).map(([key, value]) => [key,
        isColumn(value) ? { $ifNull: [`$${path(value)}`, null] } : is(value, SQL) ? (() => { throw new Error("Unsupported database projection."); })() : project(value),
      ]));
      pipeline.push({ $project: { _id: 0, ...project(shape) } });
    }
    const data = await this.store.collection(table).aggregate(pipeline, this.store.options).toArray();
    return !data.length && counts.length && !this.group ? [Object.fromEntries(counts.map(([key]) => [key, 0]))] : data;
  }
}

class Mutation extends Query<Document[]> {
  private whereClause?: SQL;
  private result?: Shape;
  private payload?: Document | Document[];
  private conflict?: Conflict;
  constructor(private store: MongoStore, private table: Table, private operation: "insert" | "update" | "delete") { super(() => this.execute()); }
  where(clause?: SQL) { this.whereClause = clause; return this; }
  values(payload: Document | Document[]) { this.payload = payload; return this; }
  set(payload: Document) { this.payload = payload; return this; }
  returning(shape: Shape = plainFields(this.table)) { this.result = shape; return this; }
  onConflictDoUpdate(conflict: Conflict) { this.conflict = conflict; return this; }

  private async execute(): Promise<Document[]> {
    if (!this.store.session) return this.store.atomic((tx) => this.runIn(tx));
    return this.runIn(this.store);
  }
  private async runIn(store: MongoStore): Promise<Document[]> {
    const { table, operation, result } = this;
    const name = tableName(table);
    const coll = store.collection(table);
    const opts = store.options;
    const returning = (rows: Document[]) => result ? rows.map((row) => readRow(row, table, result)) : [];
    if (operation === "insert") {
      if (!this.payload) throw new Error("No document values supplied.");
      const input = Array.isArray(this.payload) ? this.payload : [this.payload];
      if (!input.length) return [];
      if (this.conflict) {
        if (input.length !== 1) throw new Error("Only single-document upsert is supported.");
        const target = Array.isArray(this.conflict.target) ? this.conflict.target : [this.conflict.target];
        const key = Object.fromEntries(target.map((column) => [field(column), input[0][Object.keys(getTableColumns(table)).find((k) => getTableColumns(table)[k] === column)!]]));
        if (Object.values(key).some((v) => v == null)) throw new Error("Missing document upsert key.");
        if (await coll.findOne(key, { ...opts, projection: { _id: 1 } })) {
          const condition = dbFilter(this.conflict.setWhere, (column) => {
            if (column.table !== table) throw new Error("Upsert predicate refers to a different collection.");
            return field(column);
          });
          const updated = await coll.findOneAndUpdate({ $and: [key, condition] }, { $set: writes(table, this.conflict.set, false) }, { ...opts, returnDocument: "after" });
          return returning(updated ? [updated] : []);
        }
      }
      const ids = usesSequence(table) ? await store.reserveIds(name, input) : null;
      const docs = input.map((row, index) => writes(table, ids ? { ...row, id: ids[index] } : row, true));
      if (name === "order_items") {
        const links = [...new Map(docs.map(({ orderId, restaurantId }) => [`${restaurantId}:${orderId}`, { id: orderId, restaurantId }])).values()];
        const orders = await store.database.collection("orders").countDocuments({ $or: links }, opts);
        if (orders !== links.length) throw new Error("Order line restaurant must match its order.");
      }
      await coll.insertMany(docs, opts);
      if (name === "restaurants") await store.database.collection("restaurant_access").insertMany(docs.map(({ id }) => ({ restaurantId: id, grandfathered: false, paidUntil: null, terminatedAt: null })), opts);
      return returning(docs);
    }
    if (!this.whereClause) throw new Error("Unscoped MongoDB mutation refused.");
    const filter = dbFilter(this.whereClause, (column) => {
      if (column.table !== table) throw new Error("Mutation predicate refers to a different collection.");
      return field(column);
    });
    if (operation === "update") {
      const changes = writes(table, this.payload as Document, false);
      if (name === "order_items" && ("restaurantId" in changes || "orderId" in changes)) throw new Error("Order line ownership is immutable.");
      if (!result) { await coll.updateMany(filter, { $set: changes }, opts); return []; }
      const before = await coll.find(filter, opts).toArray();
      if (before.length) await coll.updateMany({ _id: { $in: before.map((row) => row._id) } }, { $set: changes }, opts);
      return returning(before.map((row) => ({ ...row, ...changes })));
    }
    const cascade = name === "menu_items" || name === "session";
    const before = result || cascade ? await coll.find(filter, opts).toArray() : [];
    if (name === "menu_items") {
      for (const row of before) await store.database.collection("order_items").updateMany({ restaurantId: row.restaurantId, menuItemId: row.id }, { $set: { menuItemId: null } }, opts);
    }
    if (name === "session" && before.length) await store.database.collection("reviewer_grants").deleteMany({ sessionId: { $in: before.map((row) => row._id) } }, opts);
    await coll.deleteMany(filter, opts);
    return returning(before);
  }
}

class MongoStore {
  constructor(private client: MongoClient, readonly database: Db, readonly session?: ClientSession) {}
  get options() { return { session: this.session }; }
  collection(table: Table) { return this.database.collection(tableName(table)); }
  select(shape?: Shape) { return { from: (table: Table) => new Select(this, table, shape) }; }
  insert(table: Table) { return new Mutation(this, table, "insert"); }
  update(table: Table) { return new Mutation(this, table, "update"); }
  delete(table: Table) { return new Mutation(this, table, "delete"); }
  transaction<T>(fn: (tx: DB) => Promise<T>) { return this.atomic((tx) => fn(asDB(tx))); }
  async reserveIds(name: string, rows: Document[]) {
    const counters = this.database.collection<{ _id: string; value: number }>(COUNTERS);
    const supplied = rows.flatMap((row) => row.id === undefined ? [] : [row.id as number]);
    if (supplied.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new Error("Invalid explicit document ID.");
    if (supplied.length) await counters.updateOne({ _id: name }, { $max: { value: Math.max(...supplied) } }, this.options);
    const count = rows.length - supplied.length;
    if (!count) return supplied;
    const record = await counters.findOneAndUpdate({ _id: name }, { $inc: { value: count } }, { ...this.options, returnDocument: "after" });
    if (!record || !Number.isSafeInteger(record.value)) throw new Error("Invalid MongoDB sequence.");
    let next = record.value - count + 1;
    return rows.map((row) => row.id ?? next++);
  }
  async atomic<T>(fn: (tx: MongoStore) => Promise<T>): Promise<T> {
    if (this.session) return fn(this);
    try {
      return await this.client.withSession((session) => session.withTransaction(async () => {
        // SQLite serializes writers. A shared fence also gives Mongo transactions
        // that read one collection and write another the same ordering (e.g. plan
        // changes vs. payment submission, or menu deletion vs. order creation).
        const lock = await this.database.collection<{ _id: string; revision: number }>(META)
          .updateOne({ _id: "transaction-fence" }, { $inc: { revision: 1 } }, { session });
        if (!lock.matchedCount) throw new Error("MongoDB storage was not initialized.");
        return fn(new MongoStore(this.client, this.database, session));
      }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, maxCommitTimeMS: 5_000, timeoutMS: 12_000 }));
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ORPCError("CONFLICT", { message: "A record with those details already exists." });
      throw error;
    }
  }
}
// Drizzle defines the typed table shapes and inference consumed by callers. The
// cast is only at this boundary; MongoStore implements the explicitly used subset.
const asDB = (store: MongoStore): DB => store as unknown as DB;
export const mongoStore = (client: MongoClient, database: Db) => asDB(new MongoStore(client, database));
