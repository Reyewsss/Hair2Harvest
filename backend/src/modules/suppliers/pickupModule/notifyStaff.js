// Tells an assigned staff member about a pickup by SMS and email.
// Never throws: a failed channel is reported back so the UI can say which one didn't go out.
import { transporter, mailFrom } from "../../auth/mailConfig/mailConfig.js";
import { sendSms } from "../utils/sms.js";
import { details, escapeHtml, layout, note, paragraph } from "../../../utils/emailLayout.js";

const timeLabel = (hhmm) => {
  const [h, m] = String(hhmm ?? "").split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return String(hhmm ?? "");
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

const dateLabel = (ymd) => {
  const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? String(ymd)
    : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
};

/** "Mon, Dec 7, 2026 at 2:30 PM" */
/** "sent", "failed", or "off" when the person chose not to get that kind of message. */
export const channelWord = (channel) => (channel.skipped ? "off" : channel.sent ? "sent" : "failed");

export const whenLabel = (date, time) => `${dateLabel(date)} at ${timeLabel(time)}`;

const COPY = {
  assigned: { lead: "You've been assigned a pickup", title: "New pickup assigned" },
  rescheduled: { lead: "Your pickup was rescheduled", title: "Pickup rescheduled" },
  reminder: { lead: "Reminder: you have a pickup coming up", title: "Upcoming pickup" },
};

function buildMessages({ staff, supplier, date, time, reason }) {
  const when = whenLabel(date, time);
  const where = [supplier.street, supplier.barangay].filter(Boolean).join(", ");
  const { lead, title } = COPY[reason] ?? COPY.assigned;
  const first = String(staff.firstName || staff.name || "there").split(" ")[0];

  const sms = `Hair2Harvest: ${lead} - ${supplier.shopName}${where ? ` (${where})` : ""} on ${when}.${
    supplier.phone ? ` Shop contact: ${supplier.phone}.` : ""
  }`;

  const subject = `${title}: ${supplier.shopName}, ${dateLabel(date)}`;
  const html = layout({
    title,
    preview: `${supplier.shopName} on ${when}`,
    body: [
      paragraph(`Hi ${escapeHtml(first)},`),
      paragraph(`${escapeHtml(lead)}:`),
      details([
        ["Shop", supplier.shopName],
        ["When", when],
        ["Address", where],
        ["Owner", supplier.owner],
        ["Contact", supplier.phone],
      ]),
      note("Open Hair2Harvest to see your full schedule."),
    ].join(""),
  });
  const text = `Hi ${first},\n\n${lead}:\nShop: ${supplier.shopName}\nWhen: ${when}${where ? `\nAddress: ${where}` : ""}${
    supplier.phone ? `\nContact: ${supplier.phone}` : ""
  }\n`;
  return { sms, subject, html, text };
}

/**
 * @param {{ staff: object, supplier: object, date: string, time: string, reason: "assigned"|"rescheduled"|"reminder" }} input
 * @returns {Promise<{ sms: { sent: boolean, skipped?: boolean, error?: string }, email: { sent: boolean, skipped?: boolean, error?: string } }>}
 */
export async function notifyAssignedStaff(input) {
  const { staff } = input;
  const { sms, subject, html, text } = buildMessages(input);
  const result = { sms: { sent: false }, email: { sent: false } };

  // Each person chooses SMS, email or both. Missing means on, for accounts that never chose.
  const wants = (channel) => staff.reminderChannels?.[channel] !== false;

  // SMS
  if (!wants("sms")) {
    result.sms = { sent: false, skipped: true };
  } else if (!staff.phone) {
    result.sms.error = "No phone number on file for this staff member";
  } else {
    const r = await sendSms(staff.phone, sms);
    result.sms = r.success ? { sent: true } : { sent: false, error: r.error };
  }

  // Email
  try {
    const to = staff.email;
    if (!wants("email")) {
      result.email = { sent: false, skipped: true };
    } else if (!to) {
      result.email.error = "No email on file for this staff member";
    } else if (!transporter) {
      if (process.env.NODE_ENV === "production") throw new Error("SMTP is not configured");
      console.log(`\n[dev] pickup email to ${to}: ${subject}\n`);
      result.email = { sent: true };
    } else {
      await transporter.sendMail({ from: mailFrom, to, subject, html, text });
      result.email = { sent: true };
    }
  } catch (error) {
    console.error("Staff pickup email failed:", error.message);
    result.email = { sent: false, error: error.message };
  }

  return result;
}
