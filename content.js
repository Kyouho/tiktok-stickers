(() => {
  const MIN_SIZE = 40; // ignora iconos pequeños
  let button, current;

  const urlOf = (img) => img.currentSrc || img.src;

  function isSticker(img) {
    let url;
    try {
      url = new URL(urlOf(img));
    } catch {
      return false;
    }
    return (
      url.protocol === "https:" &&
      /sticker/i.test(url.hostname + url.pathname) &&
      img.clientWidth >= MIN_SIZE
    );
  }

  // Busca también debajo de capas que tapen la imagen.
  function stickerAt(x, y) {
    return document
      .elementsFromPoint(x, y)
      .find((el) => el instanceof HTMLImageElement && isSticker(el));
  }

  function getButton() {
    if (button) return button;
    button = document.createElement("button");
    button.id = "sticker-dl-button";
    button.type = "button";
    button.title = "Descargar sticker";
    button.addEventListener("click", onClick);
    return button;
  }

  function setState(state) {
    button.dataset.state = state;
    button.textContent = { idle: "⬇", busy: "…", ok: "✓", error: "✕" }[state];
  }

  function show(img) {
    const b = getButton();
    if (!b.isConnected) document.body.append(b);
    if (img !== current) setState("idle");
    current = img;
    const r = img.getBoundingClientRect();
    b.style.left = `${r.right - 34}px`;
    b.style.top = `${r.top + 4}px`;
    b.hidden = false;
  }

  function hide() {
    if (button) button.hidden = true;
    current = undefined;
  }

  async function onClick(event) {
    event.preventDefault();
    event.stopPropagation();
    const img = current;
    if (!img || button.dataset.state === "busy") return;
    setState("busy");
    let result;
    try {
      result = await chrome.runtime.sendMessage({ type: "download", url: urlOf(img) });
    } catch (e) {
      // Pasa si la extensión se actualizó con la página abierta: hay que recargar.
      result = { ok: false, error: String(e) };
    }
    if (!result?.ok) console.warn("[stickers] No se pudo descargar:", result?.error);
    if (img === current) setState(result?.ok ? "ok" : "error");
  }

  document.addEventListener(
    "pointermove",
    (e) => {
      if (button && e.target === button) return;
      const img = stickerAt(e.clientX, e.clientY);
      if (img) show(img);
      else if (current) hide();
    },
    { passive: true, capture: true },
  );
  window.addEventListener("scroll", hide, { passive: true, capture: true });

  // TikTok cancela el menú del clic derecho sobre los stickers. Se frena su
  // evento solo en los stickers para que aparezca el menú de Chrome.
  window.addEventListener(
    "contextmenu",
    (e) => {
      if (e.target instanceof HTMLImageElement && isSticker(e.target)) {
        e.stopImmediatePropagation();
      }
    },
    true,
  );
})();
