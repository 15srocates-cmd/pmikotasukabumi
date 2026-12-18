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

  const ALL_CATEGORIES = Object.keys(CAT_COLORS);

  const state = {
    year: "all",
    categories: new Set(ALL_CATEGORIES),
    kecamatan: "all",
    search: "",
    visibleFeed: 15,
  };

  // DOM refs
  const elYear = document.getElementById("filterYear");
  const elKec = document.getElementById("filterKecamatan");
  const elSearch = document.getElementById("searchFeed");
  const elReset = document.getElementById("btnReset");
  const elFeedList = document.getElementById("feedList");
  const elFeedStatus = document.getElementById("feedStatus");
  const elLoadMore = document.getElementById("btnLoadMore");
  const elCheckboxes = Array.from(document.querySelectorAll("#serviceCheckboxes input[type='checkbox']"));
  const elCheckAll = document.getElementById("btnCheckAll");
  const elUncheckAll = document.getElementById("btnUncheckAll");

  // Google Maps state
  let map = null;
  let infoWindow = null;
  let markers = [];
  const markerById = new Map();
  let latestItems = [];
  let latestKelCounts = {};
  let showBoundaries = true;
  const elToggleKel = document.getElementById("toggleKelurahan");
  const elHoverKel = document.getElementById("hoverKelBadge");

  function normalizeKec(name) {
    return String(name || "").toLowerCase().replace(/\s+/g, "");
  }

  function normalizeKel(name) {
    return String(name || "").toLowerCase().replace(/\s+/g, "");
  }

  // Choropleth color scale based on number of services in each kelurahan
  function getChoroplethStyle(count) {
    if (count >= 25) return { fillColor: "#b91c1c", fillOpacity: 0.62 };
    if (count >= 10) return { fillColor: "#f97316", fillOpacity: 0.54 };
    if (count >= 4) return { fillColor: "#fdba74", fillOpacity: 0.48 };
    if (count >= 1) return { fillColor: "#fef08a", fillOpacity: 0.42 };
    return { fillColor: "#e2e8f0", fillOpacity: 0.18 };
  }

  function computeKelurahanCounts(items) {
    const counts = {};
    items.forEach((x) => {
      const k = normalizeKel(x.kelurahan);
      if (k) counts[k] = (counts[k] || 0) + 1;
    });
    return counts;
  }

  function applyBoundaryStyle() {
    if (!map) return;
    const selectedKec = state.kecamatan !== "all" ? normalizeKec(state.kecamatan) : null;

    map.data.setStyle((feature) => {
      if (!showBoundaries) {
        return { visible: false };
      }
      const kecRaw = feature.getProperty("kecamatan") || "";
      const kelRaw = feature.getProperty("kelurahan") || "";
      const kecNorm = normalizeKec(kecRaw);
      const count = latestKelCounts[normalizeKel(kelRaw)] || 0;
      const ch = getChoroplethStyle(count);

      if (selectedKec) {
        const isMatch = kecNorm === selectedKec;
        return {
          visible: true,
          fillColor: ch.fillColor,
          fillOpacity: isMatch ? Math.max(ch.fillOpacity, 0.35) : 0.05,
          strokeColor: isMatch ? "#991b1b" : "#94a3b8",
          strokeWeight: isMatch ? 2.2 : 1,
          strokeOpacity: isMatch ? 0.95 : 0.35,
          zIndex: isMatch ? 2 : 1,
        };
      }

      return {
        visible: true,
        fillColor: ch.fillColor,
        fillOpacity: ch.fillOpacity,
        strokeColor: "#334155",
        strokeWeight: 1.3,
        strokeOpacity: 0.78,
        zIndex: 1,
      };
    });
  }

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

    // Load 33 Kelurahan boundaries of Kota Sukabumi
    if (window.PMI_KELURAHAN) {
      map.data.addGeoJson(window.PMI_KELURAHAN);
      applyBoundaryStyle();

      map.data.addListener("mouseover", (event) => {
        map.data.overrideStyle(event.feature, {
          strokeColor: "#991b1b",
          strokeWeight: 2.6,
          strokeOpacity: 1,
        });
        if (elHoverKel) {
          const kel = event.feature.getProperty("kelurahan") || "";
          const kec = event.feature.getProperty("kecamatan") || "";
          const cnt = latestKelCounts[normalizeKel(kel)] || 0;
          elHoverKel.textContent = `Kel. ${kel} (${kec}) • ${fmtNum(cnt)} layanan`;
          elHoverKel.style.display = "inline-block";
        }
      });

      map.data.addListener("mouseout", (event) => {
        map.data.revertStyle(event.feature);
        if (elHoverKel) elHoverKel.style.display = "none";
      });

      map.data.addListener("click", (event) => {
        const kel = event.feature.getProperty("kelurahan") || "";
        const kec = event.feature.getProperty("kecamatan") || "";
        const kecNorm = normalizeKec(kec);
        const kelCount = latestKelCounts[normalizeKel(kel)] || 0;
        const kecCount = latestItems.filter((x) => normalizeKec(x.kecamatan) === kecNorm).length;

        infoWindow.setContent(`
          <div style="font-family: Inter, sans-serif; min-width: 195px; padding: 2px;">
            <div style="font-size:11px; font-weight:700; color:#c8102e; text-transform:uppercase; letter-spacing:0.04em;">Batas Administrasi</div>
            <div style="font-size:14px; font-weight:800; color:#0f172a; margin:2px 0;">Kel. ${escapeHtml(kel)}</div>
            <div style="font-size:12px; color:#475569; margin-bottom:6px;">Kecamatan ${escapeHtml(kec)}, Kota Sukabumi</div>
            <div style="font-size:11.5px; color:#334155; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:5px 8px;">
              Layanan di Kel. ${escapeHtml(kel)}: <strong>${fmtNum(kelCount)}</strong><br/>
              Total Kec. ${escapeHtml(kec)}: <strong>${fmtNum(kecCount)}</strong>
            </div>
          </div>
        `);
        infoWindow.setPosition(event.latLng);
        infoWindow.open(map);
      });
    }

    renderMap(latestItems);
  };

  if (elToggleKel) {
    elToggleKel.addEventListener("change", () => {
      showBoundaries = elToggleKel.checked;
      applyBoundaryStyle();
    });
  }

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

  function getBaseFilteredData() {
    const q = state.search.trim().toLowerCase();
    return RAW_DATA.filter((item) => {
      if (state.year !== "all" && String(item.year) !== state.year) return false;
      if (state.kecamatan !== "all" && item.kecamatan !== state.kecamatan) return false;
      if (q) {
        const hay = `${item.title} ${item.location} ${item.kelurahan || ""} ${item.kecamatan} ${item.category} ${item.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getFilteredData() {
    return getBaseFilteredData().filter((item) => state.categories.has(item.category));
  }

  function updateCheckboxCounts(baseItems) {
    const counts = {};
    baseItems.forEach((x) => {
      counts[x.category] = (counts[x.category] || 0) + 1;
    });
    document.querySelectorAll("[data-count-for]").forEach((el) => {
      const cat = el.getAttribute("data-count-for");
      el.textContent = fmtNum(counts[cat] || 0);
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
    const baseItems = getBaseFilteredData();
    updateCheckboxCounts(baseItems);
    const items = baseItems.filter((item) => state.categories.has(item.category));
    latestItems = items;
    latestKelCounts = computeKelurahanCounts(items);
    renderKPIs(items);
    applyBoundaryStyle();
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

  elCheckboxes.forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) state.categories.add(cb.value);
      else state.categories.delete(cb.value);
      state.visibleFeed = 15;
      updateAll();
    });
  });

  if (elCheckAll) {
    elCheckAll.addEventListener("click", () => {
      state.categories = new Set(ALL_CATEGORIES);
      elCheckboxes.forEach((cb) => (cb.checked = true));
      state.visibleFeed = 15;
      updateAll();
    });
  }

  if (elUncheckAll) {
    elUncheckAll.addEventListener("click", () => {
      state.categories.clear();
      elCheckboxes.forEach((cb) => (cb.checked = false));
      state.visibleFeed = 15;
      updateAll();
    });
  }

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
    state.categories = new Set(ALL_CATEGORIES);
    state.kecamatan = "all";
    state.search = "";
    state.visibleFeed = 15;
    elYear.value = "all";
    elCheckboxes.forEach((cb) => (cb.checked = true));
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
