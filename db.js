// Lista de stickers guardada en el navegador. La usan background.js y stickers.js.
const stickerDb = (() => {
  let opening;

  function open() {
    opening ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("stickers", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("stickers", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return opening;
  }

  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("stickers", mode);
      const req = action(tx.objectStore("stickers"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  return {
    get: (id) => run("readonly", (s) => s.get(id)),
    all: () => run("readonly", (s) => s.getAll()),
    put: (sticker) => run("readwrite", (s) => s.put(sticker)),
    remove: (id) => run("readwrite", (s) => s.delete(id)),
  };
})();

// La misma imagen llega con distintos servidores, tamaños y firmas: solo cuenta la ruta.
function stickerId(url) {
  return new URL(url).pathname.split("~")[0];
}

// Los importados desde archivos usan como nombre el mismo código que TikTok.
function importedId(name) {
  return `/importado/${name}`;
}

function stickerFileName(url, type) {
  const last = new URL(url).pathname.split("/").pop();
  const id = last.split("~")[0].replace(/\.\w{3,4}$/, "").replace(/[^\w-]/g, "").slice(0, 40) || Date.now();
  const ext =
    { "image/gif": "gif", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[type] ??
    last.match(/\.(gif|png|jpe?g)$/i)?.[1].toLowerCase() ??
    "webp";
  return `sticker-${id}.${ext}`;
}
