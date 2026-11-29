import type { Db } from "mongodb";
import type { paymentRequests, restaurantAccess, restaurants } from "./schema";

type SignupRow = typeof restaurants.$inferSelect & {
  ownerName: string | null;
  payment: typeof paymentRequests.$inferSelect.status | null;
  access: Pick<typeof restaurantAccess.$inferSelect, "grandfathered" | "paidUntil" | "terminatedAt"> | null;
};

/** Paginate first, then fetch one owner and one payment status per row. */
export function listMongoSignups(db: Db, before: number | undefined, pageSize: number) {
  return db.collection("restaurants").aggregate<SignupRow>([
    ...(before ? [{ $match: { id: { $lt: before } } }] : []),
    { $sort: { id: -1 } }, { $limit: pageSize },
    { $lookup: { from: "restaurant_access", localField: "id", foreignField: "restaurantId", as: "access",
      pipeline: [{ $project: { _id: 0, grandfathered: 1, paidUntil: 1, terminatedAt: 1 } }] } },
    { $lookup: { from: "payment_requests", localField: "id", foreignField: "restaurantId", as: "lastPayment",
      pipeline: [{ $sort: { createdAt: -1, id: -1 } }, { $limit: 1 }, { $project: { _id: 0, status: 1 } }] } },
    { $lookup: { from: "restaurant_memberships", localField: "id", foreignField: "restaurantId", as: "owner",
      pipeline: [
        { $match: { role: "owner" } }, { $sort: { id: 1 } },
        { $lookup: { from: "user", localField: "userId", foreignField: "_id", as: "person", pipeline: [{ $project: { _id: 0, name: 1 } }] } },
        { $unwind: "$person" }, { $limit: 1 }, { $project: { _id: 0, name: "$person.name" } },
      ] } },
    { $project: { _id: 0, id: 1, name: 1, createdAt: 1,
      ownerName: { $ifNull: [{ $arrayElemAt: ["$owner.name", 0] }, null] },
      payment: { $ifNull: [{ $arrayElemAt: ["$lastPayment.status", 0] }, null] },
      access: { $ifNull: [{ $arrayElemAt: ["$access", 0] }, null] },
    } },
  ]).toArray();
}
