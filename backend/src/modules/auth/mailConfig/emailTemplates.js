import { button, codeBlock, details, escapeHtml, layout, note, paragraph } from "../../../utils/emailLayout.js";
import { describeDevice } from "../../../utils/device.js";

const copy = {
  login: {
    subject: "Your Hair2Harvest sign-in code",
    title: "Finish signing in",
    intro: "Use this code to finish signing in:",
    warning: "If you didn't ask for this, someone may know your password. Tell an administrator and change it.",
  },
  reset: {
    subject: "Your Hair2Harvest password reset code",
    title: "Reset your password",
    intro: "Use this code to reset your password:",
    warning: "If you didn't ask for this, you can ignore this email. Your password stays the same.",
  },
  "delete-account": {
    subject: "Your Hair2Harvest account deletion code",
    title: "Confirm account deletion",
    intro: "Use this code to verify the account deletion requested by an administrator:",
    warning: "If you didn't expect this request, contact an administrator immediately. Do not share this code.",
  },
};

export function failedAttemptsEmail({ name, attempts, lockoutSeconds, resetUrl, resetMinutes }) {
  const subject = "Hair2Harvest: failed sign-in attempts on your account";
  const rows = attempts.map((a) => ({
    when: new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Manila" }),
    device: describeDevice(a.userAgent),
  }));
  const resetText = resetUrl
    ? `\n\nReset your password (works once, expires in ${resetMinutes} minutes):\n${resetUrl}`
    : "";
  const html = layout({
    title: "Your account is temporarily locked",
    preview: `${rows.length} failed sign-in attempts on your account.`,
    body: [
      paragraph(`Hi ${escapeHtml(name)},`),
      paragraph(
        `There were <strong>${rows.length} failed attempts</strong> to sign in to your account. Sign-in is locked for <strong>${lockoutSeconds} seconds</strong>.`,
      ),
      details(rows.map((r) => [r.when, r.device])),
      resetUrl
        ? paragraph(`You can set a new password now. The link works once and expires in ${resetMinutes} minutes.`) +
          button(resetUrl, "Reset my password")
        : "",
      note("If this was you, wait and try again. If not, someone may be guessing your password: change it and tell an administrator."),
    ].join(""),
  });
  const text = `Hi ${name},

${rows.length} failed sign-in attempts. Sign-in is locked for ${lockoutSeconds} seconds.

${rows
    .map((r) => `${r.when} - ${r.device}`)
    .join("\n")}

If this wasn't you, change your password and tell an administrator.${resetText}`;
  return { subject, html, text };
}

export function otpEmail({ name, code, purpose, minutes }) {
  const { subject, title, intro, warning } = copy[purpose];
  const expiry = `This code expires in ${minutes} minute${minutes === 1 ? "" : "s"} and can be used once.`;
  const html = layout({
    title,
    preview: expiry,
    body: [paragraph(`Hi ${escapeHtml(name)},`), paragraph(intro), codeBlock(code, "Your code"), paragraph(expiry), note(warning)].join(""),
  });
  const text = `Hi ${name},\n\n${intro} ${code}\n\n${expiry}\n${warning}`;
  return { subject, html, text };
}
