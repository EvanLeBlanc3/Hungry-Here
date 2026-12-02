/* Hungry, Here — find food near you (or near anywhere).
 * Data: OpenStreetMap via the free Overpass API (no key, no login).
 * Address lookup: Photon geocoder by komoot (no key, no login).
 */
(() => {
  "use strict";

  // ---------- Config ----------
  // Bump this AND version.json together whenever you publish a change.
  const APP_VERSION = "8";
  const OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];
  const PHOTON = "https://photon.komoot.io";
  const METERS_PER_MILE = 1609.344;
  const STORE_KEY = "hungryHere.settings.v1";

  const DISTANCES = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5];

  // Each category: id, label, emoji, and a test(tags, nameLower, cuisines[]) function
  // Match whole cuisine tokens (so "tea" never matches "steak_house")
  const has = (list, ...words) => list.some((c) => {
    const tokens = c.split(/[_\s-]+/);
    return words.some((w) => c === w || tokens.some((tok) => tok.startsWith(w)));
  });
  const nameHas = (name, ...words) => words.some((w) => name.includes(w));

  const CATEGORIES = [
    { id: "all", label: "Everything", emoji: "🍽️", test: () => true },
    { id: "burgers", label: "Burgers", emoji: "🍔",
      test: (t, n, c) => has(c, "burger", "american", "diner", "hot_dog") || nameHas(n, "burger", "grill") },
    { id: "pizza", label: "Pizza", emoji: "🍕",
      test: (t, n, c) => has(c, "pizza") || nameHas(n, "pizza", "pizzeria") },
    { id: "mexican", label: "Mexican", emoji: "🌮",
      test: (t, n, c) => has(c, "mexican", "tex-mex", "taco", "burrito", "latin") || nameHas(n, "taco", "taqueria", "burrito", "cantina") },
    { id: "chinese", label: "Chinese", emoji: "🥡",
      test: (t, n, c) => has(c, "chinese", "dim_sum", "cantonese", "szechuan", "sichuan", "dumpling") },
    { id: "japanese", label: "Sushi & Japanese", emoji: "🍣",
      test: (t, n, c) => has(c, "japanese", "sushi", "ramen", "poke") || nameHas(n, "sushi", "ramen") },
    { id: "italian", label: "Italian", emoji: "🍝",
      test: (t, n, c) => has(c, "italian", "pasta") || nameHas(n, "trattoria", "osteria", "ristorante") },
    { id: "asian", label: "Thai, Korean & Viet", emoji: "🍜",
      test: (t, n, c) => has(c, "thai", "korean", "vietnamese", "asian", "filipino", "pho", "malaysian", "indonesian") || nameHas(n, "pho ", "thai") },
    { id: "indian", label: "Indian", emoji: "🍛",
      test: (t, n, c) => has(c, "indian", "pakistani", "nepalese", "bangladeshi", "curry") },
    { id: "mediterranean", label: "Mediterranean", emoji: "🥙",
      test: (t, n, c) => has(c, "mediterranean", "greek", "middle_eastern", "lebanese", "turkish", "kebab", "falafel", "persian", "gyro") },
    { id: "chicken", label: "Chicken & Wings", emoji: "🍗",
      test: (t, n, c) => has(c, "chicken", "wings") || nameHas(n, "chicken", "wings") },
    { id: "bbq", label: "BBQ & Steak", emoji: "🍖",
      test: (t, n, c) => has(c, "barbecue", "bbq", "steak", "grill") || nameHas(n, "bbq", "barbecue", "steak", "smokehouse") },
    { id: "sandwich", label: "Sandwiches & Deli", emoji: "🥪",
      test: (t, n, c) => has(c, "sandwich", "deli", "sub", "bagel") || nameHas(n, "deli", "sandwich", "subs") },
    { id: "seafood", label: "Seafood", emoji: "🦞",
      test: (t, n, c) => has(c, "seafood", "fish", "oyster", "crab", "lobster") || nameHas(n, "seafood", "oyster", "crab", "fish") },
    { id: "breakfast", label: "Breakfast & Brunch", emoji: "🥞",
      test: (t, n, c) => has(c, "breakfast", "brunch", "pancake", "waffle", "donut", "bagel", "crepe") || nameHas(n, "pancake", "breakfast", "brunch", "donut", "waffle") },
    { id: "veggie", label: "Vegetarian & Salad", emoji: "🥗",
      test: (t, n, c) => has(c, "vegetarian", "vegan", "salad", "juice") ||
        ["yes", "only"].includes(t["diet:vegan"]) || ["yes", "only"].includes(t["diet:vegetarian"]) },
    { id: "coffee", label: "Coffee & Café", emoji: "☕",
      test: (t, n, c) => t.amenity === "cafe" || has(c, "coffee", "tea", "bubble_tea") },
    { id: "dessert", label: "Dessert", emoji: "🍦",
      test: (t, n, c) => t.amenity === "ice_cream" || has(c, "ice_cream", "dessert", "frozen_yogurt", "cake", "donut", "gelato", "bakery", "pastry") },
    { id: "fastfood", label: "Fast Food", emoji: "🍟",
      test: (t) => t.amenity === "fast_food" || t.amenity === "food_court" },
    { id: "bars", label: "Bars & Pubs", emoji: "🍺",
      test: (t) => ["bar", "pub", "biergarten"].includes(t.amenity) },
  ];

  const AMENITY_LABEL = {
    restaurant: "Restaurant",
    fast_food: "Fast Food",
    cafe: "Café",
    food_court: "Food Court",
    ice_cream: "Ice Cream",
    bar: "Bar",
    pub: "Pub",
    biergarten: "Beer Garden",
  };

  // ---------- State ----------
  const saved = loadSettings();
  const state = {
    radius: DISTANCES.includes(saved.radius) ? saved.radius : 0.5,
    category: CATEGORIES.some((c) => c.id === saved.category) ? saved.category : "all",
    sort: saved.sort === "name" ? "name" : "distance",
    center: null,        // { lat, lon, label, source: "gps" | "address" }
    gps: null,           // last known GPS fix { lat, lon, label }
    places: [],          // raw places for current center (fetched at fetchedRadius)
    fetchedKey: null,    // center key the places belong to
    fetchedRadius: 0,    // radius (mi) the places were fetched at
    loading: false,
    source: null,
    theme: saved.theme || "arcade",
    collapsed: { range: !!(saved.collapsed && saved.collapsed.range), food: !!(saved.collapsed && saved.collapsed.food) },
    diag: null,
  };
  let fetchController = null;
  let debounceTimer = null;
  let requestSeq = 0;
  const memoryCache = new Map(); // key: centerKey|radius -> places[]

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const els = {
    where: $("whereChip"),
    whereText: $("whereText"),
    relocate: $("relocateBtn"),
    form: $("addressForm"),
    input: $("addressInput"),
    goBtn: document.querySelector(".go-btn"),
    distChips: $("distanceChips"),
    catChips: $("categoryChips"),
    count: $("countText"),
    results: $("results"),
    status: $("statusBox"),
    sortBtns: document.querySelectorAll(".sort-btn"),
  };


  // ---------- Themes ----------
  const THEMES = [
    { id: "arcade", name: "Neon Arcade", emoji: "🕹️", color: "#0b0820", sw: ["#ff2e88", "#19e6ff", "#a6ff3b"],
      text: { tag: '<span class="blink">▶</span> PRESS START TO EAT', range: "Range", food: "Select Food Class",
        loading: "LOADING LEVEL…", empty: "NO LOOT IN RANGE", fail: "CONNECTION LOST", place: "Warp to an address, city, or place…", go: "GO ▶", spin: "🕹️",
        locate: "LOCATING PLAYER…", locateSpin: "📡", warp: "WARPING TO ADDRESS…", warpSpin: "🔎", emptyIcon: "👾", failIcon: "💀" } },
    { id: "brick", name: "Brick Oven", emoji: "🔥", color: "#1a0d08", sw: ["#ff5a1f", "#ffb347", "#8a3a1e"],
      text: { tag: "Wood-fired at 900°F", range: "How far to the fire", food: "From the Oven",
        loading: "Stoking the oven…", empty: "Oven's cold out here", fail: "The fire went out", place: "Bake near an address…", go: "Go ›", spin: "🍕",
        locate: "Finding your seat by the fire…", locateSpin: "🔥", warp: "Sliding over to that address…", warpSpin: "🪵", emptyIcon: "🧱", failIcon: "💨" } },
    { id: "stars", name: "Under the Stars", emoji: "✨", color: "#070b1f", sw: ["#ffcf6e", "#9ec5ff", "#16224a"],
      text: { tag: "Al fresco, wherever you are", range: "How far to wander", food: "What sounds good",
        loading: "Stargazing for food…", empty: "Just stars out here", fail: "Clouds rolled in", place: "Dine near an address…", go: "Go ›", spin: "🌙",
        locate: "Following the North Star…", locateSpin: "⭐", warp: "Charting a course…", warpSpin: "🧭", emptyIcon: "🌌", failIcon: "☁️" } },
    { id: "diner", name: "Retro Diner", emoji: "🍔", color: "#13171a", sw: ["#ff3b4f", "#6ee7c8", "#ffd23f"],
      text: { tag: "Open 24 hours · Bottomless coffee", range: "How far, hon?", food: "Blue Plate Specials",
        loading: "Flipping patties…", empty: "No booths open nearby", fail: "Jukebox is broken", place: "Slide into an address…", go: "GO ›", spin: "🥤",
        locate: "Finding you a booth…", locateSpin: "🍳", warp: "Cruising over there…", warpSpin: "🚗", emptyIcon: "🍽️", failIcon: "📻" } },
  ];
  const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
  const T = (k) => themeById(state.theme).text[k];

  function applyTheme(id) {
    const th = themeById(id);
    state.theme = th.id;
    document.documentElement.dataset.theme = th.id;
    const meta = document.getElementById("themeColor");
    if (meta) meta.setAttribute("content", th.color);
    document.getElementById("tagline").innerHTML = th.text.tag;
    document.getElementById("rangeTitle").textContent = th.text.range;
    document.getElementById("foodTitle").textContent = th.text.food;
    els.input.placeholder = th.text.place;
    const h1 = document.querySelector("h1");
    h1.textContent = th.id === "arcade" ? "HUNGRY, HERE" : "Hungry, Here";
    fitTitle();
    document.querySelectorAll("#themeGrid .theme-tile").forEach((b) =>
      b.setAttribute("aria-checked", String(b.dataset.value === th.id)));
    if (!state.loading && state.places.length) render();
    else refreshStatus(); // swap a spinner that's already on screen to the new theme
  }

  // Shrink the title until it fits beside the buttons, whatever font iOS picks
  function fitTitle() {
    const h1 = document.querySelector("h1");
    h1.style.fontSize = "";
    let size = parseFloat(getComputedStyle(h1).fontSize);
    while (h1.scrollWidth > h1.clientWidth + 1 && size > 14) {
      size -= 1;
      h1.style.fontSize = size + "px";
    }
  }
  window.addEventListener("resize", fitTitle);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle);

  function buildThemeGrid() {
    const grid = document.getElementById("themeGrid");
    grid.innerHTML = THEMES.map((t) => `
      <button type="button" class="theme-tile" role="radio" data-theme="${t.id}" data-value="${t.id}">
        <span class="tile-scene" aria-hidden="true"></span>
        <span class="tile-body">
          <span class="tile-name">${t.name}</span>
          <span class="tile-sw" aria-hidden="true">${t.sw.map((c) => `<i style="background:${c}"></i>`).join("")}</span>
        </span>
        <span class="tile-emo" aria-hidden="true">${t.emoji}</span>
      </button>`).join("");
    const sheet = document.getElementById("themeSheet");
    const open = () => { sheet.hidden = false; };
    const close = () => { sheet.hidden = true; };
    document.getElementById("themeBtn").addEventListener("click", open);
    document.getElementById("themeClose").addEventListener("click", close);
    sheet.addEventListener("click", (e) => { if (e.target === sheet) close(); });
    grid.addEventListener("click", (e) => {
      const tile = e.target.closest(".theme-tile");
      if (!tile) return;
      applyTheme(tile.dataset.value);
      saveSettings();
      setTimeout(close, 180);
    });
  }

  // ---------- Init ----------
  buildDistanceChips();
  buildCategoryChips();
  buildThemeGrid();
  applyTheme(state.theme);
  setupCollapsibles();
  syncSortButtons();
  wireEvents();
  locateMe(); // capture location immediately on open

  setupUpdates();

  // ---------- Auto-update ----------
  // Every time the app opens (or comes back from the background) it asks GitHub
  // for version.json — bypassing every cache. If the number changed, it wipes the
  // old cached files and reloads straight into the new version.
  function setupUpdates() {
    const LAST = "hungryHere.lastVersion";
    try {
      const prev = localStorage.getItem(LAST);
      if (prev && prev !== APP_VERSION) showToast(`✨ Updated to version ${APP_VERSION}`);
      localStorage.setItem(LAST, APP_VERSION);
    } catch (_) {}

    let reg = null;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
        .then((r) => { reg = r; })
        .catch(() => {});
    }

    let checking = false;
    let lastCheck = 0;
    async function check() {
      if (checking || Date.now() - lastCheck < 15000) return;
      checking = true; lastCheck = Date.now();
      try {
        if (reg) reg.update().catch(() => {});
        const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const { version } = await res.json();
        if (version && String(version) !== APP_VERSION) await installUpdate(String(version));
      } catch (_) { /* offline — try next time */ }
      finally { checking = false; }
    }

    async function installUpdate(version) {
      // Loop guard: only auto-reload once per new version
      const key = "hungryHere.reloadedFor";
      if (sessionStorage.getItem(key) === version) return;
      sessionStorage.setItem(key, version);
      showToast("⬇️ New version found — updating…");
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch (_) {}
      const url = new URL(location.href);
      url.searchParams.set("v", version);
      setTimeout(() => location.replace(url.toString()), 400);
    }

    check();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
    window.addEventListener("pageshow", (e) => { if (e.persisted) check(); });
  }

  function showToast(msg) {
    const t = document.getElementById("updateToast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------- Collapsible Range / Food Class ----------
  function setupCollapsibles() {
    document.querySelectorAll(".sec-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = btn.dataset.sec;
        state.collapsed[sec] = !state.collapsed[sec];
        syncCollapsibles();
        saveSettings();
      });
    });
    syncCollapsibles();
  }
  function syncCollapsibles() {
    [["range", "rangeSec"], ["food", "foodSec"]].forEach(([sec, id]) => {
      const el = document.getElementById(id);
      el.classList.toggle("collapsed", state.collapsed[sec]);
      el.querySelector(".sec-toggle").setAttribute("aria-expanded", String(!state.collapsed[sec]));
    });
    const cat = CATEGORIES.find((c) => c.id === state.category) || CATEGORIES[0];
    document.getElementById("rangeVal").textContent = `${formatMiles(state.radius)} mi`;
    document.getElementById("foodVal").textContent = `${cat.emoji} ${cat.label}`;
    if (!state.collapsed.range) scrollChipIntoView(els.distChips);
    if (!state.collapsed.food) scrollChipIntoView(els.catChips);
  }

  // ---------- UI builders ----------
  function buildDistanceChips() {
    els.distChips.innerHTML = "";
    DISTANCES.forEach((d) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.setAttribute("role", "radio");
      b.dataset.value = String(d);
      b.textContent = formatMiles(d);
      b.setAttribute("aria-checked", String(d === state.radius));
      els.distChips.appendChild(b);
    });
    scrollChipIntoView(els.distChips);
  }

  function buildCategoryChips() {
    els.catChips.innerHTML = "";
    CATEGORIES.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.setAttribute("role", "radio");
      b.dataset.value = c.id;
      b.innerHTML = `<span class="emo" aria-hidden="true">${c.emoji}</span>${c.label}`;
      b.setAttribute("aria-checked", String(c.id === state.category));
      els.catChips.appendChild(b);
    });
    scrollChipIntoView(els.catChips);
  }

  function scrollChipIntoView(container) {
    requestAnimationFrame(() => {
      const sel = container.querySelector('[aria-checked="true"]');
      if (!sel) return;
      const right = sel.offsetLeft + sel.offsetWidth;
      // Only scroll if the selected chip would be hidden off the right edge
      if (right > container.clientWidth - 8) container.scrollLeft = right - container.clientWidth + 24;
    });
  }

  function syncSortButtons() {
    els.sortBtns.forEach((b) => {
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(b.dataset.sort === state.sort));
    });
  }

  // ---------- Events ----------
  function wireEvents() {
    els.distChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.radius = Number(chip.dataset.value);
      syncCollapsibles();
      els.distChips.querySelectorAll(".chip").forEach((c) =>
        c.setAttribute("aria-checked", String(c === chip)));
      saveSettings();
      // Smaller radius we already have? Instant. Bigger? Debounce a fetch.
      if (state.fetchedKey === keyFor(state.center) && state.fetchedRadius >= state.radius) {
        render();
      } else {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(loadPlaces, 350);
      }
    });

    els.catChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.category = chip.dataset.value;
      syncCollapsibles();
      els.catChips.querySelectorAll(".chip").forEach((c) =>
        c.setAttribute("aria-checked", String(c === chip)));
      saveSettings();
      if (!state.loading) render(); // category filtering is local — no new request
    });

    els.sortBtns.forEach((b) =>
      b.addEventListener("click", () => {
        state.sort = b.dataset.sort;
        syncSortButtons();
        saveSettings();
        if (!state.loading) render();
      }));

    els.relocate.addEventListener("click", () => {
      els.input.value = "";
      locateMe(true);
    });

    els.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = els.input.value.trim();
      els.input.blur();
      if (q) searchAddress(q);
    });

    els.status.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      if (btn.dataset.action === "retry") loadPlaces();
      if (btn.dataset.action === "locate") locateMe(true);
      if (btn.dataset.action === "wider") {
        const next = DISTANCES.find((d) => d > state.radius);
        if (next) els.distChips.querySelector(`[data-value="${next}"]`).click();
      }
      if (btn.dataset.action === "everything") {
        els.catChips.querySelector('[data-value="all"]').click();
      }
    });
  }

  // ---------- Location ----------
  function locateMe(force = false) {
    if (!("geolocation" in navigator)) {
      setWhere("GPS offline — type an address above", "");
      showStatus("🧭", "NO GPS DETECTED", "Type an address above and we'll scan for food around it.");
      return;
    }
    // Reuse a recent fix if we have one and the user didn't ask for a fresh one
    if (state.gps && !force) {
      setCenter({ ...state.gps, source: "gps" });
      return;
    }
    els.relocate.classList.add("spinning");
    setWhere("Acquiring player position…", "");
    clearList();
    showStatus(() => spinner("locateSpin"), () => T("locate"),
      "If iPhone asks, tap Allow so we can find nearby food.");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        els.relocate.classList.remove("spinning");
        const fix = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: "Your current location" };
        state.gps = fix;
        setCenter({ ...fix, source: "gps" });
        reverseLabel(fix);
      },
      (err) => {
        els.relocate.classList.remove("spinning");
        setWhere("Position unknown — try an address", "");
        const denied = err && err.code === 1;
        showStatus("🙈",
          denied ? "LOCATION ACCESS DENIED" : "GPS SIGNAL LOST",
          denied
            ? "Turn it on in Settings › Privacy & Security › Location Services (Safari Websites), or just type an address above."
            : "Your phone couldn't get a GPS fix. Try again, or type an address above.",
          [{ action: "locate", label: "↻ Retry" }]);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  async function reverseLabel(fix) {
    try {
      const url = `${PHOTON}/reverse?lat=${fix.lat}&lon=${fix.lon}&lang=en&limit=1`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      const f = data.features && data.features[0];
      if (!f) return;
      const p = f.properties || {};
      const street = [p.housenumber, p.street].filter(Boolean).join(" ") || p.name;
      const label = [street, p.city || p.district || p.locality].filter(Boolean).join(", ");
      if (label) {
        fix.label = `Near ${label}`;
        if (state.center && state.center.source === "gps" && state.center.lat === fix.lat) {
          state.center.label = fix.label;
          setWhere(fix.label, "gps");
        }
      }
    } catch (_) { /* label is a nice-to-have */ }
  }

  async function searchAddress(q) {
    els.goBtn.disabled = true;
    setWhere(`Looking up “${q}”…`, "");
    clearList();
    showStatus(() => spinner("warpSpin"), () => T("warp"), "");
    try {
      const params = new URLSearchParams({ q, limit: "1", lang: "en" });
      if (state.gps) { params.set("lat", state.gps.lat); params.set("lon", state.gps.lon); }
      const res = await fetch(`${PHOTON}/api/?${params}`);
      if (!res.ok) throw new Error(`Geocoder said ${res.status}`);
      const data = await res.json();
      const f = data.features && data.features[0];
      if (!f) {
        setWhere("Address not found", "");
        showStatus("🤷", "ADDRESS NOT FOUND",
          "Try adding a city and state, like “233 S Wacker Dr, Chicago, IL”.");
        return;
      }
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties || {};
      const street = [p.housenumber, p.street].filter(Boolean).join(" ");
      const label = [p.name && p.name !== street ? p.name : null, street, p.city, p.state]
        .filter(Boolean).join(", ") || q;
      setCenter({ lat, lon, label: `Near ${label}`, source: "address" });
    } catch (err) {
      setWhere("Address lookup failed", "");
      showStatus("📡", "WARP FAILED",
        "The free address service didn't answer. Check your connection and try again.");
    } finally {
      els.goBtn.disabled = false;
    }
  }

  function setCenter(center) {
    state.center = center;
    setWhere(center.label, center.source);
    loadPlaces();
  }

  function setWhere(text, source) {
    els.whereText.textContent = text;
    els.where.classList.toggle("gps", source === "gps");
    els.where.classList.toggle("address", source === "address");
  }

  // ---------- Data ----------
  function keyFor(c) {
    return c ? `${c.lat.toFixed(4)},${c.lon.toFixed(4)}` : null;
  }

  async function loadPlaces() {
    if (!state.center) return;
    const key = keyFor(state.center);
    const radius = state.radius;

    // Already have a bigger (or equal) circle for this spot? Filter locally.
    if (state.fetchedKey === key && state.fetchedRadius >= radius) { render(); return; }

    // Check memory cache for any radius >= requested
    for (const [k, v] of memoryCache) {
      const [ck, cr] = k.split("|");
      if (ck === key && Number(cr) >= radius) {
        state.places = v.places; state.source = v.source;
        state.fetchedKey = key; state.fetchedRadius = Number(cr);
        render(); return;
      }
    }

    if (fetchController) fetchController.abort();
    fetchController = new AbortController();
    const signal = fetchController.signal;
    const seq = ++requestSeq;
    const center = state.center;
    state.loading = true;
    clearList();
    els.count.textContent = " ";
    showStatus(() => spinner("spin"), () => T("loading"),
      `Scanning for food within ${formatMiles(radius)} mi.`);

    // Two free sources race each other:
    //  • Overpass (OpenStreetMap) — richest data (cuisine, hours, phone), but often overloaded.
    //  • Photon (komoot) — fast backup, fewer details, max ~50 places per type.
    // Whichever answers first gets shown; Overpass replaces Photon if it arrives later.
    const diag = { overpass: "…", photon: "…" };
    let shown = null; // "overpass" | "photon"

    const commit = (places, source) => {
      if (seq !== requestSeq) return;
      state.places = places;
      state.source = source;
      state.fetchedKey = key;
      state.fetchedRadius = radius;
      memoryCache.set(`${key}|${radius}`, { places, source });
      state.loading = false;
      shown = source;
      render();
    };

    const overpassP = fetchOverpass(center, radius, signal)
      .then((places) => { diag.overpass = "ok"; commit(places, "overpass"); return true; })
      .catch((err) => { diag.overpass = shortErr(err); return false; });

    const photonP = fetchPhoton(center, radius, signal)
      .then((places) => {
        diag.photon = "ok";
        if (shown !== "overpass") commit(places, "photon");
        return true;
      })
      .catch((err) => { diag.photon = shortErr(err); return false; });

    const [okA, okB] = await Promise.all([overpassP, photonP]);
    if (signal.aborted || seq !== requestSeq) return;
    state.diag = diag;
    if (!okA && !okB) {
      state.loading = false;
      showStatus(() => T("failIcon"), () => T("fail"),
        "Both free restaurant servers failed to answer. Check your signal and hit Retry in a few seconds.",
        [{ action: "retry", label: "↻ Retry" }],
        `Overpass: ${diag.overpass} · Photon: ${diag.photon}`);
    } else if (!state.loading) {
      render(); // refresh the source badge
    }
  }

  function shortErr(err) {
    if (!err) return "error";
    if (err.name === "AbortError") return "timed out";
    if (err.message === "Failed to fetch" || err.message === "Load failed") return "blocked/offline";
    return err.message || "error";
  }

  async function fetchOverpass(center, miles, signal) {
    const meters = Math.round(miles * METERS_PER_MILE);
    const query =
      `[out:json][timeout:20];` +
      `nwr["amenity"~"^(restaurant|fast_food|cafe|food_court|ice_cream|bar|pub|biergarten)$"]` +
      `["name"](around:${meters},${center.lat},${center.lon});` +
      `out tags center qt;`;
    const body = "data=" + encodeURIComponent(query);

    let lastErr;
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetchWithTimeout(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
          body,
          signal,
          referrerPolicy: "strict-origin-when-cross-origin", // Overpass requires a Referer from browsers
        }, 15000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || !Array.isArray(data.elements)) throw new Error("bad data");
        if (data.remark && /runtime error|timed out/i.test(data.remark) && !data.elements.length) {
          throw new Error("server busy");
        }
        return normalize(data.elements, center);
      } catch (err) {
        if (signal.aborted) throw err;
        lastErr = err; // try the backup mirror once
      }
    }
    throw lastErr || new Error("failed");
  }

  // Photon reverse search filtered to food tags. Grouped so each group can return up to 50.
  const PHOTON_GROUPS = [
    ["amenity:restaurant"],
    ["amenity:fast_food", "amenity:food_court"],
    ["amenity:cafe", "amenity:ice_cream"],
    ["amenity:bar", "amenity:pub", "amenity:biergarten"],
  ];

  async function fetchPhoton(center, miles, signal) {
    const km = (miles * METERS_PER_MILE / 1000).toFixed(2);
    const results = await Promise.allSettled(PHOTON_GROUPS.map(async (tags) => {
      const params = new URLSearchParams({
        lat: center.lat, lon: center.lon, radius: km, limit: "50", lang: "en", distance_sort: "true",
      });
      tags.forEach((t) => params.append("osm_tag", t));
      const res = await fetchWithTimeout(`${PHOTON}/reverse?${params}`, { signal }, 15000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.features || []).map((f) => {
        const p = f.properties || {};
        const [lon, lat] = (f.geometry && f.geometry.coordinates) || [];
        const extra = p.extra || {};
        return {
          type: p.osm_type || "N", id: p.osm_id, lat, lon,
          tags: {
            ...extra,
            amenity: p.osm_value,
            name: p.name,
            "addr:housenumber": p.housenumber,
            "addr:street": p.street,
            "addr:city": p.city || p.locality || p.district,
            "addr:state": p.state,
            "addr:postcode": p.postcode,
          },
        };
      });
    }));
    const ok = results.filter((r) => r.status === "fulfilled");
    if (!ok.length) throw results[0].reason;
    return normalize(ok.flatMap((r) => r.value), center);
  }

  function fetchWithTimeout(url, opts, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    if (opts.signal) opts.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
    return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(timer));
  }

  function normalize(elements, center) {
    const seen = new Set();
    const out = [];
    for (const el of elements) {
      const t = Object.fromEntries(Object.entries(el.tags || {}).filter(([, v]) => v != null && v !== ""));
      const lat = el.lat ?? (el.center && el.center.lat);
      const lon = el.lon ?? (el.center && el.center.lon);
      if (!t.name || lat == null || lon == null) continue;
      const dedupe = `${t.name.toLowerCase()}|${lat.toFixed(4)}|${lon.toFixed(4)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);

      const cuisines = (t.cuisine || "").toLowerCase().split(/[;,]/).map((s) => s.trim()).filter(Boolean);
      const nameLower = ` ${t.name.toLowerCase()} `;
      const cats = CATEGORIES.filter((c) => c.id !== "all" && c.test(t, nameLower, cuisines)).map((c) => c.id);

      out.push({
        id: `${el.type}/${el.id}`,
        name: t.name,
        lat, lon,
        miles: haversineMiles(center.lat, center.lon, lat, lon),
        kind: describeKind(t, cuisines),
        emoji: pickEmoji(cats, t),
        cats,
        address: buildAddress(t),
        phone: t.phone || t["contact:phone"] || "",
        website: t.website || t["contact:website"] || "",
        hours: t.opening_hours || "",
      });
    }
    return out;
  }

  function buildAddress(t) {
    const line1 = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    const cityState = [t["addr:city"], t["addr:state"]].filter(Boolean).join(", ");
    const line2 = [cityState, t["addr:postcode"]].filter(Boolean).join(" ");
    if (t["addr:full"]) return t["addr:full"];
    if (!line1 && !line2) return "";
    return [line1, line2].filter(Boolean).join(", ");
  }

  function describeKind(t, cuisines) {
    const pretty = cuisines.slice(0, 3).map((c) =>
      c.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()));
    const base = AMENITY_LABEL[t.amenity] || "Restaurant";
    return pretty.length ? `${pretty.join(" · ")} · ${base}` : base;
  }

  function pickEmoji(cats, t) {
    // Prefer the most specific food category over generic ones
    const generic = new Set(["fastfood", "bars"]);
    const specific = cats.find((c) => !generic.has(c));
    const id = specific || cats[0];
    if (id) return CATEGORIES.find((c) => c.id === id).emoji;
    if (t.amenity === "cafe") return "☕";
    return "🍽️";
  }

  function haversineMiles(lat1, lon1, lat2, lon2) {
    const R = 3958.7613;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  // ---------- Render ----------
  function render() {
    hideStatus();
    const cat = CATEGORIES.find((c) => c.id === state.category) || CATEGORIES[0];
    let list = state.places.filter((p) =>
      p.miles <= state.radius && (cat.id === "all" || p.cats.includes(cat.id)));

    list.sort(state.sort === "name"
      ? (a, b) => a.name.localeCompare(b.name)
      : (a, b) => a.miles - b.miles);

    const n = list.length;
    els.count.innerHTML = `<b>${n}</b> ${n === 1 ? "spot" : "spots"} in range` +
      (state.source ? ` <span class="src src-${state.source}">${state.source === "overpass" ? "OSM·FULL" : "QUICK SCAN"}</span>` : "");

    if (!n) {
      clearList();
      const actions = [];
      if (DISTANCES.some((d) => d > state.radius)) actions.push({ action: "wider", label: "▲ Boost range" });
      if (cat.id !== "all") actions.push({ action: "everything", label: "★ All food" });
      showStatus(() => T("emptyIcon"), () => T("empty"),
        cat.id === "all"
          ? `No restaurants listed within ${formatMiles(state.radius)} mi. Try a bigger circle.`
          : `No ${cat.label.toLowerCase()} within ${formatMiles(state.radius)} mi. Try a bigger circle or another category.`,
        actions);
      return;
    }

    const MAX = 300; // keep the phone happy in dense downtowns
    const frag = document.createDocumentFragment();
    list.slice(0, MAX).forEach((p, i) => frag.appendChild(cardFor(p, i)));
    els.results.replaceChildren(frag);
    if (n > MAX) {
      els.count.insertAdjacentText("beforeend", ` · nearest ${MAX}`);
    }
  }

  function cardFor(p, i) {
    const li = document.createElement("li");
    li.className = "card";
    li.style.animationDelay = `${Math.min(i, 12) * 25}ms`;

    const walkMin = Math.max(1, Math.round(p.miles * 20));
    const mapsUrl = mapsLink(p);
    const addrText = p.address || "No address listed — tap to open in Maps";

    li.innerHTML = `
      <div class="card-top">
        <div class="card-emo" aria-hidden="true">${p.emoji}<span class="rank">${i + 1}</span></div>
        <div class="card-main">
          <h3 class="card-name">${esc(p.name)}</h3>
          <p class="card-kind">${esc(p.kind)}</p>
        </div>
        <div class="card-dist">${formatDist(p.miles)}<small>~${walkMin} min walk</small></div>
      </div>
      <a class="addr${p.address ? "" : " no-addr"}" href="${mapsUrl}" aria-label="Open ${esc(p.name)} in Maps">
        <span aria-hidden="true">📍</span>
        <span class="addr-text">${esc(addrText)}</span>
        <span class="addr-go">${esc(T("go"))}</span>
      </a>
      ${extrasHtml(p)}
    `;
    return li;
  }

  function extrasHtml(p) {
    const bits = [];
    if (p.phone) {
      const tel = p.phone.split(/[;,]/)[0].replace(/[^\d+]/g, "");
      if (tel) bits.push(`<a href="tel:${tel}">📞 Call</a>`);
    }
    if (p.website) {
      let url = p.website.split(/[;\s]/)[0];
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      bits.push(`<a href="${esc(url)}" target="_blank" rel="noopener">🌐 Website</a>`);
    }
    // ⭐ Ratings: opens a live Google search for this restaurant's star ratings & reviews
    const revQ = encodeURIComponent(`${p.name} ${p.address || ""} reviews`.replace(/\s+/g, " ").trim());
    bits.push(`<a class="rev" href="https://www.google.com/search?q=${revQ}" target="_blank" rel="noopener">⭐ Ratings</a>`);
    if (p.hours) bits.push(`<span class="hours">🕒 ${esc(p.hours.replace(/;\s*/g, " · "))}</span>`);
    return `<div class="extras">${bits.join("")}</div>`;
  }

  // Opens the phone's default maps app: Apple Maps on iPhone, geo: on Android.
  function mapsLink(p) {
    const q = encodeURIComponent(p.name);
    const ll = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
    const ua = navigator.userAgent || "";
    const isApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (isApple) return `maps://?q=${q}&ll=${ll}`;
    if (/Android/.test(ua)) return `geo:${ll}?q=${ll}(${q})`;
    return `https://maps.apple.com/?q=${q}&ll=${ll}`;
  }

  // Icons/titles may be functions so they re-read the CURRENT theme every time
  var lastStatus = null; // var: may be read during startup before this line runs
  function spinner(k) { return `<span class="spin">${T(k)}</span>`; }
  function showStatus(icon, title, text, actions = [], fine = "") {
    lastStatus = [icon, title, text, actions, fine];
    const val = (v) => (typeof v === "function" ? v() : v);
    els.status.hidden = false;
    els.status.innerHTML = `
      <span class="big" aria-hidden="true">${val(icon)}</span>
      <h3>${esc(val(title))}</h3>
      ${text ? `<p>${esc(text)}</p>` : ""}
      ${actions.map((a) => `<button type="button" data-action="${a.action}">${esc(a.label)}</button>`).join(" ")}
      ${fine ? `<p class="fine">${esc(fine)}</p>` : ""}
    `;
  }
  function refreshStatus() {
    if (!els.status.hidden && lastStatus) showStatus(...lastStatus);
  }
  function hideStatus() { els.status.hidden = true; els.status.innerHTML = ""; lastStatus = null; }
  function clearList() { els.results.replaceChildren(); }

  // ---------- Helpers ----------
  function formatMiles(d) {
    return d < 1 ? String(d).replace(/^0/, "") : String(d);
  }
  function formatDist(mi) {
    if (mi < 0.1) return `${Math.round(mi * 5280 / 10) * 10} ft`;
    return `${mi.toFixed(mi < 10 ? 1 : 0)} mi`;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (_) { return {}; }
  }
  function saveSettings() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        radius: state.radius, category: state.category, sort: state.sort, theme: state.theme,
        collapsed: state.collapsed,
      }));
    } catch (_) {}
  }
})();
