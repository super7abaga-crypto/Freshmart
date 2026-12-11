/* Adds the 3D affordances and loads the 3D engine only when it is actually needed.
 *
 * The page ships no Three.js and no models: this file is a few kilobytes of plain JavaScript that
 * reads the model manifest, marks the products that have a real model, and pulls the engine in on the
 * first sign of interest (a tap on a 3D button, or the shelf scrolling into view). Devices without
 * WebGL, or with Save-Data on, keep the product photographs and never download the engine.
 */
(function () {
  "use strict";

  var manifestUrl = "/static/models/catalogue.json";
  var engineUrl = "/static/js/product3d.js";
  var state = { manifest: null, engine: null, loading: null, shelf: null, shelfObserver: null, cards: null };

  function win() {
    return window;
  }

  function supportsWebGL() {
    try {
      var canvas = win().document.createElement("canvas");
      var gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) return false;
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      return true;
    } catch (err) {
      return false;
    }
  }

  function saveDataOn() {
    var connection = win().navigator && win().navigator.connection;
    return Boolean(connection && connection.saveData);
  }

  function slowNetwork() {
    var connection = win().navigator && win().navigator.connection;
    if (!connection || !connection.effectiveType) return false;
    return /^(slow-2g|2g)$/.test(connection.effectiveType);
  }

  function offered() {
    if (saveDataOn()) return false;
    if (slowNetwork()) return false;
    return supportsWebGL();
  }

  function loadEngine() {
    if (state.engine) return Promise.resolve(state.engine);
    if (state.loading) return state.loading;
    state.loading = new Promise(function (resolve, reject) {
      var script = win().document.createElement("script");
      script.src = engineUrl;
      script.async = true;
      script.onload = function () {
        state.engine = win().FreshmartProduct3D || null;
        if (state.engine) resolve(state.engine);
        else reject(new Error("3D engine did not register"));
      };
      script.onerror = function () {
        state.loading = null;
        reject(new Error("3D engine failed to load"));
      };
      win().document.head.appendChild(script);
    });
    return state.loading;
  }

  function readJson(el) {
    try {
      return JSON.parse(el.textContent || "{}");
    } catch (err) {
      return {};
    }
  }

  function cardDetails(card) {
    var data = card.querySelector(".product-data");
    var product = data ? readJson(data) : {};
    var priceEl = card.querySelector(".price");
    var stockEl = card.querySelector(".stock-note");
    var photo = product.photo || "";
    var addBtn = card.querySelector(".qtyArea .add-btn");
    var stepper = card.querySelector(".qtyArea .stepper button:last-of-type");
    return {
      productId: card.getAttribute("data-product-id") || "",
      name: product.name || (card.querySelector("h3, h1") ? card.querySelector("h3, h1").textContent.trim() : ""),
      price: priceEl ? priceEl.textContent.trim() : "",
      // This storefront does not show a stock line, so the viewer says nothing rather than inventing one.
      stock: stockEl ? stockEl.textContent.trim() : "",
      photo: photo,
      canAdd: Boolean(addBtn || stepper),
      add: function () {
        if (addBtn) addBtn.click();
        else if (stepper) stepper.click();
      },
    };
  }

  function openViewer(card, entry) {
    var details = cardDetails(card);
    loadEngine()
      .then(function (engine) {
        if (!details.name || details.name !== entry.productName) {
          // Never show a model for a product it was not built for.
          if (details.name && details.name !== entry.productName) return;
        }
        engine.openProductViewer({
          product: entry.product,
          name: entry.productName,
          src: entry.src,
          accent: entry.accent,
          spin: entry.spin,
          neutral: Boolean(entry.neutral),
          price: details.price,
          stock: details.stock,
          photo: details.photo,
          canAdd: details.canAdd,
          onAdd: details.add,
        });
      })
      .catch(function () {
        /* the photograph stays; nothing else to do */
      });
  }

  function markCard(card, entry) {
    if (card.querySelector(".v3d-badge")) return;
    var wrap = card.querySelector(".photo-wrap") || card.querySelector(".thumb") || card;
    var button = win().document.createElement("button");
    button.type = "button";
    button.className = "v3d-badge";
    button.setAttribute("aria-label", "View " + entry.productName + " as an interactive 3D model");
    button.innerHTML = '<span aria-hidden="true">◈</span> 3D';
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      openViewer(card, entry);
    });
    wrap.appendChild(button);
  }

  /** The products in the current grid that have a real model, in catalogue order. */
  function cardItems(grid) {
    var items = [];
    (state.manifest.models || []).forEach(function (entry) {
      if (!grid.querySelector('.card[data-product-id="' + entry.product + '"]')) return;
      items.push({
        product: entry.product,
        name: entry.productName,
        src: entry.src,
        accent: entry.accent,
        neutral: Boolean(entry.neutral),
      });
    });
    return items;
  }

  /** Put the real models on the catalogue cards themselves, not only behind a button. */
  function mountCards() {
    var doc = win().document;
    var grid = doc.getElementById("productGrid");
    if (!grid) return;
    if (state.cards && state.cards.grid === grid) return;
    dropCards();
    var items = cardItems(grid);
    if (!items.length) return;

    var started = false;
    function start() {
      if (started) return;
      started = true;
      loadEngine()
        .then(function (engine) {
          if (!engine.mountCatalogueCards) return;
          if (!grid.isConnected) return;
          var handle = engine.mountCatalogueCards(grid, items);
          if (!handle) return;
          state.cards = { grid: grid, handle: handle };
          grid.classList.add("has-3d");
        })
        .catch(function () {
          /* the photographs stay */
        });
    }

    var observer = null;
    if ("IntersectionObserver" in win()) {
      observer = new (win().IntersectionObserver)(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            observer.disconnect();
            start();
          });
        },
        { rootMargin: "300px" }
      );
      observer.observe(grid);
    } else {
      start();
    }
    state.cards = { grid: grid, handle: null, observer: observer };
  }

  function dropCards() {
    if (!state.cards) return;
    if (state.cards.observer) state.cards.observer.disconnect();
    if (state.cards.handle) state.cards.handle.dispose();
    state.cards = null;
  }

  function decorate() {
    var manifest = state.manifest;
    if (!manifest) return;
    var doc = win().document;
    (manifest.models || []).forEach(function (entry) {
      var card = doc.querySelector('.card[data-product-id="' + entry.product + '"]');
      if (!card) return;
      markCard(card, entry);
    });
    mountCards();
    if (doc.querySelector(".hero")) buildShelf(manifest);
  }

  function buildShelf(manifest) {
    if (state.shelf) return;
    var doc = win().document;
    var hero = doc.querySelector(".hero");
    if (!hero || !hero.parentNode) return;
    var picked = [];
    var seen = {};
    (manifest.models || []).forEach(function (entry) {
      if (seen[entry.category]) return;
      seen[entry.category] = true;
      picked.push(entry);
    });
    picked = picked.slice(0, 4);
    if (picked.length < 3) return;

    var section = doc.createElement("section");
    section.className = "wrap shelf3d";
    section.id = "shelf3d";
    section.setAttribute("aria-labelledby", "shelf3dTitle");
    var labels = picked
      .map(function (entry) {
        return (
          '<li><span class="shelf3d-dot" style="--dot:' +
          (entry.accent || "#e9e2d2") +
          '"></span>' +
          entry.productName +
          "<small>" +
          entry.category +
          "</small></li>"
        );
      })
      .join("");
    section.innerHTML =
      '<div class="shelf3d-head"><h2 id="shelf3dTitle">Look around the shelf</h2>' +
      '<p>Real 3D models of what we stock. Drag to turn the shelf, then open any product.</p></div>' +
      '<div class="shelf3d-stage"><p class="shelf3d-status" role="status">Scroll to load the 3D shelf…</p></div>' +
      '<ul class="shelf3d-labels">' +
      labels +
      "</ul>";
    hero.parentNode.insertBefore(section, hero.nextSibling);

    var stage = section.querySelector(".shelf3d-stage");
    var status = section.querySelector(".shelf3d-status");
    var started = false;

    function start() {
      if (started) return;
      started = true;
      // Never race the page: the engine is fetched once the store is already usable.
      later(function () {
        loadEngine()
        .then(function (engine) {
          var items = picked.map(function (entry) {
            return {
              product: entry.product,
              name: entry.productName,
              src: entry.src,
              accent: entry.accent,
              spin: 0,
            };
          });
          var handle = engine.mountShelf(stage, items);
          if (!handle) {
            section.hidden = true;
            return;
          }
          if (status) status.hidden = true;
          state.shelf = handle;
        })
        .catch(function () {
          section.hidden = true;
        });
      }, 400);
    }

    if ("IntersectionObserver" in win()) {
      state.shelfObserver = new (win().IntersectionObserver)(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              start();
              state.shelfObserver.disconnect();
            }
          });
        },
        { rootMargin: "0px" }
      );
      state.shelfObserver.observe(section);
    } else {
      start();
    }
  }

  function arm() {
    if (!offered()) return;
    // The catalogue arrives from HTMX, so listen before anything is fetched: a swap that lands first
    // must not leave the cards unmarked.
    var doc = win().document;
    doc.body.addEventListener("htmx:afterSwap", function () {
      if (!state.manifest) return;
      dropCards();
      decorate();
    });
    win()
      .fetch(manifestUrl, { credentials: "same-origin", cache: "no-cache" })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (manifest) {
        if (!manifest || !manifest.models) return;
        state.manifest = manifest;
        decorate();
        // The grid is swapped in by HTMX right after load; catch it if it is not here yet.
        var tries = 0;
        (function retry() {
          if (doc.getElementById("productGrid") || tries >= 10) return;
          tries += 1;
          later(function () {
            decorate();
            retry();
          }, 300);
        })();
      })
      .catch(function () {
        /* the existing product art remains */
      });
  }

  function later(fn, ms) {
    if (win().requestIdleCallback) win().requestIdleCallback(fn, { timeout: ms });
    else win().setTimeout(fn, ms);
  }

  var doc = win().document;
  if (doc.readyState === "complete") later(arm, 600);
  else {
    win().addEventListener("load", function () {
      later(arm, 600);
    });
  }

  win().FreshmartProduct3DLoader = {
    /** Exposed for tests and debugging: the manifest currently in use. */
    manifest: function () {
      return state.manifest;
    },
    /** Exposed for tests and evidence: turn a card's model the way a drag would. */
    turnCard: function (productId, yawDelta, pitchDelta) {
      if (!state.cards || !state.cards.handle) return false;
      return state.cards.handle.turn(productId, yawDelta, pitchDelta || 0);
    },
    cards: function () {
      return state.cards && state.cards.handle ? state.cards.handle : null;
    },
    openFor: function (productId) {
      var doc2 = win().document;
      var card = doc2.querySelector('.card[data-product-id="' + productId + '"]');
      var entry = state.manifest
        ? state.manifest.models.filter(function (m) {
            return m.product === productId;
          })[0]
        : null;
      if (card && entry) openViewer(card, entry);
    },
  };
})();
