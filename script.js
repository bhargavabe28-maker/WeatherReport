// For local-only testing, set your OpenWeatherMap key here. Before publishing,
// move it to a server-side environment variable and call the APIs through a proxy.
const API_KEY = "6c32e26a44662d152c0f2368c3c8eb07";

const OWM_GEO_URL = "https://api.openweathermap.org/geo/1.0/direct";
const OWM_WEATHER_URL = "https://api.openweathermap.org/data/2.5/weather";
const OWM_FORECAST_URL = "https://api.openweathermap.org/data/2.5/forecast";
const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const RECENT_STORAGE_KEY = "field-notes-recent-places";

const state = {
  unit: "C",
  place: null,
  current: null,
  forecast: [],
  days: [],
  charts: [],
};

const $ = (selector) => document.querySelector(selector);
const dom = {
  searchForm: $("#search-form"),
  cityInput: $("#city-input"),
  locationButton: $("#location-btn"),
  recentSearches: $("#recent-searches"),
  errorBanner: $("#error-banner"),
  errorMessage: $("#error-message"),
  loadingStatus: $("#loading-status"),
  loadingMessage: $("#loading-message"),
  welcomePanel: $("#welcome-panel"),
  weatherContent: $("#weather-content"),
  lastUpdated: $("#last-updated"),
  unitC: $("#unit-c"),
  unitF: $("#unit-f"),
  currentCity: $("#current-city"),
  localTime: $("#current-local-time"),
  coordinates: $("#current-coordinates"),
  currentIcon: $("#current-icon"),
  currentTemp: $("#current-temp"),
  condition: $("#current-condition"),
  feelsLike: $("#current-feels-like"),
  humidity: $("#current-humidity"),
  wind: $("#current-wind"),
  pressure: $("#current-pressure"),
  visibility: $("#current-visibility"),
  sun: $("#current-sun"),
  observationTime: $("#observation-time"),
  forecastGrid: $("#forecast-grid"),
  reportLocation: $("#report-location"),
  insights: $("#insights-list"),
  reportTable: $("#report-table-body"),
};

document.addEventListener("DOMContentLoaded", initialize);

function initialize() {
  dom.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = dom.cityInput.value.trim();
    if (!query) {
      showError("Enter a city or place name to search.");
      dom.cityInput.focus();
      return;
    }
    loadByCity(query);
  });
  dom.locationButton.addEventListener("click", loadByLocation);
  dom.unitC.addEventListener("click", () => setUnit("C"));
  dom.unitF.addEventListener("click", () => setUnit("F"));
  $("#error-close").addEventListener("click", hideError);
  document.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });
  $("#download-csv-btn").addEventListener("click", downloadCsv);
  renderRecentSearches();
  updateUnitButtons();
}

function switchTab(name) {
  document.querySelectorAll(".tab-button").forEach((button) => {
    const active = button.dataset.tab === name;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    const active = panel.id === `tab-${name}`;
    panel.classList.toggle("is-active", active);
    panel.hidden = !active;
  });
  if (name === "report") {
    requestAnimationFrame(() => state.charts.forEach((chart) => chart.resize()));
  }
}

function setLoading(loading, message) {
  dom.loadingStatus.hidden = !loading;
  dom.loadingMessage.textContent = message || "Gathering observations…";
  dom.searchForm.querySelector("button").disabled = loading;
  dom.locationButton.disabled = loading;
  dom.searchForm.setAttribute("aria-busy", String(loading));
}

function showError(message) {
  dom.errorMessage.textContent = message;
  dom.errorBanner.hidden = false;
}

function hideError() {
  dom.errorBanner.hidden = true;
}

async function loadByCity(query) {
  if (!isApiKeyConfigured()) {
    showError("Add your OpenWeatherMap API key to the API_KEY constant at the top of script.js to load weather.");
    return;
  }
  hideError();
  setLoading(true, `Looking up ${query}…`);
  try {
    const url = new URL(OWM_GEO_URL);
    url.search = new URLSearchParams({ q: query, limit: "1", appid: API_KEY }).toString();
    const matches = await fetchJson(url, "City lookup");
    if (!Array.isArray(matches) || matches.length === 0) {
      throw new Error(`No place matched “${query}”. Check the spelling and try again.`);
    }
    const match = matches[0];
    const place = {
      lat: match.lat,
      lon: match.lon,
      name: match.name,
      country: match.country || "",
      state: match.state || "",
    };
    await loadWeather(place);
    saveRecentPlace(place);
  } catch (error) {
    showError(error.message || "Weather could not be loaded. Please try again.");
  } finally {
    setLoading(false);
  }
}

function loadByLocation() {
  if (!navigator.geolocation) {
    showError("Location access is not available in this browser. Search for a place instead.");
    return;
  }
  if (!isApiKeyConfigured()) {
    showError("Add your OpenWeatherMap API key to the API_KEY constant at the top of script.js to load weather.");
    return;
  }
  hideError();
  setLoading(true, "Finding your location…");
  navigator.geolocation.getCurrentPosition(
    async (position) => {
      try {
        await loadWeather({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          name: "",
          country: "",
          state: "",
        });
      } catch (error) {
        showError(error.message || "Weather for your location could not be loaded.");
      } finally {
        setLoading(false);
      }
    },
    (error) => {
      setLoading(false);
      if (error.code === error.PERMISSION_DENIED) {
        showError("Location permission was denied. Allow location access or search for a place.");
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        showError("Your location could not be determined. Try searching for a place.");
      } else {
        showError("Location lookup timed out. Try again or search for a place.");
      }
    },
    { timeout: 12000, maximumAge: 300000 },
  );
}

function isApiKeyConfigured() {
  return Boolean(API_KEY && API_KEY !== "YOUR_API_KEY");
}

async function loadWeather(place) {
  setLoading(true, "Gathering current conditions, forecast and recent observations…");
  const coordinates = `lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`;
  const currentUrl = `${OWM_WEATHER_URL}?${coordinates}&units=metric&appid=${encodeURIComponent(API_KEY)}`;
  const forecastUrl = `${OWM_FORECAST_URL}?${coordinates}&units=metric&appid=${encodeURIComponent(API_KEY)}`;
  const meteoUrl = new URL(OPEN_METEO_URL);
  meteoUrl.search = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    past_days: "7",
    forecast_days: "1",
    hourly: "temperature_2m,relative_humidity_2m",
    daily: "temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,wind_speed_10m_max",
    wind_speed_unit: "kmh",
    timezone: "auto",
  }).toString();

  const [current, forecastData, meteo] = await Promise.all([
    fetchJson(currentUrl, "Current weather"),
    fetchJson(forecastUrl, "Five-day forecast"),
    fetchJson(meteoUrl, "Seven-day observations"),
  ]);
  if (!current.coord || !Array.isArray(current.weather) || !current.weather[0]) {
    throw new Error("The weather service returned incomplete current conditions.");
  }
  const resolvedPlace = {
    ...place,
    lat: current.coord.lat,
    lon: current.coord.lon,
    name: place.name || current.name,
    country: place.country || current.sys?.country || "",
  };
  const days = processObservations(meteo);
  if (days.length !== 7) {
    throw new Error("Seven complete days of local observations were not returned. Please try again.");
  }

  state.place = resolvedPlace;
  state.current = current;
  state.forecast = summarizeForecast(forecastData.list || [], forecastData.city?.timezone || current.timezone || 0);
  state.days = days;
  dom.welcomePanel.hidden = true;
  dom.weatherContent.hidden = false;
  dom.lastUpdated.textContent = formatClock(current.timezone || 0);
  renderAll();
}

async function fetchJson(url, source) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`${source} could not be reached. Check your connection and try again.`);
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error("OpenWeatherMap rejected the API key. Check that the key is valid and enabled.");
    }
    if (response.status === 404) throw new Error(`${source} could not find a matching result.`);
    if (response.status === 429) throw new Error("The weather service request limit was reached. Please try again later.");
    if (response.status >= 500) throw new Error(`${source} is temporarily unavailable (HTTP ${response.status}).`);
    throw new Error(`${source} failed (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${source} returned unreadable data.`);
  }
}

function processObservations(data) {
  if (!data.daily || !Array.isArray(data.daily.time) || !data.hourly) {
    throw new Error("The historical weather service returned incomplete data.");
  }
  const hourlyByDate = new Map();
  data.hourly.time.forEach((time, index) => {
    const date = time.slice(0, 10);
    if (!hourlyByDate.has(date)) hourlyByDate.set(date, []);
    const humidity = data.hourly.relative_humidity_2m[index];
    if (Number.isFinite(humidity)) hourlyByDate.get(date).push(humidity);
  });
  const today = localDateKey(new Date(), data.timezone || "UTC");
  const past = data.daily.time.filter((date) => date < today).slice(-7);
  return past.map((date) => {
    const index = data.daily.time.indexOf(date);
    const daily = data.daily;
    const highs = daily.temperature_2m_max[index];
    const lows = daily.temperature_2m_min[index];
    if (![highs, lows].every(Number.isFinite)) {
      throw new Error(`The observation for ${date} is incomplete.`);
    }
    const humidityValues = hourlyByDate.get(date) || [];
    const suppliedMean = daily.temperature_2m_mean?.[index];
    const humidityMean = humidityValues.length
      ? humidityValues.reduce((sum, value) => sum + value, 0) / humidityValues.length
      : null;
    return {
      date,
      maxTemp: highs,
      minTemp: lows,
      avgTemp: Number.isFinite(suppliedMean) ? suppliedMean : (highs + lows) / 2,
      precipitation: finiteOrZero(daily.precipitation_sum?.[index]),
      avgHumidity: humidityMean === null ? null : humidityMean,
      maxWind: finiteOrZero(daily.wind_speed_10m_max?.[index]),
    };
  });
}

function summarizeForecast(entries, timezoneOffset) {
  const grouped = new Map();
  entries.forEach((entry) => {
    const date = localDateKey(new Date((entry.dt + timezoneOffset) * 1000), "UTC");
    if (!grouped.has(date)) {
      grouped.set(date, {
        date,
        min: entry.main.temp_min,
        max: entry.main.temp_max,
        icon: entry.weather[0].icon,
        description: entry.weather[0].description,
        middayDistance: Infinity,
      });
    }
    const day = grouped.get(date);
    day.min = Math.min(day.min, entry.main.temp_min);
    day.max = Math.max(day.max, entry.main.temp_max);
    const localHour = new Date((entry.dt + timezoneOffset) * 1000).getUTCHours();
    const distance = Math.abs(localHour - 12);
    if (distance < day.middayDistance) {
      day.middayDistance = distance;
      day.icon = entry.weather[0].icon;
      day.description = entry.weather[0].description;
    }
  });
  return Array.from(grouped.values()).slice(0, 5);
}

function renderAll() {
  renderCurrent();
  renderForecast();
  renderAnalytics();
}

function renderCurrent() {
  const data = state.current;
  const weather = data.weather[0];
  const timeZoneOffset = data.timezone || 0;
  const placeName = [state.place.name, state.place.state, state.place.country].filter(Boolean).join(", ");
  const localNow = new Date(Date.now() + timeZoneOffset * 1000);
  dom.currentCity.textContent = placeName || "Your location";
  dom.localTime.textContent = `${formatDate(localNow)} · ${formatClock(timeZoneOffset)} local`;
  dom.coordinates.textContent = `${Number(data.coord.lat).toFixed(2)}° ${data.coord.lat >= 0 ? "N" : "S"} / ${Number(data.coord.lon).toFixed(2)}° ${data.coord.lon >= 0 ? "E" : "W"}`;
  dom.currentIcon.src = `https://openweathermap.org/img/wn/${encodeURIComponent(weather.icon)}@2x.png`;
  dom.currentIcon.alt = weather.description;
  dom.currentTemp.textContent = formatTemp(data.main.temp);
  dom.condition.textContent = weather.description;
  dom.feelsLike.textContent = formatTemp(data.main.feels_like);
  dom.humidity.textContent = `${data.main.humidity}%`;
  dom.wind.textContent = `${(data.wind.speed * 3.6).toFixed(1)} km/h`;
  dom.pressure.textContent = `${data.main.pressure} hPa`;
  dom.visibility.textContent = Number.isFinite(data.visibility) ? `${(data.visibility / 1000).toFixed(1)} km` : "—";
  dom.sun.textContent = `${formatClock(timeZoneOffset, data.sys.sunrise)} / ${formatClock(timeZoneOffset, data.sys.sunset)}`;
  dom.observationTime.textContent = formatClock(timeZoneOffset, data.dt);
  document.body.dataset.time = weather.icon.endsWith("n") ? "night" : "day";
  document.body.dataset.weather = weather.main.toLowerCase();
  document.body.dataset.warm = String(data.main.temp >= 20);
  dom.reportLocation.textContent = placeName || "Your location";
  dom.lastUpdated.textContent = formatClock(timeZoneOffset);
}

function renderForecast() {
  dom.forecastGrid.replaceChildren();
  state.forecast.forEach((day, index) => {
    const article = document.createElement("article");
    article.className = "forecast-day";
    const date = document.createElement("p");
    date.className = "forecast-date";
    date.textContent = index === 0 ? "Today" : formatDay(day.date);
    const icon = document.createElement("img");
    icon.className = "forecast-icon";
    icon.src = `https://openweathermap.org/img/wn/${encodeURIComponent(day.icon)}.png`;
    icon.alt = day.description;
    const description = document.createElement("p");
    description.className = "forecast-description";
    description.textContent = day.description;
    const range = document.createElement("p");
    range.className = "forecast-range data-text";
    const high = document.createElement("span");
    high.textContent = formatTemp(day.max);
    const low = document.createElement("span");
    low.textContent = formatTemp(day.min);
    range.append(high, low);
    article.append(date, icon, description, range);
    dom.forecastGrid.append(article);
  });
}

function renderAnalytics() {
  const days = state.days;
  const average = mean(days.map((day) => day.avgTemp));
  const highest = days.reduce((best, day) => day.maxTemp > best.maxTemp ? day : best, days[0]);
  const lowest = days.reduce((best, day) => day.minTemp < best.minTemp ? day : best, days[0]);
  const rainfall = days.reduce((total, day) => total + day.precipitation, 0);
  const humidity = mean(days.map((day) => day.avgHumidity).filter(Number.isFinite));
  const peakWind = Math.max(...days.map((day) => day.maxWind));
  $("#kpi-avg-temp").textContent = formatTemp(average);
  $("#kpi-high-temp").textContent = formatTemp(highest.maxTemp);
  $("#kpi-high-date").textContent = highest.date;
  $("#kpi-low-temp").textContent = formatTemp(lowest.minTemp);
  $("#kpi-low-date").textContent = lowest.date;
  $("#kpi-total-rain").textContent = `${rainfall.toFixed(1)} mm`;
  $("#kpi-humidity-wind").textContent = `${Number.isFinite(humidity) ? `${Math.round(humidity)}%` : "—"} / ${peakWind.toFixed(1)} km/h`;
  renderCharts();
  renderInsights();
  renderTable();
}

function renderCharts() {
  if (typeof Chart === "undefined") {
    showError("Chart.js could not be loaded. Check your connection and reload the page.");
    return;
  }
  state.charts.forEach((chart) => chart.destroy());
  state.charts = [];
  const styles = getComputedStyle(document.body);
  const inkMuted = styles.getPropertyValue("--ink-muted").trim();
  const rule = styles.getPropertyValue("--rule").trim();
  const accent = styles.getPropertyValue("--accent").trim();
  const secondary = styles.getPropertyValue("--ink-secondary").trim();
  const labelDates = state.days.map((day) => formatDay(day.date, { month: "short", day: "numeric" }));
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: "index" },
    plugins: {
      legend: { position: "bottom", labels: { color: secondary, usePointStyle: true, pointStyle: "line", boxWidth: 18, padding: 18, font: { family: getComputedStyle(document.body).fontFamily, size: 11 } } },
      tooltip: { backgroundColor: styles.getPropertyValue("--ink").trim(), titleColor: styles.getPropertyValue("--page").trim(), bodyColor: styles.getPropertyValue("--page").trim(), cornerRadius: 2, padding: 9 },
    },
    scales: {
      x: { grid: { color: rule, drawOnChartArea: false }, ticks: { color: inkMuted, maxRotation: 0, font: { family: "IBM Plex Mono", size: 10 } }, border: { color: rule } },
      y: { grid: { color: rule }, ticks: { color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } }, border: { display: false } },
    },
  };

  state.charts.push(new Chart($("#temp-chart"), {
    type: "line",
    data: { labels: labelDates, datasets: [
      { label: `High °${state.unit}`, data: state.days.map((day) => convertTemp(day.maxTemp)), borderColor: accent, backgroundColor: accent, borderWidth: 1.7, pointRadius: 2.5, pointHoverRadius: 4, tension: 0.18 },
      { label: `Mean °${state.unit}`, data: state.days.map((day) => convertTemp(day.avgTemp)), borderColor: secondary, backgroundColor: secondary, borderWidth: 1.7, pointRadius: 2.5, pointHoverRadius: 4, tension: 0.18 },
      { label: `Low °${state.unit}`, data: state.days.map((day) => convertTemp(day.minTemp)), borderColor: inkMuted, backgroundColor: inkMuted, borderWidth: 1.5, borderDash: [4, 3], pointRadius: 2, pointHoverRadius: 4, tension: 0.18 },
    ] },
    options: { ...commonOptions, scales: { ...commonOptions.scales, y: { ...commonOptions.scales.y, title: { display: true, text: `Temperature (°${state.unit})`, color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } } } } },
  }));
  state.charts.push(new Chart($("#humidity-precip-chart"), {
    type: "bar",
    data: { labels: labelDates, datasets: [
      { type: "bar", label: "Precipitation (mm)", data: state.days.map((day) => day.precipitation), backgroundColor: accent, borderRadius: 0, maxBarThickness: 26, yAxisID: "y" },
      { type: "line", label: "Mean humidity (%)", data: state.days.map((day) => day.avgHumidity), borderColor: secondary, backgroundColor: secondary, borderWidth: 1.7, pointRadius: 2, tension: 0.15, yAxisID: "yHumidity" },
    ] },
    options: { ...commonOptions, scales: {
      ...commonOptions.scales,
      y: { ...commonOptions.scales.y, beginAtZero: true, title: { display: true, text: "Rain (mm)", color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } } },
      yHumidity: { position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, ticks: { color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } }, border: { display: false }, title: { display: true, text: "Humidity (%)", color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } } },
    } },
  }));
  state.charts.push(new Chart($("#wind-chart"), {
    type: "bar",
    data: { labels: labelDates, datasets: [{ label: "Maximum wind (km/h)", data: state.days.map((day) => day.maxWind), backgroundColor: accent, borderRadius: 0, maxBarThickness: 30 }] },
    options: { ...commonOptions, plugins: { ...commonOptions.plugins, legend: { display: false } }, scales: { ...commonOptions.scales, y: { ...commonOptions.scales.y, beginAtZero: true, title: { display: true, text: "Wind (km/h)", color: inkMuted, font: { family: "IBM Plex Mono", size: 10 } } } } },
  }));
}

function renderInsights() {
  const days = state.days;
  const difference = days[days.length - 1].avgTemp - days[0].avgTemp;
  const change = Math.abs(convertTemperatureDelta(difference)).toFixed(1);
  const trend = Math.abs(difference) < 0.5
    ? `Temperatures held broadly steady between ${formatDay(days[0].date)} and ${formatDay(days[days.length - 1].date)}.`
    : `${difference > 0 ? "Warming" : "Cooling"} trend: the daily mean shifted ${change}°${state.unit} from ${formatDay(days[0].date)} to ${formatDay(days[days.length - 1].date)}.`;
  const wettest = days.reduce((best, day) => day.precipitation > best.precipitation ? day : best, days[0]);
  const wettestText = wettest.precipitation > 0
    ? `The wettest day was ${formatDay(wettest.date)}, with ${wettest.precipitation.toFixed(1)} mm of precipitation.`
    : "No measurable precipitation was recorded in the seven-day period.";
  let longestDry = 0;
  let dryRun = 0;
  days.forEach((day) => {
    if (day.precipitation < 0.1) {
      dryRun += 1;
      longestDry = Math.max(longestDry, dryRun);
    } else dryRun = 0;
  });
  const dryText = longestDry
    ? `The longest dry stretch lasted ${longestDry} ${longestDry === 1 ? "day" : "days"} with under 0.1 mm of rain per day.`
    : "Rain was recorded on each of the seven observed days.";
  const swing = days.reduce((best, day) => day.maxTemp - day.minTemp > best.maxTemp - best.minTemp ? day : best, days[0]);
  const swingText = `The widest daily temperature range was ${convertTemperatureDelta(swing.maxTemp - swing.minTemp).toFixed(1)}°${state.unit} on ${formatDay(swing.date)}.`;
  dom.insights.replaceChildren();
  [trend, wettestText, dryText, swingText].forEach((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    dom.insights.append(item);
  });
}

function renderTable() {
  dom.reportTable.replaceChildren();
  state.days.forEach((day) => {
    const row = document.createElement("tr");
    const values = [
      formatDay(day.date),
      formatTemp(day.maxTemp),
      formatTemp(day.minTemp),
      formatTemp(day.avgTemp),
      `${day.precipitation.toFixed(1)} mm`,
      Number.isFinite(day.avgHumidity) ? `${Math.round(day.avgHumidity)}%` : "—",
      `${day.maxWind.toFixed(1)} km/h`,
    ];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    dom.reportTable.append(row);
  });
}

function downloadCsv() {
  if (!state.days.length) {
    showError("There is no weather report to export yet.");
    return;
  }
  const headers = ["Date", `Max temp (°${state.unit})`, `Min temp (°${state.unit})`, `Mean temp (°${state.unit})`, "Precipitation (mm)", "Mean humidity (%)", "Max wind (km/h)"];
  const rows = state.days.map((day) => [
    day.date,
    convertTemp(day.maxTemp).toFixed(1),
    convertTemp(day.minTemp).toFixed(1),
    convertTemp(day.avgTemp).toFixed(1),
    day.precipitation.toFixed(1),
    Number.isFinite(day.avgHumidity) ? day.avgHumidity.toFixed(1) : "",
    day.maxWind.toFixed(1),
  ]);
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blobUrl = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  const filename = (state.place.name || "local-weather").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
  link.href = blobUrl;
  link.download = `${filename || "local-weather"}-7-day-report.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
}

function csvCell(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function setUnit(unit) {
  if (state.unit === unit) return;
  state.unit = unit;
  updateUnitButtons();
  if (state.current) renderAll();
}

function updateUnitButtons() {
  [[dom.unitC, "C"], [dom.unitF, "F"]].forEach(([button, unit]) => {
    const active = state.unit === unit;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function formatTemp(celsius) {
  return `${Math.round(convertTemp(celsius))}°${state.unit}`;
}

function convertTemp(celsius) {
  return state.unit === "C" ? celsius : (celsius * 9) / 5 + 32;
}

function convertTemperatureDelta(deltaCelsius) {
  return state.unit === "C" ? deltaCelsius : (deltaCelsius * 9) / 5;
}

function formatClock(offsetSeconds, timestamp) {
  const date = timestamp ? new Date(timestamp * 1000) : new Date();
  const shifted = new Date(date.getTime() + offsetSeconds * 1000);
  return shifted.toISOString().slice(11, 16);
}

function formatDate(date) {
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

function formatDay(date, options) {
  const parsed = new Date(`${date}T12:00:00Z`);
  return parsed.toLocaleDateString(undefined, options || { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function localDateKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function finiteOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

function mean(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : NaN;
}

function saveRecentPlace(place) {
  const label = [place.name, place.state, place.country].filter(Boolean).join(", ");
  if (!label) return;
  try {
    const current = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || "[]");
    const recent = Array.isArray(current) ? current.filter((entry) => entry.label?.toLowerCase() !== label.toLowerCase()) : [];
    recent.unshift({ label, lat: place.lat, lon: place.lon, name: place.name, country: place.country, state: place.state });
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recent.slice(0, 5)));
  } catch (error) {
    console.warn("Recent searches could not be saved in this browser.", error);
  }
  renderRecentSearches();
}

function renderRecentSearches() {
  let recent = [];
  try {
    const stored = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || "[]");
    if (Array.isArray(stored)) recent = stored.slice(0, 5);
  } catch (error) {
    console.warn("Recent searches could not be read from this browser.", error);
  }
  dom.recentSearches.replaceChildren();
  if (!recent.length) {
    const note = document.createElement("span");
    note.className = "empty-note";
    note.textContent = "Your recent places will appear here.";
    dom.recentSearches.append(note);
    return;
  }
  recent.forEach((place) => {
    const button = document.createElement("button");
    button.className = "recent-link";
    button.type = "button";
    button.textContent = place.label;
    button.addEventListener("click", async () => {
      if (!isApiKeyConfigured()) {
        showError("Add your OpenWeatherMap API key to the API_KEY constant at the top of script.js to load weather.");
        return;
      }
      hideError();
      setLoading(true);
      try {
        await loadWeather(place);
      } catch (error) {
        showError(error.message || "Weather could not be loaded for that recent place.");
      } finally {
        setLoading(false);
      }
    });
    dom.recentSearches.append(button);
  });
}
