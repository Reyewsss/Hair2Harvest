// pickupModule/pickupController.js
import mongoose from "mongoose";
import { Pickup } from "./pickupModel.js";
import Supplier from "../supplierModel.js";
import { WeightLog } from "../../inventory/inventoryModel.js";
import { recordAudit } from "../../audit/auditController.js";
import { can } from "../../auth/utils/permissions.js";
import { sendSms } from "../utils/sms.js";
import { isImageDataUrl } from "../../../utils/fileCheck.js";
import { User } from "../../auth/authModel.js";
import { channelWord, notifyAssignedStaff } from "./notifyStaff.js";

/* ─── HELPERS ────────────────────────────────────────────────────────── */

async function resolveSupplier(ref) {
  if (!ref) return null;
  const query = mongoose.isValidObjectId(ref) ? { _id: ref } : { code: ref };
  return Supplier.findOne(query);
}

// Accepts a Mongo id or a staff code; returns an ObjectId (or undefined if not found).
async function resolveStaffId(ref) {
  if (!ref) return undefined;
  if (mongoose.isValidObjectId(ref)) return ref;
  const staff = await User.findOne({ code: ref }).lean();
  return staff?._id;
}

// Texts and emails the assigned staff member. Returns { sms, email } or null when nobody is assigned.
async function tellStaff({ staffId, supplier, date, time, reason }) {
  if (!staffId) return null;
  const staff = await User.findById(staffId).select("name firstName email phone isActive reminderChannels").lean();
  if (!staff || staff.isActive === false) return null;
  return notifyAssignedStaff({ staff, supplier, date, time, reason });
}

const PAST_MESSAGE = "That time has already passed. Choose the current time or later.";
// Allows for the moments between filling in the form and the request arriving.
const PAST_GRACE_MS = 2 * 60_000;

// date "YYYY-MM-DD" and time "HH:mm" are Philippine time (UTC+8, no daylight saving).
const isPast = (date, time) =>
  new Date(`${date}T${time}:00+08:00`).getTime() < Date.now() - PAST_GRACE_MS;

const DUPLICATE_MESSAGE =
  "A pickup already exists for this shop at that exact date and time.";

async function populateOne(pickupId) {
  return Pickup.findById(pickupId)
    .populate("supplierId", "shopName owner phone street barangay code")
    .populate("assignedTo", "name email")
    .populate("collectedBy", "name")
    .populate("deliveredBy", "name");
}

/* ─── SCHEDULE A PICKUP ──────────────────────────────────────────────── */
export async function schedulePickup(req, res) {
  try {
    const { supplierId, date, time, frequency, assignedTo } = req.body;

    if (!supplierId || !date || !time) {
      return res
        .status(400)
        .json({ message: "supplierId, date, and time are required" });
    }
    if (isPast(date, time)) {
      return res.status(400).json({ message: PAST_MESSAGE });
    }

    const supplier = await resolveSupplier(supplierId);
    if (!supplier) {
      return res.status(404).json({ message: "Supplier not found" });
    }
    if (supplier.archivedAt) {
      return res.status(400).json({ message: "This shop is archived. Restore it before scheduling." });
    }

    const assignedToId = await resolveStaffId(assignedTo);

    const pickup = await Pickup.create({
      supplierId: supplier._id,
      scheduledDate: date,
      scheduledTime: time,
      frequency: frequency || "none",
      assignedTo: assignedToId,
      status: "scheduled",
    });

    const firstName = (supplier.owner || "there").split(" ")[0];
    const msg = `Hi ${firstName}, this is a reminder from Hair2Harvest: the next hair pickup at ${supplier.shopName} is on ${date} at ${time}. Please have your sacks ready. Thank you!`;

    // Awaited: on Vercel the function can be frozen as soon as the response is sent,
    // which would silently drop a fire-and-forget SMS.
    const sms = await sendSms(supplier.phone, msg);
    if (!sms.success) console.error("Failed to send schedule SMS:", sms.error);

    const staffNotice = await tellStaff({
      staffId: assignedToId,
      supplier,
      date,
      time,
      reason: "assigned",
    });

    await recordAudit({
      req,
      action: "schedule",
      module: "pickups",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: pickup._id.toString(),
      remarks: `Scheduled for ${date} at ${time}${
        staffNotice
          ? `; staff notified (SMS ${channelWord(staffNotice.sms)}, email ${channelWord(staffNotice.email)})`
          : ""
      }`,
    });

    const populated = await populateOne(pickup._id);
    res.status(201).json({
      success: true,
      pickup: populated,
      sms: { sent: sms.success, error: sms.success ? undefined : sms.error },
      staffNotice,
    });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    if (error.code === 11000) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }
    res.status(500).json({ message: "We couldn't schedule the pickup. Please try again." });
  }
}

/* ─── UPDATE A SCHEDULED PICKUP (date / time / staff) ────────────────── */
export async function updatePickup(req, res) {
  try {
    const { date, time, assignedTo } = req.body;
    const pickup = await Pickup.findById(req.params.id).populate(
      "supplierId",
      "shopName code owner phone street barangay",
    );

    if (!pickup) return res.status(404).json({ message: "Pickup not found" });

    if (pickup.status !== "scheduled") {
      return res
        .status(400)
        .json({ message: "Only scheduled pickups can be edited." });
    }
    if (!date || !time) {
      return res.status(400).json({ message: "date and time are required" });
    }

    const before = `${pickup.scheduledDate} at ${pickup.scheduledTime}`;
    const previousStaff = pickup.assignedTo ? String(pickup.assignedTo) : "";
    const timeChanged = pickup.scheduledDate !== date || pickup.scheduledTime !== time;

    // Only a new date/time is checked, so staff can still be reassigned on an overdue pickup.
    if (timeChanged && isPast(date, time)) {
      return res.status(400).json({ message: PAST_MESSAGE });
    }

    pickup.scheduledDate = date;
    pickup.scheduledTime = time;
    // Empty value = unassign
    pickup.assignedTo = assignedTo ? await resolveStaffId(assignedTo) : undefined;

    await pickup.save();

    // New assignee -> "assigned". Same assignee but a new date/time -> "rescheduled".
    const nextStaff = pickup.assignedTo ? String(pickup.assignedTo) : "";
    const reason = nextStaff && nextStaff !== previousStaff ? "assigned" : nextStaff && timeChanged ? "rescheduled" : null;
    const staffNotice = reason
      ? await tellStaff({ staffId: nextStaff, supplier: pickup.supplierId, date, time, reason })
      : null;

    await recordAudit({
      req,
      action: "update",
      module: "pickups",
      item: pickup.supplierId
        ? `${pickup.supplierId.shopName} (${pickup.supplierId.code})`
        : "[deleted supplier]",
      itemId: pickup._id.toString(),
      remarks: `Rescheduled from ${before} to ${date} at ${time}`,
    });

    const populated = await populateOne(pickup._id);
    res.status(200).json({ success: true, pickup: populated, staffNotice });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    if (error.code === 11000) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }
    res.status(500).json({ message: "We couldn't update the pickup. Please try again." });
  }
}

/* ─── DELETE A SCHEDULED PICKUP ──────────────────────────────────────── */
export async function deletePickup(req, res) {
  try {
    const pickup = await Pickup.findById(req.params.id).populate(
      "supplierId",
      "shopName code",
    );

    if (!pickup) return res.status(404).json({ message: "Pickup not found" });

    // Scheduled pickups and archived ones ("cancelled") can be deleted.
    if (!["scheduled", "cancelled"].includes(pickup.status)) {
      return res.status(400).json({
        message: "Collected or delivered pickups can't be deleted.",
      });
    }

    await pickup.deleteOne();

    await recordAudit({
      req,
      action: "delete",
      module: "pickups",
      item: pickup.supplierId
        ? `${pickup.supplierId.shopName} (${pickup.supplierId.code})`
        : "[deleted supplier]",
      itemId: pickup._id.toString(),
      remarks: `Removed pickup for ${pickup.scheduledDate} at ${pickup.scheduledTime}`,
    });

    res.status(200).json({ success: true });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't delete the pickup. Please try again." });
  }
}

/* ─── ARCHIVE / RESTORE ──────────────────────────────────────────────── */
// Archived pickups are stored with status "cancelled" and shown in the Archived table.
export async function archivePickup(req, res) {
  try {
    const pickup = await Pickup.findById(req.params.id).populate(
      "supplierId",
      "shopName code",
    );
    if (!pickup) return res.status(404).json({ message: "Pickup not found" });

    if (pickup.status !== "scheduled") {
      return res
        .status(400)
        .json({ message: "Only scheduled pickups can be archived." });
    }

    pickup.status = "cancelled";
    await pickup.save();

    await recordAudit({
      req,
      action: "archive",
      module: "pickups",
      item: pickup.supplierId
        ? `${pickup.supplierId.shopName} (${pickup.supplierId.code})`
        : "[deleted supplier]",
      itemId: pickup._id.toString(),
      remarks: `Archived pickup for ${pickup.scheduledDate} at ${pickup.scheduledTime}`,
    });

    res.status(200).json({ success: true, pickup: await populateOne(pickup._id) });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't archive the pickup. Please try again." });
  }
}

export async function restorePickup(req, res) {
  try {
    const pickup = await Pickup.findById(req.params.id).populate(
      "supplierId",
      "shopName code archivedAt",
    );
    if (!pickup) return res.status(404).json({ message: "Pickup not found" });

    if (pickup.supplierId?.archivedAt) {
      return res.status(400).json({ message: "This shop is archived. Restore the shop first." });
    }
    if (pickup.status !== "cancelled") {
      return res
        .status(400)
        .json({ message: "Only archived pickups can be restored." });
    }

    pickup.status = "scheduled";
    await pickup.save();

    await recordAudit({
      req,
      action: "restore",
      module: "pickups",
      item: pickup.supplierId
        ? `${pickup.supplierId.shopName} (${pickup.supplierId.code})`
        : "[deleted supplier]",
      itemId: pickup._id.toString(),
      remarks: `Restored pickup for ${pickup.scheduledDate} at ${pickup.scheduledTime}`,
    });

    res.status(200).json({ success: true, pickup: await populateOne(pickup._id) });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't restore the pickup. Please try again." });
  }
}

/* ─── GET SCHEDULE ───────────────────────────────────────────────────── */
export async function getSchedule(req, res) {
  try {
    const { date, scope } = req.query;
    const filter = {};

    if (scope === "past") {
      // Archived ("cancelled") pickups have their own table now.
      filter.status = "delivered";
    } else if (scope === "archived") {
      filter.status = "cancelled";
    } else {
      filter.status = { $in: ["scheduled", "collected"] };
      if (date) filter.scheduledDate = date;
    }

    const pickups = await Pickup.find(filter)
      .populate("supplierId", "shopName owner phone street barangay code")
      .populate("assignedTo", "name email")
      .populate("collectedBy", "name")
      .populate("deliveredBy", "name")
      .sort(
        scope === "past" || scope === "archived"
          ? { scheduledDate: -1, scheduledTime: -1 }
          : { scheduledDate: 1, scheduledTime: 1 }
      )
      .lean();

    const orphans = pickups.filter((p) => p.supplierId === null);
    if (orphans.length) {
      console.warn(
        `[getSchedule] ${orphans.length} pickup(s) reference a deleted supplier`
      );
      pickups.forEach((p) => {
        if (p.supplierId === null) {
          p.supplierId = { shopName: "[deleted supplier]", code: null };
        }
      });
    }

    res.status(200).json({ pickups });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't load the pickup schedule. Please try again." });
  }
}

/* ─── UPDATE STATUS ──────────────────────────────────────────────────── */
export async function updateStatus(req, res) {
  try {
    // 👇 sacks replaces weightKg
    const { status, photoUrl, sacks, notes } = req.body;
    const pickup = await Pickup.findById(req.params.id).populate("supplierId");

    if (!pickup) return res.status(404).json({ message: "Pickup not found" });

    if (!pickup.supplierId) {
      return res
        .status(400)
        .json({ message: "Supplier for this pickup no longer exists." });
    }

    // Only the two real transitions are allowed: scheduled -> collected -> delivered.
    const allowedFrom = { collected: "scheduled", delivered: "collected" };
    if (!allowedFrom[status]) {
      return res.status(400).json({ message: "Status must be 'collected' or 'delivered'." });
    }
    if (pickup.status !== allowedFrom[status]) {
      return res.status(400).json({ message: `Only a ${allowedFrom[status]} pickup can be marked ${status}.` });
    }

    const canManage = can(req.user?.role, "suppliers:edit");
    // Delivery is verified by an admin or operator, never by the staff who collected.
    if (status === "delivered" && !canManage) {
      return res.status(403).json({ message: "Only an admin or operator can verify a delivery." });
    }
    // Staff can only collect pickups assigned to them (or not assigned to anyone yet).
    if (status === "collected" && !canManage && pickup.assignedTo && String(pickup.assignedTo) !== String(req.user._id)) {
      return res.status(403).json({ message: "This pickup is assigned to another staff member." });
    }

    if (photoUrl && !isImageDataUrl(photoUrl)) {
      return res.status(400).json({ message: "The proof photo must be a JPG or PNG image." });
    }

    // Validate sacks on collection
    if (status === "collected" && (sacks == null || Number(sacks) < 0)) {
      return res
        .status(400)
        .json({ message: "Number of sacks is required to mark as collected." });
    }

    // Automatic inventory tallying on delivered
    if (status === "delivered" && pickup.status === "collected") {
      const finalSacks = Number(sacks ?? pickup.sacks ?? 0);

      // 1. Push to supplier history (sacks only)
      await Supplier.findByIdAndUpdate(pickup.supplierId._id, {
        $push: {
          history: {
            id: `H-${Date.now()}`,
            date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }), // PH calendar date
            collector: req.user?.name || "Unknown",
            sacks: finalSacks,
            grade: "A",
          },
        },
      });

      // 2. Create the inventory WeightLog (sacks, no kg)
      await WeightLog.create({
        date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }), // PH calendar date
        type: "in",
        sacks: finalSacks,
        shopId: pickup.supplierId.code,
        pickupId: pickup._id.toString(),
        photoUrl: pickup.photoUrl,
      });
    }

    pickup.status = status;
    if (status === "collected") {
      pickup.collectedBy = req.user?._id;
      pickup.collectedAt = new Date();
      if (photoUrl) pickup.photoUrl = photoUrl;
      pickup.sacks = Number(sacks); // 👈 required
      if (notes) pickup.notes = notes;
    } else if (status === "delivered") {
      pickup.deliveredBy = req.user?._id;
      pickup.deliveredAt = new Date();
    }

    await pickup.save();

    await recordAudit({
      req,
      action: status,
      module: "pickups",
      item: `${pickup.supplierId.shopName} (${pickup.supplierId.code})`,
      itemId: pickup._id.toString(),
      remarks: `Marked as ${status}${
        status === "collected" ? ` — ${pickup.sacks} sack(s)` : ""
      }`,
    });

    const populated = await populateOne(pickup._id);
    res.status(200).json({ success: true, pickup: populated });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't update the pickup status. Please try again." });
  }
}

/* ─── GET PICKUP HISTORY FOR ONE SUPPLIER ────────────────────────────── */
export async function getSupplierPickups(req, res) {
  try {
    const { supplierId } = req.params;

    const supplier = await resolveSupplier(supplierId);
    if (!supplier) {
      return res.status(404).json({ message: "Supplier not found" });
    }

    const pickups = await Pickup.find({ supplierId: supplier._id })
      .populate("supplierId", "shopName owner phone street barangay code")
      .populate("assignedTo", "name email")
      .populate("collectedBy", "name")
      .populate("deliveredBy", "name")
      .sort({ scheduledDate: -1, scheduledTime: -1 });

    res.status(200).json({ pickups });
  } catch (error) {
    console.error("🚨 PICKUP ERROR:", error);
    res.status(500).json({ message: "We couldn't load the pickup history. Please try again." });
  }
}