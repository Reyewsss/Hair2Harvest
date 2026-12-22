import { test } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "test-jwt-secret",
  OTP_SECRET: "test-otp-secret",
  CLIENT_URL: "http://localhost:3001",
  MONGO_URI: "",
  UPSTASH_REDIS_REST_URL: "",
  UPSTASH_REDIS_REST_TOKEN: "",
});

const { AmmoniaReading, CompostBatch, SensorReading } = await import(
  "../src/modules/esp-sensor/sensorModels.js"
);
const { getLiveCompostBatches } = await import(
  "../src/modules/esp-sensor/sensorRoutes.js"
);

const query = (value) => ({
  sort() { return this; },
  select() { return this; },
  lean() { return this; },
  exec: async () => value,
});

test("initial live batch includes existing sensor history", async () => {
  const original = {
    batchFind: CompostBatch.find,
    batchCreate: CompostBatch.create,
    batchUpdateOne: CompostBatch.updateOne,
    sensorFindOne: SensorReading.findOne,
    sensorExists: SensorReading.exists,
    sensorUpdateMany: SensorReading.updateMany,
    ammoniaFindOne: AmmoniaReading.findOne,
    ammoniaExists: AmmoniaReading.exists,
    ammoniaUpdateMany: AmmoniaReading.updateMany,
  };
  const earliest = new Date("2026-01-03T08:00:00.000Z");
  const savedBatch = {
    _id: "batch-reference",
    name: "CURING-TESTING-A",
    startedAt: new Date(),
    endedAt: null,
    active: true,
    createdBy: "creator-reference",
  };
  let batchExists = false;
  const batchUpdates = [];
  const readingUpdates = [];

  CompostBatch.find = () => query(batchExists ? [savedBatch] : []);
  CompostBatch.create = async (input) => {
    Object.assign(savedBatch, input);
    batchExists = true;
    return savedBatch;
  };
  CompostBatch.updateOne = (filter, update) => ({
    exec: async () => {
      batchUpdates.push({ filter, update });
      return {};
    },
  });
  SensorReading.findOne = () => query({ timestamp: earliest });
  AmmoniaReading.findOne = () => query(null);
  SensorReading.exists = async () => true;
  AmmoniaReading.exists = async () => false;
  SensorReading.updateMany = (filter, update) => ({
    exec: async () => {
      readingUpdates.push({ model: "sensor", filter, update });
      return {};
    },
  });
  AmmoniaReading.updateMany = (filter, update) => ({
    exec: async () => {
      readingUpdates.push({ model: "ammonia", filter, update });
      return {};
    },
  });

  try {
    const batches = await getLiveCompostBatches(
      { _id: "creator-reference", role: "superadmin" },
      "ESP32-001",
    );

    assert.equal(batches.length, 1);
    assert.equal(batches[0].name, "CURING-TESTING-A");
    assert.equal(batches[0].active, true);
    assert.equal(new Date(batches[0].startedAt).getTime(), earliest.getTime());
    assert.equal(batchUpdates.length, 0);
    assert.deepEqual(readingUpdates.map(({ model }) => model), ["sensor", "ammonia"]);
    assert.ok(readingUpdates.every(({ update }) => update.$set.compostBatchId === savedBatch._id));
  } finally {
    CompostBatch.find = original.batchFind;
    CompostBatch.create = original.batchCreate;
    CompostBatch.updateOne = original.batchUpdateOne;
    SensorReading.findOne = original.sensorFindOne;
    SensorReading.exists = original.sensorExists;
    SensorReading.updateMany = original.sensorUpdateMany;
    AmmoniaReading.findOne = original.ammoniaFindOne;
    AmmoniaReading.exists = original.ammoniaExists;
    AmmoniaReading.updateMany = original.ammoniaUpdateMany;
  }
});
