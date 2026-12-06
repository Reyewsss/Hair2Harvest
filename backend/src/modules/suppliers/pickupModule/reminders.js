// Pickup reminders: texts and emails the assigned staff member shortly before a pickup, and emails
// admins when one becomes overdue. Safe to run often and from more than one server: each notice is
// claimed in the database before it is sent, so it goes out once.
import { Pickup } from "./pickupModel.js";
import { User } from "../../auth/authModel.js";
import "../supplierModel.js"; // registers "Supplier" for populate
import { ADMIN_ROLES } from "../../auth/utils/permissions.js";
import { recordAudit } from "../../audit/auditController.js";
import { transporter, mailFrom } from "../../auth/mailConfig/mailConfig.js";
import { details, escapeHtml, layout, note, paragraph } from "../../../utils/emailLayout.js";
import { channelWord, notifyAssignedStaff, whenLabel } from "./notifyStaff.js";

const HOUR = 3_600_000;
const OVERDUE_AFTER_MS = 30 * 60_000;
// Older overdue pickups are left alone, so switching reminders on doesn't send a pile of old alerts.
const OVERDUE_WINDOW_MS = 48 * HOUR;

/** How long before a pickup the staff member is reminded. */
export const reminderLeadHours = () => {
  const hours = Number(process.env.PICKUP_REMINDER_HOURS);
  return hours > 0 && hours <= 48 ? hours : 2;
};

// Pickup dates and times are Philippine time (UTC+8, no daylight saving).
const startOf = (p) => new Date(`${p.scheduledDate.slice(0, 10)}T${p.scheduledTime}:00+08:00`).getTime();
const manilaDate = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
const shopLabel = (p) => `${p.supplierId.shopName} (${p.supplierId.code})`;

// True only for the one caller that gets to send this notice.
async function claim(pickup, field, key) {
  const result = await Pickup.updateOne(
    {
      _id: pickup._id,
      status: "scheduled",
      scheduledDate: pickup.scheduledDate,
      scheduledTime: pickup.scheduledTime,
      [field]: { $ne: key },
    },
    { $set: { [field]: key } },
  );
  return result.modifiedCount === 1;
}

async function remindStaff(pickup) {
  const staff = await User.findById(pickup.assignedTo).select("name firstName email phone isActive reminderChannels").lean();
  if (!staff || staff.isActive === false) return false;
  // A new date, time or assignee gets its own reminder.
  const key = `${pickup.scheduledDate} ${pickup.scheduledTime} ${pickup.assignedTo}`;
  if (!(await claim(pickup, "reminderSentFor", key))) return false;

  const result = await notifyAssignedStaff({
    staff,
    supplier: pickup.supplierId,
    date: pickup.scheduledDate,
    time: pickup.scheduledTime,
    reason: "reminder",
  });
  await recordAudit({
    action: "reminder",
    module: "pickups",
    item: shopLabel(pickup),
    itemId: String(pickup._id),
    remarks: `Reminded ${staff.name} (SMS ${channelWord(result.sms)}, email ${channelWord(result.email)})`,
  });
  return true;
}

async function emailAdmins(pickups) {
  const admins = await User.find({ role: { $in: ADMIN_ROLES }, isActive: { $ne: false } })
    .select("name firstName email")
    .lean();
  const staffIds = pickups.map((p) => p.assignedTo).filter(Boolean);
  const staff = staffIds.length ? await User.find({ _id: { $in: staffIds } }).select("name").lean() : [];
  const staffName = (id) => staff.find((s) => String(s._id) === String(id))?.name ?? "Nobody assigned";

  const rows = pickups.map((p) => ({
    shop: shopLabel(p),
    info: `${whenLabel(p.scheduledDate, p.scheduledTime)} · ${staffName(p.assignedTo)}`,
  }));
  const title = pickups.length === 1 ? "A pickup is overdue" : `${pickups.length} pickups are overdue`;
  const subject = `Hair2Harvest: ${title.charAt(0).toLowerCase()}${title.slice(1)}`;

  for (const admin of admins) {
    const first = String(admin.firstName || admin.name || "there").split(" ")[0];
    const html = layout({
      title,
      preview: rows.map((r) => r.shop).join(", "),
      body: [
        paragraph(`Hi ${escapeHtml(first)},`),
        paragraph("These pickups are past their scheduled time and haven't been marked collected:"),
        details(rows.map((r) => [r.shop, r.info])),
        note("Open the Schedule page in Hair2Harvest to reschedule or follow up."),
      ].join(""),
    });
    const text = `Hi ${first},\n\n${title}:\n${rows.map((r) => `${r.shop} - ${r.info}`).join("\n")}\n`;
    try {
      if (transporter) await transporter.sendMail({ from: mailFrom, to: admin.email, subject, html, text });
      else if (process.env.NODE_ENV === "production") throw new Error("SMTP is not configured");
      else console.log(`\n[dev] overdue email to ${admin.email}: ${subject}\n`);
    } catch (error) {
      console.error("Overdue pickup email failed:", error.message);
    }
  }
}

/** Sends whatever is due now. Returns how many reminders and overdue alerts went out. */
export async function runPickupReminders(now = Date.now()) {
  const lead = reminderLeadHours() * HOUR;
  const pickups = await Pickup.find({
    status: "scheduled",
    scheduledDate: { $gte: manilaDate(now - OVERDUE_WINDOW_MS), $lte: manilaDate(now + lead) },
  })
    .populate("supplierId", "shopName code owner phone street barangay")
    .lean();

  let reminders = 0;
  const overdue = [];
  for (const pickup of pickups) {
    if (!pickup.supplierId) continue; // the shop was deleted
    const untilStart = startOf(pickup) - now;
    if (untilStart > 0 && untilStart <= lead && pickup.assignedTo) {
      if (await remindStaff(pickup)) reminders += 1;
    } else if (-untilStart >= OVERDUE_AFTER_MS && -untilStart <= OVERDUE_WINDOW_MS) {
      const key = `${pickup.scheduledDate} ${pickup.scheduledTime}`;
      if (await claim(pickup, "overdueAlertedFor", key)) overdue.push(pickup);
    }
  }

  if (overdue.length) {
    // The audit entry is what shows in the admins' notification bell.
    for (const pickup of overdue) {
      await recordAudit({
        action: "overdue",
        module: "pickups",
        item: shopLabel(pickup),
        itemId: String(pickup._id),
        remarks: `Not collected: was due ${whenLabel(pickup.scheduledDate, pickup.scheduledTime)}`,
      });
    }
    await emailAdmins(overdue);
  }

  return { reminders, overdue: overdue.length };
}
