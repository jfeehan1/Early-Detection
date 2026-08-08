const DEX = "https://api.dexscreener.com";
const SNAPSHOTS_KEY = "alpha-radar-liquidity-v1";
const ALERTED_KEY = "alpha-radar-alerted-v1";
const HOLDER_CACHE_KEY = "alpha-radar-holder-v1";
let refreshTimer;
let scannedPairs = [];
let liquiditySnapshots = JSON.parse(localStorage.getItem(SNAPSHOTS_KEY) || "{}");
let holderCache = JSON.parse(localStorage.getItem(HOLDER_CACHE_KEY) || "{}");
let alerted = new Set(JSON.parse(localStorage.getItem(ALERTED_KEY) || "[]"));

const $ = (id) => document.getElementById(id);
const n = (value) => Number(value || 0);
const money = (value) => value == null ? "-" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: value >= 1_000_000 ? "compact" : "standard", maximumFractionDigits: value >= 1_000 ? 1 : 0 }).format(value);
const age = (createdAt) => { const minutes = Math.max(0, Math.round((Date.now() - createdAt) / 60000)); return minutes < 60 ? `${minutes}m old` : `${Math.round(minutes / 60)}h old`; };
const clipped = (address) => `${address.slice(0, 5)}...${address.slice(-4)}`;

function earlyActivity(pair) {
  const buys = n(pair.txns?.m5?.buys), sells = n(pair.txns?.m5?.sells), trades = buys + sells;
  const volume5m = n(pair.volume?.m5), volume1h = n(pair.volume?.h1), liquidity = n(pair.liquidity?.usd);
  const pace = volume1h > 0 ? volume5m * 12 / volume1h : 0;
  const buyRatio = buys / Math.max(sells, 1);
  const minutes = pair.pairCreatedAt ? (Date.now() - pair.pairCreatedAt) / 60000 : Infinity;
  let score = 0;
  score += pace >= 2 ? 30 : pace >= 1.4 ? 18 : 0;
  score += buyRatio >= 1.5 ? 28 : buyRatio >= 1.1 ? 16 : 0;
  score += trades >= 25 ? 18 : trades >= 10 ? 10 : 0;
  score += volume5m >= 5000 ? 14 : volume5m >= 1500 ? 7 : 0;
  score += minutes <= 45 ? 10 : minutes <= 120 ? 5 : 0;
  const label = score >= 72 ? "ACTIVE" : score >= 45 ? "BUILDING" : "QUIET";
  const reasons = [];
  if (pace >= 1.4) reasons.push(`${pace.toFixed(1)}x faster volume pace`);
  if (buyRatio >= 1.1) reasons.push(`${buys} buys / ${sells} sells`);
  if (trades >= 10) reasons.push(`${trades} trades in 5m`);
  return { score, label, buys, sells, trades, volume5m, pace, buyRatio, reasons };
}

function liquidityChange(pair) {
  const current = n(pair.liquidity?.usd), previous = liquiditySnapshots[pair.pairAddress];
  return previous && previous.value > 0 ? (current - previous.value) / previous.value : null;
}

function riskGauge(pair, holderData) {
  const liquidity = n(pair.liquidity?.usd), cap = n(pair.marketCap || pair.fdv), priceMove = Math.abs(n(pair.priceChange?.m5));
  const activity = earlyActivity(pair), change = liquidityChange(pair);
  let score = 0;
  score += liquidity >= 100000 ? 30 : liquidity >= 50000 ? 22 : liquidity >= 25000 ? 14 : 4;
  score += cap > 0 && cap / Math.max(liquidity, 1) <= 20 ? 15 : cap > 0 && cap / Math.max(liquidity, 1) <= 50 ? 7 : 0;
  score += priceMove <= 25 ? 15 : priceMove <= 55 ? 7 : 0;
  score += activity.buyRatio >= 1 ? 15 : 3;
  score += change == null || change >= -0.1 ? 15 : change >= -0.25 ? 6 : 0;
  if (holderData) score -= holderData.top1Percent >= 20 ? 30 : holderData.top1Percent >= 10 ? 15 : 0;
  if (holderData) score -= holderData.top10Percent >= 50 ? 20 : holderData.top10Percent >= 30 ? 10 : 0;
  score = Math.max(0, Math.min(100, score));
  const label = score >= 72 ? "LOWER" : score >= 45 ? "ELEVATED" : "HIGH";
  return { score, label, change, provisional: !holderData };
}

function bestPair(pairs) { return (pairs || []).filter((pair) => pair.chainId === "solana").sort((a, b) => n(b.liquidity?.usd) - n(a.liquidity?.usd))[0]; }
function requireOk(response) { if (!response.ok) throw new Error(`DexScreener returned ${response.status}`); return response; }

async function getPairs() {
  const profiles = await fetch(`${DEX}/token-profiles/latest/v1`).then(requireOk).then((response) => response.json());
  const mints = [...new Set(profiles.filter((profile) => profile.chainId === "solana").map((profile) => profile.tokenAddress))].slice(0, 120);
  const batches = []; for (let index = 0; index < mints.length; index += 30) batches.push(mints.slice(index, index + 30));
  const results = await Promise.all(batches.map((batch) => fetch(`${DEX}/tokens/v1/solana/${batch.join(",")}`).then(requireOk).then((response) => response.json())));
  const grouped = new Map();
  results.flat().forEach((pair) => { const mint = pair.baseToken?.address; if (mint) grouped.set(mint, [...(grouped.get(mint) || []), pair]); });
  return [...grouped.values()].map(bestPair).filter(Boolean).map((pair) => ({ pair, activity: earlyActivity(pair), risk: riskGauge(pair, holderCache[pair.baseToken.address]) })).sort((a, b) => b.activity.score - a.activity.score || b.risk.score - a.risk.score);
}

function stat(name, value) { const card = document.createElement("div"); const title = document.createElement("span"); const data = document.createElement("strong"); title.textContent = name; data.textContent = value; card.append(title, data); return card; }
function flag(text, level = "neutral") { const chip = document.createElement("span"); chip.className = `flag ${level}`; chip.textContent = text; return chip; }

function render(items) {
  const feed = $("feed"); feed.replaceChildren();
  const minActivity = n($("minActivity").value), visible = items.filter((item) => item.activity.score >= minActivity);
  $("queueCount").textContent = visible.length; $("queueSummary").textContent = `${items.length} newly profiled pairs scanned with public DexScreener data`;
  $("emptyState").hidden = visible.length > 0;
  visible.forEach((item) => {
    const { pair, activity } = item, risk = riskGauge(pair, holderCache[pair.baseToken.address]), fragment = $("pairTemplate").content.cloneNode(true), icon = fragment.querySelector(".token-icon");
    if (pair.info?.imageUrl) { const image = document.createElement("img"); image.src = pair.info.imageUrl; image.alt = ""; icon.append(image); } else icon.textContent = (pair.baseToken?.symbol || "?").slice(0, 1);
    fragment.querySelector(".token-name").textContent = pair.baseToken?.name || "Unknown token";
    fragment.querySelector(".token-meta").textContent = `${pair.baseToken?.symbol || "-"} | ${pair.dexId || "DEX"}`;
    fragment.querySelector(".age-pill").textContent = age(pair.pairCreatedAt);
    fragment.querySelector(".activity-value").textContent = `${activity.score}/100`;
    fragment.querySelector(".activity-label").textContent = activity.label;
    fragment.querySelector(".risk-value").textContent = `${risk.score}/100`;
    fragment.querySelector(".risk-label").textContent = `${risk.label} RISK${risk.provisional ? "*" : ""}`;
    fragment.querySelector(".activity-meter").style.width = `${activity.score}%`;
    fragment.querySelector(".why-now").textContent = activity.reasons.length ? activity.reasons.join(" | ") : "Not enough fresh buying activity for a stronger signal";
    const stats = fragment.querySelector(".stat-grid"); stats.append(stat("5m volume", money(activity.volume5m)), stat("Liquidity", money(pair.liquidity?.usd)), stat("Buys / sells", `${activity.buys} / ${activity.sells}`), stat("Market cap", money(pair.marketCap || pair.fdv)));
    const flags = fragment.querySelector(".flags");
    if (n(pair.liquidity?.usd) < 25000) flags.append(flag("Thin liquidity", "danger"));
    if (risk.change != null && risk.change <= -0.1) flags.append(flag(`Liquidity down ${Math.abs(risk.change * 100).toFixed(0)}%`, "danger"));
    if (Math.abs(n(pair.priceChange?.m5)) > 40) flags.append(flag("Very fast price move", "warn"));
    if (activity.buyRatio < 1) flags.append(flag("More sells than buys", "warn"));
    if (!flags.children.length) flags.append(flag("No immediate market-data warning", "good"));
    fragment.querySelector(".risk-button").addEventListener("click", () => openRiskCheck(pair));
    fragment.querySelector(".chart-link").href = pair.url;
    feed.append(fragment);
  });
}

async function openRiskCheck(pair) {
  $("riskTitle").textContent = `${pair.baseToken?.symbol || "Token"} Risk Gauge`;
  $("riskIntro").textContent = "Checking the largest token accounts through Helius...";
  $("riskContent").replaceChildren(); $("riskDialog").showModal();
  try {
    const response = await fetch(`/.netlify/functions/holders?mint=${encodeURIComponent(pair.baseToken.address)}`), data = await response.json();
    if (!response.ok) throw new Error(data.error || "Live holder check failed");
    holderCache[pair.baseToken.address] = data; localStorage.setItem(HOLDER_CACHE_KEY, JSON.stringify(holderCache));
    const risk = riskGauge(pair, data); $("riskIntro").textContent = `Live Risk Gauge: ${risk.score}/100 (${risk.label.toLowerCase()} risk). Top 10 observed accounts hold ${data.top10Percent.toFixed(1)}% of supply.`;
    const summary = document.createElement("div"); summary.className = "risk-summary";
    [["Risk Gauge", `${risk.score}/100`], ["Largest account", `${data.top1Percent.toFixed(1)}%`], ["Top 10 accounts", `${data.top10Percent.toFixed(1)}%`]].forEach(([label, value]) => summary.append(stat(label, value)));
    const list = document.createElement("ol"); list.className = "holder-list"; data.holders.forEach((holder) => { const row = document.createElement("li"); const owner = document.createElement("span"), value = document.createElement("strong"); owner.textContent = clipped(holder.owner); value.textContent = `${holder.percent.toFixed(2)}%`; row.append(owner, value); list.append(row); });
    $("riskContent").append(summary, list); render(scannedPairs);
  } catch (error) { $("riskIntro").textContent = "Live holder data is unavailable."; $("riskContent").textContent = error.message.includes("HELIUS") ? "Add HELIUS_API_KEY in Netlify’s environment variables and deploy through a Git-connected Netlify project. The API key must never be put in the app itself." : error.message; }
}

function storeLiquidity(items) { items.forEach(({ pair }) => { liquiditySnapshots[pair.pairAddress] = { value: n(pair.liquidity?.usd), checkedAt: Date.now() }; }); localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(liquiditySnapshots)); }
function sendAlerts(items) { if (Notification.permission !== "granted") return; items.filter((item) => item.activity.score >= 75 && item.risk.score >= 60).forEach((item) => { if (alerted.has(item.pair.pairAddress)) return; new Notification("Alpha Radar: early activity", { body: `${item.pair.baseToken?.symbol || "Token"}: activity ${item.activity.score}/100, risk gauge ${item.risk.score}/100`, icon: item.pair.info?.imageUrl }); alerted.add(item.pair.pairAddress); }); localStorage.setItem(ALERTED_KEY, JSON.stringify([...alerted].slice(-500))); }
async function scan() { $("scanStatus").textContent = "Scanning fresh Solana activity..."; $("liveDot").classList.add("loading"); try { scannedPairs = await getPairs(); render(scannedPairs); sendAlerts(scannedPairs); storeLiquidity(scannedPairs); $("scanStatus").textContent = "Live scan complete"; $("lastUpdated").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`; } catch (error) { console.error(error); $("scanStatus").textContent = "Could not reach DexScreener - try again shortly"; } finally { $("liveDot").classList.remove("loading"); } }
function schedule() { clearInterval(refreshTimer); if ($("autoRefresh").checked) refreshTimer = setInterval(scan, 60000); }

$("refreshButton").addEventListener("click", scan); $("minActivity").addEventListener("input", (event) => { $("minActivityLabel").textContent = event.target.value; render(scannedPairs); }); $("autoRefresh").addEventListener("change", schedule); $("closeRisk").addEventListener("click", () => $("riskDialog").close());
$("alertsButton").addEventListener("click", async () => { const permission = await Notification.requestPermission(); $("alertsButton").textContent = permission === "granted" ? "Alerts enabled" : "Alerts blocked"; });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js"); schedule(); scan();
