/**
 * CCTVMap — Modul integrasi peta interaktif (Leaflet.js + OpenStreetMap)
 * - Inisialisasi lazy saat tab Peta pertama kali dibuka
 * - Popup dengan thumbnail landscape 16:9 (atau placeholder SVG ringan), deskripsi singkat, dan tombol "Tonton Live"
 */
(function (global) {
  "use strict";

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  class CCTVMap {
    constructor(containerId, options = {}) {
      this.containerId = containerId;
      this.onWatchCamera = options.onWatchCamera || (() => {});
      this.map = null;
      this.markersLayer = null;
      this.defaultCenter = [-6.9175, 107.6191];
      this.defaultZoom = 12;
      this._clickBound = false;
    }

    init() {
      if (this.map) return;
      if (typeof global.L === "undefined") {
        console.error("Leaflet.js belum termuat.");
        return;
      }

      const L = global.L;
      this.map = L.map(this.containerId, {
        zoomControl: true,
        scrollWheelZoom: true,
      }).setView(this.defaultCenter, this.defaultZoom);

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(this.map);

      this.markersLayer = L.layerGroup().addTo(this.map);

      if (!this._clickBound) {
        const container = document.getElementById(this.containerId);
        if (container) {
          container.addEventListener("click", (event) => {
            const btn = event.target.closest(".cctv-popup-btn[data-camera-id]");
            if (!btn) return;
            const cameraId = btn.getAttribute("data-camera-id");
            if (cameraId) {
              this.onWatchCamera(cameraId);
            }
          });
        }
        this._clickBound = true;
      }
    }

    invalidateSize() {
      if (!this.map) return;
      window.setTimeout(() => {
        this.map.invalidateSize();
      }, 60);
    }

    _createPinIcon(isFavorite) {
      const L = global.L;
      return L.divIcon({
        className: "",
        html: `<div class="cctv-marker-pin${isFavorite ? " is-fav" : ""}"></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 28],
        popupAnchor: [0, -28],
      });
    }

    _buildPopupHtml(camera, cityName) {
      const safeName = escapeHtml(camera.name);
      const safeArea = escapeHtml(camera.area);
      const safeCity = escapeHtml(cityName);
      const safeDesc = escapeHtml(
        camera.description || "Pantauan lalu lintas dan kondisi sekitar secara langsung."
      );
      const safeId = escapeHtml(camera.id);
      const hasThumb = Boolean(camera.thumbnail && String(camera.thumbnail).trim());

      const placeholderMarkup = `
        <div class="cctv-popup-placeholder">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 10.5V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3.5l6 3.5V7l-6 3.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none" />
          </svg>
          <span>Pratinjau Hemat Kuota</span>
        </div>
      `;

      const thumbMarkup = hasThumb
        ? `<img src="${escapeHtml(camera.thumbnail)}" alt="Pratinjau ${safeName}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
           <div class="cctv-popup-placeholder" style="display:none;">
             <svg viewBox="0 0 24 24" aria-hidden="true">
               <path d="M15 10.5V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3.5l6 3.5V7l-6 3.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none" />
             </svg>
             <span>Pratinjau Hemat Kuota</span>
           </div>`
        : placeholderMarkup;

      return `
        <div class="cctv-popup">
          <div class="cctv-popup-thumb">
            ${thumbMarkup}
            <span class="popup-live-badge"><i></i>LIVE HLS</span>
          </div>
          <div class="cctv-popup-body">
            <h3 class="cctv-popup-title">${safeName}</h3>
            <p class="cctv-popup-area">${safeArea}${safeCity ? ` &bull; ${safeCity}` : ""}</p>
            <p class="cctv-popup-desc">${safeDesc}</p>
            <button type="button" class="cctv-popup-btn" data-camera-id="${safeId}">
              <span>&#9654;</span> Tonton Live
            </button>
          </div>
        </div>
      `;
    }

    /**
     * Render ulang seluruh pin kamera dan sesuaikan tampilan peta.
     */
    renderCameras(cameras, favoritesSet, cityMap, selectedCity = null) {
      if (!this.map || !this.markersLayer) return;

      const L = global.L;
      this.markersLayer.clearLayers();

      const coords = [];

      cameras.forEach((camera) => {
        if (typeof camera.lat !== "number" || typeof camera.lng !== "number") return;

        const city = cityMap.get(camera.cityId);
        const cityName = city ? city.name : "";
        const isFav = favoritesSet.has(camera.id);

        const marker = L.marker([camera.lat, camera.lng], {
          icon: this._createPinIcon(isFav),
          title: camera.name,
        });

        marker.bindPopup(this._buildPopupHtml(camera, cityName), {
          maxWidth: 268,
          minWidth: 256,
        });

        marker.addTo(this.markersLayer);
        coords.push([camera.lat, camera.lng]);
      });

      if (selectedCity && Array.isArray(selectedCity.center)) {
        this.map.setView(selectedCity.center, selectedCity.zoom || 13, {
          animate: true,
        });
      } else if (coords.length === 1) {
        this.map.setView(coords[0], 14, { animate: true });
      } else if (coords.length > 1) {
        const bounds = L.latLngBounds(coords);
        this.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
      }
    }
  }

  global.CCTVMap = CCTVMap;
})(window);
