importScripts("db.js");

const MENU_ID = "descargar-sticker";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Descargar sticker",
      contexts: ["image"],
      documentUrlPatterns: ["https://www.tiktok.com/*"],
      // Los stickers de los DM vienen de ibyteimg.com. El segundo patrón cubre
      // otros servidores cuya ruta mencione "sticker".
      targetUrlPatterns: ["https://*.ibyteimg.com/*", "https://*/*sticker*", "https://media.tenor.com/*"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === MENU_ID && info.srcUrl) {
    download(info.srcUrl).catch((e) => console.error("No se pudo descargar:", e));
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === "found") {
    saving = saving.then(() => save(msg.urls)).catch(console.error);
    return;
  }
  if (msg?.type === "saveOne") {
    const done = saving.then(() => save([msg.url]));
    saving = done.catch(() => {});
    done.then(
      (added) => reply({ ok: true, added: added > 0 }),
      (e) => reply({ ok: false, error: String(e?.message ?? e) }),
    );
    return true; // la respuesta llega después
  }
  if (msg?.type !== "download") return;
  download(msg.url).then(
    () => reply({ ok: true }),
    (e) => reply({ ok: false, error: String(e?.message ?? e) }),
  );
  return true; // la respuesta llega después
});

// El archivo se guarda tal como lo entrega TikTok, sin convertirlo.
async function download(url) {
  if (new URL(url).protocol !== "https:") throw new Error("URL no válida");
  const id = await chrome.downloads.download({ url, filename: stickerFileName(url) });
  await finished(id);
}

function finished(id) {
  return new Promise((resolve, reject) => {
    const check = (state, error) => {
      if (state !== "complete" && state !== "interrupted") return;
      chrome.downloads.onChanged.removeListener(onChanged);
      state === "complete" ? resolve() : reject(new Error(error ?? "interrumpida"));
    };
    const onChanged = (d) => {
      if (d.id === id) check(d.state?.current, d.error?.current);
    };
    chrome.downloads.onChanged.addListener(onChanged);
    // Por si terminó antes de empezar a escuchar.
    chrome.downloads.search({ id }).then(([d]) => d && check(d.state, d.error));
  });
}

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("stickers.html") });
});

// Los stickers encontrados se guardan de a un grupo a la vez.
let saving = Promise.resolve();
const changes = new BroadcastChannel("stickers");

async function save(urls) {
  const results = await Promise.all(urls.map(saveOne));
  const added = results.filter(Boolean).length;
  if (added) changes.postMessage("changed");
  return added;
}

async function saveOne(url) {
  const id = stickerId(url);
  const old = await stickerDb.get(id);
  if (old?.blob || (await stickerDb.get(importedId(id.split("/").pop())))) return false;
  // Los enlaces de TikTok vencen, por eso se guarda la imagen y no solo la URL.
  const blob = await fetchImage(url);
  await stickerDb.put({
    id,
    url,
    blob,
    date: old?.date ?? Date.now(),
  });
  return true;
}

async function fetchImage(url) {
  try {
    const res = await fetch(url, { credentials: "omit" });
    const blob = await res.blob();
    return res.ok && blob.type.startsWith("image/") ? blob : undefined;
  } catch {
    return undefined; // la página usa la URL original mientras siga activa
  }
}
