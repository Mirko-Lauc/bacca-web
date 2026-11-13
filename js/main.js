(() => {
  "use strict";
  const CFG = window.BACCA_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: CFG.moneda || "ARS", maximumFractionDigits: 0 });
  const fmt = (n) => (Number.isFinite(n) && n > 0 ? money.format(n) : "Consultar precio");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- WhatsApp ----------
  const waLink = (text) => `https://wa.me/${CFG.whatsapp}?text=${encodeURIComponent(text)}`;
  function wireWa(root = document) {
    $$("[data-wa]", root).forEach((a) => {
      a.href = waLink(a.dataset.wa);
      a.target = "_blank";
      a.rel = "noopener";
    });
  }

  // ---------- CSV (soporta comillas y saltos de línea dentro de celdas) ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
    const keys = head.map((h) => h.trim().toLowerCase());
    return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
  }

  const yes = (v) => /^(si|sí|x|true|1)$/i.test(String(v).trim());
  function toProduct(r) {
    const precio = Number(String(r.precio).replace(/[^\d]/g, ""));
    const opciones = (r.opciones || "").split(";").map((g) => g.trim()).filter(Boolean).map((g) => {
      const [label, vals = ""] = g.split(":");
      return { label: label.trim(), values: vals.split("|").map((v) => v.trim()).filter(Boolean) };
    }).filter((o) => o.values.length);
    const fotos = (r.fotos || "").split("|").map((f) => f.trim()).filter(Boolean);
    return {
      id: r.id || r.nombre.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "-"),
      nombre: r.nombre, categoria: r.categoria || "Otros", precio,
      descripcion: r.descripcion, medidas: r.medidas, materiales: r.materiales,
      opciones, fotos: fotos.length ? fotos : ["img/demo/ambiente.svg"],
      stock: /stock/i.test(r.stock) ? "stock" : "pedido",
      novedad: yes(r.novedad),
      visible: r.visible === undefined || r.visible === "" || yes(r.visible),
    };
  }

  // ---------- Estado ----------
  let products = [];
  let currentCat = "Todos";
  const store = {
    get() { try { return JSON.parse(localStorage.getItem("bacca-cart")) || []; } catch { return []; } },
    set(v) { try { localStorage.setItem("bacca-cart", JSON.stringify(v)); } catch { /* sin storage: el pedido vive en memoria */ } },
  };
  let cart = store.get();

  // ---------- Render catálogo ----------
  function card(p) {
    const badges = [p.novedad && '<span class="badge badge--new">Nuevo</span>', p.stock === "stock" && '<span class="badge">Entrega inmediata</span>']
      .filter(Boolean).join("");
    return `<button class="card" type="button" data-id="${esc(p.id)}" aria-label="Ver ${esc(p.nombre)}">
      <div class="card__media">${badges}<img src="${esc(p.fotos[0])}" alt="${esc(p.nombre)}" loading="lazy"></div>
      <div class="card__info">
        <span class="card__cat">${esc(p.categoria)}</span>
        <span class="card__name">${esc(p.nombre)}</span>
        <span class="card__price">${fmt(p.precio)}</span>
      </div>
    </button>`;
  }

  function renderChips() {
    const cats = ["Todos", ...new Set(products.map((p) => p.categoria))];
    $("#chips").innerHTML = cats.map((c) =>
      `<button class="chip" type="button" role="tab" aria-selected="${c === currentCat}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
  }

  function renderGrid() {
    const list = products.filter((p) => currentCat === "Todos" || p.categoria === currentCat);
    $("#product-grid").innerHTML = list.map(card).join("");
  }

  function renderNovedades() {
    const list = products.filter((p) => p.novedad);
    $("#novedades").hidden = !list.length;
    $("#novedades-list").innerHTML = list.map(card).join("");
  }

  // ---------- Ficha de producto ----------
  const modal = $("#product-modal");
  let active = null;

  function openProduct(id, push = true) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    active = p;
    $("#pm-cat").textContent = p.categoria;
    $("#pm-title").textContent = p.nombre;
    $("#pm-price").textContent = fmt(p.precio);
    $("#pm-stock").textContent = p.stock === "stock" ? "En stock · entrega inmediata" : "A pedido · consultá el plazo de entrega";
    $("#pm-desc").textContent = p.descripcion || "";
    const specs = [["Medidas", p.medidas], ["Materiales", p.materiales]].filter(([, v]) => v);
    $("#pm-specs").innerHTML = specs.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
    $("#pm-options").innerHTML = p.opciones.map((o, i) => `<label class="opt">${esc(o.label)}
      <select name="opt${i}" data-label="${esc(o.label)}">${o.values.map((v) => `<option>${esc(v)}</option>`).join("")}</select></label>`).join("");
    $("#pm-qty").value = 1;
    setPhoto(0);
    $("#pm-thumbs").innerHTML = p.fotos.length > 1 ? p.fotos.map((f, i) =>
      `<button type="button" data-photo="${i}" aria-label="Foto ${i + 1}" aria-current="${i === 0}"><img src="${esc(f)}" alt=""></button>`).join("") : "";
    updateWaLink();
    if (!modal.open) modal.showModal();
    if (push) history.replaceState(null, "", `#producto/${p.id}`);
  }

  function setPhoto(i) {
    $("#pm-img").src = active.fotos[i];
    $("#pm-img").alt = active.nombre;
    $$("#pm-thumbs button").forEach((b, j) => b.setAttribute("aria-current", String(i === j)));
  }

  function chosenOptions() {
    return $$("#pm-options select").map((s) => `${s.dataset.label}: ${s.value}`);
  }

  function updateWaLink() {
    const opts = chosenOptions();
    $("#pm-wa").href = waLink(`Hola! Quería consultar por: ${active.nombre} (${fmt(active.precio)})${opts.length ? "\n" + opts.join("\n") : ""}`);
    $("#pm-wa").target = "_blank";
  }

  function closeProduct() {
    if (modal.open) modal.close();
  }
  modal.addEventListener("close", () => {
    if (location.hash.startsWith("#producto/")) history.replaceState(null, "", location.pathname + location.search);
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) closeProduct();
    const t = e.target.closest("[data-photo]");
    if (t) setPhoto(Number(t.dataset.photo));
  });
  $("#pm-options").addEventListener("change", updateWaLink);
  $("#pm-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const qty = Math.max(1, Math.min(20, parseInt($("#pm-qty").value, 10) || 1));
    const opts = chosenOptions();
    const key = active.id + "|" + opts.join("|");
    const found = cart.find((i) => i.key === key);
    if (found) found.qty += qty;
    else cart.push({ key, id: active.id, nombre: active.nombre, precio: active.precio, foto: active.fotos[0], opts, qty });
    saveCart();
    closeProduct();
    toast(`Agregaste ${active.nombre} a tu pedido`);
  });

  // ---------- Pedido ----------
  const cartEl = $("#cart"), overlay = $("#overlay");
  function saveCart() { store.set(cart); renderCart(); }
  function renderCart() {
    const count = cart.reduce((a, i) => a + i.qty, 0);
    const badge = $(".cart-count");
    badge.textContent = count;
    badge.hidden = !count;
    $("#cart-empty").hidden = !!cart.length;
    $("#cart-foot").hidden = !cart.length;
    $("#cart-items").innerHTML = cart.map((i, idx) => `<li class="cart__item">
      <img src="${esc(i.foto)}" alt="">
      <div><h4>${esc(i.nombre)}</h4>${i.opts.map((o) => `<small>${esc(o)}</small>`).join("")}
        <small>Cantidad: ${i.qty}</small><span class="price">${fmt(i.precio * i.qty)}</span></div>
      <button class="cart__remove" type="button" data-remove="${idx}">Quitar</button></li>`).join("");
    const total = cart.reduce((a, i) => a + (i.precio || 0) * i.qty, 0);
    $("#cart-total").textContent = fmt(total);
    const lines = cart.map((i) => `• ${i.qty} x ${i.nombre} (${fmt(i.precio)})${i.opts.length ? "\n   " + i.opts.join(" · ") : ""}`);
    $("#cart-send").href = waLink(`Hola BACCA! Quiero hacer este pedido:\n\n${lines.join("\n")}\n\nTotal: ${fmt(total)}\n\n¿Cómo seguimos con el pago y la entrega?`);
    $("#cart-send").target = "_blank";
  }
  function openCart() { cartEl.hidden = false; overlay.hidden = false; }
  function closeCart() { cartEl.hidden = true; overlay.hidden = true; }
  $$("[data-open-cart]").forEach((b) => b.addEventListener("click", openCart));
  $$("[data-close-cart]").forEach((b) => b.addEventListener("click", closeCart));
  overlay.addEventListener("click", closeCart);
  $("#cart-items").addEventListener("click", (e) => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    cart.splice(Number(b.dataset.remove), 1);
    saveCart();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCart(); });

  // ---------- Toast ----------
  let toastT;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("show"), 2600);
  }

  // ---------- Eventos generales ----------
  document.addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (c) openProduct(c.dataset.id);
    const chip = e.target.closest(".chip");
    if (chip) { currentCat = chip.dataset.cat; renderChips(); renderGrid(); }
  });

  const toggle = $(".nav-toggle"), nav = $(".nav");
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  $$(".nav a").forEach((a) => a.addEventListener("click", () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }));

  $("#contact-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    window.open(waLink(`Hola! Soy ${f.get("nombre")}.\n${f.get("mensaje")}`), "_blank", "noopener");
  });

  $("#year").textContent = new Date().getFullYear();
  wireWa();

  // ---------- Carga del catálogo ----------
  async function load() {
    const msg = $("#grid-msg");
    try {
      const url = CFG.catalogoCSV || "data/productos.csv";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      products = parseCSV(await res.text()).filter((r) => r.nombre).map(toProduct).filter((p) => p.visible);
      // Lo que quedó en el pedido se actualiza con los precios vigentes
      cart = cart.filter((i) => products.some((p) => p.id === i.id))
        .map((i) => ({ ...i, precio: products.find((p) => p.id === i.id).precio }));
      renderChips(); renderGrid(); renderNovedades(); renderCart();
      if (!products.length) { msg.textContent = "Pronto vas a ver acá nuestros productos."; msg.hidden = false; }
      const m = location.hash.match(/^#producto\/(.+)$/);
      if (m) openProduct(decodeURIComponent(m[1]), false);
    } catch (err) {
      msg.innerHTML = 'No pudimos cargar el catálogo. <a href="#" data-wa="Hola! Quería ver el catálogo.">Escribinos por WhatsApp</a> y te lo mandamos.';
      msg.hidden = false;
      wireWa(msg);
      renderCart();
      console.error("Catálogo:", err);
    }
  }
  load();
})();
