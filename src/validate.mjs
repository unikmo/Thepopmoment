import { PACKAGE_PRICES } from "./config.mjs";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function estimateTotalCents({ package: pack, rush, creativePrepCount }) {
  const base = pack === "vip" ? PACKAGE_PRICES.vip : PACKAGE_PRICES.spotlight;
  const total = base + (rush ? PACKAGE_PRICES.rush : 0) + Number(creativePrepCount || 0) * PACKAGE_PRICES.creative;
  return total * 100;
}

export function validateBooking(input) {
  const company = String(input.company || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const occasion = String(input.occasion || "").trim();
  const pack = String(input.package || "").trim();
  let daypart = String(input.daypart || "").trim();
  const rush = input.rush === true || input.rush === "true" || input.rush === "on" || input.rush === "1";
  const creativePrepCount = Number(input.creative_prep_count ?? input.creativePrepCount ?? input.creative ?? 0);

  if (company.length < 2 || company.length > 120) return { error: "Company name must be 2–120 characters." };
  if (!EMAIL.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (occasion.length < 3 || occasion.length > 700) return { error: "Tell us what you are celebrating (3–700 characters)." };
  if (pack !== "spotlight" && pack !== "vip") return { error: "Choose Spotlight or VIP." };
  if (pack === "vip") daypart = "both";
  if (pack === "spotlight" && daypart !== "daytime" && daypart !== "nighttime") {
    return { error: "Choose daytime or nighttime for Spotlight." };
  }
  if (!Number.isInteger(creativePrepCount) || creativePrepCount < 0 || creativePrepCount > (pack === "vip" ? 2 : 1)) {
    return { error: "Creative preparation count is invalid for this package." };
  }

  return {
    value: {
      company,
      email,
      occasion,
      package: pack,
      daypart,
      rush,
      creativePrepCount,
      estimatedTotalCents: estimateTotalCents({ package: pack, rush, creativePrepCount }),
      printStatus: pack === "vip" ? "pending" : "not_applicable",
    },
  };
}

export function isEmail(value) {
  return EMAIL.test(String(value || "").trim());
}
