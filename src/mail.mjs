import nodemailer from "nodemailer";
import { config } from "./config.mjs";

function smtpReady() {
  return Boolean(config.smtp.host && config.smtp.from);
}

function transport() {
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
}

export async function sendMail({ to, subject, text }) {
  if (!smtpReady()) {
    console.log(`[mail] skipped (SMTP not configured): ${subject} -> ${to}`);
    return { skipped: true };
  }
  try {
    await transport().sendMail({ from: config.smtp.from, to, subject, text });
    return { skipped: false };
  } catch (error) {
    console.error(`[mail] failed: ${subject} -> ${to}: ${error.message}`);
    return { skipped: false, error: error.message };
  }
}

export async function sendBookingEmails(booking) {
  const orderUrl = `${config.siteUrl}/order/${booking.public_token}`;
  const customer = [
    `Hello ${booking.company},`,
    "",
    "We received your Times Square booking request.",
    `Order reference: ${booking.order_ref}`,
    `Package: ${booking.package === "vip" ? "VIP Launch" : "Spotlight"}`,
    `Estimated total: $${(booking.estimated_total_cents / 100).toLocaleString("en-US")}`,
    "",
    "This is an enquiry, not a paid reservation. We will confirm the selected screen, creative specifications and timing before payment.",
    "",
    `Track your order and upload creative: ${orderUrl}`,
    "",
    "The Pop Moment",
  ].join("\n");
  const operator = [
    `New booking ${booking.order_ref}`,
    `Company: ${booking.company}`,
    `Email: ${booking.email}`,
    `Package: ${booking.package}`,
    `Daypart: ${booking.daypart}`,
    `Occasion: ${booking.occasion}`,
    `Estimated total cents: ${booking.estimated_total_cents}`,
    `Admin: ${config.siteUrl}/admin`,
  ].join("\n");
  await sendMail({ to: booking.email, subject: `Booking received · ${booking.order_ref}`, text: customer });
  await sendMail({ to: config.operatorEmail, subject: `New enquiry ${booking.order_ref}`, text: operator });
}

export async function sendDeliveryEmail(booking) {
  const orderUrl = `${config.siteUrl}/order/${booking.public_token}`;
  await sendMail({
    to: booking.email,
    subject: `Your Pop Moment proof is ready · ${booking.order_ref}`,
    text: [
      `Hello ${booking.company},`,
      "",
      "Your verified Times Square proof clip is ready to download.",
      `Order reference: ${booking.order_ref}`,
      orderUrl,
      "",
      "The Pop Moment",
    ].join("\n"),
  });
}
