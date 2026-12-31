/* Košík prompt vitríny. Data drží jen prohlížeč (localStorage), nic se neodesílá. */
(function () {
  "use strict";
  var STORAGE_KEY = "prompt-kosik-v1";
  var TALLY_URL = "https://tally.so/r/vX2rRg";
  var STRIPE_299 = "https://buy.stripe.com/5kQ4gycnm3fI2Jb9bLbII00";
  var STRIPE_499 = "https://buy.stripe.com/14A7sKbji6rUdnPafPbII02";
  var STRIPE_798 = "https://buy.stripe.com/fZudR8gDCeYqdnPcnXbII01";

  var CATALOG = {
    "osvc": { name: "OSVČ evidence", price: 299, kind: "prompt", stripe: STRIPE_299, url: "/osvc" },
    "dpc": { name: "DPČ Štít", price: 299, kind: "prompt", stripe: STRIPE_299, url: "/dpc" },
    "kung-fu": { name: "Cyber Kung-fu", price: 299, kind: "prompt", stripe: STRIPE_299, url: "/kung-fu" },
    "kvantove-vrstvy": { name: "Kvantové vrstvy", price: 299, kind: "prompt", stripe: STRIPE_299, url: "/kvantove-vrstvy" },
    "balicek-osvc-dpc": { name: "Balíček OSVČ evidence + DPČ Štít", price: 499, kind: "balicek", contains: ["osvc", "dpc"], stripe: STRIPE_499, url: "/balicek" },
    "balicek-kungfu-vrstvy": { name: "Balíček Cyber Kung-fu + Kvantové vrstvy", price: 499, kind: "balicek", contains: ["kung-fu", "kvantove-vrstvy"], stripe: STRIPE_499, url: "/balicek" },
    "nastaveni-osvc": { name: "Pomoc při nastavení OSVČ evidence", price: 499, kind: "sluzba", stripe: null, url: "/osvc" }
  };
  var BUNDLES = ["balicek-osvc-dpc", "balicek-kungfu-vrstvy"];

  function isValidId(id) { return Object.prototype.hasOwnProperty.call(CATALOG, id); }
  function cleanCart(ids) {
    var out = [];
    (ids || []).forEach(function (id) { if (isValidId(id) && out.indexOf(id) === -1) out.push(id); });
    return out;
  }
  function bundleContaining(cart, singleId) {
    for (var i = 0; i < BUNDLES.length; i++) {
      if (cart.indexOf(BUNDLES[i]) !== -1 && CATALOG[BUNDLES[i]].contains.indexOf(singleId) !== -1) return BUNDLES[i];
    }
    return null;
  }
  function hasOsvc(cart) { return cart.indexOf("osvc") !== -1 || cart.indexOf("balicek-osvc-dpc") !== -1; }

  /* Vrací {cart, added, message}. Nikdy nepřidá duplicitu ani prompt už obsažený v balíčku. */
  function addItem(cart, id) {
    cart = cleanCart(cart);
    if (!isValidId(id)) return { cart: cart, added: false, message: "Tuhle položku neznám, do košíku jsem ji nepřidal." };
    if (cart.indexOf(id) !== -1) return { cart: cart, added: false, message: CATALOG[id].name + " už v košíku máš, podruhé ji nepřidávám." };
    if (CATALOG[id].kind === "prompt") {
      var b = bundleContaining(cart, id);
      if (b) return { cart: cart, added: false, message: CATALOG[id].name + " už je součástí položky „" + CATALOG[b].name + "“ v košíku, znovu ji nepřidávám." };
    }
    if (id === "nastaveni-osvc" && !hasOsvc(cart)) {
      return { cart: cart, added: false, message: "Pomoc při nastavení patří jen k OSVČ evidenci. Nejdřív přidej OSVČ evidenci nebo balíček OSVČ + DPČ." };
    }
    var removed = [];
    if (CATALOG[id].kind === "balicek") {
      CATALOG[id].contains.forEach(function (single) {
        var i = cart.indexOf(single);
        if (i !== -1) { cart.splice(i, 1); removed.push(CATALOG[single].name); }
      });
    }
    cart.push(id);
    var msg = "Přidáno do košíku: " + CATALOG[id].name + " (" + CATALOG[id].price + " Kč).";
    if (removed.length) msg += " Jednotlivé položky " + removed.join(" a ") + " jsem z košíku odebral, balíček je obsahuje levněji.";
    return { cart: cart, added: true, message: msg };
  }

  function removeItem(cart, id) {
    cart = cleanCart(cart);
    var i = cart.indexOf(id);
    if (i === -1) return { cart: cart, removed: false, message: "Tahle položka v košíku není." };
    cart.splice(i, 1);
    var msg = "Odebráno z košíku: " + CATALOG[id].name + ".";
    if (!hasOsvc(cart) && cart.indexOf("nastaveni-osvc") !== -1) {
      cart.splice(cart.indexOf("nastaveni-osvc"), 1);
      msg += " Pomoc při nastavení jsem odebral také, patří jen k OSVČ evidenci.";
    }
    return { cart: cart, removed: true, message: msg };
  }

  function total(cart) {
    return cleanCart(cart).reduce(function (sum, id) { return sum + CATALOG[id].price; }, 0);
  }

  /* Dvojice jednotlivých promptů, které jdou vyměnit za levnější balíček. */
  function bundleSavings(cart) {
    cart = cleanCart(cart);
    var out = [];
    BUNDLES.forEach(function (b) {
      var c = CATALOG[b].contains;
      if (cart.indexOf(b) === -1 && cart.indexOf(c[0]) !== -1 && cart.indexOf(c[1]) !== -1) {
        out.push({ bundle: b, saving: CATALOG[c[0]].price + CATALOG[c[1]].price - CATALOG[b].price });
      }
    });
    return out;
  }
  function swapToBundle(cart, bundleId) {
    cart = cleanCart(cart);
    if (BUNDLES.indexOf(bundleId) === -1) return { cart: cart, swapped: false, message: "Tohle není balíček." };
    CATALOG[bundleId].contains.forEach(function (single) {
      var i = cart.indexOf(single);
      if (i !== -1) cart.splice(i, 1);
    });
    if (cart.indexOf(bundleId) === -1) cart.push(bundleId);
    return { cart: cart, swapped: true, message: "Vyměněno za položku „" + CATALOG[bundleId].name + "“ za 499 Kč." };
  }

  /*
   * Platební tlačítka musí dělat přesně to, co říkají. Stripe odkazy vitríny jsou
   * pevné částky (299 / 499 / 798 Kč), takže jedna platba kartou jde jen tehdy,
   * když košík přesně odpovídá jednomu odkazu. Jinak vracíme tlačítko pro každou
   * položku zvlášť s její částkou, případně poznámku o doplatku e-mailem.
   */
  function paymentOptions(cart) {
    cart = cleanCart(cart);
    if (!cart.length) return { mode: "empty", buttons: [], note: "" };
    var sum = total(cart);
    if (cart.length === 1 && CATALOG[cart[0]].stripe) {
      return { mode: "single", buttons: [{ label: "Zaplatit " + CATALOG[cart[0]].name + " " + sum + " Kč kartou přes Stripe", href: CATALOG[cart[0]].stripe, amount: sum }], note: "" };
    }
    var sorted = cart.slice().sort().join(",");
    if (sorted === "nastaveni-osvc,osvc") {
      return { mode: "single", buttons: [{ label: "Zaplatit OSVČ evidence + pomoc při nastavení 798 Kč kartou přes Stripe", href: STRIPE_798, amount: 798 }], note: "" };
    }
    var buttons = [], unpaid = [];
    cart.forEach(function (id) {
      if (CATALOG[id].stripe) {
        buttons.push({ label: "Zaplatit " + CATALOG[id].name + " " + CATALOG[id].price + " Kč kartou přes Stripe", href: CATALOG[id].stripe, amount: CATALOG[id].price });
      } else {
        unpaid.push(CATALOG[id].name + " (" + CATALOG[id].price + " Kč)");
      }
    });
    var note = "Celkem " + sum + " Kč. Kartou přes Stripe se v tomhle složení platí po položkách, každé tlačítko zaplatí jen částku, kterou má v popisku.";
    if (unpaid.length) note += " Položka " + unpaid.join(", ") + " vlastní platební odkaz nemá, tu zaplatíš podle platebních údajů z e-mailu (převod s QR kódem).";
    note += " Jednou platbou za celý košík můžeš zaplatit převodem podle platebních údajů z e-mailu.";
    return { mode: "per-item", buttons: buttons, note: note };
  }

  /*
   * Odkaz do Tally s předvyplněnými položkami a částkou z košíku.
   * Parametry musí v Tally formuláři existovat jako hidden fields
   * (polozky, castka, produkt) a pole Produkt / Položky z košíku
   * musí mít nastavenou výchozí odpověď z těchto hidden fields,
   * jinak je Tally ignoruje a částka zůstane výchozí 299 Kč.
   * Produkt odpovídá volbám ve formuláři; pro součty mimo
   * 299/499/798 Kč se produkt neposílá a platba kartou ve
   * formuláři pro ně nestačí – platí se po položkách / převodem.
   */
  function tallyUrl(cart) {
    cart = cleanCart(cart);
    if (!cart.length) return TALLY_URL;
    var sum = total(cart);
    var items = cart.map(function (id) { return CATALOG[id].name + " – " + CATALOG[id].price + " Kč"; }).join("; ");
    var product = sum === 299 ? "Jeden prompt – 299 Kč"
      : sum === 499 ? "Balíček dvou promptů nebo pomoc při nastavení – 499 Kč"
      : sum === 798 ? "Prompt + pomoc při nastavení – 798 Kč"
      : null;
    var params = ["polozky=" + encodeURIComponent(items), "castka=" + sum];
    if (product) params.push("produkt=" + encodeURIComponent(product));
    return TALLY_URL + "?" + params.join("&");
  }

  var api = { CATALOG: CATALOG, TALLY_URL: TALLY_URL, cleanCart: cleanCart, addItem: addItem, removeItem: removeItem, total: total, bundleSavings: bundleSavings, swapToBundle: swapToBundle, paymentOptions: paymentOptions, tallyUrl: tallyUrl };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  function load() {
    try { return cleanCart(JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]")); } catch (e) { return []; }
  }
  function save(cart) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanCart(cart))); } catch (e) { /* košík pak žije jen v paměti stránky */ }
  }
  var cart = load();
  var statusEl = null;

  function announce(message) {
    if (!statusEl) {
      statusEl = document.createElement("p");
      statusEl.className = "cart-status";
      statusEl.setAttribute("aria-live", "polite");
      var main = document.querySelector("main");
      if (main) main.insertBefore(statusEl, main.children[1] || null);
    }
    statusEl.textContent = message;
  }
  function fmt(n) { return n.toLocaleString("cs-CZ") + " Kč"; }

  function renderNav() {
    document.querySelectorAll("[data-cart-nav]").forEach(function (a) {
      a.textContent = cart.length ? "Košík (" + cart.length + " · " + fmt(total(cart)) + ")" : "Košík";
    });
  }
  function renderAddButtons() {
    document.querySelectorAll("[data-add-to-cart]").forEach(function (btn) {
      var id = btn.getAttribute("data-add-to-cart");
      if (!isValidId(id)) return;
      var inCart = cart.indexOf(id) !== -1;
      var inBundle = CATALOG[id].kind === "prompt" && !!bundleContaining(cart, id);
      btn.disabled = inCart || inBundle;
      btn.textContent = inCart ? "✓ V košíku: " + CATALOG[id].name
        : inBundle ? "✓ Už je v balíčku v košíku: " + CATALOG[id].name
        : "Přidat do košíku: " + CATALOG[id].name + " – " + fmt(CATALOG[id].price);
    });
  }

  function renderCartPage() {
    var root = document.getElementById("kosik-obsah");
    if (!root) return;
    root.innerHTML = "";
    if (!cart.length) {
      root.innerHTML = "<p>Košík je prázdný. Zatím v něm nic není a není co platit.</p>" +
        "<p><a class=\"btn\" href=\"/\">Zobrazit všechny prompty</a><a class=\"btn btn2\" href=\"/balicek\">Zobrazit balíčky za 499 Kč</a></p>";
      return;
    }
    var list = document.createElement("div");
    cart.forEach(function (id) {
      var item = CATALOG[id];
      var row = document.createElement("div");
      row.className = "cart-row";
      var left = document.createElement("div");
      var title = document.createElement("strong");
      title.textContent = item.name;
      left.appendChild(title);
      if (item.contains) {
        var sub = document.createElement("div");
        sub.innerHTML = "<small>Obsahuje: " + item.contains.map(function (s) { return CATALOG[s].name; }).join(" + ") + "</small>";
        left.appendChild(sub);
      }
      var link = document.createElement("a");
      link.href = item.url;
      link.textContent = "Zobrazit položku";
      left.appendChild(document.createElement("br"));
      left.appendChild(link);
      var right = document.createElement("div");
      right.className = "cart-row-right";
      var price = document.createElement("div");
      price.className = "price";
      price.textContent = fmt(item.price);
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn2 cart-remove";
      remove.textContent = "Odebrat z košíku";
      remove.setAttribute("aria-label", "Odebrat z košíku: " + item.name);
      remove.addEventListener("click", function () {
        var r = removeItem(cart, id);
        cart = r.cart; save(cart); announce(r.message); renderAll();
      });
      right.appendChild(price); right.appendChild(remove);
      row.appendChild(left); row.appendChild(right);
      list.appendChild(row);
    });
    root.appendChild(list);

    bundleSavings(cart).forEach(function (s) {
      var p = document.createElement("p");
      p.className = "cart-saving";
      p.textContent = "Tyhle dva prompty máš v košíku jednotlivě. Jako balíček vyjdou o " + fmt(s.saving) + " levněji. ";
      var swap = document.createElement("button");
      swap.type = "button";
      swap.className = "btn";
      swap.textContent = "Vyměnit za " + CATALOG[s.bundle].name + " – 499 Kč";
      swap.addEventListener("click", function () {
        var r = swapToBundle(cart, s.bundle);
        cart = r.cart; save(cart); announce(r.message); renderAll();
      });
      p.appendChild(swap);
      root.appendChild(p);
    });

    var sum = document.createElement("p");
    sum.className = "cart-total";
    sum.textContent = "Celkem k zaplacení: " + fmt(total(cart));
    root.appendChild(sum);
    var vat = document.createElement("p");
    vat.innerHTML = "<small>Cena je konečná, prodávající není plátcem DPH. Digitální obsah se dodává po výslovném souhlasu s okamžitým zpřístupněním; práva z vadného plnění nejsou dotčena. Dodání po zaplacení nejpozději do 3 pracovních dnů jako označená kopie v zaheslovaném ZIPu.</small>";
    root.appendChild(vat);

    var checkout = document.createElement("div");
    checkout.className = "cart-checkout";
    var h = document.createElement("h2");
    h.textContent = "Objednávka a platba";
    checkout.appendChild(h);
    var step1 = document.createElement("p");
    step1.textContent = "1. Nejdřív vyplň objednávkový formulář a přečti si v něm podmínky. Položky a celková částka z košíku (" + fmt(total(cart)) + ") se do formuláře předvyplní, jen je zkontroluj. Ve formuláři si můžeš zvolit i platební údaje e-mailem pro převod s QR kódem.";
    checkout.appendChild(step1);
    var formBtn = document.createElement("a");
    formBtn.className = "btn";
    formBtn.href = tallyUrl(cart);
    formBtn.textContent = "1. Vyplnit objednávkový formulář";
    checkout.appendChild(formBtn);
    var step2 = document.createElement("p");
    step2.textContent = "2. Potom zaplať:";
    checkout.appendChild(step2);
    var pay = paymentOptions(cart);
    pay.buttons.forEach(function (b) {
      var a = document.createElement("a");
      a.className = "btn btn2";
      a.href = b.href;
      a.textContent = b.label;
      checkout.appendChild(a);
    });
    if (pay.note) {
      var note = document.createElement("p");
      note.innerHTML = "<small></small>";
      note.firstChild.textContent = pay.note;
      checkout.appendChild(note);
    }
    root.appendChild(checkout);

    var clear = document.createElement("button");
    clear.type = "button";
    clear.className = "btn btn2";
    clear.textContent = "Vyprázdnit celý košík";
    clear.addEventListener("click", function () {
      cart = []; save(cart); announce("Košík je vyprázdněný."); renderAll();
    });
    root.appendChild(clear);
  }

  /* Přímé odkazy na formulář na stránkách promptů/balíčků nesmí vést
   * na výchozí částku 299 Kč: předvyplní se z košíku, a když je košík
   * prázdný, podle stránky (balíček = 499 Kč, prompt = 299 Kč). */
  function renderTallyLinks() {
    var byPath = { "/osvc": ["osvc"], "/dpc": ["dpc"], "/kung-fu": ["kung-fu"], "/kvantove-vrstvy": ["kvantove-vrstvy"], "/balicek": ["balicek-osvc-dpc"] };
    var fallback = byPath[window.location.pathname.replace(/\.html$/, "")] || [];
    var effective = cart.length ? cart : fallback;
    if (!effective.length) return;
    document.querySelectorAll('a[href^="' + TALLY_URL + '"]').forEach(function (a) { a.href = tallyUrl(effective); });
  }

  function renderAll() { renderNav(); renderAddButtons(); renderCartPage(); renderTallyLinks(); }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-add-to-cart]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var r = addItem(cart, btn.getAttribute("data-add-to-cart"));
        cart = r.cart; save(cart); announce(r.message); renderAll();
      });
    });
    renderAll();
  });
})();
