import mongoose from "mongoose";
import Supplier from "./supplierModel.js";
import { Pickup } from "./pickupModule/pickupModel.js";
import { recordAudit } from "../audit/auditController.js";
import { geocodeAddress } from "./utils/geocode.js";
import { sendSms } from "./utils/sms.js";
import { checkEmail } from "../auth/utils/emailCheck.js";
import { saveConsentDocument, openConsentDocument, deleteConsentDocument } from "./uploadConfig.js";
// 👇 NEW: registration welcome email
import { sendMail } from "./mailConfig/email.js";
import { supplierRegisteredEmail } from "./mailConfig/emailTemplate.js";

export const TARGET_BARANGAY = "Barangay Novaliches Proper";
const CONSENT_VERSION = "v1.0-2025-01";
const ARCHIVED_MESSAGE = "This shop is archived. Restore it first.";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const findSupplier = (identifier) =>
  Supplier.findOne(
    mongoose.isValidObjectId(identifier)
      ? { $or: [{ code: identifier }, { _id: identifier }] }
      : { code: identifier },
  ).populate("reviewedBy", "name");

// The form sends the pin shown on its map (auto-located or dragged) with
// pinManuallySet = "true". Only without one does the server geocode the street itself.
// The map pin is optional. "noPin" = register/save the shop without any map location.
const wantsNoPin = (body) => body.noPin === "true" || body.noPin === true;

function getManualPin(body) {
  const lat = parseFloat(body.lat);
  const lng = parseFloat(body.lng);
  const pinManuallySet = body.pinManuallySet === "true";
  return pinManuallySet && Number.isFinite(lat) && Number.isFinite(lng)
    ? { lat, lng }
    : null;
}

// Same box as the maps (PH_BOUNDS in the frontend).
const inPhilippines = ({ lat, lng }) => lat >= 4.2 && lat <= 21.3 && lng >= 116.7 && lng <= 127.0;
const OUTSIDE_PH_MESSAGE = "The map pin must be inside the Philippines.";

/* ─── LIST / GET ─────────────────────────────────────────────────────── */

// Contributor pages use these mutually exclusive buckets. The frontend maps
// backend status "approved" -> Enrolled and "pending" -> Candidate.
const CATEGORY_FILTERS = {
  enrolled: { status: "approved", archivedAt: null },
  candidates: { status: "pending", archivedAt: null },
  rejected: { status: "rejected", archivedAt: null },
  archived: { archivedAt: { $ne: null } },
};

const categoryFilter = (category) => CATEGORY_FILTERS[category] ?? {};

export async function listSuppliers(req, res) {
  try {
    const { search, status, category, barangay, frequency, page = 1, limit = 100 } = req.query;
    const filter = { ...categoryFilter(category) };

    if (status) filter.status = status;
    if (barangay) filter.barangay = barangay;
    if (frequency) filter.pickupFrequency = frequency;
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { shopName: pattern },
        { owner: pattern },
        { firstName: pattern },
        { lastName: pattern },
        { email: pattern },
        { street: pattern },
        { unit: pattern },
        { code: pattern },
      ];
    }

    const perPage = Math.min(Number(limit) || 100, 200);
    const [suppliers, total] = await Promise.all([
      Supplier.find(filter)
        .populate("reviewedBy", "name")
        .sort({ code: 1 })
        .skip((Number(page) - 1) * perPage)
        .limit(perPage)
        .lean(),
      Supplier.countDocuments(filter),
    ]);

    res.status(200).json({ success: true, total, page: Number(page), suppliers });
  } catch (error) {
    console.error("Error listing suppliers:", error);
    res.status(500).json({ success: false, message: "We couldn't load the shops. Please try again." });
  }
}

/** Sidebar badges: one cheap query per Contributor bucket. */
export async function supplierCounts(_req, res) {
  try {
    const entries = Object.entries(CATEGORY_FILTERS);
    const values = await Promise.all(
      entries.map(([, filter]) => Supplier.countDocuments(filter)),
    );
    const counts = Object.fromEntries(entries.map(([key], i) => [key, values[i]]));
    res.status(200).json({ success: true, counts });
  } catch (error) {
    console.error("Error counting suppliers:", error);
    res.status(500).json({ success: false, message: "We couldn't count the shops." });
  }
}

/** Streams a supplier's signed consent PDF. Requires login (router uses verifyToken). */
export async function getConsentDocument(req, res) {
  try {
    const supplier = await findSupplier(req.params.id);
    const stored = supplier?.consent?.document;
    const stream = stored ? await openConsentDocument(stored) : null;
    if (!stream) {
      return res.status(404).json({ success: false, message: "Consent document not found" });
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="consent-${supplier.code || supplier._id}.pdf"`);
    res.setHeader("Cache-Control", "private, no-store");
    stream.on("error", (error) => {
      console.error("Error streaming consent document:", error);
      res.destroy(error);
    });
    stream.pipe(res);
  } catch (error) {
    console.error("Error fetching consent document:", error);
    res.status(500).json({ success: false, message: "We couldn't open the consent form. Please try again." });
  }
}

export async function getSupplier(req, res) {
  try {
    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    res.status(200).json({ success: true, supplier });
  } catch (error) {
    console.error("Error fetching supplier:", error);
    res.status(500).json({ success: false, message: "We couldn't load this shop. Please try again." });
  }
}

/* ─── CREATE ─────────────────────────────────────────────────────────── */

export async function createSupplier(req, res) {
  try {
    const {
      shopName,
      firstName,
      lastName,
      phone,
      email,
      street,
      unit,
      operatingHours,
      pickupFrequency,
      weeklyVolumeKg,
      registrationSource,
      consentAgreedBy,
    } = req.body;

    // 👇 Validate both first and last name
    if (!firstName?.trim() || !lastName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Both first name and last name are required.",
      });
    }

    if (!shopName || !phone || !street) {
      return res.status(400).json({
        success: false,
        message: "Shop name, phone and street are required",
      });
    }

    // Email is optional, but if one is given it has to look like an email.
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    const emailProblem = cleanEmail ? await checkEmail(cleanEmail) : null;
    if (emailProblem) {
      return res.status(400).json({ success: false, message: emailProblem });
    }

    if (!["admin", "self", "web"].includes(registrationSource)) {
      return res.status(400).json({
        success: false,
        message: "registrationSource must be 'admin', 'self', or 'web'",
      });
    }

    if (!consentAgreedBy || !String(consentAgreedBy).trim()) {
      return res.status(400).json({
        success: false,
        message: "Consent is required before registration can complete",
      });
    }

    const hasFile = !!req.file;
    if (registrationSource === "admin" && !hasFile) {
      return res.status(400).json({
        success: false,
        message: "Admin registration requires the signed consent PDF",
      });
    }

    const noPin = wantsNoPin(req.body);
    const manualPin = noPin ? null : getManualPin(req.body);
    if (manualPin && !inPhilippines(manualPin)) {
      return res.status(400).json({ success: false, message: OUTSIDE_PH_MESSAGE });
    }
    const geo = noPin ? {} : (manualPin ?? (await geocodeAddress({ street, unit })));

    const last = await Supplier.findOne().sort({ code: -1 }).select("code");
    const nextNumber = last ? Number(last.code.split("-")[1]) + 1 : 1;
    const status = registrationSource === "admin" ? "approved" : "pending";

    const supplier = await Supplier.create({
      code: `S-${String(nextNumber).padStart(2, "0")}`,
      shopCode: `BBY-${String(100 + nextNumber).padStart(4, "0")}`,
      shopName,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      owner: `${firstName.trim()} ${lastName.trim()}`, // 👈 Sync owner
      phone,
      email: cleanEmail || undefined,
      barangay: TARGET_BARANGAY,
      street: street.trim(),
      unit: unit?.trim() || undefined,
      lat: geo.lat,
      lng: geo.lng,
      pinApproximate: manualPin || noPin ? false : Boolean(geo.approximate),
      operatingHours: JSON.parse(
        operatingHours || '{"days":"Mon-Sat","open":"09:00","close":"18:00"}',
      ),
      pickupFrequency,
      weeklyVolumeKg: Number(weeklyVolumeKg) || 0,
      status,
      registrationSource,
      consent: {
        agreed: true,
        agreedBy: String(consentAgreedBy).trim(),
        agreedAt: new Date(),
        version: CONSENT_VERSION,
        document: hasFile ? await saveConsentDocument(req.file) : undefined,
      },
    });

    // 👇 NEW: send welcome email to shop owner.
    //     Non-blocking — registration succeeds even if SMTP fails.
    if (supplier.email) try {
      const { subject, html, text } = supplierRegisteredEmail({
        firstName: supplier.firstName,
        shopName: supplier.shopName,
        shopCode: supplier.shopCode,
        barangay: supplier.barangay,
        consentVersion: CONSENT_VERSION,
      });
      await sendMail({ to: supplier.email, subject, html, text });
    } catch (mailErr) {
      console.error("[suppliers] registration email failed:", mailErr);
    }

    await recordAudit({
      req,
      actor: { name: consentAgreedBy, _id: req.user?._id },
      action: "create",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: `Registered via ${registrationSource}${hasFile ? " with signed PDF" : ""}${
        manualPin ? "; pin set manually" : noPin ? "; no map pin" : ""
      }; status: ${status}`,
    });

    res.status(201).json({ success: true, supplier });
  } catch (error) {
    console.error("Error creating supplier:", error);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "A shop with these details already exists." });
    }
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Some shop details are missing or invalid. Please check the form." });
    }
    res.status(500).json({ success: false, message: "We couldn't register the shop. Please try again." });
  }
}

/* ─── UPDATE ─────────────────────────────────────────────────────────── */

export async function updateSupplier(req, res) {
  try {
    const allowed = [
      "shopName",
      "firstName",
      "lastName",
      "phone",
      "email",
      "street",
      "unit",
      "operatingHours",
      "pickupFrequency",
      "weeklyVolumeKg",
    ];
    const patch = Object.fromEntries(
      Object.entries(req.body).filter(([key]) => allowed.includes(key)),
    );

    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    if (supplier.archivedAt) {
      return res.status(400).json({ success: false, message: ARCHIVED_MESSAGE });
    }

    if (patch.email !== undefined) {
      patch.email = String(patch.email ?? "").trim().toLowerCase();
      // Only re-check when the address actually changed, so old records can still be saved.
      const emailProblem =
        patch.email && patch.email !== (supplier.email ?? "") ? await checkEmail(patch.email) : null;
      if (emailProblem) {
        return res.status(400).json({ success: false, message: emailProblem });
      }
      if (!patch.email) patch.email = undefined; // cleared: the email is optional
    }

    if (typeof patch.operatingHours === "string") {
      try {
        patch.operatingHours = JSON.parse(patch.operatingHours);
      } catch {
        delete patch.operatingHours;
      }
    }

    // 👇 Re-combine owner if firstName or lastName changes
    if (patch.firstName !== undefined || patch.lastName !== undefined) {
      const fn = patch.firstName !== undefined ? patch.firstName : supplier.firstName;
      const ln = patch.lastName !== undefined ? patch.lastName : supplier.lastName;
      patch.owner = `${fn} ${ln}`.trim();
    }

    const noPin = wantsNoPin(req.body);
    const manualPin = noPin ? null : getManualPin(req.body);
    if (manualPin && !inPhilippines(manualPin)) {
      return res.status(400).json({ success: false, message: OUTSIDE_PH_MESSAGE });
    }
    let pinChangedByAdmin = false;

    if (noPin) {
      patch.lat = undefined;
      patch.lng = undefined;
      patch.pinApproximate = false;
      pinChangedByAdmin = supplier.lat !== undefined || supplier.lng !== undefined;
    } else if (manualPin) {
      patch.lat = manualPin.lat;
      patch.lng = manualPin.lng;
      patch.pinApproximate = false;
      pinChangedByAdmin = true;
    } else {
      const addressChanged =
        (patch.street !== undefined && patch.street !== supplier.street) ||
        (patch.unit !== undefined && patch.unit !== supplier.unit);

      if (addressChanged) {
        const geo = await geocodeAddress({
          street: patch.street ?? supplier.street,
          unit: patch.unit ?? supplier.unit,
        });
        patch.lat = geo.lat;
        patch.lng = geo.lng;
        patch.pinApproximate = Boolean(geo.approximate);
      }
    }

    const changed = [];
    for (const key of Object.keys(patch)) {
      if (JSON.stringify(supplier[key]) !== JSON.stringify(patch[key])) {
        changed.push(key);
      }
    }
    if (pinChangedByAdmin && !changed.includes("pin")) changed.push("pin");

    Object.assign(supplier, patch);
    supplier.barangay = TARGET_BARANGAY;
    await supplier.save();

    await recordAudit({
      req,
      action: "update",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: changed.length
        ? `Changed: ${changed.join(", ")}`
        : "Saved without field changes",
    });

    res.status(200).json({ success: true, supplier });
  } catch (error) {
    console.error("Error updating supplier:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Some shop details are missing or invalid. Please check the form." });
    }
    res.status(500).json({ success: false, message: "We couldn't save the shop details. Please try again." });
  }
}

/* ─── REVIEW ─────────────────────────────────────────────────────────── */

export async function reviewSupplier(req, res) {
  try {
    const { status, remarks } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected",
      });
    }
    if (status === "rejected" && !remarks?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Remarks are required to reject a shop",
      });
    }

    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    if (supplier.archivedAt) {
      return res.status(400).json({ success: false, message: ARCHIVED_MESSAGE });
    }

    if (supplier.registrationSource === "admin") {
      return res.status(400).json({
        success: false,
        message: "Admin-registered shops are already verified",
      });
    }

    // Write only the review fields. supplier.save() would re-validate the whole record, and shops
    // that arrive from the website can be missing firstName/lastName, which blocked approval.
    const cleanRemarks = remarks?.trim() || undefined;
    await Supplier.updateOne(
      { _id: supplier._id },
      {
        $set: {
          status,
          reviewedAt: new Date(),
          reviewedBy: req.user?._id ?? req.userId,
          ...(cleanRemarks ? { remarks: cleanRemarks } : {}),
        },
        ...(cleanRemarks ? {} : { $unset: { remarks: "" } }),
      },
    );
    const reviewed = await findSupplier(String(supplier._id));

    await recordAudit({
      req,
      action: status === "approved" ? "approve" : "reject",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: remarks?.trim() || (status === "approved" ? "Approved" : "Rejected"),
    });

    res.status(200).json({ success: true, supplier: reviewed });
  } catch (error) {
    console.error("Error reviewing supplier:", error);
    res.status(500).json({ success: false, message: "We couldn't save the review. Please try again." });
  }
}

/* ─── ARCHIVE / RESTORE ──────────────────────────────────────────────── */

export async function archiveSupplier(req, res) {
  try {
    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    if (supplier.archivedAt) {
      return res.status(400).json({ success: false, message: "This shop is already archived." });
    }

    // updateOne, not save(): website shops can lack fields that full validation requires.
    await Supplier.updateOne(
      { _id: supplier._id },
      { $set: { archivedAt: new Date(), archivedBy: req.user?._id } },
    );
    // Nobody should be sent to an archived shop: its upcoming pickups move to Archived too.
    const { modifiedCount } = await Pickup.updateMany(
      { supplierId: supplier._id, status: "scheduled" },
      { $set: { status: "cancelled" } },
    );

    await recordAudit({
      req,
      action: "archive",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: `Supplier archived${modifiedCount ? `; ${modifiedCount} scheduled pickup(s) archived` : ""}`,
    });

    res.status(200).json({
      success: true,
      supplier: await findSupplier(String(supplier._id)),
      archivedPickups: modifiedCount,
    });
  } catch (error) {
    console.error("Error archiving supplier:", error);
    res.status(500).json({ success: false, message: "We couldn't archive the shop. Please try again." });
  }
}

export async function restoreSupplier(req, res) {
  try {
    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    if (!supplier.archivedAt) {
      return res.status(400).json({ success: false, message: "This shop isn't archived." });
    }

    await Supplier.updateOne(
      { _id: supplier._id },
      { $unset: { archivedAt: "", archivedBy: "" } },
    );

    await recordAudit({
      req,
      action: "restore",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: "Supplier restored from archive",
    });

    res.status(200).json({ success: true, supplier: await findSupplier(String(supplier._id)) });
  } catch (error) {
    console.error("Error restoring supplier:", error);
    res.status(500).json({ success: false, message: "We couldn't restore the shop. Please try again." });
  }
}

/* ─── DELETE ─────────────────────────────────────────────────────────── */
// Permanent, and only for shops that are already archived.

export async function deleteSupplier(req, res) {
  try {
    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }

    if (!supplier.archivedAt) {
      return res.status(400).json({ success: false, message: "Archive this shop before deleting it." });
    }

    const snapshot = {
      shopName: supplier.shopName,
      code: supplier.code,
      id: supplier._id.toString(),
    };

    if (supplier.consent?.document) {
      await deleteConsentDocument(supplier.consent.document);
    }

    await Supplier.deleteOne({ _id: supplier._id });

    await recordAudit({
      req,
      action: "delete",
      module: "suppliers",
      item: `${snapshot.shopName} (${snapshot.code})`,
      itemId: snapshot.id,
      remarks: "Supplier permanently deleted",
    });

    res.status(200).json({ success: true, message: "Supplier deleted" });
  } catch (error) {
    console.error("Error deleting supplier:", error);
    res.status(500).json({ success: false, message: "We couldn't delete the shop. Please try again." });
  }
}

/* ─── SEND REMINDER ──────────────────────────────────────────────────── */

export async function sendReminder(req, res) {
  try {
    const { message } = req.body;
    if (!message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message body is required",
      });
    }

    const supplier = await findSupplier(req.params.id);
    if (!supplier) {
      return res.status(404).json({ success: false, message: "Supplier not found" });
    }
    if (supplier.archivedAt) {
      return res.status(400).json({ success: false, message: ARCHIVED_MESSAGE });
    }

    if (supplier.status !== "approved") {
      return res.status(400).json({
        success: false,
        message: "Only approved (enrolled) shops can receive reminders",
      });
    }

    const result = await sendSms(supplier.phone, message.trim());

    if (!result.success) {
      return res.status(502).json({
        success: false,
        message: result.error || "SMS gateway failed",
      });
    }

    supplier.lastReminder = {
      at: new Date().toISOString(),
      message: message.trim(),
    };
    await supplier.save();

    await recordAudit({
      req,
      action: "reminder",
      module: "suppliers",
      item: `${supplier.shopName} (${supplier.code})`,
      itemId: supplier._id.toString(),
      remarks: `SMS reminder sent to ${supplier.phone}`,
    });

    res.status(200).json({
      success: true,
      smsBatchId: result.smsBatchId,
      message: "Reminder sent",
    });
  } catch (error) {
    console.error("Error sending reminder:", error);
    res.status(500).json({ success: false, message: "We couldn't send the reminder. Please try again." });
  }
}