(function () {
  const retryBtn = document.getElementById('retry-btn');
  const retryFeedback = document.getElementById('retry-feedback');
  const remoteUrlEl = document.getElementById('remote-url');
  const cacheStatusEl = document.getElementById('cache-status');
  const errorDetailEl = document.getElementById('error-detail');
  const runtimeVersionEl = document.getElementById('runtime-version');
  const networkPill = document.getElementById('network-pill');
  const networkLabel = document.getElementById('network-label');

  let retrying = false;

  function renderStatus(status) {
    if (!status) return;
    if (remoteUrlEl) {
      remoteUrlEl.textContent = status.remoteUrl || '-';
    }
    if (cacheStatusEl) {
      cacheStatusEl.textContent = status.hasLocalCache
        ? 'Tersedia (' + (status.cachedVersion || 'terverifikasi') + ')'
        : 'Belum ada snapshot lokal terverifikasi';
    }
    if (errorDetailEl) {
      errorDetailEl.textContent =
        status.lastError || 'Periksa koneksi internet, Wi-Fi, atau firewall jaringan Anda.';
    }
  }

  function updateNetworkIndicator() {
    if (!networkPill || !networkLabel) return;
    if (navigator.onLine) {
      networkPill.classList.add('online');
      networkLabel.textContent = 'Koneksi jaringan terdeteksi — siap mencoba ulang';
    } else {
      networkPill.classList.remove('online');
      networkLabel.textContent = 'Perangkat sedang offline';
    }
  }

  async function retryConnection(autoTriggered) {
    if (retrying || !window.siakadDesktop) return;
    retrying = true;
    if (retryBtn) {
      retryBtn.disabled = true;
      retryBtn.textContent = 'Menghubungkan...';
    }
    if (retryFeedback) {
      retryFeedback.textContent = autoTriggered
        ? 'Jaringan kembali aktif, mencoba terhubung ke server...'
        : 'Memeriksa server frontend...';
    }

    try {
      const result = await window.siakadDesktop.retryRemoteConnection();
      if (!result || !result.ok) {
        if (retryFeedback) {
          retryFeedback.textContent =
            (result && result.message) || 'Server masih belum dapat dijangkau.';
        }
        const status = await window.siakadDesktop.getFrontendStatus();
        renderStatus(status);
      }
    } catch (err) {
      if (retryFeedback) {
        retryFeedback.textContent =
          err instanceof Error ? err.message : 'Gagal mencoba menghubungkan ulang.';
      }
    } finally {
      retrying = false;
      if (retryBtn) {
        retryBtn.disabled = false;
        retryBtn.textContent = 'Coba Hubungkan Ulang';
      }
    }
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', function () {
      void retryConnection(false);
    });
  }

  window.addEventListener('online', function () {
    updateNetworkIndicator();
    void retryConnection(true);
  });
  window.addEventListener('offline', updateNetworkIndicator);

  updateNetworkIndicator();

  if (window.siakadDesktop) {
    void window.siakadDesktop.getAppInfo().then(function (info) {
      if (runtimeVersionEl && info) {
        runtimeVersionEl.textContent =
          'Aplikasi Desktop v' + info.appVersion + ' (Electron ' + info.electronVersion + ')';
      }
    });

    void window.siakadDesktop.getFrontendStatus().then(renderStatus);
    window.siakadDesktop.onFrontendStatusChanged(renderStatus);
  }
})();
