import { backendFrom } from "./backend-config";
// Seeds settings, a sample menu and tables. Idempotent: safe to run repeatedly.
// Usage: bun run seed   (from packages/web, with the root .env loaded)
import { eq } from "drizzle-orm";
import * as s from "./schema";

// The seed fills the original restaurant (id 1). Other restaurants are
// created through admin signup or "Register new restaurant".
const RID = 1;

const TABLE_COUNT = Number(process.env.SEED_TABLE_COUNT ?? 12);

const menu: { name: string; description: string; category: string; priceNpr: number }[] = [
  { name: "Momo (Chicken)", description: "Steamed dumplings with spiced chicken", category: "Starters", priceNpr: 220 },
  { name: "Momo (Veg)", description: "Steamed dumplings with seasonal vegetables", category: "Starters", priceNpr: 180 },
  { name: "Sel Roti", description: "Sweet fried rice bread, crisp outside", category: "Starters", priceNpr: 120 },
  { name: "Dal Bhat Set", description: "Lentils, rice, seasonal veg, pickle", category: "Mains", priceNpr: 350 },
  { name: "Chicken Curry", description: "Bone-in chicken, slow-cooked in onion-tomato gravy", category: "Mains", priceNpr: 420 },
  { name: "Palak Paneer", description: "Cottage cheese in spinach gravy", category: "Mains", priceNpr: 380 },
  { name: "Thukpa", description: "Hot noodle soup with vegetables", category: "Mains", priceNpr: 320 },
  { name: "Masala Tea", description: "Spiced milk tea", category: "Drinks", priceNpr: 80 },
  { name: "Lassi", description: "Sweet yoghurt drink", category: "Drinks", priceNpr: 150 },
  { name: "Gulab Jamun", description: "Two milk dumplings in syrup", category: "Desserts", priceNpr: 160 },
];

if (backendFrom(process.env).backend !== "turso") throw new Error("Legacy seed commands are Turso-only. Use normal signup in MongoDB.");
const { db } = await import("../../api/database/__client");

async function main() {
  await db.insert(s.restaurants).values({ id: RID, name: "Himalayan Kitchen" }).onConflictDoNothing();
  await db
    .insert(s.restaurantSettings)
    .values({ restaurantId: RID, name: "Himalayan Kitchen", tagline: "", address: "", phone: "", currency: "NPR", taxRateBps: 0 })
    .onConflictDoNothing();

  const existingItems = await db
    .select({ id: s.menuItems.id })
    .from(s.menuItems)
    .where(eq(s.menuItems.restaurantId, RID));
  let sort = 0;
  for (const m of existingItems.length === 0 ? menu : []) {
    await db.insert(s.menuItems).values({
      restaurantId: RID,
      name: m.name,
      description: m.description,
      category: m.category,
      priceCents: m.priceNpr * 100,
      sortOrder: sort++,
    });
  }

  for (let n = 1; n <= TABLE_COUNT; n++) {
    await db.insert(s.restaurantTables).values({ restaurantId: RID, tableNumber: n }).onConflictDoNothing();
  }
  console.log(`Seeded settings, ${menu.length} menu items (if empty), tables 1-${TABLE_COUNT}.`);
}

main().then(() => process.exit(0));
