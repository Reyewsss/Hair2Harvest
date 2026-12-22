// Report data that the existing list endpoints cannot provide efficiently
// (for example, every ESP32 reading in a date range instead of 10 per page).
import { AmmoniaReading, SensorReading } from "../esp-sensor/sensorModels.js";

// A report never needs more than this many rows in the table; the summary
// averages are still computed over every matching reading.
const MAX_READINGS = 5000;

const parseDate = (value, name) => {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Object.assign(new Error(`${name} must be a valid date in YYYY-MM-DD format.`), { status: 400 });
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw Object.assign(new Error(`${name} must be a valid date in YYYY-MM-DD format.`), { status: 400 });
  }
  return date;
};

const round = (value) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

export async function sensorReport(req, res) {
  try {
    const deviceId = process.env.DEVICE_ID || "ESP32-001";
    const startDate = parseDate(req.query.startDate, "startDate");
    const endDate = parseDate(req.query.endDate, "endDate");
    if (startDate && endDate && startDate > endDate) {
      return res.status(400).json({ success: false, message: "startDate must be on or before endDate." });
    }

    const filter = { deviceId };
    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) filter.timestamp.$gte = startDate;
      if (endDate) {
        const endExclusive = new Date(endDate);
        endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
        filter.timestamp.$lt = endExclusive;
      }
    }

    const [total, readings, stats, ammoniaStats] = await Promise.all([
      SensorReading.countDocuments(filter).exec(),
      SensorReading.find(filter).sort({ timestamp: -1, _id: -1 }).limit(MAX_READINGS).lean().exec(),
      SensorReading.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            temperature: { $avg: "$temperature" },
            moisture: { $avg: "$moisture" },
            ec: { $avg: "$ec" },
            ph: { $avg: "$ph" },
            nitrogen: { $avg: "$nitrogen" },
            phosphorus: { $avg: "$phosphorus" },
            potassium: { $avg: "$potassium" },
          },
        },
      ]).exec(),
      AmmoniaReading.aggregate([{ $match: filter }, { $group: { _id: null, ammonia: { $avg: "$ammonia" } } }]).exec(),
    ]);

    const ammoniaReadings = readings.length
      ? await AmmoniaReading.find({
          deviceId,
          timestamp: { $in: readings.map((reading) => reading.timestamp) },
        })
          .select("timestamp ammonia")
          .lean()
          .exec()
      : [];
    const ammoniaByTimestamp = new Map(
      ammoniaReadings.map((reading) => [new Date(reading.timestamp).toISOString(), reading.ammonia]),
    );

    const averages = stats[0] ?? {};
    return res.status(200).json({
      success: true,
      total,
      truncated: total > readings.length,
      readings: readings.map((reading) => ({
        ...reading,
        timestamp: new Date(reading.timestamp).toISOString(),
        ammonia: ammoniaByTimestamp.get(new Date(reading.timestamp).toISOString()) ?? null,
      })),
      summary: {
        count: total,
        averages: {
          temperature: round(averages.temperature),
          moisture: round(averages.moisture),
          ec: round(averages.ec),
          ph: round(averages.ph),
          nitrogen: round(averages.nitrogen),
          phosphorus: round(averages.phosphorus),
          potassium: round(averages.potassium),
          ammonia: round(ammoniaStats[0]?.ammonia),
        },
      },
    });
  } catch (error) {
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Sensor report error:", error);
    return res.status(500).json({ success: false, message: "We couldn't build the sensor report. Please try again." });
  }
}
