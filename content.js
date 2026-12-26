(() => {
  const MIN_SIZE = 40; // ignora iconos pequeños
  let bar, current, dlBtn, saveBtn;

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

  // Al pasar por un sticker salen dos botones: descargar al equipo o guardar en Mis stickers.
  const ICON = {
    dl: { idle: "⬇", busy: "…", ok: "✓", error: "✕" },
    save: { idle: "★", busy: "…", ok: "✓", error: "✕" },
  };

  function getBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "sticker-actions";
    dlBtn = makeButton("sticker-dl-button", "Descargar al equipo", (e) => act(e, dlBtn, "dl", download));
    saveBtn = makeButton("sticker-save-button", "Guardar en Mis stickers", (e) => act(e, saveBtn, "save", keep));
    bar.append(saveBtn, dlBtn);
    return bar;
  }

  function makeButton(id, title, handler) {
    const b = document.createElement("button");
    b.id = id;
    b.type = "button";
    b.title = title;
    b.addEventListener("click", handler);
    return b;
  }

  function setState(b, kind, state) {
    b.dataset.state = state;
    b.textContent = ICON[kind][state];
  }

  function show(img) {
    const b = getBar();
    if (!b.isConnected) document.body.append(b);
    if (img !== current) {
      setState(dlBtn, "dl", "idle");
      setState(saveBtn, "save", "idle");
    }
    current = img;
    const r = img.getBoundingClientRect();
    b.style.left = `${r.right - 68}px`;
    b.style.top = `${r.top + 4}px`;
    b.hidden = false;
  }

  function hide() {
    if (bar) bar.hidden = true;
    current = undefined;
  }

  async function act(event, b, kind, run) {
    event.preventDefault();
    event.stopPropagation();
    const img = current;
    if (!img || b.dataset.state === "busy") return;
    setState(b, kind, "busy");
    const ok = await run(urlOf(img));
    if (img === current) setState(b, kind, ok ? "ok" : "error");
  }

  async function download(url) {
    try {
      const r = await chrome.runtime.sendMessage({ type: "download", url });
      if (!r?.ok) console.warn("[stickers] No se pudo descargar:", r?.error);
      return Boolean(r?.ok);
    } catch (e) {
      // Pasa si la extensión se actualizó con la página abierta: hay que recargar.
      console.warn("[stickers] No se pudo descargar:", e);
      return false;
    }
  }

  async function keep(url) {
    try {
      const r = await chrome.runtime.sendMessage({ type: "saveOne", url });
      if (!r?.ok) console.warn("[stickers] No se pudo guardar:", r?.error);
      return Boolean(r?.ok);
    } catch (e) {
      console.warn("[stickers] No se pudo guardar:", e);
      return false;
    }
  }

  document.addEventListener(
    "pointermove",
    (e) => {
      if (bar && (e.target === bar || bar.contains(e.target))) return;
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

  // Guardado en bloque: SOLO cuando el usuario pulsa "Buscar stickers en este chat".
  // Fuera de eso, nada se guarda solo: se elige con los botones de cada sticker.
  const sent = new Set();

  function report(urls) {
    if (!searching) return; // sin búsqueda activa no se guarda nada automáticamente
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

  // pagina.js lee los stickers de las respuestas JSON de TikTok (útil durante la búsqueda).
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "tiktok-stickers") return;
    if (!Array.isArray(e.data.urls)) return;
    const urls = e.data.urls.filter((u) => typeof u === "string" && /^https:\/\//.test(u) && URL.canParse(u));
    report(urls.slice(0, 1000));
  });

  const timer = setInterval(() => {
    if (document.hidden) return;
    updateSearchButton();
  }, 800);

  function reportVisible() {
    report([...document.images].filter(isSticker).map(urlOf));
  }

  // Botón de Mensajes: sube solo por la conversación hasta el principio.
  const MIN_MS = 150; // tiempo mínimo para que pinte lo nuevo tras cada salto
  const POLL_MS = 120; // cada cuánto se revisa mientras sigue cargando
  const STEP_CAP = 1500; // tope de espera si está cargando lento
  const END_MS = 1800; // sin cambios durante este tiempo = principio del chat
  let searchButton;
  let searching = false;
  let wake; // para cortar la espera al instante al pulsar "Parar"

  function stopSearch() {
    searching = false;
    if (wake) wake(); // despierta la espera en curso ya mismo
  }

  // Espera cancelable al instante con "Parar".
  function sleep(ms) {
    return new Promise((resolve) => {
      wake = resolve;
      setTimeout(resolve, ms);
    });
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
    let lastH = -1;
    let lastTop = -1;
    let lastMove = Date.now();
    searching = true;
    while (searching && list.isConnected && Date.now() - lastMove < END_MS) {
      list.scrollBy({ top: -list.clientHeight, behavior: "instant" });
      // Espera mínima para que pinte; sigue esperando solo mientras cargue más.
      await sleep(MIN_MS);
      wake = undefined;
      if (!searching) break;
      reportVisible();
      const cap = Date.now() + STEP_CAP;
      let h = list.scrollHeight;
      while (searching && list.scrollHeight > h && Date.now() < cap) {
        h = list.scrollHeight;
        await sleep(POLL_MS);
        wake = undefined;
        reportVisible();
      }
      if (!searching) break;
      const top = Math.round(list.scrollTop);
      if (list.scrollHeight !== lastH || top !== lastTop) lastMove = Date.now();
      lastH = list.scrollHeight;
      lastTop = top;
      searchButton.textContent = `Buscando… ${sent.size - before} nuevos. Parar`;
    }
    const stopped = !searching || !list.isConnected;
    searching = false;
    searchButton.textContent = `${stopped ? "Detenido" : "Listo"}: ${sent.size - before} nuevos. Buscar otra vez`;
  }
})();
