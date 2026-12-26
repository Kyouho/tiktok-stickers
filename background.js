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
      targetUrlPatterns: ["https://*.ibyteimg.com/*", "https://*/*sticker*"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === MENU_ID && info.srcUrl) {
    download(info.srcUrl).catch((e) => console.error("No se pudo descargar:", e));
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== "download") return;
  download(msg.url).then(
    () => reply({ ok: true }),
    (e) => reply({ ok: false, error: String(e?.message ?? e) }),
  );
  return true; // la respuesta llega después
});

// El archivo se guarda tal como lo entrega TikTok, sin convertirlo.
function fileName(url) {
  const last = new URL(url).pathname.split("/").pop();
  const id = last.split("~")[0].replace(/[^\w-]/g, "").slice(0, 40) || Date.now();
  const ext = last.match(/\.(gif|png|jpe?g)$/i)?.[1].toLowerCase() ?? "webp";
  return `sticker-${id}.${ext}`;
}

async function download(url) {
  if (new URL(url).protocol !== "https:") throw new Error("URL no válida");
  const id = await chrome.downloads.download({ url, filename: fileName(url) });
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
