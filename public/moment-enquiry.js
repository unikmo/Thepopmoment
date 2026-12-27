(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const form = byId("moment-enquiry");
  if (!form || form.dataset.ready) return;
  form.dataset.ready = "1";
  form.querySelector('button[type="submit"]').disabled = false;
  const pack = byId("moment-package");
  const daypart = byId("moment-daypart");
  const rush = byId("moment-rush");
  const creative = byId("moment-creative");
  const total = byId("moment-total");
  const money = (n) => "$" + n.toLocaleString("en-US");

  function update() {
    const vip = pack.value === "vip";
    byId("daypart-label").hidden = vip;
    daypart.disabled = vip;
    byId("vip-daypart").hidden = !vip;
    creative.options[2].disabled = !vip;
    if (!vip && creative.value === "2") creative.value = "1";
    const sum = (vip ? 1890 : 778) + (rush.checked ? 250 : 0) + Number(creative.value) * 295;
    total.textContent = money(sum);
    return sum;
  }

  for (const element of [pack, daypart, rush, creative]) element.addEventListener("change", update);
  document.querySelectorAll("[data-package]").forEach((link) =>
    link.addEventListener("click", () => {
      pack.value = link.dataset.package;
      update();
    }),
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = byId("moment-status");
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = "Sending your booking request…";
    const data = new FormData();
    data.set("package", pack.value);
    data.set("daypart", pack.value === "vip" ? "both" : daypart.value);
    data.set("company", byId("moment-company").value.trim());
    data.set("email", byId("moment-email").value.trim());
    data.set("occasion", byId("moment-occasion").value.trim());
    data.set("rush", rush.checked ? "true" : "false");
    data.set("creative_prep_count", creative.value);
    const file = byId("moment-file")?.files?.[0];
    if (file) data.set("creative", file);
    try {
      const response = await fetch("/api/bookings", { method: "POST", body: data, headers: { Accept: "application/json" } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not submit booking.");
      window.location.href = payload.orderUrl;
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });

  update();

  const fileInput = byId("creative-file");
  const result = byId("creative-result");
  let selection = 0;
  fileInput.addEventListener("change", () => {
    const current = ++selection;
    const file = fileInput.files?.[0];
    if (!file) {
      result.textContent = "No file selected.";
      return;
    }
    const isVideo = /\.mp4$/i.test(file.name) && (!file.type || file.type === "video/mp4");
    const isImage = /\.(png|jpe?g)$/i.test(file.name) && (!file.type || ["image/png", "image/jpeg"].includes(file.type));
    if (!isVideo && !isImage) {
      result.textContent = "Please select a JPG, PNG or MP4 file.";
      return;
    }
    const limit = isVideo ? 50 : 15;
    if (file.size > limit * 1024 * 1024) {
      result.textContent = "The file exceeds our suggested " + limit + " MB size limit. Ask us for the selected screen's actual size limit.";
      return;
    }
    result.textContent = "Checking file locally…";
    const url = URL.createObjectURL(file);
    const media = isVideo ? document.createElement("video") : new Image();
    let finished = false;
    let timer;
    function complete(message) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      if (current === selection) result.textContent = message;
    }
    media.onerror = () => complete("This file could not be read. Please export again.");
    if (isVideo) {
      media.preload = "metadata";
      media.onloadedmetadata = () => {
        const dim = media.videoWidth + " × " + media.videoHeight + " px";
        const seconds = media.duration;
        if (!Number.isFinite(seconds) || Math.abs(seconds - 15) > 0.1) complete("Video: " + dim + ", " + seconds.toFixed(2) + " seconds. Export a 15-second silent MP4.");
        else complete("Basic check: " + dim + ", 15 seconds. Codec, frame rate, audio and selected screen approval still need confirmation.");
      };
    } else {
      media.onload = () => complete("Basic check: " + media.naturalWidth + " × " + media.naturalHeight + " px. Static artwork acceptance and exact dimensions depend on the selected screen.");
    }
    timer = setTimeout(() => complete("File check timed out. Please verify the export with your designer."), 10000);
    media.src = url;
  });
})();
