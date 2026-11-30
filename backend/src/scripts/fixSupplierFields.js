// Repairs shops that were written straight into MongoDB (e.g. by the website sign-up) without
// the fields the Supplier model requires:
//   - firstName / lastName missing  -> split from `owner` (last word = last name)
//   - operatingHours.open/close empty -> filled with the defaults
//
//   npm run fix:suppliers            dry run: lists what would change, writes nothing
//   npm run fix:suppliers -- --apply writes the changes
import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import Supplier from "../modules/suppliers/supplierModel.js";

const apply = process.argv.includes("--apply");
const DEFAULT_OPEN = "09:00";
const DEFAULT_CLOSE = "20:00";

function splitOwner(owner) {
  const parts = String(owner ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] }; // no way to tell; keep it valid
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

try {
  await connectDB();
  // Use the raw collection so Mongoose defaults/validation don't hide what is really stored.
  const docs = await Supplier.collection.find({}).toArray();
  let changed = 0;

  for (const s of docs) {
    const $set = {};
    const notes = [];

    if (!s.firstName?.trim?.() || !s.lastName?.trim?.()) {
      const names = splitOwner(s.owner);
      if (names) {
        if (!s.firstName?.trim?.()) $set.firstName = names.firstName;
        if (!s.lastName?.trim?.()) $set.lastName = names.lastName;
        notes.push(`name "${s.owner}" -> ${names.firstName} | ${names.lastName}`);
      } else {
        notes.push("NO owner to split — fix manually");
      }
    }
    if (!s.operatingHours?.open) {
      $set["operatingHours.open"] = DEFAULT_OPEN;
      notes.push(`open -> ${DEFAULT_OPEN}`);
    }
    if (!s.operatingHours?.close) {
      $set["operatingHours.close"] = DEFAULT_CLOSE;
      notes.push(`close -> ${DEFAULT_CLOSE}`);
    }
    if (!s.operatingHours?.days) {
      $set["operatingHours.days"] = "Mon-Sat";
      notes.push("days -> Mon-Sat");
    }

    if (!notes.length) continue;
    changed += 1;
    console.log(`  ${s.code} ${s.shopName}: ${notes.join("; ")}`);
    if (apply && Object.keys($set).length) {
      await Supplier.collection.updateOne({ _id: s._id }, { $set });
    }
  }

  console.log(`\n${docs.length} shops checked, ${changed} need repair.${apply ? " Changes written." : " (dry run)"}`);
  if (!apply && changed) console.log("Nothing was written. Run with --apply to save these changes.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
