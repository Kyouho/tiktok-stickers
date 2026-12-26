// Corre dentro de la página de TikTok. Lee las respuestas que TikTok ya pidió
// (panel de stickers, comentarios) y avisa a content.js de los stickers que traen.
// No hace peticiones propias.
(() => {
  const isObject = (v) => v && typeof v === "object";
  const isUrl = (v) => typeof v === "string" && /^https:\/\//.test(v);

  // TikTok entrega cada imagen como { url_list: [...] } o como una URL suelta.
  function imageUrl(value, key) {
    if (isObject(value)) {
      const list = value.url_list ?? value.urlList ?? value.UrlList;
      return Array.isArray(list) ? list.find(isUrl) : undefined;
    }
    return isUrl(value) && /url|uri|image|icon/i.test(key) ? value : undefined;
  }

  function collect(node, inSticker, out, depth = 0) {
    if (!isObject(node) || depth > 14) return;
    if (inSticker && !Array.isArray(node)) {
      const images = Object.entries(node)
        .map(([key, value]) => ({ key, url: imageUrl(value, key) }))
        .filter((i) => i.url);
      // Si hay versión fija y animada, se queda la animada.
      const best = images.find((i) => /anim|dynamic/i.test(i.key)) ?? images[0];
      const url = best?.url ?? imageUrl(node);
      if (url) {
        out.push(url);
        return;
      }
    }
    for (const [key, value] of Object.entries(node)) {
      // Los "effect stickers" son filtros de cámara, no stickers.
      if (/effect|avatar|author|user/i.test(key)) continue;
      collect(value, inSticker || /sticker/i.test(key), out, depth + 1);
    }
  }

  function inspect(url, text) {
    try {
      const { pathname } = new URL(url, location.href);
      const panel = /sticker/i.test(pathname) && !/effect/i.test(pathname);
      if (!panel && !/sticker/i.test(text)) return;
      const urls = [];
      collect(JSON.parse(text), panel, urls);
      if (urls.length) {
        window.postMessage(
          { source: "tiktok-stickers", urls: [...new Set(urls)], origin: panel ? "panel" : "visto" },
          location.origin,
        );
      }
    } catch {
      // No era JSON: no interesa.
    }
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const promise = originalFetch.apply(this, args);
    promise.then(
      (res) => {
        if (!/json/i.test(res.headers.get("content-type") ?? "")) return;
        res.clone().text().then((text) => inspect(res.url, text), () => {});
      },
      () => {},
    );
    return promise;
  };

  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", () => {
      if (!/json/i.test(this.getResponseHeader("content-type") ?? "")) return;
      if (this.responseType === "" || this.responseType === "text") {
        inspect(this.responseURL, this.responseText);
      } else if (this.responseType === "json" && this.response) {
        inspect(this.responseURL, JSON.stringify(this.response));
      }
    });
    return originalSend.apply(this, args);
  };
})();
