import { codeBlock, details, escapeHtml, layout, note, paragraph } from "../../../utils/emailLayout.js";

export function supplierRegisteredEmail({
  firstName,
  shopName,
  shopCode,
  barangay,
  consentVersion,
}) {
  const subject = `Welcome to Hair2Harvest — ${shopName} is registered`;

  const html = layout({
    title: "Welcome to Hair2Harvest",
    preview: `${shopName} is now registered. Shop code: ${shopCode}`,
    body: [
      paragraph(`Hi ${escapeHtml(firstName)},`),
      paragraph(
        `Welcome aboard! <strong>${escapeHtml(shopName)}</strong> is now registered as a hair waste contributor in ${escapeHtml(barangay)}.`,
      ),
      codeBlock(shopCode, "Your shop code"),
      details([["Consent version", consentVersion]]),
      paragraph("Our team will contact you to confirm your pickup schedule. Please keep your consent PDF on file, as it's required for compliance."),
      paragraph("Thank you for helping us turn hair waste into compost.<br>The Hair2Harvest Team"),
      note("If you didn't expect this email, tell an administrator so we can correct the registration."),
    ].join(""),
  });

  const text = `Hi ${firstName},

Welcome to Hair2Harvest! ${shopName} is now registered as a hair waste contributor in ${barangay}.

Shop code: ${shopCode}
Consent version: ${consentVersion}

Our team will contact you to confirm your pickup schedule. Please keep your consent PDF on file.
If you didn't expect this email, tell an administrator.

— The Hair2Harvest Team`;

  return { subject, html, text };
}