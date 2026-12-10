import { readTable, coefficient } from "./csv.js";

const byId = id => document.getElementById(id);
const put = (id, text) => { byId(id).textContent = text; };
const litres = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const precise = new Intl.NumberFormat("ko-KR", { maximumSignificantDigits: 15 });
const displayedProduct = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 12 });
const emptyValue = "—";
const components = [
  { key: "green", column: "녹색_L_kg" },
  { key: "blue", column: "청색_L_kg" },
  { key: "grey", column: "회색_L_kg" },
];
const foodColumns = ["품목명", "생산지역", ...components.map(c => c.column), "원문단위", "발표연도", "산정범위", "자료명", "표쪽", "출처URL"];
const scenarioColumns = ["scenario", "direct_m3_day", "power_kwh_day", "water_l_kwh"];
const productColumns = ["회사", "모델명", "인증연도", "기준단위", "인증값", "지표단위", "자료명", "출처URL", "수치표URL"];
let foods = [];
let products = [];
let scenarios = [];

function externalLink(id, url) {
  const anchor = byId(id);
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
    anchor.href = parsed.href;
    anchor.hidden = false;
  } catch {
    anchor.removeAttribute("href");
    anchor.hidden = true;
  }
}

function setOptions(id, rows, label, first = 0) {
  const select = byId(id);
  select.replaceChildren(...rows.map((row, index) => new Option(label(row), String(index))));
  select.selectedIndex = Math.max(first, 0);
  select.disabled = false;
}

function inputError(id, messageId, message) {
  byId(id).setAttribute("aria-invalid", String(Boolean(message)));
  put(messageId, message);
}

function showFood() {
  const item = foods[byId("food-select").selectedIndex];
  if (!item) return;
  put("food-scope", item["산정범위"]);
  put("food-source-name", item["자료명"]);
  put("food-region-year", item["생산지역"] + " · " + item["발표연도"]);
  put("food-locator", item["원문단위"] + " · " + item["표쪽"]);
  externalLink("food-link", item["출처URL"]);

  const grams = byId("mass").valueAsNumber;
  const kg = grams / 1000;
  const validMass = Number.isFinite(grams) && grams >= 0;
  const hasBoth = item.green !== null && item.blue !== null;
  const subtotal = hasBoth ? kg * item.green + kg * item.blue : null;
  const overflow = validMass && (components.some(c => item[c.key] !== null && !Number.isFinite(kg * item[c.key]))
    || (hasBoth && !Number.isFinite(subtotal)));
  const valid = validMass && !overflow;
  inputError("mass", "mass-error", !validMass ? "0 이상의 조리 전 중량을 입력해 주세요." : overflow ? "계산 가능한 범위의 중량을 입력해 주세요." : "");

  const totalText = !valid ? emptyValue : hasBoth ? litres.format(subtotal) : "산정 불가";
  put("food-total", totalText);
  byId("food-total").classList.toggle("word", valid && !hasBoth);
  byId("food-total-unit").hidden = !valid || !hasBoth;

  for (const { key } of components) {
    const factor = item[key];
    const missing = factor === null;
    const result = !valid ? emptyValue : missing ? "미산정" : litres.format(kg * factor) + " L";
    put(key + "-result", result);
    byId(key + "-result").classList.toggle("missing", missing && valid);
    const expression = !valid ? emptyValue : missing ? "미산정" :
      precise.format(grams) + " g → " + precise.format(kg) + " kg × " + precise.format(factor) + " L/kg = " + result;
    put(key + "-equation", expression);
  }
  const showBar = valid && hasBoth && subtotal > 0;
  const greenPercent = showBar ? 100 * ((kg * item.green) / subtotal) : 0;
  byId("green-segment").style.width = greenPercent + "%";
  byId("blue-segment").style.width = (showBar ? 100 - greenPercent : 0) + "%";
}

function showProduct() {
  const item = products[byId("product-select").selectedIndex];
  if (!item) return;
  const basis = item["기준단위"];
  const unit = item["지표단위"];
  const factor = item.factor;
  const sourceValue = factor === null ? "미산정" : precise.format(factor) + " " + unit + "/" + basis;
  put("product-model", item["회사"] + " · " + item["모델명"]);
  put("product-source-name", item["자료명"]);
  put("product-year", item["인증연도"] + "년");
  put("product-factor", sourceValue);
  externalLink("product-link", item["출처URL"]);
  externalLink("product-table-link", item["수치표URL"]);

  const countable = basis === "개";
  const input = byId("quantity");
  input.disabled = !countable;
  const count = input.valueAsNumber;
  const valid = Number.isSafeInteger(count) && count >= 0;
  let totalText = emptyValue;
  let resultUnit = "";
  let expression = emptyValue;
  let message = "";
  if (!countable) {
    totalText = "자료 조회용";
    expression = "이 자료의 기준 단위는 ‘" + basis + "’입니다. 원문 인증값은 " + sourceValue + "입니다.";
  } else if (!valid) {
    message = "제품 수량은 0 이상의 정수로 입력해 주세요.";
  } else if (factor === null) {
    totalText = "미산정";
    expression = "원자료에 제품당 인증값이 없습니다.";
  } else if (!Number.isFinite(count * factor)) {
    message = "계산 가능한 범위의 수량을 입력해 주세요.";
  } else {
    totalText = displayedProduct.format(count * factor);
    resultUnit = unit;
    expression = item["인증연도"] + "년 인증값 " + sourceValue + " × " + precise.format(count) + "개";
  }
  put("product-total", totalText);
  byId("product-total").classList.toggle("word", !countable || totalText === "미산정");
  put("product-total-unit", resultUnit);
  put("product-equation", expression);
  inputError("quantity", "quantity-error", message);
}

async function loadFoods() {
  try {
    const raw = await readTable("./data/foods.csv", foodColumns);
    const names = new Map();
    foods = raw.map(row => {
      names.set(row["품목명"], (names.get(row["품목명"]) ?? 0) + 1);
      const item = { ...row };
      for (const { key, column } of components) item[key] = coefficient(row[column], row["품목명"] + " " + column);
      return item;
    });
    setOptions("food-select", foods, row => names.get(row["품목명"]) === 1 ? row["품목명"] :
      [row["품목명"], row["자료명"], row["발표연도"], row["생산지역"]].join(" · "),
      foods.findIndex(row => row["품목명"] === "무"));
    showFood();
    byId("food-load").hidden = true;
  } catch (error) {
    put("food-load", "식재료 CSV를 읽지 못했습니다. " + error.message);
  }
}

async function loadProducts() {
  try {
    const raw = await readTable("./data/products.csv", productColumns);
    products = raw.map(row => ({ ...row, factor: coefficient(row["인증값"], row["모델명"]) }));
    setOptions("product-select", products, row => row["회사"] + " · " + row["모델명"]);
    showProduct();
    byId("product-load").hidden = true;
  } catch (error) {
    put("product-load", "제품 CSV를 읽지 못했습니다. " + error.message);
  }
}

// ---- 하루 물 소비 비교 (반도체 탭) -------------------------------------
const cubic = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SVG_NS = "http://www.w3.org/2000/svg";
const scenarioFields = [
  { column: "direct_m3_day", label: "직접 소비 D" },
  { column: "power_kwh_day", label: "구매 전력 E" },
  { column: "water_l_kwh", label: "전력 물 소비계수 c" },
];

// 빈칸·숫자가 아닌 값·음수는 입력 오류, 0은 유효한 값이다.
// (Number("")는 0이므로 빈칸을 먼저 걸러야 한다.)
function scenarioNumber(raw, label) {
  if (raw === "") return { error: label + " 칸이 비어 있습니다" };
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return { error: label + "은(는) 숫자가 아닙니다 (" + raw + ")" };
  const value = Number(raw);
  if (value < 0) return { error: label + "이(가) 음수입니다 (" + raw + ")" };
  if (!Number.isFinite(value)) return { error: label + "이(가) 너무 큽니다" };
  return { value };
}

function calcScenario(row) {
  const name = row.scenario || "(이름 없음)";
  const errors = row.scenario ? [] : ["scenario 칸이 비어 있습니다"];
  const v = {};
  for (const { column, label } of scenarioFields) {
    const parsed = scenarioNumber(row[column], label);
    if (parsed.error) errors.push(parsed.error); else v[column] = parsed.value;
  }
  if (errors.length) return { name, errors };
  const D = v.direct_m3_day;
  const I = v.power_kwh_day * v.water_l_kwh / 1000; // kWh × L/kWh = L → ÷1000 = m³
  const T = D + I;
  if (!Number.isFinite(I) || !Number.isFinite(T)) return { name, errors: ["계산 가능한 범위를 벗어났습니다"] };
  return { name, D, I, T, errors: [] };
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

// 눈금 간격을 1·2·2.5·5·10 × 10^k 중에서 고른다.
function axisScale(maxValue) {
  const target = Math.max(maxValue, 1) * 1.08 / 4;
  const exp = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 2.5, 5, 10].find(m => m * exp >= target)) * exp;
  return { step, max: step * Math.ceil(Math.max(maxValue, 1) * 1.05 / step) };
}

function drawScenarioChart(rows) {
  const W = 640, H = 340, left = 64, right = 16, top = 44, bottom = 44;
  const plotW = W - left - right, plotH = H - top - bottom;
  const { step, max } = axisScale(Math.max(...rows.map(r => r.T)));
  const y = value => top + plotH * (1 - value / max);
  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", width: "100%", "aria-labelledby": "scenario-chart-title scenario-chart-desc" });
  svg.style.maxWidth = "720px";
  svg.append(
    svgEl("title", { id: "scenario-chart-title" }, "시나리오별 하루 물 소비 누적 막대그래프 (m³/일)"),
    svgEl("desc", { id: "scenario-chart-desc" }, rows.map(r => r.name + ": D " + cubic.format(r.D) + ", I " + cubic.format(r.I) + ", T " + cubic.format(r.T)).join(" / ")),
  );

  for (let tick = 0; tick <= max + step / 1000; tick += step) {   // 눈금과 가로선
    svg.append(
      svgEl("line", { x1: left, x2: W - right, y1: y(tick), y2: y(tick), stroke: "#d7ddd1" }),
      svgEl("text", { x: left - 8, y: y(tick) + 4, "text-anchor": "end", "font-size": 12, fill: "#526158" }, precise.format(tick)),
    );
  }
  svg.append(svgEl("text", { x: 14, y: top + plotH / 2, "text-anchor": "middle", "font-size": 12, fill: "#526158", transform: "rotate(-90 14 " + (top + plotH / 2) + ")" }, "m³/일"));

  const slot = plotW / rows.length;
  const barW = Math.min(96, slot * 0.5);
  rows.forEach((row, i) => {
    const x = left + slot * i + (slot - barW) / 2;
    const segments = [
      { value: row.D, from: 0, fill: "var(--brand)", text: "#fff" },
      { value: row.I, from: row.D, fill: "var(--blue)", text: "var(--ink)" },
    ];
    for (const s of segments) {
      const height = y(s.from) - y(s.from + s.value);
      svg.append(svgEl("rect", { x, y: y(s.from + s.value), width: barW, height, fill: s.fill }));
      if (height >= 16) svg.append(svgEl("text", { x: x + barW / 2, y: y(s.from + s.value) + height / 2 + 4, "text-anchor": "middle", "font-size": 12, fill: s.text }, cubic.format(s.value)));
    }
    svg.append(
      svgEl("text", { x: x + barW / 2, y: y(row.T) - 6, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: "var(--ink)" }, "T " + cubic.format(row.T)),
      svgEl("text", { x: x + barW / 2, y: H - bottom + 20, "text-anchor": "middle", "font-size": 13, fill: "var(--ink)" }, row.name),
    );
  });
  svg.append(svgEl("line", { x1: left, x2: W - right, y1: y(0), y2: y(0), stroke: "#526158" }));

  [["var(--brand)", "D 직접 소비"], ["var(--blue)", "I 간접 소비(구매 전력)"]].forEach(([fill, label], i) => {
    const x = left + i * 120;
    svg.append(svgEl("rect", { x, y: 10, width: 12, height: 12, fill }), svgEl("text", { x: x + 18, y: 21, "font-size": 12, fill: "var(--ink)" }, label));
  });
  byId("scenario-chart").replaceChildren(svg);
}

function showScenarios() {
  const body = byId("scenario-body");
  const cell = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    node.textContent = text;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  body.replaceChildren(...scenarios.map(row => {
    const tr = document.createElement("tr");
    tr.append(cell("th", row.name, { scope: "row" }));
    if (row.errors.length) {
      tr.append(cell("td", "입력 오류: " + row.errors.join("; "), { colspan: "3", class: "row-error" }));
    } else {
      tr.append(cell("td", cubic.format(row.D)), cell("td", cubic.format(row.I)), cell("td", cubic.format(row.T)));
    }
    return tr;
  }));
  const valid = scenarios.filter(row => !row.errors.length);
  const invalid = scenarios.length - valid.length;
  byId("scenario-table").hidden = false;
  byId("scenario-figure").hidden = valid.length === 0;
  if (valid.length) drawScenarioChart(valid); else byId("scenario-chart").replaceChildren();
  put("scenario-load", invalid ? "입력 오류가 있는 시나리오 " + invalid + "개는 그래프에서 제외했습니다. data/scenarios.csv를 확인해 주세요." : "");
  byId("scenario-load").hidden = invalid === 0;
}

async function loadScenarios() {
  try {
    scenarios = (await readTable("./data/scenarios.csv", scenarioColumns)).map(calcScenario);
    showScenarios();
  } catch (error) {
    put("scenario-load", "시나리오 CSV를 읽지 못했습니다. " + error.message);
    byId("scenario-load").hidden = false;
  }
}

const tabs = [byId("tab-food"), byId("tab-industry")];
function activate(index) {
  tabs.forEach((tab, i) => {
    const active = i === index;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    byId(tab.getAttribute("aria-controls")).hidden = !active;
  });
  put("intro", index === 0 ? "식재료의 중량을 바꾸며 국내 재배 단계에서 소비된 물의 양을 살펴보세요." :
    "제품 수량에 해당하는 인증값을 구하고, 국내 사업장 전체의 연간 물수지를 검산해 보세요.");
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => activate(i));
  tab.addEventListener("keydown", event => {
    const target = { ArrowRight: 1 - i, ArrowLeft: 1 - i, Home: 0, End: 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    activate(target);
    tabs[target].focus();
  });
});

function resetFeedback() {
  put("balance-feedback", "");
  byId("balance-guess").removeAttribute("aria-invalid");
}
byId("balance-guess").addEventListener("input", resetFeedback);
byId("balance-form").addEventListener("submit", event => {
  event.preventDefault();
  const value = byId("balance-guess").value.trim();
  const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value);
  const readValue = id => Number(byId(id).textContent.replaceAll(",", ""));
  const withdrawal = readValue("withdrawn");
  const discharge = readValue("discharged");
  const difference = withdrawal - discharge;
  const correct = valid && Number(value.replaceAll(",", "")) === difference;
  const equation = precise.format(withdrawal) + " − " + precise.format(discharge) + " = " + precise.format(difference) + "천 m³/년";
  const matchesReport = difference === readValue("reported-consumption");
  const message = !valid ? "0 이상의 소비량을 숫자로 입력해 주세요." : correct ?
    equation + "입니다. " + (matchesReport ? "공시 소비량과 일치합니다." : "공시 소비량과 차이가 있습니다.") :
    "공시 소비량과 다릅니다. 단위를 유지한 채 취수량에서 방류량을 빼 보세요.";
  byId("balance-feedback").dataset.state = correct ? "success" : "error";
  byId("balance-guess").setAttribute("aria-invalid", String(!valid));
  put("balance-feedback", message);
});
byId("food-select").addEventListener("change", showFood);
byId("mass").addEventListener("input", showFood);
byId("product-select").addEventListener("change", showProduct);
byId("quantity").addEventListener("input", showProduct);
loadFoods();
loadProducts();
loadScenarios();
