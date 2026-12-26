const $ = (selector) => document.querySelector(selector);
document.documentElement.classList.toggle("panel", location.search === "?panel");
const grid = $("#grid");

// Control de tamaño: recuerda la última elección.
const sizeInput = $("#size");
if (sizeInput) {
  const saved = localStorage.getItem("stickerSize");
  const apply = (v) => document.documentElement.style.setProperty("--size", `${v}px`);
  if (saved) sizeInput.value = saved;
  apply(sizeInput.value);
  sizeInput.addEventListener("input", () => {
    apply(sizeInput.value);
    localStorage.setItem("stickerSize", sizeInput.value);
  });
}
const allButton = $("#download-all");
const cards = new Map(); // id -> { li, sticker, src }
let busy = false;

function createCard(sticker) {
  const li = $("#card").content.firstElementChild.cloneNode(true);
  const card = { li, sticker, src: sticker.blob ? URL.createObjectURL(sticker.blob) : sticker.url };
  li.querySelector("img").src = card.src;
  li.querySelector(".download").addEventListener("click", () => downloadCard(card));
  li.querySelector(".remove").addEventListener("click", async () => {
    await stickerDb.remove(sticker.id);
    render();
  });
  return card;
}

function dropCard(id) {
  const { li, src } = cards.get(id);
  li.remove();
  if (src.startsWith("blob:")) URL.revokeObjectURL(src);
  cards.delete(id);
}

async function render() {
  const stickers = (await stickerDb.all()).sort((a, b) => a.date - b.date);
  const ids = new Set(stickers.map((s) => s.id));
  for (const id of [...cards.keys()]) if (!ids.has(id)) dropCard(id);
  for (const sticker of stickers) {
    const card = cards.get(sticker.id);
    if (card && Boolean(card.sticker.blob) === Boolean(sticker.blob)) {
      card.sticker = sticker;
      continue;
    }
    if (card) dropCard(sticker.id);
    const created = createCard(sticker);
    cards.set(sticker.id, created);
    grid.prepend(created.li); // los nuevos van primero
  }
  update();
}

function update() {
  const count = cards.size;
  $("#empty").hidden = count > 0;
  allButton.disabled = busy || count === 0;
  if (!busy) $("#status").textContent = count ? `${count} ${count === 1 ? "sticker" : "stickers"}` : "";
}

async function downloadCard(card, folder = "") {
  const button = card.li.querySelector(".download");
  const label = button.querySelector("span");
  const { url, blob } = card.sticker;
  button.disabled = true;
  try {
    const id = await chrome.downloads.download({
      url: card.src,
      filename: folder + stickerFileName(url, blob?.type),
    });
    await finished(id);
    button.dataset.state = "ok";
    label.textContent = "Descargado";
    return true;
  } catch (e) {
    console.warn("[stickers] No se pudo descargar:", e);
    button.dataset.state = "error";
    label.textContent = "Reintentar";
    return false;
  } finally {
    button.disabled = false;
  }
}

function finished(id) {
  return new Promise((resolve, reject) => {
    const check = async () => {
      const [d] = await chrome.downloads.search({ id });
      if (d?.state === "in_progress") return setTimeout(check, 150);
      d?.state === "complete" ? resolve() : reject(new Error(d?.error ?? "interrumpida"));
    };
    check().catch(reject);
  });
}

allButton.addEventListener("click", async () => {
  const list = [...cards.values()];
  let failed = 0;
  busy = true;
  update();
  for (const [i, card] of list.entries()) {
    $("#status").textContent = `Descargando ${i + 1} de ${list.length}…`;
    if (!(await downloadCard(card, "stickers-tiktok/"))) failed++;
  }
  busy = false;
  update();
  $("#status").textContent = failed
    ? `Se descargaron ${list.length - failed} de ${list.length}. Los que fallaron dicen "Reintentar".`
    : `Listo: ${list.length} en Descargas/stickers-tiktok`;
});

$("#import").addEventListener("click", () => $("#files").click());

$("#files").addEventListener("change", async (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith("image/"));
  const known = new Set([...cards.keys()].map((id) => id.split("/").pop()));
  const now = Date.now();
  let added = 0;
  busy = true;
  update();
  for (const [i, file] of files.entries()) {
    const name = file.name.replace(/\.\w+$/, "").replace(/^sticker-/, "");
    if (known.has(name)) continue;
    known.add(name);
    await stickerDb.put({
      id: importedId(name),
      url: `https://importado.invalid/${encodeURIComponent(name)}`,
      // Copia propia: si el archivo se mueve o se borra, el sticker sigue aquí.
      blob: new Blob([await file.arrayBuffer()], { type: file.type }),
      date: now + i,
    });
    added++;
    $("#status").textContent = `Importando ${i + 1} de ${files.length}…`;
  }
  e.target.value = "";
  busy = false;
  await render();
  $("#status").textContent = `${added} importados. ${cards.size} stickers en total`;
});

// background.js avisa cuando guarda stickers nuevos.
let pending;
new BroadcastChannel("stickers").onmessage = () => {
  clearTimeout(pending);
  pending = setTimeout(render, 200);
};
render();
