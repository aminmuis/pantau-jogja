/**
 * Public CCTV Live — Main Application Controller
 * Mengelola state filter bertingkat (Provinsi -> Kabupaten/Kota), pencarian,
 * favorit (localStorage), perpindahan mode Daftar/Peta/Favorit, dan siklus modal video.
 */
(function () {
  "use strict";

  const STORAGE_KEYS = {
    FAVORITES: "cctv_favorites",
    LAST_LOCATION: "cctv_last_location",
    THEME: "cctv_theme",
  };

  const state = {
    cities: [],
    cameras: [],
    cityMap: new Map(),
    cameraMap: new Map(),
    selectedProvince: "all",
    selectedCityId: "all",
    searchQuery: "",
    activeView: "list", // 'list' | 'map' | 'favorites'
    mapOnlyFavorites: false,
    favorites: new Set(),
    activeCamera: null,
  };

  // DOM References
  const dom = {
    cameraCountLabel: document.getElementById("cameraCountLabel"),
    provinceSelect: document.getElementById("provinceSelect"),
    cityChips: document.getElementById("cityChips"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    listView: document.getElementById("listView"),
    mapView: document.getElementById("mapView"),
    cameraGrid: document.getElementById("cameraGrid"),
    emptyState: document.getElementById("emptyState"),
    emptyStateTitle: document.getElementById("emptyStateTitle"),
    emptyStateDesc: document.getElementById("emptyStateDesc"),
    resetFilterBtn: document.getElementById("resetFilterBtn"),
    favoritesBanner: document.getElementById("favoritesBanner"),
    showFavOnMapBtn: document.getElementById("showFavOnMapBtn"),
    mapFavFilterBtn: document.getElementById("mapFavFilterBtn"),
    mapCounter: document.getElementById("mapCounter"),
    viewButtons: document.querySelectorAll("[data-view]"),
    favCountBadges: document.querySelectorAll("[data-fav-count]"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeIconSun: document.getElementById("themeIconSun"),
    themeIconMoon: document.getElementById("themeIconMoon"),
    // Player Modal
    playerModal: document.getElementById("playerModal"),
    hlsVideo: document.getElementById("hlsVideo"),
    playerTitle: document.getElementById("playerTitle"),
    playerArea: document.getElementById("playerArea"),
    playerDescription: document.getElementById("playerDescription"),
    playerSource: document.getElementById("playerSource"),
    playerStatusPill: document.getElementById("playerStatusPill"),
    videoLoading: document.getElementById("videoLoading"),
    videoLoadingText: document.getElementById("videoLoadingText"),
    videoError: document.getElementById("videoError"),
    videoErrorTitle: document.getElementById("videoErrorTitle"),
    videoErrorMessage: document.getElementById("videoErrorMessage"),
    retryOverlayBtn: document.getElementById("retryOverlayBtn"),
    playerFavBtn: document.getElementById("playerFavBtn"),
    playerFavLabel: document.getElementById("playerFavLabel"),
    playerReloadBtn: document.getElementById("playerReloadBtn"),
    closeModalTriggers: document.querySelectorAll("[data-close-modal]"),
  };

  let player = null;
  let cctvMap = null;

  /* ========================================================================
     Storage Helpers
     ======================================================================== */

  function loadPreferences() {
    // Theme (dark default)
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
    applyTheme(savedTheme);

    // Favorites
    try {
      const rawFavs = localStorage.getItem(STORAGE_KEYS.FAVORITES);
      if (rawFavs) {
        const parsed = JSON.parse(rawFavs);
        if (Array.isArray(parsed)) {
          state.favorites = new Set(parsed);
        }
      }
    } catch (_err) {
      state.favorites = new Set();
    }

    // Last selected province & city
    try {
      const rawLoc = localStorage.getItem(STORAGE_KEYS.LAST_LOCATION);
      if (rawLoc) {
        const parsed = JSON.parse(rawLoc);
        if (parsed && typeof parsed === "object") {
          state.selectedProvince = parsed.province || "all";
          state.selectedCityId = parsed.cityId || "all";
        }
      }
    } catch (_err) {
      // Gunakan default
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.FAVORITES,
        JSON.stringify(Array.from(state.favorites))
      );
    } catch (_err) {
      // Abaikan jika storage penuh/diblokir
    }
  }

  function saveLastLocation() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.LAST_LOCATION,
        JSON.stringify({
          province: state.selectedProvince,
          cityId: state.selectedCityId,
        })
      );
    } catch (_err) {
      // Abaikan
    }
  }

  function applyTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", resolved === "light" ? "#f1f5f9" : "#0b0f14");
    }
    dom.themeIconSun.hidden = resolved === "light";
    dom.themeIconMoon.hidden = resolved !== "light";
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, resolved);
    } catch (_err) {}
  }

  /* ========================================================================
     Data & Filtering
     ======================================================================== */

  function getProvinces() {
    const set = new Set();
    state.cities.forEach((city) => {
      if (city.province) set.add(city.province);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }

  function getCitiesForSelectedProvince() {
    if (state.selectedProvince === "all") return state.cities;
    return state.cities.filter((c) => c.province === state.selectedProvince);
  }

  function getFilteredCameras({ ignoreFavoritesTab = false } = {}) {
    const query = state.searchQuery.trim().toLowerCase();
    const filterOnlyFavs =
      (!ignoreFavoritesTab && state.activeView === "favorites") ||
      (state.activeView === "map" && state.mapOnlyFavorites);

    return state.cameras.filter((camera) => {
      if (filterOnlyFavs && !state.favorites.has(camera.id)) {
        return false;
      }

      const city = state.cityMap.get(camera.cityId);

      // Filter bertingkat: Provinsi -> Kabupaten/Kota
      if (state.selectedProvince !== "all") {
        if (!city || city.province !== state.selectedProvince) {
          return false;
        }
      }

      if (state.selectedCityId !== "all" && camera.cityId !== state.selectedCityId) {
        return false;
      }

      if (query) {
        const haystack = [
          camera.name,
          camera.area,
          camera.description,
          camera.source,
          city ? city.name : "",
          city ? city.province : "",
        ]
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }

  /* ========================================================================
     Rendering UI
     ======================================================================== */

  function renderProvinceOptions() {
    const provinces = getProvinces();
    dom.provinceSelect.innerHTML = '<option value="all">Semua Provinsi</option>';

    provinces.forEach((prov) => {
      const opt = document.createElement("option");
      opt.value = prov;
      opt.textContent = prov;
      dom.provinceSelect.appendChild(opt);
    });

    // Validasi state tersimpan
    if (
      state.selectedProvince !== "all" &&
      !provinces.includes(state.selectedProvince)
    ) {
      state.selectedProvince = "all";
    }
    dom.provinceSelect.value = state.selectedProvince;
  }

  function renderCityChips() {
    const visibleCities = getCitiesForSelectedProvince();

    // Pastikan selectedCityId masih cocok dengan provinsi terpilih
    if (
      state.selectedCityId !== "all" &&
      !visibleCities.some((c) => c.id === state.selectedCityId)
    ) {
      state.selectedCityId = "all";
    }

    const fragment = document.createDocumentFragment();

    // Chip "Semua Kota"
    const allCount = state.cameras.filter((cam) => {
      if (state.selectedProvince === "all") return true;
      const city = state.cityMap.get(cam.cityId);
      return city && city.province === state.selectedProvince;
    }).length;

    fragment.appendChild(
      createCityChip(
        "all",
        state.selectedProvince === "all" ? "Semua Kota" : `Semua di ${state.selectedProvince}`,
        allCount
      )
    );

    visibleCities.forEach((city) => {
      const count = state.cameras.filter((c) => c.cityId === city.id).length;
      fragment.appendChild(createCityChip(city.id, city.name, count));
    });

    dom.cityChips.innerHTML = "";
    dom.cityChips.appendChild(fragment);
  }

  function createCityChip(cityId, label, count) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `city-chip${state.selectedCityId === cityId ? " is-active" : ""}`;
    btn.dataset.cityId = cityId;
    btn.setAttribute("aria-pressed", String(state.selectedCityId === cityId));

    const textSpan = document.createElement("span");
    textSpan.textContent = label;

    const countSpan = document.createElement("span");
    countSpan.className = "city-chip-count";
    countSpan.textContent = `(${count})`;

    btn.appendChild(textSpan);
    btn.appendChild(countSpan);
    return btn;
  }

  function updateFavoriteBadges() {
    const count = state.favorites.size;
    dom.favCountBadges.forEach((badge) => {
      badge.textContent = String(count);
      badge.hidden = count === 0;
    });
  }

  function renderCameraList(cameras) {
    dom.favoritesBanner.hidden = state.activeView !== "favorites";
    dom.cameraGrid.innerHTML = "";

    if (cameras.length === 0) {
      dom.emptyState.hidden = false;
      if (state.activeView === "favorites" && state.favorites.size === 0) {
        dom.emptyStateTitle.textContent = "Belum ada kamera favorit";
        dom.emptyStateDesc.textContent =
          "Ketuk ikon bintang pada kamera mana saja untuk menyimpannya di sini.";
        dom.resetFilterBtn.textContent = "Jelajahi Semua Kamera";
      } else {
        dom.emptyStateTitle.textContent = "Kamera tidak ditemukan";
        dom.emptyStateDesc.textContent =
          "Coba ubah kata kunci pencarian atau pilih provinsi/kota lain.";
        dom.resetFilterBtn.textContent = "Reset Filter";
      }
      return;
    }

    dom.emptyState.hidden = true;
    const fragment = document.createDocumentFragment();

    cameras.forEach((camera) => {
      const city = state.cityMap.get(camera.cityId);
      const isFav = state.favorites.has(camera.id);

      const card = document.createElement("article");
      card.className = "camera-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `Tonton live ${camera.name}`);
      card.dataset.cameraId = camera.id;

      const cardTop = document.createElement("div");
      cardTop.className = "card-top";

      const titleGroup = document.createElement("div");
      titleGroup.className = "card-title-group";

      const title = document.createElement("h2");
      title.className = "camera-name";
      title.textContent = camera.name;

      const loc = document.createElement("p");
      loc.className = "camera-location";
      loc.textContent = city
        ? `${camera.area} • ${city.name}`
        : camera.area;

      titleGroup.appendChild(title);
      titleGroup.appendChild(loc);

      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = `fav-btn${isFav ? " is-fav" : ""}`;
      favBtn.dataset.favId = camera.id;
      favBtn.setAttribute(
        "aria-label",
        isFav ? `Hapus ${camera.name} dari favorit` : `Tambahkan ${camera.name} ke favorit`
      );
      favBtn.setAttribute("aria-pressed", String(isFav));
      favBtn.innerHTML = isFav ? "&#9733;" : "&#9734;";

      cardTop.appendChild(titleGroup);
      cardTop.appendChild(favBtn);

      const cardBottom = document.createElement("div");
      cardBottom.className = "card-bottom";

      const sourcePill = document.createElement("span");
      sourcePill.className = "source-pill";
      sourcePill.title = camera.source || "Layanan Publik Resmi";
      sourcePill.textContent = camera.source || "Layanan Publik Resmi";

      const watchHint = document.createElement("span");
      watchHint.className = "watch-hint";
      watchHint.innerHTML = "<span>&#9654;</span> Live";

      cardBottom.appendChild(sourcePill);
      cardBottom.appendChild(watchHint);

      card.appendChild(cardTop);
      card.appendChild(cardBottom);
      fragment.appendChild(card);
    });

    dom.cameraGrid.appendChild(fragment);
  }

  function syncUI() {
    const filtered = getFilteredCameras();

    // Update header subtitle
    const cityLabel =
      state.selectedCityId !== "all" && state.cityMap.has(state.selectedCityId)
        ? state.cityMap.get(state.selectedCityId).name
        : state.selectedProvince !== "all"
          ? state.selectedProvince
          : `${state.cities.length} Kota`;

    dom.cameraCountLabel.textContent = `${filtered.length} kamera • ${cityLabel}`;
    updateFavoriteBadges();

    // View visibility
    const isMap = state.activeView === "map";
    dom.listView.hidden = isMap;
    dom.mapView.hidden = !isMap;

    dom.viewButtons.forEach((btn) => {
      const active = btn.dataset.view === state.activeView;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    dom.mapFavFilterBtn.classList.toggle("is-active", state.mapOnlyFavorites);
    dom.mapFavFilterBtn.setAttribute("aria-pressed", String(state.mapOnlyFavorites));

    if (isMap) {
      dom.mapCounter.textContent = `${filtered.length} titik kamera`;
      if (cctvMap) {
        cctvMap.init();
        const selectedCity =
          state.selectedCityId !== "all"
            ? state.cityMap.get(state.selectedCityId)
            : null;
        cctvMap.renderCameras(filtered, state.favorites, state.cityMap, selectedCity);
        cctvMap.invalidateSize();
      }
    } else {
      renderCameraList(filtered);
    }
  }

  /* ========================================================================
     Favorites & Player Modal
     ======================================================================== */

  function toggleFavorite(cameraId) {
    if (state.favorites.has(cameraId)) {
      state.favorites.delete(cameraId);
    } else {
      state.favorites.add(cameraId);
    }
    saveFavorites();
    syncUI();

    if (state.activeCamera && state.activeCamera.id === cameraId) {
      updateModalFavoriteButton(cameraId);
    }
  }

  function updateModalFavoriteButton(cameraId) {
    const isFav = state.favorites.has(cameraId);
    dom.playerFavBtn.classList.toggle("is-fav", isFav);
    dom.playerFavBtn.querySelector(".star-glyph").innerHTML = isFav ? "&#9733;" : "&#9734;";
    dom.playerFavLabel.textContent = isFav ? "Tersimpan" : "Favorit";
  }

  function setPlayerStatus(mode, text) {
    dom.playerStatusPill.className = `status-pill is-${mode}`;
    dom.playerStatusPill.textContent = text;
  }

  function openPlayerModal(cameraId) {
    const camera = state.cameraMap.get(cameraId);
    if (!camera) return;

    const city = state.cityMap.get(camera.cityId);
    state.activeCamera = camera;

    dom.playerTitle.textContent = camera.name;
    dom.playerArea.textContent = city
      ? `${camera.area} • ${city.name}`
      : camera.area;
    dom.playerDescription.textContent = camera.description || "";
    dom.playerDescription.hidden = !camera.description;
    dom.playerSource.textContent = camera.source || "Layanan Publik Resmi";
    updateModalFavoriteButton(camera.id);

    dom.playerModal.hidden = false;
    document.body.classList.add("modal-open");

    // Lazy load: stream baru dimuat saat kamera diklik
    player.load(camera);
  }

  function closePlayerModal() {
    if (dom.playerModal.hidden) return;
    // Wajib: hancurkan instance hls.js & bersihkan video agar hemat kuota & RAM
    if (player) {
      player.destroy();
    }
    state.activeCamera = null;
    dom.playerModal.hidden = true;
    dom.videoLoading.hidden = true;
    dom.videoError.hidden = true;
    document.body.classList.remove("modal-open");
  }

  /* ========================================================================
     Event Listeners
     ======================================================================== */

  function bindEvents() {
    // Theme toggle
    dom.themeToggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      applyTheme(current === "dark" ? "light" : "dark");
    });

    // Level 1: Provinsi
    dom.provinceSelect.addEventListener("change", () => {
      state.selectedProvince = dom.provinceSelect.value;
      state.selectedCityId = "all";
      saveLastLocation();
      renderCityChips();
      syncUI();
    });

    // Level 2: Kabupaten / Kota (chips)
    dom.cityChips.addEventListener("click", (event) => {
      const chip = event.target.closest(".city-chip[data-city-id]");
      if (!chip) return;
      state.selectedCityId = chip.dataset.cityId;
      saveLastLocation();
      renderCityChips();
      syncUI();
    });

    // Search
    dom.searchInput.addEventListener("input", () => {
      state.searchQuery = dom.searchInput.value;
      dom.clearSearchBtn.hidden = state.searchQuery.length === 0;
      syncUI();
    });

    dom.clearSearchBtn.addEventListener("click", () => {
      state.searchQuery = "";
      dom.searchInput.value = "";
      dom.clearSearchBtn.hidden = true;
      dom.searchInput.focus();
      syncUI();
    });

    // Reset filter button
    dom.resetFilterBtn.addEventListener("click", () => {
      state.selectedProvince = "all";
      state.selectedCityId = "all";
      state.searchQuery = "";
      dom.searchInput.value = "";
      dom.clearSearchBtn.hidden = true;
      if (state.activeView === "favorites") {
        state.activeView = "list";
      }
      saveLastLocation();
      renderProvinceOptions();
      renderCityChips();
      syncUI();
    });

    // Mode tabs (Daftar / Peta / Favorit)
    dom.viewButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextView = btn.dataset.view;
        if (!nextView) return;
        state.activeView = nextView;
        if (nextView === "list") {
          state.mapOnlyFavorites = false;
        }
        syncUI();
      });
    });

    // Favorites banner -> Lihat di Peta
    dom.showFavOnMapBtn.addEventListener("click", () => {
      state.mapOnlyFavorites = true;
      state.activeView = "map";
      syncUI();
    });

    // Map toolbar -> Hanya Favorit toggle
    dom.mapFavFilterBtn.addEventListener("click", () => {
      state.mapOnlyFavorites = !state.mapOnlyFavorites;
      syncUI();
    });

    // Camera Grid click & keyboard
    dom.cameraGrid.addEventListener("click", (event) => {
      const favBtn = event.target.closest(".fav-btn[data-fav-id]");
      if (favBtn) {
        event.stopPropagation();
        toggleFavorite(favBtn.dataset.favId);
        return;
      }

      const card = event.target.closest(".camera-card[data-camera-id]");
      if (card) {
        openPlayerModal(card.dataset.cameraId);
      }
    });

    dom.cameraGrid.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target.closest(".camera-card[data-camera-id]");
      if (!card || event.target.closest(".fav-btn")) return;
      event.preventDefault();
      openPlayerModal(card.dataset.cameraId);
    });

    // Modal controls
    dom.closeModalTriggers.forEach((el) => {
      el.addEventListener("click", closePlayerModal);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !dom.playerModal.hidden) {
        closePlayerModal();
      }
    });

    dom.playerFavBtn.addEventListener("click", () => {
      if (state.activeCamera) {
        toggleFavorite(state.activeCamera.id);
      }
    });

    dom.playerReloadBtn.addEventListener("click", () => {
      if (player) player.reload();
    });

    dom.retryOverlayBtn.addEventListener("click", () => {
      if (player) player.reload();
    });

    // Pastikan stream berhenti saat tab ditutup / navigasi keluar
    window.addEventListener("pagehide", () => {
      if (player) player.destroy();
    });
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */

  async function init() {
    loadPreferences();

    player = new window.CCTVPlayer(dom.hlsVideo, {
      onLoading: (msg) => {
        setPlayerStatus("loading", "Menghubungkan");
        dom.videoError.hidden = true;
        dom.videoLoadingText.textContent = msg;
        dom.videoLoading.hidden = false;
      },
      onReady: () => {
        setPlayerStatus("live", "Live");
        dom.videoLoading.hidden = true;
        dom.videoError.hidden = true;
      },
      onError: (title, message) => {
        setPlayerStatus("error", "Offline / Error");
        dom.videoLoading.hidden = true;
        dom.videoErrorTitle.textContent = title;
        dom.videoErrorMessage.textContent = message;
        dom.videoError.hidden = false;
      },
    });

    cctvMap = new window.CCTVMap("mapContainer", {
      onWatchCamera: (cameraId) => openPlayerModal(cameraId),
    });

    bindEvents();

    try {
      const [citiesRes, camerasRes] = await Promise.all([
        fetch("data/cities.json"),
        fetch("data/cameras.json"),
      ]);

      if (!citiesRes.ok || !camerasRes.ok) {
        throw new Error("Gagal memuat file JSON data kota/kamera.");
      }

      state.cities = await citiesRes.json();
      const rawCameras = await camerasRes.json();
      // Sembunyikan kamera yang sedang maintenance (enabled: false)
      // Jika field `enabled` tidak ditulis, dianggap aktif (true)
      state.cameras = rawCameras.filter((cam) => cam.enabled !== false);

      state.cities.forEach((c) => state.cityMap.set(c.id, c));
      state.cameras.forEach((cam) => state.cameraMap.set(cam.id, cam));

      renderProvinceOptions();
      renderCityChips();
      syncUI();
    } catch (err) {
      console.error("Init error:", err);
      dom.cameraCountLabel.textContent = "Gagal memuat data";
      dom.emptyState.hidden = false;
      dom.emptyStateTitle.textContent = "Data kamera tidak dapat dimuat";
      dom.emptyStateDesc.textContent =
        "Pastikan aplikasi dijalankan melalui web server lokal (mis. VS Code Live Server), bukan file://.";
      dom.resetFilterBtn.hidden = true;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
