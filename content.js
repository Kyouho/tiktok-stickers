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
      // Los antiguos vienen de Tenor: solo se reconocen por el texto alternativo.
      (/sticker/i.test(url.hostname + url.pathname) || img.alt === "sticker") &&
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

  // Manda a la lista los stickers que van apareciendo.
  const sent = new Set();

  function report(urls) {
    const fresh = urls.filter((url) => {
      const key = new URL(url).pathname.split("~")[0];
      return !sent.has(key) && sent.add(key);
    });
    if (!fresh.length) return;
    try {
      chrome.runtime.sendMessage({ type: "found", urls: fresh }).catch(() => {});
    } catch {
      clearInterval(timer); // la extensión se actualizó: hay que recargar la página
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "tiktok-stickers") return;
    if (!Array.isArray(e.data.urls)) return;
    const urls = e.data.urls.filter((u) => typeof u === "string" && /^https:\/\//.test(u) && URL.canParse(u));
    report(urls.slice(0, 1000));
  });

  const timer = setInterval(() => {
    if (document.hidden) return;
    reportVisible();
    updateSearchButton();
  }, 800);

  function reportVisible() {
    report([...document.images].filter(isSticker).map(urlOf));
  }

  // Botón de Mensajes: sube solo por la conversación hasta el principio.
  const STEP_MS = 500;
  const END_MS = 6000; // sin mensajes nuevos durante este tiempo = principio del chat
  let searchButton;
  let searching = false;
  let wake; // para cortar la espera al instante al pulsar "Parar"

  function stopSearch() {
    searching = false;
    if (wake) wake(); // despierta la espera en curso ya mismo
  }

  // Panel con la colección, como el de la app del celular.
  let panelButton;
  let panel;

  function updatePanelButton(inMessages) {
    if (!panelButton) {
      if (!inMessages) return;
      panelButton = document.createElement("button");
      panelButton.id = "sticker-panel-button";
      panelButton.type = "button";
      panelButton.textContent = "Mis stickers";
      panelButton.addEventListener("click", () => (panel ? closePanel() : openPanel()));
    }
    if (!panelButton.isConnected) document.body.append(panelButton);
    panelButton.hidden = !inMessages;
    if (!inMessages) closePanel();
  }

  function openPanel() {
    panel = document.createElement("iframe");
    panel.id = "sticker-panel";
    panel.title = "Mis stickers";
    panel.src = chrome.runtime.getURL("stickers.html?panel");
    document.body.append(panel);
    panelButton.textContent = "Cerrar stickers";
    // Cerrar al tocar fuera del panel (o con Esc), no solo con el botón.
    setTimeout(() => {
      document.addEventListener("pointerdown", onOutside, true);
      document.addEventListener("keydown", onEsc, true);
    });
  }

  function onOutside(e) {
    if (e.target !== panel && e.target !== panelButton) closePanel();
  }

  function onEsc(e) {
    if (e.key === "Escape") closePanel();
  }

  function closePanel() {
    if (!panel) return;
    document.removeEventListener("pointerdown", onOutside, true);
    document.removeEventListener("keydown", onEsc, true);
    panel.remove();
    panel = undefined;
    panelButton.textContent = "Mis stickers";
  }

  function updateSearchButton() {
    const inMessages = location.pathname.startsWith("/messages");
    if (!inMessages) stopSearch();
    updatePanelButton(inMessages);
    if (!searchButton) {
      if (!inMessages) return;
      searchButton = document.createElement("button");
      searchButton.id = "sticker-search-button";
      searchButton.type = "button";
      searchButton.addEventListener("click", () => {
        if (searching) {
          stopSearch();
          searchButton.textContent = "Deteniendo…";
        } else {
          search();
        }
      });
      searchButton.textContent = "Buscar stickers en este chat";
    }
    if (!searchButton.isConnected) document.body.append(searchButton);
    searchButton.hidden = !inMessages;
  }

  // La lista de mensajes es la zona con scroll que está en el centro del chat.
  function messageList() {
    let el = document.elementFromPoint(innerWidth * 0.65, innerHeight * 0.5);
    for (; el && el !== document.body; el = el.parentElement) {
      const scrolls = /auto|scroll|overlay/.test(getComputedStyle(el).overflowY);
      if (scrolls && el.scrollHeight > el.clientHeight + 10) return el;
    }
  }

  async function search() {
    const list = messageList();
    if (!list) {
      searchButton.textContent = "Abre un chat y prueba otra vez";
      return;
    }
    const before = sent.size;
    let position = "";
    let lastMove = Date.now();
    searching = true;
    while (searching && list.isConnected && Date.now() - lastMove < END_MS) {
      list.scrollBy({ top: -list.clientHeight * 0.8, behavior: "instant" });
      // Espera que se puede cortar al instante con "Parar".
      await new Promise((resolve) => {
        wake = resolve;
        setTimeout(resolve, STEP_MS);
      });
      wake = undefined;
      if (!searching) break;
      reportVisible();
      const now = `${Math.round(list.scrollTop)}/${list.scrollHeight}`;
      if (now !== position) lastMove = Date.now();
      position = now;
      searchButton.textContent = `Buscando… ${sent.size - before} nuevos. Parar`;
    }
    const stopped = !searching || !list.isConnected;
    searching = false;
    searchButton.textContent = `${stopped ? "Detenido" : "Listo"}: ${sent.size - before} nuevos. Buscar otra vez`;
  }
})();
