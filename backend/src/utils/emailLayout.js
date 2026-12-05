// One look for every Hair2Harvest email: the website's Poppins font and olive/cream palette.
// Email apps ignore most CSS, so this uses tables and inline styles. Apps that don't load web
// fonts (Gmail and Outlook among them) fall back to the next font in FONT.

export const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const FONT = "'Poppins','Segoe UI',Helvetica,Arial,sans-serif";
const FONT_URL = "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap";
const COLOR = {
  olive: "#41431B",
  sage: "#AEB784",
  sand: "#E3DBBB",
  cream: "#F8F3E1",
  page: "#F4F1E6",
  muted: "#6F7155",
};

/* ── Building blocks. Callers pass plain text; escaping happens here unless named "html". ── */

export const paragraph = (html) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:14px;line-height:1.7;color:${COLOR.olive}">${html}</p>`;

export const note = (html) =>
  `<p style="margin:20px 0 0;font-family:${FONT};font-size:12px;line-height:1.7;color:${COLOR.muted}">${html}</p>`;

/** A large code (OTP, shop code) in its own panel. */
export const codeBlock = (code, label) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px">
  <tr><td align="center" style="background:${COLOR.cream};border:1px solid ${COLOR.sand};border-radius:12px;padding:20px 12px">
    <div style="font-family:${FONT};font-size:11px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;color:${COLOR.muted}">${escapeHtml(label)}</div>
    <div style="margin-top:6px;font-family:${FONT};font-size:32px;font-weight:700;letter-spacing:6px;color:${COLOR.olive}">${escapeHtml(code)}</div>
  </td></tr>
</table>`;

/** Label/value rows. Rows with an empty value are left out. */
export const details = (rows) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;border:1px solid ${COLOR.sand};border-radius:12px;border-collapse:separate">
  ${rows
    .filter(([, value]) => value)
    .map(
      ([label, value], i) => `<tr>
    <td valign="top" style="padding:10px 16px;width:35%;font-family:${FONT};font-size:12px;color:${COLOR.muted};${i ? `border-top:1px solid ${COLOR.sand}` : ""}">${escapeHtml(label)}</td>
    <td valign="top" style="padding:10px 16px 10px 0;font-family:${FONT};font-size:13px;font-weight:500;color:${COLOR.olive};word-break:break-word;${i ? `border-top:1px solid ${COLOR.sand}` : ""}">${escapeHtml(value)}</td>
  </tr>`,
    )
    .join("")}
</table>`;

/** A main call-to-action, with the address written out in case the button doesn't work. */
export const button = (url, label) => `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px auto 12px">
  <tr><td align="center" bgcolor="${COLOR.olive}" style="border-radius:8px">
    <a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:14px;font-weight:600;color:${COLOR.cream};text-decoration:none">${escapeHtml(label)}</a>
  </td></tr>
</table>
<p style="margin:0 0 16px;font-family:${FONT};font-size:11px;line-height:1.6;color:${COLOR.muted};text-align:center">Button not working? Copy this address into your browser:<br><a href="${escapeHtml(url)}" style="color:${COLOR.muted};word-break:break-all">${escapeHtml(url)}</a></p>`;

/**
 * Wraps the content in the branded frame.
 * `preview` is the line shown beside the subject in the inbox list.
 */
export const layout = ({ title, preview, body }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<link href="${FONT_URL}" rel="stylesheet">
<style>@import url('${FONT_URL}');</style>
</head>
<body style="margin:0;padding:0;background:${COLOR.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.page}">
  <tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid ${COLOR.sand};border-radius:16px;overflow:hidden">
      <tr><td align="center" style="background:${COLOR.olive};padding:22px 24px;border-bottom:4px solid ${COLOR.sage}">
        <span style="font-family:${FONT};font-size:20px;font-weight:700;color:${COLOR.cream}">Hair2Harvest</span>
      </td></tr>
      <tr><td style="padding:32px 28px">
        <h1 style="margin:0 0 20px;font-family:${FONT};font-size:19px;font-weight:600;line-height:1.4;color:${COLOR.olive}">${escapeHtml(title)}</h1>
        ${body}
      </td></tr>
      <tr><td align="center" style="background:${COLOR.cream};padding:18px 24px">
        <span style="font-family:${FONT};font-size:11px;line-height:1.7;color:${COLOR.muted}">Hair2Harvest &middot; Turning hair waste into compost</span>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
