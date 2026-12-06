// Local / long-running server entry. On Vercel, api/index.js serves the app instead.
import app from "./app.js";
import { connectDB } from "./config/db.js";
import { runPickupReminders } from "./modules/suppliers/pickupModule/reminders.js";

const port = Number(process.env.PORT) || 5000;

// Off unless asked for: reminders send real texts and emails. (Vercel uses /api/cron instead.)
function startPickupReminders() {
  if (process.env.PICKUP_REMINDERS !== "on") return;
  const run = () => runPickupReminders().catch((error) => console.error("Pickup reminders failed:", error.message));
  run();
  setInterval(run, 5 * 60_000);
  console.log("Pickup reminders are on (checked every 5 minutes).");
}
connectDB()
  .then(() =>
    app.listen(port, () => {
      console.log(`API listening on http://localhost:${port}`);
      startPickupReminders();
    }),
  )
  .catch((error) => {
    console.error("Could not start:", error.message);
    process.exit(1);
  });
