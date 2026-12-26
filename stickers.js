const $ = (selector) => document.querySelector(selector);
const grid = $("#grid");
const allButton = $("#download-all");
const cards = new Map(); // id -> { li, sticker, src }
let filter = "todos";
let busy = false;

const matches = (s) => filter === "todos" || s.origin === filter;
const visible = () => [...cards.values()].map((c) => c.sticker).filter(matches);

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
  for (const { li, sticker } of cards.values()) li.hidden = !matches(sticker);
  const count = visible().length;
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
  const list = [...cards.values()].filter((c) => matches(c.sticker));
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

document.querySelectorAll("[data-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document
      .querySelectorAll("[data-filter]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    update();
  });
});

// background.js avisa cuando guarda stickers nuevos.
let pending;
new BroadcastChannel("stickers").onmessage = () => {
  clearTimeout(pending);
  pending = setTimeout(render, 200);
};
render();
