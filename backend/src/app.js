import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { connectDB } from "./config/db.js";
import { rateLimit } from "./middleware/rateLimiter.js";
import authRoutes from "./modules/auth/authRoutes.js";
import accountsRoutes from "./modules/accounts/accountsRoutes.js";
import supplierRoutes from "./modules/suppliers/supplierRoutes.js";
import auditRoutes from "./modules/audit/auditRoutes.js"; 
import overviewRoutes from "./modules/overview/overviewRoutes.js";
import inventoryRoutes from "./modules/inventory/inventoryRoutes.js";
import securityRoutes from "./modules/security/securityRoutes.js";
import cronRoutes from "./modules/cron/cronRoutes.js";
import sensorRoutes from "./modules/esp-sensor/sensorRoutes.js";
import reportRoutes from "./modules/reports/reportRoutes.js";
import { refreshSettings } from "./modules/security/securitySettings.js";

for (const name of ["JWT_SECRET", "OTP_SECRET", "CLIENT_URL"]) {
  if (!process.env[name]) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
}

const app = express();
app.set("trust proxy", 1); // so rate limiting sees the real client IP behind a proxy

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL.split(",").map((o) => o.trim()), credentials: true }));
// Collection photos arrive as base64 JSON (~200-500 KB after client-side compression), so this one
// route gets a larger limit; Vercel caps request bodies at 4.5 MB. It must run before the global parser.
app.use("/api/suppliers/pickups/:id/status", express.json({ limit: "3mb" }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use("/api", rateLimit);
app.get("/api/health", (_req, res) => res.json({ ok: true })); // no DB needed

// Connect lazily so the same app works as a long-running server and as a Vercel function.
// connectDB caches the connection, so warm invocations reuse it.
app.use("/api", async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Load the admin-configured security settings (cached for a few seconds) before any route runs.
app.use("/api", async (_req, _res, next) => {
  try {
    await refreshSettings();
  } catch (error) {
    console.error("Security settings load error:", error.message); // keep serving with the last known values
  }
  next();
});

app.use("/api/auth", authRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/accounts", accountsRoutes);
app.use("/api/suppliers", supplierRoutes); 
app.use("/api/audit", auditRoutes);
app.use("/api/overview", overviewRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/cron", cronRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api", sensorRoutes);

app.use((_req, res) => res.status(404).json({ message: "Not found" }));

// Errors from async handlers arrive here through asyncHandler.
// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: "Something went wrong. Please try again." });
});

export default app;
