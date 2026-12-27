import assert from "node:assert/strict";
import test from "node:test";
import { isPermanentMailError, isRetryableMailError, sendBookingEmails, sendMail } from "../src/mail.mjs";

const previousSmtp = {
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_SECURE: process.env.SMTP_SECURE,
  SMTP_FROM: process.env.SMTP_FROM,
  OPERATOR_EMAIL: process.env.OPERATOR_EMAIL,
};

test.before(() => {
  process.env.SMTP_HOST = "mail.thepopmoment.com";
  process.env.SMTP_PORT = "465";
  process.env.SMTP_SECURE = "true";
  process.env.SMTP_FROM = "The Pop Moment <hello@thepopmoment.com>";
  process.env.OPERATOR_EMAIL = "hello@thepopmoment.com";
});

test.after(() => {
  for (const [key, value] of Object.entries(previousSmtp)) {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  }
});

function tlsError() {
  const error = new Error("C01C2C0ED2760000:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number");
  error.code = "ESOCKET";
  return error;
}

function authError() {
  const error = new Error("Invalid login: 535 Authentication failed");
  error.code = "EAUTH";
  error.responseCode = 535;
  return error;
}

test("classifies Host Europe TLS handshake failures as retryable and auth failures as permanent", () => {
  assert.equal(isRetryableMailError(tlsError()), true);
  assert.equal(isPermanentMailError(authError()), true);
  assert.equal(isRetryableMailError(authError()), false);
  const rejected = new Error("Message rejected");
  rejected.responseCode = 550;
  assert.equal(isRetryableMailError(rejected), false);
  const busy = new Error("Mailbox busy");
  busy.responseCode = 450;
  assert.equal(isRetryableMailError(busy), true);
});

test("transient TLS error succeeds on a fresh retry connection", async () => {
  let created = 0;
  const delays = [];
  const result = await sendMail(
    { to: "client@example.com", subject: "Booking received", text: "hello" },
    {
      sleep: async (ms) => { delays.push(ms); },
      createTransport() {
        created += 1;
        const attempt = created;
        return {
          async sendMail() {
            if (attempt === 1) throw tlsError();
          },
          close() {},
        };
      },
    },
  );
  assert.equal(result.skipped, false);
  assert.equal(result.error, undefined);
  assert.equal(result.attempts, 2);
  assert.equal(created, 2);
  assert.deepEqual(delays, [500]);
});

test("permanent auth errors are not retried and do not throw", async () => {
  let created = 0;
  const result = await sendMail(
    { to: "client@example.com", subject: "Booking received", text: "hello" },
    {
      sleep: async () => { throw new Error("permanent errors must not back off"); },
      createTransport() {
        created += 1;
        return {
          async sendMail() { throw authError(); },
          close() {},
        };
      },
    },
  );
  assert.equal(created, 1);
  assert.match(result.error, /Invalid login/);
});

test("exhausted TLS retries fail gracefully without throwing", async () => {
  let created = 0;
  const delays = [];
  const result = await sendMail(
    { to: "client@example.com", subject: "Booking received", text: "hello" },
    {
      sleep: async (ms) => { delays.push(ms); },
      createTransport() {
        created += 1;
        return {
          async sendMail() { throw tlsError(); },
          close() {},
        };
      },
    },
  );
  assert.equal(created, 4);
  assert.deepEqual(delays, [500, 1500, 3000]);
  assert.match(result.error, /wrong version number/);
});

test("booking emails stay fail-safe when SMTP retries are exhausted", async () => {
  await sendBookingEmails(
    {
      company: "Northwind Labs",
      email: "hello@northwind.test",
      order_ref: "PM-20261227-TEST",
      public_token: "abc123",
      package: "spotlight",
      daypart: "nighttime",
      occasion: "Launch",
      estimated_total_cents: 77800,
    },
    {
      sleep: async () => {},
      createTransport() {
        return {
          async sendMail() { throw tlsError(); },
          close() {},
        };
      },
    },
  );
});
