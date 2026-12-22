// Security checks listed on the Security document page. Run with: npm test
// Nothing real is touched: the database models are faked and email, SMS, Redis and file storage are off.
import { test } from "node:test";
import assert from "node:assert/strict";

// Set before anything is imported. Empty values stop .env from filling in the real ones.
Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "test-jwt-secret",
  OTP_SECRET: "test-otp-secret",
  CLIENT_URL: "http://localhost:3001",
  MONGO_URI: "",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  TEXTBEE_API_KEY: "",
  UPSTASH_REDIS_REST_URL: "",
  UPSTASH_REDIS_REST_TOKEN: "",
  BLOB_READ_WRITE_TOKEN: "",
  BLOB_STORE_ID: "",
  CRON_SECRET: "",
});

const jwt = (await import("jsonwebtoken")).default;
const express = (await import("express")).default;
const cookieParser = (await import("cookie-parser")).default;
const { User } = await import("../src/modules/auth/authModel.js");
const Audit = (await import("../src/modules/audit/auditModel.js")).default;
const { login, resetPassword } = await import("../src/modules/auth/authController.js");
const { UnknownAttempt } = await import("../src/modules/auth/utils/unknownAttempts.js");
const { verifyToken } = await import("../src/modules/auth/middleware/verifyToken.js");
const { requirePermission } = await import("../src/modules/auth/middleware/authorize.js");
const { generateTokenAndSetCookie, signResetToken } = await import("../src/modules/auth/utils/generateTokenAndSetCookie.js");
const { issueOtp, checkOtp } = await import("../src/modules/auth/utils/otp.js");
const { validatePassword } = await import("../src/modules/auth/utils/passwordPolicy.js");
const {
  confirmSuperAdminDeactivation,
  deleteAccount,
  purgeExpiredAccounts,
  restoreAccount,
  requestSuperAdminDeactivation,
  sendAccountDeletionOtp,
  updateAccount,
} = await import("../src/modules/accounts/accountsController.js");
const { SuperAdminDeactivationRequest } = await import("../src/modules/accounts/superAdminDeactivationModel.js");
const {
  current: currentSecuritySettings,
  DEFAULTS: SECURITY_DEFAULTS,
  validate: validateSecuritySettings,
} = await import("../src/modules/security/securitySettings.js");
const { authRateLimit } = await import("../src/middleware/rateLimiter.js");
const { contentMatches, isImageDataUrl } = await import("../src/utils/fileCheck.js");
const { escapeHtml } = await import("../src/utils/emailLayout.js");
const { transporter } = await import("../src/modules/auth/mailConfig/mailConfig.js");

assert.equal(transporter, null, "Email must be off while testing");

/* ── Fakes ── */
const audits = [];
Audit.create = async (entry) => audits.push(entry);
// Behaves like a Mongoose query: it can be awaited directly or after .select().
const query = (value) => ({ select: async () => value, then: (ok, fail) => Promise.resolve(value).then(ok, fail) });

const fakeUser = (extra = {}) => ({
  _id: "507f1f77bcf86cd799439011",
  id: "507f1f77bcf86cd799439011",
  name: "Test Person",
  email: "test@example.test",
  role: "staff",
  isActive: true,
  tokenVersion: 0,
  password: "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinval",
  save: async () => {},
  toSafeJSON() { return { id: this.id, isActive: this.isActive, deletedAt: this.deletedAt ?? null }; },
  ...extra,
});

const fakeRes = () => ({
  statusCode: 200,
  body: undefined,
  headers: {},
  cookies: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  set(name, value) { this.headers[name] = value; return this; },
  cookie(name, value, options) { this.cookies[name] = { value, options }; return this; },
});
const fakeReq = (extra = {}) => ({ body: {}, cookies: {}, params: {}, ip: "10.0.0.1", get: () => "test", ...extra });

/* ── Password guessing ── */
test("a locked account is refused before the password is checked", async () => {
  User.findOne = () => query(fakeUser({ lockUntil: new Date(Date.now() + 60_000) }));
  const res = fakeRes();
  await login(fakeReq({ body: { email: "test@example.test", password: "anything" } }), res);
  assert.equal(res.statusCode, 429);
});

test("the fifth wrong password locks the account", async () => {
  User.findOne = () => query(fakeUser());
  User.findByIdAndUpdate = () => query({ failedAttempts: 5, failedLogins: [] });
  let update;
  User.updateOne = async (_filter, change) => (update = change);
  const res = fakeRes();
  await login(fakeReq({ body: { email: "test@example.test", password: "wrong" } }), res);
  assert.equal(res.statusCode, 429);
  assert.ok(update.$set.lockUntil > new Date());
  assert.ok(audits.some((a) => a.action === "account-locked"));
});

test("sign-in answers the same for a real and an unknown email", async () => {
  const attempt = async (email) => {
    const res = fakeRes();
    await login(fakeReq({ body: { email, password: "wrong" } }), res);
    return { status: res.statusCode, body: res.body, headers: res.headers };
  };
  // Six wrong passwords each: four countdowns, the lockout, then a try while locked.
  const run = async (email) => {
    const answers = [];
    for (let i = 0; i < 6; i += 1) answers.push(await attempt(email));
    return answers;
  };

  const account = fakeUser({ failedAttempts: 0 });
  User.findOne = () => query(account);
  User.findByIdAndUpdate = () => {
    account.failedAttempts += 1;
    return query({ failedAttempts: account.failedAttempts, failedLogins: [] });
  };
  User.updateOne = async (_filter, { $set }) => Object.assign(account, $set);
  const real = await run("test@example.test");

  let record;
  User.findOne = () => query(null);
  UnknownAttempt.findById = () => ({ lean: async () => record });
  UnknownAttempt.findByIdAndUpdate = (_id) => {
    record = { _id, failedAttempts: (record?.failedAttempts ?? 0) + 1 };
    return { lean: async () => record };
  };
  UnknownAttempt.updateOne = async (_filter, { $set }) => Object.assign(record, $set);
  const unknown = await run("nobody@example.test");

  assert.deepEqual(unknown, real);
  assert.deepEqual(real.map((a) => a.status), [401, 401, 401, 401, 429, 429]);
  assert.doesNotMatch(record._id, /nobody/); // the typed email is not stored
});

test("sign-in requests are limited per minute", async () => {
  const statuses = [];
  for (let i = 0; i < 9; i += 1) {
    const req = fakeReq({ ip: "10.9.9.9", body: { email: "limit@example.test" } });
    const res = fakeRes();
    let passed = true;
    for (const check of authRateLimit) {
      if (!passed) break;
      passed = false;
      await check(req, res, () => (passed = true));
    }
    statuses.push(passed ? 200 : res.statusCode);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
});

/* ── Injection ── */
test("a database query object is not accepted as an email", async () => {
  const res = fakeRes();
  await login(fakeReq({ body: { email: { $ne: null }, password: "x" } }), res);
  assert.equal(res.statusCode, 400);
});

test("text placed in emails is escaped", () => {
  assert.equal(escapeHtml('<script>"x"</script>'), "&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
});

/* ── Passwords and codes ── */
test("weak passwords are rejected", () => {
  for (const weak of ["short1A", "alllowercase1", "NoNumbersHere"]) assert.ok(validatePassword(weak), weak);
  assert.equal(validatePassword("Str0ngPassword"), null);
});

test("the password hash is never part of normal account data", () => {
  assert.equal(User.schema.path("password").options.select, false);
  const safe = new User({ firstName: "A", lastName: "B", email: "a@example.test", password: "secret", idDocument: "uploads/x.pdf" }).toSafeJSON();
  assert.equal("password" in safe, false);
  assert.equal("idDocument" in safe, false);
});

test("a sign-in code works once", async () => {
  const user = fakeUser();
  const code = await issueOtp(user, "login");
  assert.notEqual(user.otp.hash, code); // not stored as typed
  assert.equal(await checkOtp(user, code, "login"), true);
  assert.equal(await checkOtp(user, code, "login"), false);
});

test("account deletion uses OTP and soft-deletes the account for 30 days", async () => {
  const target = fakeUser({ role: "staff" });
  let physicallyDeleted = false;
  target.deleteOne = async () => { physicallyDeleted = true; };
  User.findOne = () => query(target);
  User.countDocuments = async () => 1;
  SuperAdminDeactivationRequest.deleteOne = async () => ({});

  const sendRes = fakeRes();
  const originalLog = console.log;
  let sentCode = "";
  console.log = (message) => {
    sentCode = String(message).match(/delete-account code for .*: (\d{6})/)?.[1] ?? "";
  };
  try {
    await sendAccountDeletionOtp(fakeReq({
      user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
      params: { id: target.id },
    }), sendRes);
  } finally {
    console.log = originalLog;
  }

  assert.equal(sendRes.statusCode, 200);
  assert.match(sentCode, /^\d{6}$/);
  assert.equal(target.otp, undefined);

  const missingCodeRes = fakeRes();
  await deleteAccount(fakeReq({
    user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
    params: { id: target.id },
  }), missingCodeRes);
  assert.equal(missingCodeRes.statusCode, 400);
  assert.equal(physicallyDeleted, false);

  const wrongCodeRes = fakeRes();
  await deleteAccount(fakeReq({
    user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
    params: { id: target.id },
    body: { otp: sentCode === "000000" ? "000001" : "000000" },
  }), wrongCodeRes);
  assert.equal(wrongCodeRes.statusCode, 400);
  assert.equal(physicallyDeleted, false);

  const validCodeRes = fakeRes();
  await deleteAccount(fakeReq({
    user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
    params: { id: target.id },
    body: { otp: sentCode },
  }), validCodeRes);
  assert.equal(validCodeRes.statusCode, 200);
  assert.equal(physicallyDeleted, false);
  assert.equal(target.isActive, false);
  assert.ok(target.deletedAt instanceof Date);
  assert.equal(validCodeRes.body.account.deletedAt, target.deletedAt);
  assert.match(validCodeRes.body.message, /30 days/);
});

test("a recently deleted account can be restored", async () => {
  const target = fakeUser({
    isActive: false,
    deletedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    deletedWasActive: true,
  });
  User.findOne = () => query(target);
  const res = fakeRes();
  await restoreAccount(fakeReq({ params: { id: target.id }, user: { id: "manager" } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(target.isActive, true);
  assert.equal(target.deletedAt, null);
  assert.equal(target.deletedWasActive, null);
});

test("accounts past the 30-day window are permanently purged", async () => {
  const target = fakeUser({
    deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
  });
  let physicallyDeleted = false;
  target.deleteOne = async () => { physicallyDeleted = true; };
  User.find = async () => [target];
  SuperAdminDeactivationRequest.deleteOne = async () => ({});
  const result = await purgeExpiredAccounts();
  assert.deepEqual(result, { purged: 1, retentionDays: 30 });
  assert.equal(physicallyDeleted, true);
});

test("an expired code, or too many wrong guesses, is refused", async () => {
  const expired = fakeUser();
  const oldCode = await issueOtp(expired, "login");
  expired.otp.expiresAt = new Date(Date.now() - 1000);
  assert.equal(await checkOtp(expired, oldCode, "login"), false);

  const guessed = fakeUser();
  const code = await issueOtp(guessed, "login");
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i += 1) await checkOtp(guessed, wrong, "login");
  assert.equal(await checkOtp(guessed, code, "login"), false);
});

/* ── Sessions ── */
const session = (user) => {
  const res = fakeRes();
  generateTokenAndSetCookie(res, user);
  return res.cookies.h2h_token;
};

const checkSession = async (token, stored) => {
  User.findById = () => query(stored);
  const res = fakeRes();
  let passed = false;
  await verifyToken(fakeReq({ cookies: token ? { h2h_token: token } : {} }), res, () => (passed = true));
  return passed ? 200 : res.statusCode;
};

test("the session cookie is hidden from page scripts and not sent cross-site", () => {
  const { options } = session(fakeUser());
  assert.equal(options.httpOnly, true);
  assert.equal(options.sameSite, "lax");
});

test("sessions end on sign-out, deactivation, password change or tampering", async () => {
  const user = fakeUser();
  const { value } = session(user);
  const { jti } = jwt.decode(value);
  assert.equal(await checkSession(value, user), 200);
  assert.equal(await checkSession(undefined, user), 401);
  assert.equal(await checkSession(`${value}x`, user), 401);
  assert.equal(await checkSession(value, { ...user, isActive: false }), 401);
  assert.equal(await checkSession(value, { ...user, tokenVersion: 1 }), 401);
  assert.equal(await checkSession(value, { ...user, revokedSessions: [{ id: jti }] }), 401);
  assert.equal(await checkSession(signResetToken(user), user), 401); // a reset token is not a session
});

test("a used reset link cannot be used again", async () => {
  const user = fakeUser();
  const token = signResetToken(user);
  User.findById = () => query({ ...user, tokenVersion: 1 }); // the password has since changed
  const res = fakeRes();
  await resetPassword(fakeReq({ body: { resetToken: token, newPassword: "Str0ngPassword" } }), res);
  assert.equal(res.statusCode, 400);
});

/* ── Roles ── */
test("only administrators can manage accounts, and only a Super Admin changes security", () => {
  const allowed = (role, permission) => {
    let passed = false;
    requirePermission(permission)({ user: { role } }, fakeRes(), () => (passed = true));
    return passed;
  };
  assert.deepEqual(["superadmin", "admin", "operator", "staff"].map((r) => allowed(r, "accounts:manage")), [true, true, false, false]);
  assert.deepEqual(["superadmin", "admin", "operator", "staff"].map((r) => allowed(r, "security:manage")), [true, false, false, false]);
});

test("explicit account permissions override role defaults", () => {
  const allowed = (user, permission) => {
    let passed = false;
    requirePermission(permission)({ user }, fakeRes(), () => { passed = true; });
    return passed;
  };
  assert.equal(allowed({ role: "staff", permissions: ["inventory:edit"] }, "inventory:edit"), true);
  assert.equal(allowed({ role: "admin", permissions: [] }, "accounts:manage"), false);
  assert.equal(allowed({ role: "staff", permissions: ["accounts:view"] }, "accounts:view"), true);
  assert.equal(allowed({ role: "staff", permissions: ["accounts:view"] }, "accounts:create"), false);
  assert.equal(allowed({ role: "staff", permissions: ["accounts:view"] }, "accounts:manage"), false);
  assert.equal(allowed({ role: "staff", permissions: ["accounts:manage"] }, "accounts:documents"), true);
});

test("only Super Admins pass the permanent shop deletion route guard", async () => {
  const suppliers = (await import("../src/modules/suppliers/supplierRoutes.js")).default;
  const route = suppliers.stack.find(
    (layer) => layer.route?.path === "/:id" && layer.route.methods.delete,
  );
  assert.ok(route);
  const guard = route.route.stack[0].handle;
  const allowed = (role) => {
    let passed = false;
    const res = fakeRes();
    guard({ user: { role } }, res, () => { passed = true; });
    return { passed, status: res.statusCode };
  };
  assert.deepEqual(allowed("admin"), { passed: false, status: 403 });
  assert.deepEqual(allowed("superadmin"), { passed: true, status: 200 });
});

test("Super Admin deactivation confirmations are configurable and bounded", () => {
  assert.equal(SECURITY_DEFAULTS.superAdminDeactivationApprovals, 1);
  assert.deepEqual(validateSecuritySettings({ superAdminDeactivationApprovals: 3 }), { values: { superAdminDeactivationApprovals: 3 } });
  assert.match(validateSecuritySettings({ superAdminDeactivationApprovals: 0 }).error, /whole number from 1 to 10/);
});

test("Super Admin count limits default safely and cannot be configured inconsistently", () => {
  assert.equal(SECURITY_DEFAULTS.minimumSuperAdminCount, 3);
  assert.equal(SECURITY_DEFAULTS.maximumSuperAdminCount, 5);
  assert.deepEqual(validateSecuritySettings({ minimumSuperAdminCount: 2, maximumSuperAdminCount: 4 }), {
    values: { minimumSuperAdminCount: 2, maximumSuperAdminCount: 4 },
  });
  assert.match(validateSecuritySettings({ minimumSuperAdminCount: 6, maximumSuperAdminCount: 5 }).error, /cannot exceed the maximum/);
});

test("session duration is fixed at 5 minutes or limited to 8 hours", () => {
  assert.deepEqual(validateSecuritySettings({ sessionHours: 5, sessionInMinutes: true }), {
    values: { sessionHours: 5, sessionInMinutes: true },
  });
  assert.match(validateSecuritySettings({ sessionHours: 4, sessionInMinutes: true }).error, /exactly 5 minutes/);
  assert.match(validateSecuritySettings({ sessionHours: 9, sessionInMinutes: false }).error, /whole number from 1 to 8/);
});

test("Super Admin count limits block delete, downgrade and promotion at their thresholds", async () => {
  const settings = currentSecuritySettings();
  const previousMinimum = settings.minimumSuperAdminCount;
  const previousMaximum = settings.maximumSuperAdminCount;
  settings.minimumSuperAdminCount = 3;
  settings.maximumSuperAdminCount = 5;
  try {
    const target = fakeUser({ role: "superadmin" });
    User.findById = () => query(target);
    User.countDocuments = async (filter) => filter.isActive ? 3 : 5;

    const downgradeRes = fakeRes();
    await updateAccount(fakeReq({
      user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
      params: { id: target.id },
      body: { role: "admin" },
    }), downgradeRes);
    assert.equal(downgradeRes.statusCode, 409);
    assert.equal(target.role, "superadmin");

    const deleteRes = fakeRes();
    await deleteAccount(fakeReq({
      user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
      params: { id: target.id },
    }), deleteRes);
    assert.equal(deleteRes.statusCode, 409);

    const promotable = fakeUser({ role: "admin" });
    User.findById = () => query(promotable);
    const promoteRes = fakeRes();
    await updateAccount(fakeReq({
      user: { id: "507f1f77bcf86cd799439012", role: "superadmin" },
      params: { id: promotable.id },
      body: { role: "superadmin" },
    }), promoteRes);
    assert.equal(promoteRes.statusCode, 409);
    assert.equal(promotable.role, "admin");
  } finally {
    settings.minimumSuperAdminCount = previousMinimum;
    settings.maximumSuperAdminCount = previousMaximum;
  }
});

test("Super Admin deactivation requires a distinct active Super Admin confirmation", async () => {
  const target = fakeUser({ role: "superadmin" });
  const requesterId = "507f1f77bcf86cd799439012";
  const confirmerId = "507f1f77bcf86cd799439013";
  const secondConfirmerId = "507f1f77bcf86cd799439014";
  const settings = currentSecuritySettings();
  const previousRequired = settings.superAdminDeactivationApprovals;
  settings.superAdminDeactivationApprovals = 2;
  let pendingRequest = null;
  let availableConfirmers = 2;
  User.findById = () => query(target);
  User.countDocuments = async (filter) => {
    if (filter._id?.$nin) return availableConfirmers;
    if (filter._id?.$in) return pendingRequest?.confirmations.length ?? 0;
    if (filter.isActive) return 5;
    return pendingRequest?.confirmations.length ?? 0;
  };
  User.findOneAndUpdate = async () => {
    target.isActive = false;
    target.tokenVersion += 1;
    target.toSafeJSON = () => ({ id: target.id, role: target.role, isActive: target.isActive });
    return target;
  };
  SuperAdminDeactivationRequest.findOne = () => query(pendingRequest);
  SuperAdminDeactivationRequest.create = async (request) => {
    pendingRequest = { ...request, confirmations: [] };
    return pendingRequest;
  };
  SuperAdminDeactivationRequest.findOneAndUpdate = async (_filter, update) => {
    pendingRequest.confirmations.push(update.$addToSet.confirmations);
    return pendingRequest;
  };
  SuperAdminDeactivationRequest.deleteOne = async () => {
    pendingRequest = null;
  };

  try {
    const requestRes = fakeRes();
    await requestSuperAdminDeactivation(fakeReq({
      user: { id: requesterId, _id: requesterId, role: "superadmin" },
      params: { id: target.id },
    }), requestRes);
    assert.equal(requestRes.statusCode, 201);
    assert.equal(target.isActive, true);

    const selfConfirmRes = fakeRes();
    await confirmSuperAdminDeactivation(fakeReq({
      user: { id: requesterId, _id: requesterId, role: "superadmin" },
      params: { id: target.id },
    }), selfConfirmRes);
    assert.equal(selfConfirmRes.statusCode, 403);

    const firstConfirmRes = fakeRes();
    await confirmSuperAdminDeactivation(fakeReq({
      user: { id: confirmerId, _id: confirmerId, role: "superadmin" },
      params: { id: target.id },
    }), firstConfirmRes);
    assert.equal(firstConfirmRes.statusCode, 200);
    assert.equal(firstConfirmRes.body.deactivated, false);
    assert.equal(target.isActive, true);

    const secondConfirmRes = fakeRes();
    await confirmSuperAdminDeactivation(fakeReq({
      user: { id: secondConfirmerId, _id: secondConfirmerId, role: "superadmin" },
      params: { id: target.id },
    }), secondConfirmRes);
    assert.equal(secondConfirmRes.statusCode, 200);
    assert.equal(secondConfirmRes.body.deactivated, true);
    assert.equal(target.isActive, false);

    const directRes = fakeRes();
    target.isActive = true;
    await updateAccount(fakeReq({
      user: { id: confirmerId, _id: confirmerId, role: "superadmin" },
      params: { id: target.id },
      body: { isActive: false },
    }), directRes);
    assert.equal(directRes.statusCode, 409);

    const promoted = fakeUser({ role: "admin" });
    User.findById = () => query(promoted);
    const combinedRes = fakeRes();
    await updateAccount(fakeReq({
      user: { id: confirmerId, _id: confirmerId, role: "superadmin" },
      params: { id: promoted.id },
      body: { role: "superadmin", isActive: false },
    }), combinedRes);
    assert.equal(combinedRes.statusCode, 409);
    assert.equal(promoted.role, "admin");
    assert.equal(promoted.isActive, true);
  } finally {
    settings.superAdminDeactivationApprovals = previousRequired;
  }
});

test("an Admin can manage a Super Admin but cannot change their role", async () => {
  const target = fakeUser({ role: "superadmin" });
  User.findById = () => query(target);
  User.countDocuments = async (filter) => filter._id?.$ne ? 2 : filter.isActive ? 4 : 2;
  const admin = { id: "other", role: "admin" };
  const roleRes = fakeRes();
  await updateAccount(fakeReq({ user: admin, params: { id: target.id }, body: { role: "staff" } }), roleRes);
  assert.equal(roleRes.statusCode, 403);
  assert.equal(target.role, "superadmin");

  const updateRes = fakeRes();
  await updateAccount(fakeReq({ user: admin, params: { id: target.id }, body: { isActive: false } }), updateRes);
  assert.equal(updateRes.statusCode, 409);
  assert.equal(target.isActive, true);

  const detailsRes = fakeRes();
  await updateAccount(fakeReq({ user: admin, params: { id: target.id }, body: { name: "Updated Person" } }), detailsRes);
  assert.equal(detailsRes.statusCode, 200);
  assert.equal(target.isActive, true);
  assert.equal(target.firstName, "Updated");

  target.deleteOne = async () => {};
  const deletionCode = await issueOtp(target, "delete-account", "deletionOtp");
  const deleteRes = fakeRes();
  await deleteAccount(fakeReq({
    user: admin,
    params: { id: target.id },
    body: { otp: deletionCode },
  }), deleteRes);
  assert.equal(deleteRes.statusCode, 200);

  const selfRes = fakeRes();
  await deleteAccount(fakeReq({ user: { id: target.id, role: "superadmin" }, params: { id: target.id } }), selfRes);
  assert.equal(selfRes.statusCode, 400);
});

test("private data cannot be requested without signing in", async () => {
  const accounts = (await import("../src/modules/accounts/accountsRoutes.js")).default;
  const suppliers = (await import("../src/modules/suppliers/supplierRoutes.js")).default;
  const cron = (await import("../src/modules/cron/cronRoutes.js")).default;
  const server = express().use(cookieParser()).use("/accounts", accounts).use("/suppliers", suppliers).use("/cron", cron).listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const path of ["/accounts", "/accounts/1/id-document", "/suppliers", "/suppliers/S-01/consent", "/cron/pickup-reminders"]) {
      assert.equal((await fetch(base + path)).status, 401, path);
    }
  } finally {
    server.close();
  }
});

/* ── Files, headers, records ── */
test("a file must really be the type it claims to be", () => {
  assert.equal(contentMatches(Buffer.from("%PDF-1.7"), "application/pdf"), true);
  assert.equal(contentMatches(Buffer.from("MZ not a pdf"), "application/pdf"), false);
  assert.equal(isImageDataUrl(`data:image/png;base64,${Buffer.from("<script>").toString("base64")}`), false);
});

test("responses carry browser security headers", async () => {
  const app = (await import("../src/app.js")).default;
  const server = app.listen(0);
  try {
    const { headers } = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.ok(headers.get("content-security-policy"));
    assert.ok(headers.get("strict-transport-security"));
    assert.equal(headers.get("x-content-type-options"), "nosniff");
  } finally {
    server.close();
  }
});

test("an audit entry cannot be edited or deleted one at a time", async () => {
  await assert.rejects(Audit.updateOne({}, { remarks: "changed" }), /cannot be modified or deleted/);
  await assert.rejects(Audit.deleteOne({}), /cannot be modified or deleted/);
});

/* ── Pickup notification choices ── */
test("staff get the notices they chose, and nothing else", async () => {
  const { notifyAssignedStaff } = await import("../src/modules/suppliers/pickupModule/notifyStaff.js");
  const shop = { shopName: "Test Cuts", street: "1 St", barangay: "B" };
  const send = (reminderChannels) =>
    notifyAssignedStaff({ staff: { name: "S", email: "s@example.test", phone: "+639171234567", reminderChannels }, supplier: shop, date: "2026-12-07", time: "10:00", reason: "reminder" });

  const emailOnly = await send({ sms: false, email: true });
  assert.deepEqual([emailOnly.sms.skipped, emailOnly.email.sent], [true, true]);
  const smsOnly = await send({ sms: true, email: false });
  assert.deepEqual([smsOnly.email.skipped, smsOnly.email.sent], [true, false]);
  const never = await send(undefined); // accounts that never chose still get both
  assert.deepEqual([never.sms.skipped, never.email.skipped], [undefined, undefined]);
});

/* ── Admin-chosen passwords ── */
test("until the password is replaced, only the change-password calls work", async () => {
  const user = fakeUser({ mustChangePassword: true });
  const { value } = session(user);
  const attempt = async (stored, url) => {
    User.findById = () => query(stored);
    const res = fakeRes();
    let passed = false;
    await verifyToken(fakeReq({ cookies: { h2h_token: value }, originalUrl: url }), res, () => (passed = true));
    return passed ? 200 : [res.statusCode, res.body.code];
  };
  for (const url of ["/api/accounts", "/api/suppliers?x=1", "/api/inventory", "/api/overview", "/api/auth/avatar"]) {
    assert.deepEqual(await attempt(user, url), [403, "PASSWORD_CHANGE_REQUIRED"], url);
  }
  for (const url of ["/api/auth/me", "/api/auth/change-password", "/api/auth/password-policy"]) {
    assert.equal(await attempt(user, url), 200, url);
  }
  assert.equal(await attempt({ ...user, mustChangePassword: false }, "/api/accounts"), 200);
});

/* ── Super Admin role is fixed, other account actions remain available ── */
test("an Admin can't change a Super Admin's role but can update other fields", async () => {
  const target = fakeUser({ role: "superadmin" });
  User.findById = () => query(target);
  const admin = { id: "other", role: "admin" };
  const res = fakeRes();
  await updateAccount(fakeReq({ user: admin, params: { id: target.id }, body: { role: "staff", firstName: "X" } }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(target.firstName, undefined);
  assert.equal(target.role, "superadmin");
});

test("the account list includes Super Admins for everyone who manages accounts", async () => {
  const { listAccounts } = await import("../src/modules/accounts/accountsController.js");
  const asked = [];
  User.find = (...args) => {
    asked.push(args);
    return { select() { return this; }, sort: async () => [] };
  };
  for (const role of ["admin", "superadmin"]) await listAccounts(fakeReq({ user: { role } }), fakeRes());
  assert.deepEqual(asked, [[], []]); // no filter
});
