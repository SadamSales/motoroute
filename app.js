// MotoRoute Planner - app.js (estável + rota colorida por inclinação + legenda)
// Rota: OSRM (público) | Elevação: Open-Elevation (CORS OK)

const UI = {
  btnLoc: document.getElementById("btnLoc"),
  btnClear: document.getElementById("btnClear"),
  btnRoute: document.getElementById("btnRoute"),
  selSample: document.getElementById("selSample"),
  selThreshold: document.getElementById("selThreshold"),

  outDist: document.getElementById("outDist"),
  outTime: document.getElementById("outTime"),
  outElevMinMax: document.getElementById("outElevMinMax"),
  outGain: document.getElementById("outGain"),
  outMaxGrade: document.getElementById("outMaxGrade"),
  outAlerts: document.getElementById("outAlerts"),
  outTopClimbs: document.getElementById("outTopClimbs"),

  toast: document.getElementById("toast"),
};

const DEBUG = false; // true = logs extras

function toast(msg) {
  if (!UI.toast) return;
  UI.toast.textContent = msg;
  UI.toast.style.display = "block";
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (UI.toast.style.display = "none"), 3500);
}

function fmtKm(m) {
  if (!Number.isFinite(m)) return "—";
  const km = m / 1000;
  return km >= 10 ? `${km.toFixed(1)} km` : `${km.toFixed(2)} km`;
}

function fmtMin(sec) {
  if (!Number.isFinite(sec)) return "—";
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h} h ${rm} min`;
}

function fmtM(x) {
  if (!Number.isFinite(x)) return "—";
  return `${Math.round(x)} m`;
}

function fmtPct(x) {
  if (!Number.isFinite(x)) return "—";
  return `${x.toFixed(1)}%`;
}

let map, userMarker, destMarker, routeLine, gradeLayer;
let userLatLng = null;
let destLatLng = null;

init();

function init() {
  // mapa
  map = L.map("map", { zoomControl: true }).setView([-23.5505, -46.6333], 12);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  }).addTo(map);

  // ✅ PASSO A: Legenda (fica dentro do init)
  addGradeLegend();

  // ✅ camada dos trechos coloridos (cria UMA vez)
  gradeLayer = L.layerGroup().addTo(map);

  // clique no mapa define destino
  map.on("click", (e) => {
    destLatLng = e.latlng;

    if (destMarker) destMarker.remove();
    destMarker = L.marker(destLatLng).addTo(map).bindPopup("Destino").openPopup();

    if (UI.btnRoute) UI.btnRoute.disabled = !(userLatLng && destLatLng);
    toast("Destino marcado. Agora clique em “Calcular rota”.");
  });

  // botões
  UI.btnLoc?.addEventListener("click", locateMe);
  UI.btnClear?.addEventListener("click", clearAll);
  UI.btnRoute?.addEventListener("click", () => {
    calcRoute().catch((err) => {
      console.error(err);
      toast("Erro ao calcular. Veja o Console (F12).");
      if (UI.btnRoute) UI.btnRoute.disabled = false;
    });
  });

  if (UI.btnRoute) UI.btnRoute.disabled = true;

  toast("Clique no mapa para marcar o destino. Use “Minha localização” para marcar o início.");
}

// ===== PASSO A: legenda =====
function addGradeLegend() {
  const legend = L.control({ position: "bottomright" });

  legend.onAdd = function () {
    const div = L.DomUtil.create("div", "grade-legend");

    div.innerHTML = `
      <div style="
        background: rgba(0,0,0,0.72);
        color: #fff;
        padding: 10px 12px;
        border-radius: 12px;
        font: 12px/1.3 system-ui, -apple-system, Segoe UI, Roboto, Arial;
        box-shadow: 0 8px 20px rgba(0,0,0,0.35);
        border: 1px solid rgba(255,255,255,0.12);
        min-width: 170px;
      ">
        <div style="font-weight:700; margin-bottom:8px;">Inclinação</div>

        <div style="display:flex; align-items:center; gap:8px; margin:6px 0;">
          <span style="width:14px; height:14px; border-radius:4px; background:#2b6cb0;"></span>
          <span>Descida forte (≤ -8%)</span>
        </div>

        <div style="display:flex; align-items:center; gap:8px; margin:6px 0;">
          <span style="width:14px; height:14px; border-radius:4px; background:#63b3ed;"></span>
          <span>Descida leve (-8 a -2%)</span>
        </div>

        <div style="display:flex; align-items:center; gap:8px; margin:6px 0;">
          <span style="width:14px; height:14px; border-radius:4px; background:#48bb78;"></span>
          <span>Plano (-2 a 2%)</span>
        </div>

        <div style="display:flex; align-items:center; gap:8px; margin:6px 0;">
          <span style="width:14px; height:14px; border-radius:4px; background:#ecc94b;"></span>
          <span>Subida leve (2 a 8%)</span>
        </div>

        <div style="display:flex; align-items:center; gap:8px; margin:6px 0;">
          <span style="width:14px; height:14px; border-radius:4px; background:#e53e3e;"></span>
          <span>Subida forte (≥ 8%)</span>
        </div>
      </div>
    `;

    // não deixa a legenda travar o mapa ao clicar/rolar
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);

    return div;
  };

  legend.addTo(map);
}

// ===== localização =====
async function locateMe() {
  if (!navigator.geolocation) {
    toast("Seu navegador não suporta geolocalização.");
    return;
  }

  toast("Obtendo sua localização…");

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userLatLng = L.latLng(pos.coords.latitude, pos.coords.longitude);

      if (userMarker) userMarker.remove();
      userMarker = L.marker(userLatLng).addTo(map).bindPopup("Você está aqui").openPopup();

      map.setView(userLatLng, 14);

      if (UI.btnRoute) UI.btnRoute.disabled = !(userLatLng && destLatLng);
      toast("Localização marcada. Agora clique no mapa para definir o destino.");
    },
    (err) => {
      console.error(err);
      toast("Permita a localização para usar este recurso.");
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

// ===== limpar =====
function clearAll() {
  userLatLng = null;
  destLatLng = null;

  if (userMarker) userMarker.remove(), (userMarker = null);
  if (destMarker) destMarker.remove(), (destMarker = null);
  if (routeLine) routeLine.remove(), (routeLine = null);

  // ✅ não remove: só limpa camada colorida
  if (gradeLayer) gradeLayer.clearLayers();

  if (UI.btnRoute) UI.btnRoute.disabled = true;

  UI.outDist.textContent = "—";
  UI.outTime.textContent = "—";
  UI.outElevMinMax.textContent = "—";
  UI.outGain.textContent = "—";
  UI.outMaxGrade.textContent = "—";
  UI.outAlerts.innerHTML = "<li>—</li>";
  UI.outTopClimbs.innerHTML = "<li>—</li>";

  toast("Limpo. Marque sua localização e clique no mapa para definir o destino.");
}

// ===== calcular rota =====
async function calcRoute() {
  if (!userLatLng || !destLatLng) {
    toast("Marque sua localização e um destino no mapa.");
    return;
  }

  if (UI.btnRoute) UI.btnRoute.disabled = true;
  toast("Calculando rota…");

  const route = await fetchRouteOSRM(userLatLng, destLatLng);
  const coords = route.geometry; // [[lat,lng],...]
  const distM = route.distance;
  const durS = route.duration;

  UI.outDist.textContent = fmtKm(distM);
  UI.outTime.textContent = fmtMin(durS);

  // limpa rota anterior
  if (routeLine) routeLine.remove(), (routeLine = null);
  if (gradeLayer) gradeLayer.clearLayers();

  // ✅ PASSO B: linha base (quase invisível) e atrás de tudo
  routeLine = L.polyline(coords, {
    weight: 4,
    color: "#ffffff",
    opacity: 0.25,
  }).addTo(map);
  routeLine.bringToBack();

  map.fitBounds(routeLine.getBounds(), { padding: [20, 20] });

  toast("Rota pronta. Buscando elevação…");

  const sampleM = Number(UI.selSample?.value || 200);
  const threshold = Number(UI.selThreshold?.value || 8);

  const sampled = resampleByDistance(coords, sampleM);

  let elevations;
  try {
    elevations = await fetchElevations(sampled);
  } catch (e) {
    console.error(e);
    toast("Falha ao buscar elevação (API pública). Tente novamente.");
    if (UI.btnRoute) UI.btnRoute.disabled = false;
    return;
  }

  const analysis = analyzeGrades(sampled, elevations, threshold);

  // ✅ PASSO C: desenha colorido por cima
  gradeLayer.clearLayers();
  drawColoredRoute(sampled, elevations);

  UI.outElevMinMax.textContent = `${fmtM(analysis.minElev)} / ${fmtM(analysis.maxElev)}`;
  UI.outGain.textContent = fmtM(analysis.gain);
  UI.outMaxGrade.textContent = fmtPct(analysis.maxGrade);

  renderAlertsAndTop(analysis);

  if (UI.btnRoute) UI.btnRoute.disabled = false;
  toast("Tudo pronto ✅");
}

// ===== OSRM =====
async function fetchRouteOSRM(a, b) {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;

  const r = await fetch(url);
  if (!r.ok) throw new Error(`OSRM: falha (${r.status})`);

  const data = await r.json();
  if (!data.routes || !data.routes[0]) throw new Error("OSRM: rota não encontrada");

  const route = data.routes[0];
  const geometry = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);

  return { distance: route.distance, duration: route.duration, geometry };
}

// ===== geo utils =====
function haversineM(a, b) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(s));
}

function resampleByDistance(latlngPairs, stepM) {
  if (latlngPairs.length < 2) return latlngPairs;

  const points = latlngPairs.map(([lat, lng]) => L.latLng(lat, lng));
  const out = [points[0]];

  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    let p0 = points[i - 1];
    let p1 = points[i];
    let seg = haversineM(p0, p1);

    while (acc + seg >= stepM) {
      const remain = stepM - acc;
      const t = remain / seg;

      const lat = p0.lat + (p1.lat - p0.lat) * t;
      const lng = p0.lng + (p1.lng - p0.lng) * t;

      const np = L.latLng(lat, lng);
      out.push(np);

      p0 = np;
      seg = haversineM(p0, p1);
      acc = 0;
    }

    acc += seg;
  }

  const last = points[points.length - 1];
  const prev = out[out.length - 1];
  if (haversineM(prev, last) > 1) out.push(last);

  return out;
}

// ===== elevação =====
async function fetchElevations(latlngs) {
  const batchSize = 100;
  const elevations = [];

  for (let i = 0; i < latlngs.length; i += batchSize) {
    const chunk = latlngs.slice(i, i + batchSize);
    const body = {
      locations: chunk.map((p) => ({ latitude: p.lat, longitude: p.lng })),
    };

    const r = await fetch("https://api.open-elevation.com/api/v1/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!r.ok) throw new Error(`Open-Elevation: falha (${r.status})`);

    const data = await r.json();
    if (!data.results) throw new Error("Open-Elevation: resposta inválida");

    for (const it of data.results) elevations.push(it.elevation);

    // delay pequeno para evitar rate limit
    await new Promise((res) => setTimeout(res, 200));
  }

  return elevations;
}

// ===== análise =====
function analyzeGrades(latlngs, elevations, thresholdPct) {
  let minElev = Infinity;
  let maxElev = -Infinity;
  let gain = 0;
  let maxGrade = 0;

  const segments = [];

  for (let i = 1; i < latlngs.length; i++) {
    const p0 = latlngs[i - 1];
    const p1 = latlngs[i];
    const d = haversineM(p0, p1);
    const e0 = elevations[i - 1];
    const e1 = elevations[i];

    minElev = Math.min(minElev, e0, e1);
    maxElev = Math.max(maxElev, e0, e1);

    const de = e1 - e0;
    if (de > 0) gain += de;

    const grade = d > 0 ? (de / d) * 100 : 0;
    maxGrade = Math.max(maxGrade, grade);

    segments.push({ i0: i - 1, i1: i, dist: d, e0, e1, grade });
  }

  // agrupar subidas fortes
  const climbs = [];
  let cur = null;

  for (const s of segments) {
    const isStrong = s.grade >= thresholdPct;
    if (isStrong) {
      if (!cur) cur = { start: s.i0, end: s.i1, dist: 0, gain: 0, maxGrade: s.grade };
      cur.end = s.i1;
      cur.dist += s.dist;
      cur.gain += Math.max(0, s.e1 - s.e0);
      cur.maxGrade = Math.max(cur.maxGrade, s.grade);
    } else if (cur) {
      climbs.push(cur);
      cur = null;
    }
  }
  if (cur) climbs.push(cur);

  const top = climbs
    .filter((c) => c.dist >= 120)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 5)
    .map((c) => ({ ...c, avgGrade: c.dist > 0 ? (c.gain / c.dist) * 100 : 0 }));

  const alerts = [];
  if (maxGrade >= thresholdPct) alerts.push(`Há trechos com subida forte (≥ ${thresholdPct}%).`);
  if (maxGrade >= 15) alerts.push("Atenção: há trechos muito íngremes (≥ 15%).");
  if (!alerts.length) alerts.push("Nenhum alerta de subida forte com o limiar atual.");

  return { minElev, maxElev, gain, maxGrade, alerts, top };
}

function renderAlertsAndTop(analysis) {
  UI.outAlerts.innerHTML = "";
  for (const a of analysis.alerts) {
    const li = document.createElement("li");
    li.textContent = a;
    UI.outAlerts.appendChild(li);
  }

  UI.outTopClimbs.innerHTML = "";
  if (!analysis.top.length) {
    UI.outTopClimbs.innerHTML = "<li>—</li>";
    return;
  }

  analysis.top.forEach((c) => {
    const li = document.createElement("li");
    li.textContent =
      `Ganho ${Math.round(c.gain)}m em ${Math.round(c.dist)}m ` +
      `(média ${c.avgGrade.toFixed(1)}%, pico ${c.maxGrade.toFixed(1)}%)`;
    UI.outTopClimbs.appendChild(li);
  });
}

// ===== rota colorida =====
function gradeToColor(grade) {
  if (grade <= -8) return "#2b6cb0"; // descida forte
  if (grade <= -2) return "#63b3ed"; // descida leve
  if (grade < 2) return "#48bb78";   // plano
  if (grade < 8) return "#ecc94b";   // subida leve
  return "#e53e3e";                  // subida forte
}

function drawColoredRoute(latlngs, elevations) {
  if (!gradeLayer) return;

  for (let i = 1; i < latlngs.length; i++) {
    const p0 = latlngs[i - 1];
    const p1 = latlngs[i];

    const d = haversineM(p0, p1);
    if (!d) continue;

    const de = elevations[i] - elevations[i - 1];
    const grade = (de / d) * 100;

    if (DEBUG && i <= 3) console.log("grade exemplo:", grade, "cor:", gradeToColor(grade));

    const seg = L.polyline(
      [
        [p0.lat, p0.lng],
        [p1.lat, p1.lng],
      ],
      { weight: 10, opacity: 1, color: gradeToColor(grade) }
    ).addTo(gradeLayer);

    seg.bringToFront();
  }
}

// ===== Botão "Instalar app" (PWA) =====
let deferredPrompt = null;
let installBtn = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;

  if (installBtn) return;

  installBtn = document.createElement("button");
  installBtn.innerText = "Instalar app";
  installBtn.style.marginLeft = "10px";

  const actions = document.querySelector(".actions");
  if (!actions) return;

  actions.appendChild(installBtn);

  installBtn.addEventListener("click", async () => {
    if (!deferredPrompt) return;

    deferredPrompt.prompt();
    await deferredPrompt.userChoice;

    deferredPrompt = null;
    installBtn.remove();
    installBtn = null;
  });
});

console.log("MotoRoute app.js OK ✅ (cores + legenda + PWA)");