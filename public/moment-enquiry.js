(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const form = byId("moment-enquiry");
  if (!form || form.dataset.ready) return;
  form.dataset.ready = "1";
  form.querySelector('button[type="submit"]').disabled = false;
  const pack = byId("moment-package"), daypart = byId("moment-daypart"),
    rush = byId("moment-rush"), creative = byId("moment-creative"), total = byId("moment-total");
  const money = n => "$" + n.toLocaleString("en-US");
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
  document.querySelectorAll("[data-package]").forEach(link => link.addEventListener("click", () => {
    pack.value = link.dataset.package; update();
  }));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const vip = pack.value === "vip";
    const body = [
      "Hello The Pop Moment team,",
      "",
      "I would like to request a booking. Please confirm the selected screen's exact creative specifications, available filming window and final terms before payment.",
      "",
      "Company: " + byId("moment-company").value.trim(),
      "Contact email: " + byId("moment-email").value.trim(),
      "Occasion: " + byId("moment-occasion").value.trim(),
      "Package: " + (vip ? "VIP Launch ($1,890)" : "Spotlight ($778)"),
      "Airing preference: " + (vip ? "Daytime + nighttime" : daypart.value),
      "UNIKMO cards: " + (vip ? "20 company-branded" : "Not included"),
      "Priority digital delivery: " + (rush.checked ? "Requested (+$250), subject to availability" : "No"),
      "Creative preparation: " + creative.value + " × $295; one revision each",
      "Estimated total: " + money(update()),
      "",
      "Thank you."
    ].join("\n");
    const href = "mailto:hello@thepopmoment.com?subject=" + encodeURIComponent("Times Square booking enquiry") + "&body=" + encodeURIComponent(body);
    byId("moment-status").textContent = "Your email enquiry is ready. Please send it from your email app. No booking or payment has been made.";
    window.location.href = href;
  });
  update();
  const fileInput = byId("creative-file"), result = byId("creative-result");
  let selection = 0;
  fileInput.addEventListener("change", () => {
    const current = ++selection;
    const file = fileInput.files?.[0];
    if (!file) {result.textContent = "No file selected."; return;}
    const isVideo = /\.mp4$/i.test(file.name) && (!file.type || file.type==="video/mp4");
    const isImage = /\.(png|jpe?g)$/i.test(file.name) && (!file.type || ["image/png","image/jpeg"].includes(file.type));
    if (!isVideo && !isImage) {result.textContent="Please select a JPG, PNG or MP4 file.";return;}
    const limit = isVideo ? 50 : 15;
    if (file.size > limit * 1024 * 1024) {result.textContent="The file exceeds our suggested "+limit+" MB size limit. Ask us for the selected screen's actual size limit.";return;}
    result.textContent="Checking file locally…";
    const url = URL.createObjectURL(file);
    const media = isVideo ? document.createElement("video") : new Image();
    let finished = false;
    let timer;
    function complete(message) {
      if (finished) return;
      finished=true; clearTimeout(timer); URL.revokeObjectURL(url);
      if (current === selection) result.textContent=message;
    }
    media.onerror=()=>complete("This file could not be read. Please export again.");
    if (isVideo) {
      media.preload="metadata";
      media.onloadedmetadata=()=>{
        const dim=media.videoWidth+" × "+media.videoHeight+" px", seconds=media.duration;
        if (!Number.isFinite(seconds)|| Math.abs(seconds-15)>0.1) complete("Video: "+dim+", "+seconds.toFixed(2)+" seconds. Export a 15-second silent MP4.");
        else complete("Basic check: "+dim+", 15 seconds. Codec, frame rate, audio and selected screen approval still need confirmation.");
      };
    } else media.onload=()=>complete("Basic check: "+media.naturalWidth+" × "+media.naturalHeight+" px. Static artwork acceptance and exact dimensions depend on the selected screen.");
    timer=setTimeout(()=>complete("File check timed out. Please verify the export with your designer."),10000);
    media.src=url;
  });
})();
