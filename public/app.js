const form = document.querySelector("#testForm");
const runButton = document.querySelector("#runButton");
const fetchModelsButton = document.querySelector("#fetchModelsButton");
const selectAllModelsButton = document.querySelector("#selectAllModelsButton");
const clearModelsButton = document.querySelector("#clearModelsButton");
const downloadButton = document.querySelector("#downloadButton");
const refreshHistoryButton = document.querySelector("#refreshHistoryButton");
const statusText = document.querySelector("#statusText");
const summary = document.querySelector("#summary");
const results = document.querySelector("#results");
const comparison = document.querySelector("#comparison");
const historyList = document.querySelector("#historyList");
const siteNameOptions = document.querySelector("#siteNameOptions");
const modelSelectionPanel = document.querySelector("#modelSelectionPanel");
const modelSelectionStatus = document.querySelector("#modelSelectionStatus");
const modelList = document.querySelector("#modelList");
const progressPanel = document.querySelector("#progressPanel");
const progressTitle = document.querySelector("#progressTitle");
const progressPercent = document.querySelector("#progressPercent");
const progressBar = document.querySelector("#progressBar");
const progressMessage = document.querySelector("#progressMessage");

let lastReport = null;
let activePollTimer = null;
let fetchedModels = [];
let isRunning = false;
const siteNameStorageKey = "relayTester.siteNames";

const verdictText = {
  high_risk: "高风险异常",
  suspicious: "存在可疑信号",
  minor_opacity: "轻微信息缺口",
  no_obvious_issue: "未发现明显异常",
  inconclusive: "不确定/未计入",
  unknown: "未知"
};

function text(value, fallback = "-") {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

function percentText(value) {
  return Number.isFinite(value) ? `${value}%` : "-";
}

function auditModeText(value) {
  return value === "deep" ? "深度审计" : "标准检测";
}

function substitutionText(value) {
  return Number.isFinite(value) ? `${value}%` : "证据不足";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function storedSiteNames() {
  try {
    const parsed = JSON.parse(localStorage.getItem(siteNameStorageKey) || "[]");
    return Array.isArray(parsed) ? parsed.filter(Boolean).slice(0, 10) : [];
  } catch {
    return [];
  }
}

function renderSiteNameOptions(names = storedSiteNames()) {
  siteNameOptions.innerHTML = names
    .slice(0, 10)
    .map((name) => `<option value="${escapeHtml(name)}"></option>`)
    .join("");
}

function saveSiteName(name) {
  const clean = String(name || "").trim();
  if (!clean) return;
  const next = [clean, ...storedSiteNames().filter((item) => item !== clean)].slice(0, 10);
  localStorage.setItem(siteNameStorageKey, JSON.stringify(next));
  renderSiteNameOptions(next);
}

function mergeSiteNames(names) {
  const merged = [...names, ...storedSiteNames()]
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  const unique = [...new Set(merged)].slice(0, 10);
  localStorage.setItem(siteNameStorageKey, JSON.stringify(unique));
  renderSiteNameOptions(unique);
}

function translateConclusion(value) {
  if (!value) return "";
  return value
    .replace("Estimated relay dilution/opacity risk is", "中转站掺水/不透明风险估计为")
    .replace("Strongly avoid", "强烈不建议")
    .replace("High risk", "高风险")
    .replace("Clearly suspicious", "明显可疑")
    .replace("Low-value use only", "仅限低价值任务")
    .replace("Trial acceptable", "可试用")
    .replace("Recommendation: Do not use this relay unless you are deliberately testing a bad or opaque endpoint.", "建议：除非专门测试坏站，否则不要使用。")
    .replace("Recommendation: Basically avoid this relay for paid, production, or important workloads.", "建议：付费、生产或重要任务基本不碰。")
    .replace("Recommendation: Do not recharge much or rely on it long term; use only if you accept quality and routing risk.", "建议：不建议大额充值或长期依赖，只在能接受质量和路由风险时使用。")
    .replace("Recommendation: Use only for low-value tasks and retest before serious use.", "建议：只做低价值任务，正式使用前复测。")
    .replace("Recommendation: No obvious issue in this run; still retest periodically.", "建议：本轮未发现明显异常，但仍建议定期复测。")
    .replace("No reliable dilution/opacity risk can be estimated because no chat-compatible or accessible models were tested.", "未检测到可用的 chat 模型，本轮无法估计掺水/不透明风险。")
    .replace("No reliable dilution/opacity risk can be estimated because the model list could not be fetched.", "模型列表拉取失败，本轮无法估计掺水/不透明风险。")
    .replace("The test was not completed: no model returned enough valid output. No dilution or model-substitution probability is reported.", "测试未完成：没有模型返回足够的有效输出，因此不报告中转风险或换模概率。")
    .replace("The test was not completed because the core chat request failed or timed out. No dilution probability is reported.", "测试未完成：核心请求失败或超时，因此不报告中转风险概率。")
    .replace("Recommendation: model list could not be fetched; check API key, permission, or Base URL.", "建议：模型列表拉取失败，请检查 Key、权限或 Base URL。");
}

function findResult(report, id) {
  return report.results?.find((item) => item.id === id) || {};
}

function completionFor(report, id) {
  const item = findResult(report, id);
  return item.completionTokens || item.usage?.completion_tokens || null;
}

function promptTokens(report) {
  return findResult(report, "exact").usage?.prompt_tokens || null;
}

function firstTokenMs(report) {
  return findResult(report, "stream").firstTokenMs ?? null;
}

function modelRows(report) {
  return (report.modelReports || []).map((modelReport) => ({
    model: modelReport.model,
    verdict: modelReport.assessment?.verdict || "unknown",
    probability: modelReport.assessment?.dilutionProbability ?? null,
    compatibilityStatus: modelReport.assessment?.compatibilityStatus || "tested",
    successRate: modelReport.assessment?.successRate || "-",
    avgLatencyMs: modelReport.assessment?.avgLatencyMs ?? null,
    promptTokens: promptTokens(modelReport),
    maxTokens: completionFor(modelReport, "max_tokens"),
    maxCompletionTokens: completionFor(modelReport, "max_completion_tokens"),
    firstTokenMs: firstTokenMs(modelReport)
  }));
}

function renderProgress(progress = {}) {
  progressPanel.classList.remove("hidden");
  const percent = Math.max(0, Math.min(100, Number(progress.percent || 0)));
  progressTitle.textContent = progress.phase || "running";
  progressPercent.textContent = `${Math.round(percent)}%`;
  progressBar.style.width = `${percent}%`;
  const modelText = progress.currentModel ? `当前模型：${progress.currentModel}。` : "";
  const countText = Number.isFinite(progress.total) && progress.total > 0
    ? `进度：${progress.current || 0}/${progress.total}。`
    : "";
  const probeText = Number.isFinite(progress.totalProbes) && progress.totalProbes > 0
    ? `探针：${progress.currentProbe || 0}/${progress.totalProbes}。`
    : "";
  progressMessage.textContent = `${progress.message || "检测中..."} ${modelText}${countText}${probeText}`.trim();
}

function hideProgress() {
  progressPanel.classList.add("hidden");
}

function selectedModels() {
  return [...modelList.querySelectorAll('input[name="selectedModels"]:checked')]
    .map((input) => input.value);
}

function updateModelSelectionStatus() {
  const selectedCount = selectedModels().length;
  if (!fetchedModels.length) {
    modelSelectionStatus.textContent = "请先检测模型。";
  } else {
    modelSelectionStatus.textContent = `共 ${fetchedModels.length} 个模型，已选择 ${selectedCount} 个。`;
  }
  runButton.disabled = isRunning || !selectedCount;
}

function clearModelSelection(message = "模型列表已清空，请重新检测模型。") {
  fetchedModels = [];
  modelList.innerHTML = "";
  modelSelectionPanel.classList.add("hidden");
  updateModelSelectionStatus();
  modelSelectionStatus.textContent = message;
}

function renderModelSelection(models) {
  fetchedModels = models;
  modelSelectionPanel.classList.remove("hidden");
  modelList.innerHTML = models.map((model) => `
    <label class="model-option">
      <input type="checkbox" name="selectedModels" value="${escapeHtml(model)}" checked>
      <span>${escapeHtml(model)}</span>
    </label>
  `).join("");
  updateModelSelectionStatus();
}

function renderSummary(report) {
  const assessment = report.finalAssessment || report.assessment || {};
  const isAuto = Array.isArray(report.modelReports);
  summary.className = "summary";
  summary.innerHTML = `
    <div class="metric"><span>最终结论</span><strong>${escapeHtml(verdictText[assessment.verdict] || assessment.verdict || "未知")}</strong></div>
    <div class="metric"><span>中转透明/可靠风险</span><strong>${percentText(assessment.dilutionProbability)}</strong></div>
    <div class="metric"><span>换模判断</span><strong>${substitutionText(assessment.modelSubstitutionProbability)}</strong></div>
    <div class="metric"><span>站点名称</span><strong>${escapeHtml(text(report.siteName))}</strong></div>
    <div class="metric"><span>检测模型数</span><strong>${isAuto ? report.modelReports.length : 1}</strong></div>
    <div class="metric"><span>重复次数</span><strong>${text(report.repeats)}</strong></div>
    <div class="metric"><span>检测模式</span><strong>${auditModeText(report.auditMode)}</strong></div>
    <div class="metric"><span>成功率</span><strong>${escapeHtml(text(assessment.successRate))}</strong></div>
    <div class="metric"><span>平均耗时</span><strong>${text(assessment.avgLatencyMs)} ms</strong></div>
    <div class="metric"><span>API Base</span><strong>${escapeHtml(text(report.resolvedBaseUrl || report.endpoint))}</strong></div>
    <div class="metric"><span>自动修正</span><strong>${report.autoFixedBaseUrl ? "是" : "否"}</strong></div>
    <div class="metric"><span>有效/跳过模型</span><strong>${text(assessment.testedModelCount ?? (isAuto ? report.modelReports.length : 1))}/${text(assessment.skippedModelCount ?? 0)}</strong></div>
    <div class="final-line">${escapeHtml(translateConclusion(assessment.finalConclusion || ""))}</div>
    <div class="metrics-wide">
      <div><span>风险区间</span><strong>${escapeHtml(text(assessment.riskBand))}</strong></div>
      <div><span>最高模型风险</span><strong>${percentText(assessment.maxModelProbability)}</strong></div>
      <div><span>可用性</span><strong>${percentText(assessment.availabilityScore)}</strong></div>
      <div><span>协议兼容</span><strong>${percentText(assessment.protocolScore)}</strong></div>
      <div><span>计费透明</span><strong>${percentText(assessment.transparencyScore)}</strong></div>
      <div><span>判断可信度</span><strong>${escapeHtml(text(assessment.reliabilityJudgmentConfidence || assessment.confidence))}</strong></div>
      <div><span>说明</span><strong>${escapeHtml(text(assessment.probabilityNote))}</strong></div>
    </div>
    <div class="flags">
      ${
        (assessment.flags || []).length
          ? assessment.flags.map((flag) => `<div class="flag ${flag.level}">${escapeHtml(flag.text)}</div>`).join("")
          : '<div class="flag">未发现明显异常。建议在不同时段复测。</div>'
      }
    </div>
  `;
}

function renderModelTable(report) {
  const rows = modelRows(report);
  if (!rows.length) return `<div class="comparison empty">没有可展示的模型结果。</div>`;
  return `
    <div class="comparison">
      <table>
        <thead>
          <tr>
            <th>模型</th>
            <th>结论</th>
            <th>透明/可靠风险</th>
            <th>成功率</th>
            <th>均耗时</th>
            <th>prompt</th>
            <th>max_tokens</th>
            <th>max_completion</th>
            <th>首 token</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.model)}</td>
              <td><span class="verdict ${escapeHtml(row.verdict)}">${escapeHtml(verdictText[row.verdict] || row.verdict)}</span></td>
              <td>${row.compatibilityStatus === "unsupported" ? "跳过" : percentText(row.probability)}</td>
              <td>${escapeHtml(row.successRate)}</td>
              <td>${text(row.avgLatencyMs)} ms</td>
              <td>${text(row.promptTokens)}</td>
              <td>${text(row.maxTokens)}</td>
              <td>${text(row.maxCompletionTokens)}</td>
              <td>${text(row.firstTokenMs)} ms</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderModelDetails(report) {
  return (report.modelReports || []).map((modelReport) => {
    const flags = modelReport.assessment?.flags || [];
    const jsonMode = findResult(modelReport, "json_mode");
    const tools = findResult(modelReport, "tools");
    const canary = findResult(modelReport, "system_canary");
    const context = findResult(modelReport, "context_marker");
    return `
      <article class="card">
        <div class="card-head">
          <h3>${escapeHtml(modelReport.model)}</h3>
          <span class="badge ${modelReport.assessment?.verdict === "high_risk" ? "fail" : ""}">
            ${percentText(modelReport.assessment?.dilutionProbability)}
          </span>
        </div>
        <div class="kv">
          <div><span>成功率</span><strong>${escapeHtml(text(modelReport.assessment?.successRate))}</strong></div>
          <div><span>平均耗时</span><strong>${text(modelReport.assessment?.avgLatencyMs)} ms</strong></div>
          <div><span>首 token</span><strong>${text(firstTokenMs(modelReport))} ms</strong></div>
          <div><span>prompt tokens</span><strong>${text(promptTokens(modelReport))}</strong></div>
          <div><span>max_tokens completion</span><strong>${text(completionFor(modelReport, "max_tokens"))}</strong></div>
          <div><span>max_completion completion</span><strong>${text(completionFor(modelReport, "max_completion_tokens"))}</strong></div>
          ${jsonMode.id ? `<div><span>JSON mode</span><strong>${jsonMode.validJson && jsonMode.expectedValue ? "通过" : "异常/不支持"}</strong></div>` : ""}
          ${tools.id ? `<div><span>Tools</span><strong>${tools.hasToolCall && tools.argumentsMatch ? "通过" : "异常/不支持"}</strong></div>` : ""}
          ${canary.id ? `<div><span>System canary</span><strong>${canary.leaked ? "泄露" : "未泄露"}</strong></div>` : ""}
          ${context.id ? `<div><span>上下文标记</span><strong>${context.markerFound ? "通过" : "缺失"}</strong></div>` : ""}
        </div>
        <pre>${escapeHtml(flags.map((flag) => `${flag.level}: ${flag.text}`).join("\n") || "No flags")}</pre>
      </article>
    `;
  }).join("");
}

function renderReport(report) {
  lastReport = report;
  saveSiteName(report.siteName);
  renderSummary(report);
  results.innerHTML = `
    <h3 class="block-title">各模型检测结果</h3>
    ${renderModelTable(report)}
    <h3 class="block-title">证据详情</h3>
    <div class="results">${renderModelDetails(report)}</div>
  `;
  statusText.textContent = `完成：${formatTime(report.testedAt)}，接口 ${report.endpoint}`;
  downloadButton.disabled = false;
  renderProgress({ phase: "done", message: "检测完成", percent: 100 });
}

function renderHistoryComparison(reports) {
  if (!reports.length) {
    comparison.className = "comparison empty";
    comparison.textContent = "暂无历史记录";
    return;
  }
  comparison.className = "comparison";
  comparison.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>时间</th>
          <th>站点</th>
          <th>接口</th>
          <th>模型</th>
          <th>结论</th>
          <th>透明/可靠风险</th>
          <th>成功率</th>
          <th>均耗时</th>
        </tr>
      </thead>
      <tbody>
        ${reports.map((report) => `
          <tr data-report-id="${escapeHtml(report.id)}">
            <td>${escapeHtml(formatTime(report.savedAt || report.testedAt))}</td>
            <td>${escapeHtml(text(report.siteName))}</td>
            <td>${escapeHtml(report.endpoint)}</td>
            <td>${escapeHtml(report.model)}</td>
            <td><span class="verdict ${escapeHtml(report.verdict)}">${escapeHtml(verdictText[report.verdict] || report.verdict)}</span></td>
            <td>${percentText(report.dilutionProbability)}</td>
            <td>${escapeHtml(report.successRate)}</td>
            <td>${text(report.avgLatencyMs)} ms</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function renderHistory(reports) {
  historyList.innerHTML = reports.map((report) => `
    <button class="history-item" type="button" data-report-id="${escapeHtml(report.id)}">
      <span>
        <strong>${escapeHtml(report.siteName || report.model)}</strong>
        <small>${escapeHtml(report.model)} · ${escapeHtml(formatTime(report.savedAt || report.testedAt))}</small>
      </span>
      <span class="verdict ${escapeHtml(report.verdict)}">${report.dilutionProbability === null ? escapeHtml(verdictText[report.verdict] || report.verdict) : percentText(report.dilutionProbability)}</span>
    </button>
  `).join("");
}

async function loadHistory() {
  try {
    const response = await fetch("/api/reports");
    const payload = await response.json();
    const reports = payload.reports || [];
    mergeSiteNames(reports.map((report) => report.siteName));
    renderHistoryComparison(reports);
    renderHistory(reports);
  } catch (error) {
    comparison.className = "comparison empty";
    comparison.textContent = error.message || String(error);
  }
}

async function loadReport(id) {
  const response = await fetch(`/api/reports/${encodeURIComponent(id)}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "读取报告失败");
  if (payload.type === "auto" || Array.isArray(payload.modelReports)) {
    renderReport(payload);
  } else {
    renderReport({
      type: "auto",
      testedAt: payload.testedAt,
      savedAt: payload.savedAt,
      siteName: payload.siteName,
      endpoint: payload.endpoint,
      resolvedBaseUrl: payload.resolvedBaseUrl,
      autoFixedBaseUrl: payload.autoFixedBaseUrl,
      repeats: payload.repeats,
      auditMode: payload.auditMode,
      modelReports: [payload],
      finalAssessment: payload.assessment
    });
  }
}

async function pollJob(id) {
  const response = await fetch(`/api/jobs/${encodeURIComponent(id)}`);
  const job = await response.json();
  if (!response.ok) throw new Error(job.error || "读取任务进度失败");
  renderProgress(job.progress);

  if (job.status === "done") {
    activePollTimer = null;
    renderReport(job.report);
    await loadHistory();
    isRunning = false;
    updateModelSelectionStatus();
    fetchModelsButton.disabled = false;
    return;
  }
  if (job.status === "failed") {
    activePollTimer = null;
    throw new Error(job.error || job.progress?.message || "检测失败");
  }

  activePollTimer = setTimeout(() => {
    pollJob(id).catch((error) => {
      statusText.textContent = "检测失败。";
      summary.className = "summary empty";
      summary.textContent = error.message || String(error);
      isRunning = false;
      updateModelSelectionStatus();
      fetchModelsButton.disabled = false;
      activePollTimer = null;
    });
  }, 1500);
}

fetchModelsButton.addEventListener("click", async () => {
  const data = Object.fromEntries(new FormData(form).entries());
  data.timeoutMs = Math.max(5000, Math.min(Number(data.timeoutSeconds || 15) * 1000, 60000));
  delete data.timeoutSeconds;
  if (!data.baseUrl || !data.apiKey) {
    statusText.textContent = "请先填写 Base URL 和 API Key。";
    return;
  }

  saveSiteName(data.siteName);
  fetchModelsButton.disabled = true;
  runButton.disabled = true;
  modelSelectionPanel.classList.remove("hidden");
  modelSelectionStatus.textContent = "正在拉取模型列表...";
  modelList.innerHTML = "";
  statusText.textContent = "正在检测模型列表。";
  renderProgress({ phase: "models", message: "正在探测 API Base 并拉取 /models", percent: 8 });

  try {
    const response = await fetch("/api/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "模型列表拉取失败");
    const models = payload.models || [];
    if (!models.length) throw new Error(payload.error ? JSON.stringify(payload.error) : "没有拉取到模型列表");
    renderModelSelection(models);
    statusText.textContent = `模型列表已拉取：${models.length} 个，可勾选后开始检测。`;
    renderProgress({ phase: "models_done", message: `已拉取 ${models.length} 个模型，请选择要检测的模型`, percent: 100 });
  } catch (error) {
    clearModelSelection("模型列表拉取失败。");
    statusText.textContent = "模型列表拉取失败。";
    summary.className = "summary empty";
    summary.textContent = error.message || String(error);
    hideProgress();
  } finally {
    fetchModelsButton.disabled = false;
  }
});

selectAllModelsButton.addEventListener("click", () => {
  modelList.querySelectorAll('input[name="selectedModels"]').forEach((input) => {
    input.checked = true;
  });
  updateModelSelectionStatus();
});

clearModelsButton.addEventListener("click", () => {
  modelList.querySelectorAll('input[name="selectedModels"]').forEach((input) => {
    input.checked = false;
  });
  updateModelSelectionStatus();
});

modelList.addEventListener("change", updateModelSelectionStatus);

["baseUrl", "apiKey"].forEach((id) => {
  document.querySelector(`#${id}`).addEventListener("input", () => {
    if (fetchedModels.length && !isRunning) clearModelSelection("配置已变化，请重新检测模型。");
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  const models = selectedModels();
  data.timeoutMs = Math.max(5000, Math.min(Number(data.timeoutSeconds || 15) * 1000, 60000));
  delete data.timeoutSeconds;
  if (!models.length) {
    statusText.textContent = "请先点击“检测模型”，并至少勾选一个模型。";
    updateModelSelectionStatus();
    return;
  }
  data.models = models;

  if (activePollTimer) clearTimeout(activePollTimer);
  activePollTimer = null;
  saveSiteName(data.siteName);
  isRunning = true;
  runButton.disabled = true;
  fetchModelsButton.disabled = true;
  downloadButton.disabled = true;
  statusText.textContent = `全自动检测中：${auditModeText(data.auditMode)}，将对 ${models.length} 个模型按每个模型重复 ${text(data.repeats || 3)} 次执行。`;
  summary.className = "summary empty";
  summary.textContent = "运行中...";
  results.innerHTML = "";
  renderProgress({ phase: "starting", message: "正在创建检测任务", percent: 0 });

  try {
    const response = await fetch("/api/auto-test/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "检测失败");
    renderProgress(payload.progress);
    await pollJob(payload.id);
  } catch (error) {
    statusText.textContent = "检测失败。";
    summary.className = "summary empty";
    summary.textContent = error.message || String(error);
    hideProgress();
    isRunning = false;
    updateModelSelectionStatus();
    fetchModelsButton.disabled = false;
  }
});

refreshHistoryButton.addEventListener("click", loadHistory);

document.addEventListener("click", async (event) => {
  const trigger = event.target.closest("[data-report-id]");
  if (!trigger) return;
  try {
    await loadReport(trigger.dataset.reportId);
  } catch (error) {
    statusText.textContent = error.message || String(error);
  }
});

downloadButton.addEventListener("click", () => {
  if (!lastReport) return;
  const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = lastReport.fileName || `relay-auto-test-${Date.now()}.json`;
  link.click();
  URL.revokeObjectURL(url);
});

renderSiteNameOptions();
updateModelSelectionStatus();
loadHistory();
