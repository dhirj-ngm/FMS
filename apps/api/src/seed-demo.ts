import "dotenv/config";
import { prisma } from "./db.js";

/**
 * PLACEHOLDER CATALOG — invented data for the V1 demo only.
 *
 * The client has not shared their real machine models or bills of materials yet
 * (PROJECT_BRIEF.md §4a). Nothing here reflects their actual product line; it
 * exists so the operator UI and dashboard have something realistic to work with.
 *
 * Kept out of the main seed on purpose: `npm run db:seed` sets up belts and
 * accounts only, so a real deployment can never pick this up by accident. When
 * the real catalog arrives, delete this file and enter the data through the
 * admin UI or a replacement seed.
 */

const ITEMS = [
  { code: "LC-30", name: "Load Cell 30kg", unit: "pcs" },
  { code: "LC-500", name: "Load Cell 500kg", unit: "pcs" },
  { code: "LC-5T", name: "Load Cell 5T", unit: "pcs" },
  { code: "IND-STD", name: "Indicator Head, Standard", unit: "pcs" },
  { code: "IND-PRO", name: "Indicator Head, Pro", unit: "pcs" },
  { code: "FRM-BS", name: "Bench Frame Weldment", unit: "pcs" },
  { code: "FRM-PS", name: "Platform Frame Weldment", unit: "pcs" },
  { code: "FRM-WB", name: "Weighbridge Deck Section", unit: "pcs" },
  { code: "JB-4", name: "Junction Box, 4 Channel", unit: "pcs" },
  { code: "CBL-5", name: "Load Cell Cable 5m", unit: "pcs" },
  { code: "CBL-20", name: "Load Cell Cable 20m", unit: "pcs" },
  { code: "MNT-KIT", name: "Mounting Kit", unit: "set" },
  { code: "PWR-ADP", name: "Power Adapter 12V", unit: "pcs" },
  { code: "RAMP-STL", name: "Steel Ramp", unit: "pcs" },
];

const MODELS = [
  {
    code: "BS-30",
    name: "Bench Scale 30kg",
    description: "Counter-top bench scale, single load cell.",
    bom: {
      "LC-30": 1,
      "IND-STD": 1,
      "FRM-BS": 1,
      "CBL-5": 1,
      "PWR-ADP": 1,
      "MNT-KIT": 1,
    },
  },
  {
    code: "PS-500",
    name: "Platform Scale 500kg",
    description: "Floor platform scale, four load cells with junction box.",
    bom: {
      "LC-500": 4,
      "IND-STD": 1,
      "FRM-PS": 1,
      "JB-4": 1,
      "CBL-5": 4,
      "CBL-20": 1,
      "PWR-ADP": 1,
      "MNT-KIT": 1,
    },
  },
  {
    code: "WB-10T",
    name: "Weighbridge 10T",
    description: "Multi-section weighbridge, eight load cells and ramps.",
    bom: {
      "LC-5T": 8,
      "IND-PRO": 1,
      "FRM-WB": 4,
      "JB-4": 2,
      "CBL-20": 8,
      "PWR-ADP": 1,
      "RAMP-STL": 2,
      "MNT-KIT": 4,
    },
  },
];

async function main() {
  const itemsByCode = new Map<string, string>();

  for (const item of ITEMS) {
    const record = await prisma.item.upsert({
      where: { code: item.code },
      update: { name: item.name, unit: item.unit },
      create: item,
    });
    itemsByCode.set(item.code, record.id);
  }

  for (const model of MODELS) {
    const record = await prisma.machineModel.upsert({
      where: { code: model.code },
      update: { name: model.name, description: model.description },
      create: { code: model.code, name: model.name, description: model.description },
    });

    await prisma.$transaction(async (tx) => {
      await tx.bomEntry.deleteMany({ where: { machineModelId: record.id } });
      await tx.bomEntry.createMany({
        data: Object.entries(model.bom).map(([itemCode, quantityPerUnit]) => {
          const itemId = itemsByCode.get(itemCode);
          if (!itemId) throw new Error(`BOM for ${model.code} references unknown item ${itemCode}`);
          return { machineModelId: record.id, itemId, quantityPerUnit };
        }),
      });
    });
  }

  console.log(`Demo catalog seeded: ${MODELS.length} models, ${ITEMS.length} items.`);
  console.log("This is invented placeholder data — replace it with the real catalog before go-live.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
