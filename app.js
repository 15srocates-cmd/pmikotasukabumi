(function () {
  const RAW_DATA = Array.isArray(window.PMI_DATA) ? window.PMI_DATA : [];

  const CAT_COLORS = {
    "Kebencanaan & ERU": "#dc2626",
    "Distribusi Air Bersih": "#0284c7",
    "Ambulans & Siaga Medis": "#059669",
    "Fogging & Lingkungan": "#0d9488",
    "Sosial & Kemanusiaan": "#d97706",
    "Relawan & Edukasi": "#7c3aed",
  };

  const state = {
    year: "all",
    category: "all",
    kecamatan: "all",
    search: "",
    visibleFeed: 15,
  };

  // DOM refs
  const elYear = document.getElementById("filterYear");
  const elCat = document.getElementById("filterCategory");
  const elKec = document.getElementById("filterKecamatan");
  const elSearch = document.getElementById("searchFeed");
  const elReset = document.getElementById("btnReset");
  const elFeedList = document.getElementById("feedList");
  const elFeedStatus = document.getElementById("feedStatus");
  const elLoadMore = document.getElementById("btnLoadMore");

  // Google Maps state
  let map = null;
  let infoWindow = null;
  let markers = [];
  const markerById = new Map();
  let latestItems = [];

  window.gm_authFailure = function () {
    const mapEl = document.getElementById("map");
    if (mapEl) {
      mapEl.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:center;height:100%;padding:24px;text-align:center;color:#991b1b;background:#fef2f2;font-size:0.88rem;">' +
        '<div><strong>Google Maps API tidak dapat dimuat.</strong><br/>Pastikan <em>Maps JavaScript API</em> aktif, billing Google Cloud aktif, dan pembatasan domain (HTTP Referrer) mengizinkan lokasi file ini.</div></div>';
    }
  };

  window.initGoogleMap = function () {
    map = new google.maps.Map(document.getElementById("map"), {
      center: { lat: -6.9275, lng: 106.927 },
      zoom: 13,
      mapTypeControl: true,
      streetViewControl: true,
      fullscreenControl: true,
    });
    infoWindow = new google.maps.InfoWindow();
    renderMap(latestItems);
  };

  // Charts
  let trendChart = null;
  let categoryChart = null;
  let kecamatanChart = null;

  function fmtNum(n) {
    return new Intl.NumberFormat("id-ID").format(n || 0);
  }

  function fmtDate(iso) {
    const [y, m, d] = iso.split("-");
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des"];
    return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getFilteredData() {
    const q = state.search.trim().toLowerCase();
    return RAW_DATA.filter((item) => {
      if (state.year !== "all" && String(item.year) !== state.year) return false;
      if (state.category !== "all" && item.category !== state.category) return false;
      if (state.kecamatan !== "all" && item.kecamatan !== state.kecamatan) return false;
      if (q) {
        const hay = `${item.title} ${item.location} ${item.kecamatan} ${item.category} ${item.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderKPIs(items) {
    const total = items.length;
    const liters = items.reduce((s, x) => s + (x.liters || 0), 0);
    const kk = items.reduce((s, x) => s + (x.kk || 0), 0);
    const jiwa = items.reduce((s, x) => s + (x.jiwa || 0), 0);
    const medisEru = items.filter((x) => x.category === "Ambulans & Siaga Medis" || x.category === "Kebencanaan & ERU").length;
    const airCount = items.filter((x) => x.category === "Distribusi Air Bersih").length;

    document.getElementById("kpiTotal").textContent = fmtNum(total);
    document.getElementById("kpiTotalSub").textContent =
      state.year === "all" ? "Periode Ags 2023 – Des 2026" : `Tercatat sepanjang tahun ${state.year}`;

    document.getElementById("kpiLiters").textContent = `${fmtNum(liters)} L`;
    document.getElementById("kpiLitersSub").textContent = `${fmtNum(airCount)} titik operasi distribusi air`;

    document.getElementById("kpiJiwa").textContent = `${fmtNum(jiwa)} Jiwa`;
    document.getElementById("kpiKkSub").textContent = `${fmtNum(kk)} KK tercatat terbantu`;

    document.getElementById("kpiMedis").textContent = fmtNum(medisEru);
    document.getElementById("kpiMedisSub").textContent = "Aksi Ambulans, PP, & Kebencanaan/ERU";
  }

  function buildPopupHtml(item, color) {
    const metricsHtml = [
      item.liters ? `💧 ${fmtNum(item.liters)} L` : "",
      item.kk ? `🏠 ${fmtNum(item.kk)} KK` : "",
      item.jiwa ? `👥 ${fmtNum(item.jiwa)} Jiwa` : "",
    ]
      .filter(Boolean)
      .join(" &nbsp;•&nbsp; ");

    const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;

    return `
      <div style="font-family: Inter, sans-serif; max-width: 260px; padding: 2px;">
        <div style="display:inline-block; background:${color}; color:#fff; font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; margin-bottom:6px;">
          ${escapeHtml(item.category)}
        </div>
        <div style="font-weight:700; font-size:13px; color:#0f172a; margin-bottom:4px;">${escapeHtml(item.title)}</div>
        <div style="font-size:11.5px; color:#475569; margin-bottom:3px;">📍 ${escapeHtml(item.location)} (${escapeHtml(item.kecamatan)})</div>
        <div style="font-size:11.5px; color:#64748b; margin-bottom:6px;">📅 ${fmtDate(item.date)}</div>
        ${metricsHtml ? `<div style="font-size:11.5px; font-weight:600; color:#0f172a; background:#f1f5f9; padding:4px 7px; border-radius:6px; margin-bottom:6px;">${metricsHtml}</div>` : ""}
        <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px; font-weight:700; color:#c8102e; text-decoration:none;">Buka di Google Maps ↗</a>
      </div>
    `;
  }

  function renderMap(items) {
    latestItems = items;
    document.getElementById("mapCountBadge").textContent = `${fmtNum(items.length)} titik tampil`;
    if (!map) return;

    markers.forEach((m) => m.setMap(null));
    markers = [];
    markerById.clear();

    items.forEach((item) => {
      const color = CAT_COLORS[item.category] || "#c8102e";
      const marker = new google.maps.Marker({
        position: { lat: item.lat, lng: item.lng },
        map: map,
        title: item.title,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 7.5,
          fillColor: color,
          fillOpacity: 0.92,
          strokeColor: "#ffffff",
          strokeWeight: 1.8,
        },
      });

      marker.addListener("click", () => {
        infoWindow.setContent(buildPopupHtml(item, color));
        infoWindow.open(map, marker);
      });

      markers.push(marker);
      markerById.set(item.id, { marker, item, color });
    });
  }

  function renderCharts(items) {
    // 1. Monthly Trend
    const byMonth = {};
    items.forEach((x) => {
      byMonth[x.month] = (byMonth[x.month] || 0) + 1;
    });
    const monthsSorted = Object.keys(byMonth).sort();
    const monthLabels = monthsSorted.map((ym) => {
      const [y, m] = ym.split("-");
      const mn = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des"];
      return `${mn[parseInt(m, 10) - 1]} '${y.slice(2)}`;
    });
    const monthVals = monthsSorted.map((ym) => byMonth[ym]);

    if (trendChart) trendChart.destroy();
    trendChart = new Chart(document.getElementById("trendChart"), {
      type: "bar",
      data: {
        labels: monthLabels,
        datasets: [
          {
            label: "Jumlah Kegiatan",
            data: monthVals,
            backgroundColor: "rgba(200, 16, 46, 0.82)",
            borderRadius: 5,
            maxBarThickness: 26,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 45 } },
          y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } } },
        },
      },
    });

    // 2. Category Doughnut
    const byCat = {};
    items.forEach((x) => {
      byCat[x.category] = (byCat[x.category] || 0) + 1;
    });
    const catKeys = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]);
    const catVals = catKeys.map((k) => byCat[k]);
    const catColors = catKeys.map((k) => CAT_COLORS[k] || "#64748b");

    if (categoryChart) categoryChart.destroy();
    categoryChart = new Chart(document.getElementById("categoryChart"), {
      type: "doughnut",
      data: {
        labels: catKeys,
        datasets: [{ data: catVals, backgroundColor: catColors, borderWidth: 2, borderColor: "#ffffff" }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: {
            position: "right",
            labels: { boxWidth: 11, font: { size: 11 }, padding: 10 },
          },
        },
      },
    });

    // 3. Kecamatan Horizontal Bar
    const byKec = {};
    items.forEach((x) => {
      byKec[x.kecamatan] = (byKec[x.kecamatan] || 0) + 1;
    });
    const kecKeys = Object.keys(byKec).sort((a, b) => byKec[b] - byKec[a]);
    const kecVals = kecKeys.map((k) => byKec[k]);

    if (kecamatanChart) kecamatanChart.destroy();
    kecamatanChart = new Chart(document.getElementById("kecamatanChart"), {
      type: "bar",
      data: {
        labels: kecKeys,
        datasets: [
          {
            label: "Kegiatan",
            data: kecVals,
            backgroundColor: "#0284c7",
            borderRadius: 6,
            maxBarThickness: 22,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } } },
          y: { grid: { display: false }, ticks: { font: { size: 11, weight: "600" } } },
        },
      },
    });
  }

  function renderFeed(items) {
    const slice = items.slice(0, state.visibleFeed);
    if (!slice.length) {
      elFeedList.innerHTML = `<div style="text-align:center; padding:32px; color:#64748b; font-size:0.88rem;">Tidak ada kegiatan yang sesuai filter.</div>`;
    } else {
      elFeedList.innerHTML = slice
        .map((item) => {
          const color = CAT_COLORS[item.category] || "#64748b";
          const pills = [];
          if (item.liters) pills.push(`<span class="metric-pill">💧 ${fmtNum(item.liters)} Liter</span>`);
          if (item.kk) pills.push(`<span class="metric-pill">🏠 ${fmtNum(item.kk)} KK</span>`);
          if (item.jiwa) pills.push(`<span class="metric-pill">👥 ${fmtNum(item.jiwa)} Jiwa</span>`);

          return `
            <article class="feed-item" data-id="${item.id}">
              <div class="feed-top">
                <span class="badge" style="background:${color}">${escapeHtml(item.category)}</span>
                <span class="feed-date">${fmtDate(item.date)}</span>
              </div>
              <div class="feed-title">${escapeHtml(item.title)}</div>
              <div class="feed-loc">
                <span>📍 ${escapeHtml(item.location)} (${escapeHtml(item.kecamatan)})</span>
                <button class="btn-map-focus" type="button" data-focus="${item.id}">Lihat di Peta</button>
              </div>
              ${pills.length ? `<div class="feed-metrics">${pills.join("")}</div>` : ""}
            </article>
          `;
        })
        .join("");
    }

    elFeedStatus.textContent = `Menampilkan ${fmtNum(slice.length)} dari ${fmtNum(items.length)} kegiatan`;
    elLoadMore.style.display = items.length > state.visibleFeed ? "inline-block" : "none";
  }

  function openDetailModal(item) {
    const color = CAT_COLORS[item.category] || "#64748b";
    const badge = document.getElementById("detailBadge");
    badge.textContent = item.category;
    badge.style.background = color;
    document.getElementById("detailTitle").textContent = item.title;

    const metrics = [];
    if (item.liters) metrics.push(`<strong>Air Bersih:</strong> ${fmtNum(item.liters)} Liter`);
    if (item.kk) metrics.push(`<strong>Keluarga Terbantu:</strong> ${fmtNum(item.kk)} KK`);
    if (item.jiwa) metrics.push(`<strong>Penerima Manfaat:</strong> ${fmtNum(item.jiwa)} Jiwa`);

    document.getElementById("detailBody").innerHTML = `
      <div><strong>Tanggal:</strong> ${fmtDate(item.date)}</div>
      <div><strong>Wilayah:</strong> Kec. ${escapeHtml(item.kecamatan)}</div>
      <div><strong>Lokasi:</strong> ${escapeHtml(item.location)}</div>
      ${metrics.length ? `<div style="background:#f8fafc; padding:10px 12px; border-radius:8px; border:1px solid #e2e8f0;">${metrics.join(" &nbsp;|&nbsp; ")}</div>` : ""}
      <div><strong>Ringkasan Laporan Posko:</strong><br/>${escapeHtml(item.summary)}</div>
    `;
    document.getElementById("detailModal").classList.add("open");
  }

  function updateAll() {
    const items = getFilteredData();
    renderKPIs(items);
    renderMap(items);
    renderCharts(items);
    renderFeed(items);
  }

  // Event listeners
  elYear.addEventListener("change", () => {
    state.year = elYear.value;
    state.visibleFeed = 15;
    updateAll();
  });

  elCat.addEventListener("change", () => {
    state.category = elCat.value;
    state.visibleFeed = 15;
    updateAll();
  });

  elKec.addEventListener("change", () => {
    state.kecamatan = elKec.value;
    state.visibleFeed = 15;
    updateAll();
  });

  elSearch.addEventListener("input", () => {
    state.search = elSearch.value;
    state.visibleFeed = 15;
    updateAll();
  });

  elReset.addEventListener("click", () => {
    state.year = "all";
    state.category = "all";
    state.kecamatan = "all";
    state.search = "";
    state.visibleFeed = 15;
    elYear.value = "all";
    elCat.value = "all";
    elKec.value = "all";
    elSearch.value = "";
    if (map) {
      map.setCenter({ lat: -6.9275, lng: 106.927 });
      map.setZoom(13);
      if (infoWindow) infoWindow.close();
    }
    updateAll();
  });

  elLoadMore.addEventListener("click", () => {
    state.visibleFeed += 20;
    renderFeed(getFilteredData());
  });

  elFeedList.addEventListener("click", (e) => {
    const focusBtn = e.target.closest("[data-focus]");
    if (focusBtn) {
      e.stopPropagation();
      const id = Number(focusBtn.getAttribute("data-focus"));
      const entry = markerById.get(id);
      if (entry && map) {
        document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "center" });
        map.panTo(entry.marker.getPosition());
        map.setZoom(15);
        infoWindow.setContent(buildPopupHtml(entry.item, entry.color));
        infoWindow.open(map, entry.marker);
      }
      return;
    }

    const card = e.target.closest(".feed-item");
    if (card) {
      const id = Number(card.getAttribute("data-id"));
      const item = RAW_DATA.find((x) => x.id === id);
      if (item) openDetailModal(item);
    }
  });

  // Detail modal close
  document.getElementById("closeDetailModal").addEventListener("click", () => {
    document.getElementById("detailModal").classList.remove("open");
  });
  document.getElementById("detailModal").addEventListener("click", (e) => {
    if (e.target.id === "detailModal") e.target.classList.remove("open");
  });

  // Initial render
  updateAll();
})();
