/**
 * CCTVPlayer — Modul pemutar HLS (.m3u8) ringan
 * - Lazy loading & 1 stream aktif
 * - Pembersihan total dengan hls.destroy() + reset elemen <video>
 * - Mempertahankan URL query string (?...) secara utuh
 * - Fallback native HLS untuk Safari/iOS
 */
(function (global) {
  "use strict";

  class CCTVPlayer {
    constructor(videoEl, callbacks = {}) {
      this.video = videoEl;
      this.onLoading = callbacks.onLoading || (() => {});
      this.onReady = callbacks.onReady || (() => {});
      this.onError = callbacks.onError || (() => {});

      this.hls = null;
      this.currentCamera = null;
      this.loadTimeoutId = null;
      this._nativeHandlers = null;
    }

    /**
     * Memuat 1 stream aktif untuk kamera terpilih.
     * Instance sebelumnya selalu dihancurkan terlebih dahulu.
     */
    load(camera) {
      this.destroy();

      if (!camera || !camera.url) {
        this.onError(
          "URL Stream Tidak Tersedia",
          "Kamera ini belum memiliki alamat stream .m3u8 yang valid."
        );
        return;
      }

      this.currentCamera = camera;
      // Pertahankan URL & query string (?...) secara utuh
      const streamUrl = String(camera.url).trim();

      this.onLoading("Menghubungkan ke stream CCTV...");

      // Timeout pengaman agar tidak terjebak loading selamanya
      this.loadTimeoutId = window.setTimeout(() => {
        this._handleFatalError(
          "Koneksi Timeout",
          "Server CCTV tidak merespons dalam waktu wajar. Silakan coba lagi."
        );
      }, 15000);

      if (typeof global.Hls !== "undefined" && global.Hls.isSupported()) {
        this._loadWithHlsJs(streamUrl);
      } else if (this.video.canPlayType("application/vnd.apple.mpegurl")) {
        this._loadNativeHls(streamUrl);
      } else {
        this._clearTimeout();
        this.onError(
          "Browser Tidak Mendukung HLS",
          "Gunakan browser modern (Chrome, Edge, Firefox, atau Safari) untuk memutar stream ini."
        );
      }
    }

    _loadWithHlsJs(streamUrl) {
      const Hls = global.Hls;
      const hls = new Hls({
        lowLatencyMode: true,
        backBufferLength: 30,
        maxBufferLength: 20,
        manifestLoadingTimeOut: 12000,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 1,
        fragLoadingMaxRetry: 1,
      });

      this.hls = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        this._clearTimeout();
        this.onReady();
        this.video.play().catch(() => {
          // Sebagian browser mobile memerlukan tap tombol play manual
        });
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data || !data.fatal) return;

        let title = "Stream Tidak Dapat Dimuat";
        let message =
          "Kamera sedang offline, koneksi terputus, atau diblokir oleh kebijakan CORS server asal.";

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (data.details === "manifestLoadTimeOut" || data.details === "fragLoadTimeOut") {
            title = "Koneksi Timeout";
            message = "Server CCTV lambat atau tidak merespons. Tekan Coba Lagi beberapa saat lagi.";
          } else if (data.response && data.response.code === 404) {
            title = "Stream Tidak Ditemukan (404)";
            message = "Alamat stream pada server sumber sedang tidak aktif atau berubah.";
          } else if (data.response && data.response.code === 403) {
            title = "Akses Stream Dibatasi (403)";
            message = "Server CCTV menolak akses langsung atau token stream sudah kedaluwarsa.";
          } else {
            title = "Gagal Terhubung ke Server CCTV";
            message =
              "Stream kemungkinan sedang offline atau server sumber memblokir akses lintas domain (CORS).";
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          title = "Format Video Bermasalah";
          message = "Stream diterima namun gagal didekode oleh pemutar video. Coba muat ulang.";
        }

        this._handleFatalError(title, message);
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(this.video);
    }

    _loadNativeHls(streamUrl) {
      const onLoaded = () => {
        this._clearTimeout();
        this.onReady();
        this.video.play().catch(() => {});
      };

      const onError = () => {
        this._handleFatalError(
          "Stream Tidak Dapat Dimuat",
          "Kamera sedang offline atau format stream tidak dapat diputar di perangkat ini."
        );
      };

      this._nativeHandlers = { onLoaded, onError };
      this.video.addEventListener("loadedmetadata", onLoaded, { once: true });
      this.video.addEventListener("error", onError, { once: true });
      this.video.src = streamUrl;
      this.video.load();
    }

    _handleFatalError(title, message) {
      this._clearTimeout();
      this._cleanupMediaOnly();
      this.onError(title, message);
    }

    _clearTimeout() {
      if (this.loadTimeoutId !== null) {
        window.clearTimeout(this.loadTimeoutId);
        this.loadTimeoutId = null;
      }
    }

    _cleanupMediaOnly() {
      if (this.hls) {
        try {
          this.hls.destroy();
        } catch (_err) {
          // Abaikan error saat teardown
        }
        this.hls = null;
      }

      if (this._nativeHandlers) {
        this.video.removeEventListener("loadedmetadata", this._nativeHandlers.onLoaded);
        this.video.removeEventListener("error", this._nativeHandlers.onError);
        this._nativeHandlers = null;
      }

      try {
        this.video.pause();
        this.video.removeAttribute("src");
        this.video.load();
      } catch (_err) {
        // Abaikan error reset media
      }
    }

    /**
     * Memuat ulang kamera yang sedang aktif.
     */
    reload() {
      if (this.currentCamera) {
        this.load(this.currentCamera);
      }
    }

    /**
     * Menghancurkan instance hls.js & membersihkan <video> sepenuhnya
     * agar tidak menyedot kuota dan RAM di latar belakang.
     */
    destroy() {
      this._clearTimeout();
      this._cleanupMediaOnly();
    }
  }

  global.CCTVPlayer = CCTVPlayer;
})(window);
