"use strict";

const SOFT_CHAR_LIMIT = 5000;
const HARD_CHAR_LIMIT = 20000;
const REQUEST_TIMEOUT = 120000;
const PRESET_STORAGE_KEY = "meeting-studio-connection-presets-v2";

const SAMPLE_TEXT = `【“伴读星图”课程项目评审会】
日期：2026 年 12 月 1 日
参会人：林知夏（产品）、陈屿（研发）、周然（设计）、许宁（课程运营）、吴老师（指导教师）

吴老师：今天主要确认“伴读星图”第一版能否进入课程试点。数据来源必须可追溯，学生原始录音不能直接用于模型训练。

林知夏：第一版先覆盖两门课程，核心流程是录音转写、自动提炼、人工核验和课后任务生成。我建议在本月内完成内部试用。

陈屿：技术上可以把长录音先分段，再由检索员并行提取，最后统一汇总。但我不同意一次性开放全部课程权限，容易出现数据边界问题。

周然：界面需要让人一眼知道哪句话来自原文，否则老师很难判断结论是否可靠。引用应该可以点击回到发言原句。

许宁：我担心学生看到大量待办会不知道先做什么。是否可以按负责人和优先级筛选，并允许老师手动补充任务。

林知夏：同意增加筛选和手工编辑。另外我建议先不做实时多人协作，本期只做单用户工作区。

陈屿：我保留一个意见：在线语音流式转写可能影响稳定性。第一版可以只支持已转写文本，音频转写放到下一阶段。

吴老师：这个边界可以接受。验收时必须能看到原文引用、分歧和不确定性。陈屿负责在 12 月 4 日前完成分段处理原型。

周然：我负责 12 月 3 日前提交依据定位和引用高亮的交互稿。许宁负责准备三门课程的测试文稿。

许宁：没问题，我还会整理一版老师和学生分别试用后的反馈问题。

林知夏：结论是先做双课程试点，不做实时多人协作，不开放全部课程权限；长文本采用分段归并；所有纪要结论必须带来源。`;

const ROLE_DEFINITIONS = [
  { id: "retriever", name: "检索员", stage: 1, progress: 22 },
  { id: "summarizer", name: "总结员", stage: 2, progress: 47 },
  { id: "tasker", name: "任务拆解员", stage: 3, progress: 72 },
  { id: "reviewer", name: "检查员", stage: 4, progress: 94 }
];

const ROLE_OPTIONS = {
  retriever: {
    evidence: "证据优先",
    balanced: "均衡摘要",
    risk: "风险敏感"
  },
  summarizer: {
    standard: "标准纪要",
    brief: "精简摘要",
    detailed: "详实归档"
  },
  tasker: {
    owner: "负责人优先",
    deadline: "截止时间优先",
    action: "行动粒度优先"
  },
  reviewer: {
    standard: "标准检查",
    skeptical: "风险挑刺",
    conflict: "分歧聚焦"
  }
};

const ROLE_PROMPTS = {
  retriever: {
    evidence: "以原文证据为先，逐条记录可追溯的事实、数字、承诺和行动线索。",
    balanced: "均衡提取主题、关键观点、决策、风险和行动线索。",
    risk: "优先识别限制条件、反对意见、风险、未决问题和可能遗漏的信息。"
  },
  summarizer: {
    standard: "输出结构清晰、详细程度适中的会议纪要。",
    brief: "压缩为高信息密度摘要，只保留核心决策、关键分歧和重要行动。",
    detailed: "保留较完整的背景、论据、条件与讨论脉络，便于归档。"
  },
  tasker: {
    owner: "优先确保每项行动都有明确负责人，缺失时标记待确认。",
    deadline: "优先提取截止时间和时间条件，并将临近事项标为高优先级。",
    action: "优先将任务拆成可执行的小步骤，避免笼统任务。"
  },
  reviewer: {
    standard: "检查字段完整性、时间冲突、无依据结论和行动遗漏。",
    skeptical: "以挑刺方式审查每个结论，重点寻找证据不足、过度推断和隐藏风险。",
    conflict: "重点检查未达成一致、反对意见和被弱化或遗漏的分歧。"
  }
};

const TEMPLATES = {
  meeting: {
    label: "常规会议",
    description: "常规会议讨论",
    headings: ["会议目标", "核心结论", "讨论要点", "下一步"],
    instruction: "按会议纪要方式整理，突出结论、分歧、行动和责任人。"
  },
  research: {
    label: "科研讨论",
    description: "组会 / 科研讨论",
    headings: ["研究背景", "主要发现与判断", "证据与讨论", "后续研究行动"],
    instruction: "按高校科研组会方式整理，区分事实、假设、证据、风险和下一步研究。"
  },
  review: {
    label: "项目评审",
    description: "项目评审",
    headings: ["评审目标", "评审结论", "风险与争议", "整改行动"],
    instruction: "按项目评审方式整理，突出范围、验收边界、风险、争议和整改责任。"
  },
  retrospective: {
    label: "实验复盘",
    description: "课程 / 实验复盘",
    headings: ["复盘主题", "有效做法与问题", "关键经验", "改进行动"],
    instruction: "按课程或实验复盘方式整理，突出结果、原因、经验、教训和改进措施。"
  }
};

const elements = {
  sidebar: document.getElementById("sidebar"),
  sidebarOverlay: document.getElementById("sidebarOverlay"),
  mobileMenuBtn: document.getElementById("mobileMenuBtn"),
  closeSidebarBtn: document.getElementById("closeSidebarBtn"),
  engineModeInputs: Array.from(document.querySelectorAll('input[name="engineMode"]')),
  engineOptions: Array.from(document.querySelectorAll("[data-engine-option]")),
  apiConfigGroup: document.getElementById("apiConfigGroup"),
  apiKey: document.getElementById("apiKey"),
  toggleKeyBtn: document.getElementById("toggleKeyBtn"),
  baseUrl: document.getElementById("baseUrl"),
  modelName: document.getElementById("modelName"),
  presetSelect: document.getElementById("presetSelect"),
  savePresetBtn: document.getElementById("savePresetBtn"),
  deletePresetBtn: document.getElementById("deletePresetBtn"),
  rememberKey: document.getElementById("rememberKey"),
  roleProfiles: Array.from(document.querySelectorAll("[data-role-profile]")),
  roleInstructions: Array.from(document.querySelectorAll("[data-role-instruction]")),
  roleSummaries: Array.from(document.querySelectorAll("[data-role-summary]")),
  agentProfileLabels: Array.from(document.querySelectorAll("[data-agent-profile-label]")),
  showTrace: document.getElementById("showTrace"),
  streamEnabled: document.getElementById("streamEnabled"),
  heroStartBtn: document.getElementById("heroStartBtn"),
  heroSampleBtn: document.getElementById("heroSampleBtn"),
  templateSelect: document.getElementById("templateSelect"),
  sourceText: document.getElementById("sourceText"),
  charCounter: document.getElementById("charCounter"),
  charHint: document.getElementById("charHint"),
  mapReduceBadge: document.getElementById("mapReduceBadge"),
  fileInput: document.getElementById("fileInput"),
  fileName: document.getElementById("fileName"),
  dropZone: document.getElementById("dropZone"),
  loadSampleBtn: document.getElementById("loadSampleBtn"),
  clearBtn: document.getElementById("clearBtn"),
  generateBtn: document.getElementById("generateBtn"),
  generateLabel: document.querySelector("#generateBtn .button-label"),
  modeIndicator: document.getElementById("modeIndicator"),
  modeText: document.getElementById("modeText"),
  metricChars: document.getElementById("metricChars"),
  metricCitations: document.getElementById("metricCitations"),
  metricTasks: document.getElementById("metricTasks"),
  pipelineSummary: document.getElementById("pipelineSummary"),
  emptyDemoBtn: document.getElementById("emptyDemoBtn"),
  emptyState: document.getElementById("emptyState"),
  loadingState: document.getElementById("loadingState"),
  loadingTitle: document.getElementById("loadingTitle"),
  loadingDescription: document.getElementById("loadingDescription"),
  loadingProgress: document.getElementById("loadingProgress"),
  loadingStage: document.getElementById("loadingStage"),
  liveMetrics: document.getElementById("liveMetrics"),
  streamPreview: document.getElementById("streamPreview"),
  errorState: document.getElementById("errorState"),
  errorMessage: document.getElementById("errorMessage"),
  partialErrorTrace: document.getElementById("partialErrorTrace"),
  partialTraceText: document.getElementById("partialTraceText"),
  retryBtn: document.getElementById("retryBtn"),
  useDemoBtn: document.getElementById("useDemoBtn"),
  resultContent: document.getElementById("resultContent"),
  resultActions: document.getElementById("resultActions"),
  resultSubtitle: document.getElementById("resultSubtitle"),
  resultModeBadge: document.getElementById("resultModeBadge"),
  resultTemplateBadge: document.getElementById("resultTemplateBadge"),
  resultTitle: document.getElementById("resultTitle"),
  resultDate: document.getElementById("resultDate"),
  resultSource: document.getElementById("resultSource"),
  resultStats: document.getElementById("resultStats"),
  summaryBody: document.getElementById("summaryBody"),
  conflictCountBadge: document.getElementById("conflictCountBadge"),
  evidenceCountBadge: document.getElementById("evidenceCountBadge"),
  conflictList: document.getElementById("conflictList"),
  uncertaintyList: document.getElementById("uncertaintyList"),
  evidenceList: document.getElementById("evidenceList"),
  addEvidenceBtn: document.getElementById("addEvidenceBtn"),
  reviseResultBtn: document.getElementById("reviseResultBtn"),
  traceList: document.getElementById("traceList"),
  traceTabBtn: document.getElementById("traceTabBtn"),
  copyResultBtn: document.getElementById("copyResultBtn"),
  downloadResultBtn: document.getElementById("downloadResultBtn"),
  copySummaryBtn: document.getElementById("copySummaryBtn"),
  taskCountBadge: document.getElementById("taskCountBadge"),
  taskDoneCount: document.getElementById("taskDoneCount"),
  todoPanel: document.getElementById("todoPanel"),
  todoList: document.getElementById("todoList"),
  todoProgressRing: document.getElementById("todoProgressRing"),
  todoProgressText: document.getElementById("todoProgressText"),
  todoStatusText: document.getElementById("todoStatusText"),
  todoOwnerFilter: document.getElementById("todoOwnerFilter"),
  todoSortSelect: document.getElementById("todoSortSelect"),
  resetTodosBtn: document.getElementById("resetTodosBtn"),
  addTaskBtn: document.getElementById("addTaskBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  exportIcsBtn: document.getElementById("exportIcsBtn"),
  copyTasksBtn: document.getElementById("copyTasksBtn"),
  exportSessionBtn: document.getElementById("exportSessionBtn"),
  toastRegion: document.getElementById("toastRegion"),
  sourceDialog: document.getElementById("sourceDialog"),
  sourceDialogTitle: document.getElementById("sourceDialogTitle"),
  sourceDialogMeta: document.getElementById("sourceDialogMeta"),
  sourceContext: document.getElementById("sourceContext"),
  closeSourceDialogBtn: document.getElementById("closeSourceDialogBtn"),
  sourceDialogDoneBtn: document.getElementById("sourceDialogDoneBtn"),
  taskDialog: document.getElementById("taskDialog"),
  taskDialogTitle: document.getElementById("taskDialogTitle"),
  taskForm: document.getElementById("taskForm"),
  taskTitleInput: document.getElementById("taskTitleInput"),
  taskOwnerInput: document.getElementById("taskOwnerInput"),
  taskDueInput: document.getElementById("taskDueInput"),
  taskPriorityInput: document.getElementById("taskPriorityInput"),
  taskFormError: document.getElementById("taskFormError"),
  closeTaskDialogBtn: document.getElementById("closeTaskDialogBtn"),
  cancelTaskDialogBtn: document.getElementById("cancelTaskDialogBtn"),
  saveTaskBtn: document.getElementById("saveTaskBtn"),
  guideDialog: document.getElementById("guideDialog"),
  openGuideBtn: document.getElementById("openGuideBtn"),
  guideDialogDoneBtn: document.getElementById("guideDialogDoneBtn"),
  closeGuideDialogBtn: document.getElementById("closeGuideDialogBtn"),
  resolutionDialog: document.getElementById("resolutionDialog"),
  resolutionForm: document.getElementById("resolutionForm"),
  resolutionIntro: document.getElementById("resolutionIntro"),
  resolutionNoteInput: document.getElementById("resolutionNoteInput"),
  resolutionTaskSelect: document.getElementById("resolutionTaskSelect"),
  resolutionOwnerInput: document.getElementById("resolutionOwnerInput"),
  resolutionDueInput: document.getElementById("resolutionDueInput"),
  resolutionSourceInput: document.getElementById("resolutionSourceInput"),
  resolutionFormError: document.getElementById("resolutionFormError"),
  closeResolutionDialogBtn: document.getElementById("closeResolutionDialogBtn"),
  cancelResolutionDialogBtn: document.getElementById("cancelResolutionDialogBtn")
};

const state = {
  engineMode: "local",
  template: "meeting",
  isRunning: false,
  hasResult: false,
  result: null,
  activeTab: "summary",
  lastMode: "local",
  lastSource: "",
  sourceBlocks: [],
  lastCompletedTask: null,
  todoFilter: "all",
  todoOwner: "all",
  todoSort: "timePriority",
  taskEditingIndex: null,
  resolutionUncertaintyIndex: null,
  dialogOpener: null,
  timerId: null,
  startedAt: 0,
  liveTokens: 0,
  presets: [],
  agentConfigs: {
    retriever: { profile: "evidence", instruction: "" },
    summarizer: { profile: "standard", instruction: "" },
    tasker: { profile: "owner", instruction: "" },
    reviewer: { profile: "standard", instruction: "" }
  }
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function normalizeBaseUrl(value) {
  let trimmed = String(value || "").trim().replace(/\/+$/, "");
  trimmed = trimmed.replace(/\/chat\/completions$/i, "");

  try {
    const url = new URL(trimmed);
    if (/^(www\.)?deepseek\.com$/i.test(url.hostname)) {
      url.hostname = "api.deepseek.com";
      trimmed = url.toString().replace(/\/+$/, "");
    }
  } catch {
    // Keep the user-entered value and let the request validation report it.
  }

  return trimmed || "https://api.openai.com/v1";
}

function formatToday() {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric"
  }).format(new Date());
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0s";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
}

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 1.7));
}

function confidenceLabel(type) {
  return {
    explicit: "原文明确",
    inferred: "上下文推导",
    missing: "缺失待确认",
    manual: "手动新增"
  }[type] || "上下文推导";
}

function priorityLabel(priority) {
  return { high: "高", medium: "中", low: "低" }[priority] || "中";
}

function sourceIdFromConfidence(id) {
  return state.result?.evidenceMap?.[id]?.confidence || "explicit";
}

function formatInline(value) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[\[?(S\d+)\]?\]/g, (_match, sourceId) => {
      const confidence = sourceIdFromConfidence(sourceId);
      return `<button class="citation-button citation-${confidence}" type="button" data-source-id="${sourceId}" aria-label="查看原文依据 ${sourceId}" title="${confidenceLabel(confidence)}">${sourceId}</button>`;
    });
}

function markdownToHtml(markdown) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let listType = "";
  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = "";
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      closeList();
      html.push(`<h4>${formatInline(line.replace(/^#{1,4}\s+/, ""))}</h4>`);
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      if (listType !== "ul") {
        closeList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${formatInline(bullet[1])}</li>`);
      continue;
    }
    const numbered = line.match(/^\d+[.)、]\s*(.+)$/);
    if (numbered) {
      if (listType !== "ol") {
        closeList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${formatInline(numbered[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${formatInline(line)}</p>`);
  }
  closeList();
  return html.join("");
}

function extractSourceIds(text) {
  const ids = [];
  const regex = /\[\[?(S\d+)\]?\]/g;
  let match;
  while ((match = regex.exec(String(text || "")))) ids.push(match[1]);
  return [...new Set(ids)];
}

function showToast(message, type = "success", duration = 3200) {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "error" : ""}`;
  const copy = document.createElement("p");
  copy.textContent = message;
  toast.appendChild(copy);
  elements.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.classList.add("leaving");
    window.setTimeout(() => toast.remove(), 180);
  }, duration);
}

function getSourceBlocks(source) {
  return String(source || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((text, index) => ({ id: `S${index + 1}`, index, text: text.trim() }))
    .filter((block) => block.text);
}

function numberedSource(blocks) {
  return blocks.map((block) => `[${block.id}] ${block.text}`).join("\n");
}

function buildSourceShards(source) {
  const blocks = getSourceBlocks(source);
  const targetSize = 2300;
  const shards = [];
  let current = [];
  let currentLength = 0;
  for (const block of blocks) {
    if (current.length && currentLength + block.text.length > targetSize) {
      shards.push(current);
      current = [];
      currentLength = 0;
    }
    current.push(block);
    currentLength += block.text.length + block.id.length + 4;
  }
  if (current.length) shards.push(current);
  return shards.length ? shards : [blocks];
}

function updateModeUi() {
  const hasKey = elements.apiKey.value.trim().length > 0;
  const wantsApi = state.engineMode === "api";
  elements.modeIndicator.classList.toggle("api", wantsApi && hasKey);
  elements.modeIndicator.classList.toggle("needs-key", wantsApi && !hasKey);
  if (!wantsApi) {
    elements.modeText.textContent = "本地协作 · 不需要 Key";
    elements.generateLabel.textContent = "开始本地协作";
  } else if (hasKey) {
    elements.modeText.textContent = "模型 API · 已就绪";
    elements.generateLabel.textContent = "启动智能体协作";
  } else {
    elements.modeText.textContent = "模型 API · 请填写 Key";
    elements.generateLabel.textContent = "填写 Key 后生成";
  }
}

function setEngineMode(mode, announce = true) {
  state.engineMode = mode === "api" ? "api" : "local";
  elements.engineModeInputs.forEach((input) => {
    input.checked = input.value === state.engineMode;
  });
  elements.engineOptions.forEach((option) => {
    option.classList.toggle("active", option.dataset.engineOption === state.engineMode);
  });
  elements.apiConfigGroup.hidden = state.engineMode !== "api";
  updateModeUi();
  if (announce) {
    showToast(state.engineMode === "api" ? "已切换到模型 API。" : "已切换到本地协作，不需要 API Key。");
  }
}

function updateCharUi() {
  const length = elements.sourceText.value.length;
  const shards = length > SOFT_CHAR_LIMIT ? buildSourceShards(elements.sourceText.value).length : 1;
  elements.charCounter.textContent = `${length.toLocaleString("zh-CN")} / ${HARD_CHAR_LIMIT.toLocaleString("zh-CN")}`;
  elements.charCounter.classList.toggle("over-limit", length > HARD_CHAR_LIMIT);
  elements.charHint.classList.toggle("warning", length > HARD_CHAR_LIMIT || (length > 0 && length < 50));
  elements.mapReduceBadge.hidden = length <= SOFT_CHAR_LIMIT;
  elements.mapReduceBadge.textContent = `Map-Reduce · 约 ${shards} 个片段`;
  elements.metricChars.textContent = length.toLocaleString("zh-CN");
  if (length > HARD_CHAR_LIMIT) {
    elements.charHint.textContent = `超过 ${HARD_CHAR_LIMIT.toLocaleString("zh-CN")} 字，生成时将截取前 ${HARD_CHAR_LIMIT.toLocaleString("zh-CN")} 字`;
  } else if (length > SOFT_CHAR_LIMIT) {
    elements.charHint.textContent = "长文本将自动分段并行提炼，再统一归并";
  } else if (length > 0 && length < 50) {
    elements.charHint.textContent = "内容较短，补充背景会得到更完整的纪要";
  } else {
    elements.charHint.textContent = "建议输入 50 字以上";
  }
}

function setSourceText(text, fileName = "") {
  elements.sourceText.value = text;
  elements.fileName.textContent = fileName || "未选择文件";
  updateCharUi();
  elements.sourceText.focus();
  elements.sourceText.setSelectionRange(text.length, text.length);
}

function setAgentState(agentId, status) {
  const node = document.querySelector(`.agent-node[data-agent="${agentId}"]`);
  if (!node) return;
  node.classList.toggle("working", status === "working");
  node.classList.toggle("done", status === "done");
  const label = node.querySelector(".agent-state");
  if (label) label.textContent = status === "working" ? "处理中" : status === "done" ? "完成" : "待命";
  const index = ROLE_DEFINITIONS.findIndex((agent) => agent.id === agentId);
  if (status === "done") {
    const connector = document.querySelectorAll(".agent-connector")[index];
    if (connector) connector.classList.add("complete");
  }
}

function resetAgentPipeline() {
  document.querySelectorAll(".agent-node").forEach((node) => {
    node.classList.remove("working", "done");
    const label = node.querySelector(".agent-state");
    if (label) label.textContent = "待命";
  });
  document.querySelectorAll(".agent-connector").forEach((connector) => connector.classList.remove("complete"));
  elements.pipelineSummary.textContent = "等待开始";
  elements.pipelineSummary.className = "pipeline-summary";
}

function updateLiveMetrics() {
  if (!state.isRunning) return;
  const elapsed = Date.now() - state.startedAt;
  elements.liveMetrics.textContent = `${state.liveTokens.toLocaleString("zh-CN")} tokens · ${formatDuration(elapsed)}`;
}

function setLoadingUi(isLoading) {
  state.isRunning = isLoading;
  elements.generateBtn.disabled = isLoading;
  elements.clearBtn.disabled = isLoading;
  elements.loadSampleBtn.disabled = isLoading;
  elements.fileInput.disabled = isLoading;
  elements.sourceText.readOnly = isLoading;
  elements.apiKey.disabled = isLoading;
  elements.baseUrl.disabled = isLoading;
  elements.modelName.disabled = isLoading;
  elements.engineModeInputs.forEach((input) => { input.disabled = isLoading; });
  elements.generateBtn.classList.toggle("running", isLoading);
  if (isLoading) {
    elements.generateLabel.textContent = "协作处理中";
    elements.emptyState.hidden = true;
    elements.errorState.hidden = true;
    elements.resultContent.hidden = true;
    elements.resultActions.hidden = true;
    elements.todoPanel.hidden = true;
    elements.loadingState.hidden = false;
    elements.streamPreview.textContent = "";
    elements.resultSubtitle.textContent = "智能体正在读取、提炼与相互核验。";
    elements.pipelineSummary.textContent = "协作进行中";
    elements.pipelineSummary.className = "pipeline-summary running";
    state.startedAt = Date.now();
    state.liveTokens = 0;
    updateLiveMetrics();
    window.clearInterval(state.timerId);
    state.timerId = window.setInterval(updateLiveMetrics, 250);
  } else {
    window.clearInterval(state.timerId);
    state.timerId = null;
    updateModeUi();
  }
}

function setAgentLoading(agentId, title, description) {
  const role = ROLE_DEFINITIONS.find((agent) => agent.id === agentId);
  if (role) {
    elements.loadingProgress.style.width = `${role.progress}%`;
    elements.loadingStage.textContent = `第 ${role.stage} / 4 阶段`;
  }
  elements.loadingTitle.textContent = title;
  elements.loadingDescription.textContent = description;
}

function appendStreamText(delta) {
  if (!delta) return;
  const previous = elements.streamPreview.textContent || "";
  elements.streamPreview.textContent = `${previous}${delta}`.slice(-1800);
  elements.streamPreview.scrollTop = elements.streamPreview.scrollHeight;
}

function showEmptyState() {
  elements.emptyState.hidden = false;
  elements.loadingState.hidden = true;
  elements.errorState.hidden = true;
  elements.partialErrorTrace.hidden = true;
  elements.partialTraceText.textContent = "";
  elements.resultContent.hidden = true;
  elements.resultActions.hidden = true;
  elements.todoPanel.hidden = true;
  elements.resultSubtitle.textContent = "结论、分歧、证据与轨迹会在这里汇总。";
}

function showErrorState(message, partialTraces = []) {
  state.isRunning = false;
  setLoadingUi(false);
  elements.emptyState.hidden = true;
  elements.loadingState.hidden = true;
  elements.errorState.hidden = false;
  elements.resultContent.hidden = true;
  elements.resultActions.hidden = true;
  elements.todoPanel.hidden = true;
  elements.errorMessage.textContent = message;
  elements.partialErrorTrace.hidden = partialTraces.length === 0;
  elements.partialErrorTrace.open = false;
  elements.partialTraceText.textContent = partialTraces
    .map((trace) => `【${trace.role}】\n${trace.output}`)
    .join("\n\n");
  elements.resultSubtitle.textContent = "处理已中断，可调整配置后重试。";
  elements.pipelineSummary.textContent = "已中断";
  elements.pipelineSummary.className = "pipeline-summary";
}

function getRolePrompt(agentId) {
  const config = state.agentConfigs[agentId];
  const profileText = ROLE_PROMPTS[agentId]?.[config.profile] || "";
  const extra = config.instruction.trim();
  return [profileText, extra && `用户补充要求：${extra}`].filter(Boolean).join("\n");
}

function updateRoleLabels() {
  elements.roleProfiles.forEach((select) => {
    const role = select.dataset.roleProfile;
    const config = state.agentConfigs[role];
    select.value = config.profile;
  });
  elements.roleInstructions.forEach((input) => {
    const role = input.dataset.roleInstruction;
    input.value = state.agentConfigs[role].instruction;
  });
  elements.roleSummaries.forEach((node) => {
    const role = node.dataset.roleSummary;
    const config = state.agentConfigs[role];
    node.textContent = ROLE_OPTIONS[role][config.profile];
  });
  elements.agentProfileLabels.forEach((node) => {
    const role = node.dataset.agentProfileLabel;
    const config = state.agentConfigs[role];
    node.textContent = ROLE_OPTIONS[role][config.profile];
  });
}

function loadPresets() {
  try {
    const saved = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || "[]");
    state.presets = Array.isArray(saved) ? saved : [];
  } catch {
    state.presets = [];
  }
  renderPresetOptions();
}

function renderPresetOptions(selectedId = "") {
  elements.presetSelect.innerHTML = '<option value="">选择配置预设</option>';
  state.presets.forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.name;
    option.selected = preset.id === selectedId;
    elements.presetSelect.appendChild(option);
  });
}

function persistPresets() {
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(state.presets));
  } catch {
    showToast("浏览器未允许保存配置预设。", "error");
  }
}

function saveCurrentPreset() {
  const model = elements.modelName.value.trim();
  const baseUrl = normalizeBaseUrl(elements.baseUrl.value);
  if (!model) {
    showToast("请先填写模型名称。", "error");
    elements.modelName.focus();
    return;
  }
  let host = "自定义接口";
  try { host = new URL(baseUrl).host; } catch {}
  const name = `${model} · ${host}`;
  const existingIndex = state.presets.findIndex((preset) => preset.name === name);
  const preset = {
    id: existingIndex >= 0 ? state.presets[existingIndex].id : (crypto.randomUUID?.() || String(Date.now())),
    name,
    baseUrl,
    model,
    key: elements.rememberKey.checked ? elements.apiKey.value.trim() : ""
  };
  if (existingIndex >= 0) state.presets[existingIndex] = preset;
  else state.presets.unshift(preset);
  persistPresets();
  renderPresetOptions(preset.id);
  showToast(elements.rememberKey.checked ? "配置与 Key 已保存到本机浏览器。" : "连接配置已保存，Key 未保存。", "success", 4200);
}

function applySelectedPreset() {
  const preset = state.presets.find((item) => item.id === elements.presetSelect.value);
  if (!preset) return;
  elements.baseUrl.value = preset.baseUrl;
  elements.modelName.value = preset.model;
  if (preset.key) elements.apiKey.value = preset.key;
  showToast(`已载入配置：${preset.name}`);
}

function deleteSelectedPreset() {
  const id = elements.presetSelect.value;
  if (!id) {
    showToast("请先选择要删除的配置。", "error");
    return;
  }
  state.presets = state.presets.filter((preset) => preset.id !== id);
  persistPresets();
  renderPresetOptions();
  showToast("配置预设已删除。");
}

function isConflictSentence(text) {
  return /不同意|反对|争议|分歧|保留意见|担心|有顾虑|尚未达成|未达成一致|需要再讨论|再评估/.test(text);
}

function isActionSentence(text) {
  return /负责|安排|完成|提交|准备|整理|跟进|设计|开发|联调|测试|对接|确认|输出|交付|上线|发布|发给|补充|修订/.test(text);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function uniqueItems(items, limit = 20) {
  const output = [];
  const seen = new Set();
  for (const item of items) {
    const text = String(item.text || item).replace(/\s+/g, " ").trim();
    const key = text.replace(/[，。；：、,.!?！？;:\s]/g, "");
    if (key.length < 4 || seen.has(key)) continue;
    seen.add(key);
    output.push(typeof item === "string" ? { text } : { ...item, text });
    if (output.length >= limit) break;
  }
  return output;
}

function uniqueNames(values, limit = 20) {
  const output = [];
  const seen = new Set();
  for (const rawValue of values) {
    const value = String(rawValue || "").replace(/\s+/g, " ").trim();
    if (value.length < 2 || seen.has(value)) continue;
    seen.add(value);
    output.push(value);
    if (output.length >= limit) break;
  }
  return output;
}

function buildEvidenceIndex(sourceBlocks, citedIds) {
  const map = {};
  for (const id of citedIds) {
    const block = sourceBlocks.find((item) => item.id === id);
    if (!block) continue;
    map[id] = {
      id,
      line: block.index + 1,
      text: block.text,
      confidence: isConflictSentence(block.text) ? "inferred" : "explicit"
    };
  }
  return map;
}

function parseMeetingSource(source) {
  const sourceBlocks = getSourceBlocks(source);
  const candidates = [];
  for (const block of sourceBlocks) {
    if (/^(日期|时间|参会人|参会人员|出席人|与会人员|参与人)\s*[：:]/.test(block.text)) continue;
    const speakerMatch = block.text.match(/^([\u4e00-\u9fa5A-Za-z·]{2,14})\s*[：:]\s*(.+)$/);
    const speaker = speakerMatch?.[1] || "";
    const content = (speakerMatch?.[2] || block.text)
      .replace(/^[【\[]|[】\]]$/g, "")
      .replace(/^[\s\-*•\d.、]+/, "")
      .trim();
    const sentences = content.split(/[。！？!?；;]+/).map((text) => text.trim()).filter((text) => text.length >= 3);
    for (const text of sentences) {
      candidates.push({ text, speaker, sourceId: block.id, lineText: block.text });
    }
  }

  const participantMatch = source.match(/(?:参会人|参会人员|出席人|与会人员|参与人)\s*[：:]\s*([^\n]+)/);
  const speakers = uniqueNames(
    candidates.map((item) => item.speaker).filter((name) => name && !/^(日期|时间|会议|原文)$/.test(name)),
    14
  );
  const participants = participantMatch
    ? uniqueNames(
        participantMatch[1].split(/[、,，/和及；;]+/).map((name) =>
          name.replace(/[（(].*?[）)]/g, "").trim()
        ),
        14
      )
    : speakers;

  const decisionPattern = /决定|确定|同意|采用|保持|统一|优先|必须|暂不|不再|结论|方案|建议|原则上/;
  const conflictItems = uniqueItems(
    candidates.filter((item) => isConflictSentence(item.text)).map((item) => ({
      title: item.text.slice(0, 28),
      text: item.text,
      sourceIds: [item.sourceId],
      confidence: "explicit"
    })),
    10
  );
  const decisionItems = uniqueItems(
    candidates.filter((item) => decisionPattern.test(item.text) && !isConflictSentence(item.text)).map((item) => ({
      text: item.text,
      sourceId: item.sourceId
    })),
    12
  );
  const actionItems = uniqueItems(
    candidates.filter((item) => isActionSentence(item.text) && item.text.length <= 220).map((item) => ({
      text: item.text,
      speaker: item.speaker,
      sourceId: item.sourceId
    })),
    14
  );
  const discussionItems = uniqueItems(
    candidates
      .filter((item) => item.text.length >= 12)
      .filter((item) => !decisionItems.some((decision) => decision.text === item.text))
      .filter((item) => !isConflictSentence(item.text))
      .map((item) => ({ text: item.text, sourceId: item.sourceId })),
    10
  );

  const tasks = [];
  for (const item of actionItems) {
    if (/[？?]\s*$/.test(item.text) || /^(?:今天)?主要(?:确认|讨论)/.test(item.text) || /^(?:是否可以|能否|为什么会|如何)/.test(item.text)) continue;
    const explicitOwner = item.text.match(/(?:由|请|让)([\u4e00-\u9fa5]{2,4})(?:负责|完成|准备|提交|跟进|整理|设计|开发|测试|对接|补充|修订)/);
    const knownOwner = [...participants, ...speakers]
      .sort((a, b) => b.length - a.length)
      .find((name) => new RegExp(`${escapeRegex(name)}(?:负责|完成|准备|提交|跟进|整理|设计|开发|测试|对接|补充|修订)`).test(item.text));
    const dueMatch = item.text.match(
      /((?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日|本周(?:内|[一二三四五六日天])?前?|下周(?:内|[一二三四五六日天])?前?|周[一二三四五六日天]前?|明天前?|今天前?|后天前?|月底前?|尽快)/
    );
    const owner = explicitOwner?.[1] || knownOwner || (/(?:^|[，,；;])\s*我(?:会|将|来)?(?:负责|完成|准备|提交|整理)/.test(item.text) ? item.speaker : "") || "待确认";
    const due = dueMatch?.[1] || "待确认";
    const confidence = owner !== "待确认" && due !== "待确认" ? "explicit" : owner !== "待确认" || due !== "待确认" ? "inferred" : "missing";
    const task = {
      title: item.text,
      owner,
      due,
      priority: /尽快|紧急|优先|必须|本周|今天|明天|12 月 3 日/.test(item.text) ? "high" : "medium",
      sourceIds: [item.sourceId],
      confidence,
      completed: false,
      evidenceType: "original"
    };
    if (!tasks.some((existing) => existing.title === task.title)) tasks.push(task);
    if (tasks.length >= 12) break;
  }

  const dateMatch = source.match(/(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日/);
  const titleLine = sourceBlocks.find((block) =>
    !/^(日期|时间|参会人|参会人员|出席人|与会人员|参与人)\s*[：:]/.test(block.text) &&
    !/^(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日$/.test(block.text)
  );
  const title = (titleLine?.text || "会议纪要")
    .replace(/^[【\[]|[】\]]$/g, "")
    .replace(/(?:会议)?记录$/, "")
    .replace(/^[\s\-*•\d.、]+/, "")
    .trim();
  const purposeCandidate = candidates.find((item) => item.text.length >= 12 && item.text.length <= 130 && !isActionSentence(item.text)) || candidates[0];
  const profile = state.agentConfigs.summarizer.profile;
  const decisionLimit = profile === "brief" ? 3 : profile === "detailed" ? 8 : 6;
  const discussionLimit = profile === "brief" ? 2 : profile === "detailed" ? 8 : 4;
  const core = decisionItems.length ? decisionItems.slice(0, decisionLimit) : discussionItems.slice(0, Math.min(3, discussionLimit));
  const discussion = discussionItems
    .filter((item) => !core.some((conclusion) => conclusion.text === item.text))
    .slice(0, discussionLimit);
  const template = TEMPLATES[state.template];
  const sectionHeadings = template.headings;
  const unresolved = [];
  if (!dateMatch) unresolved.push({ id: `U${unresolved.length + 1}`, text: "原文未明确会议日期。", confidence: "missing", sourceIds: [] });
  if (!participants.length) unresolved.push({ id: `U${unresolved.length + 1}`, text: "原文未明确参会人。", confidence: "missing", sourceIds: [] });
  for (const [taskIndex, task] of tasks.entries()) {
    if (task.owner === "待确认") unresolved.push({ id: `U${unresolved.length + 1}`, text: `待办“${task.title.slice(0, 36)}”缺少负责人。`, confidence: "missing", sourceIds: task.sourceIds, kind: "task-owner", taskIndex });
    if (task.due === "待确认") unresolved.push({ id: `U${unresolved.length + 1}`, text: `待办“${task.title.slice(0, 36)}”缺少截止时间。`, confidence: "missing", sourceIds: task.sourceIds, kind: "task-due", taskIndex });
  }
  if (state.agentConfigs.reviewer.profile === "skeptical" && conflictItems.length === 0) {
    unresolved.push({ id: `U${unresolved.length + 1}`, text: "未识别到明显分歧，但仍建议人工复核被弱化的反对意见。", confidence: "inferred", sourceIds: [] });
  }

  const summary = [
    `### ${sectionHeadings[0]}`,
    `${purposeCandidate?.text || "根据当前文本整理讨论信息。"} ${purposeCandidate ? `[${purposeCandidate.sourceId}]` : ""}`,
    "",
    `### ${sectionHeadings[1]}`,
    core.length ? core.map((item) => `- ${item.text} [${item.sourceId}]`).join("\n") : "- 原文中未识别到明确结论。",
    "",
    `### ${sectionHeadings[2]}`,
    discussion.length ? discussion.map((item) => `- ${item.text} [${item.sourceId}]`).join("\n") : "- 暂无额外讨论要点。",
    "",
    `### ${sectionHeadings[3]}`,
    tasks.length ? tasks.map((task) => `- ${task.title}（${task.owner}，${task.due}） [${task.sourceIds[0]}]`).join("\n") : "- 原文中没有明确行动项。"
  ].join("\n");

  const citedIds = [...new Set([
    ...core.flatMap((item) => [item.sourceId]),
    ...discussion.flatMap((item) => [item.sourceId]),
    ...tasks.flatMap((task) => task.sourceIds),
    ...conflictItems.flatMap((conflict) => conflict.sourceIds),
    ...unresolved.flatMap((item) => item.sourceIds),
    ...(purposeCandidate ? [purposeCandidate.sourceId] : [])
  ])];
  const evidenceMap = buildEvidenceIndex(sourceBlocks, citedIds);

  const retrievalOutput = [
    `主题：${title}`,
    `日期：${dateMatch?.[0] || "待确认"}`,
    `参会人：${participants.length ? participants.join("、") : "待确认"}`,
    `候选结论：${core.length} 条`,
    `行动线索：${tasks.length} 条`,
    `冲突线索：${conflictItems.length} 条`,
    `引用：${citedIds.map((id) => `[${id}]`).join(" ")}`
  ].join("\n");

  const duration = 1800;
  return {
    title,
    date: dateMatch?.[0] || formatToday(),
    modeLabel: "本地分析",
    sourceLabel: "本地规则 + 原文定位",
    template: state.template,
    source,
    summaryMarkdown: summary,
    tasks,
    conflicts: conflictItems,
    uncertainties: unresolved,
    evidenceMap,
    evidenceIds: citedIds,
    metrics: { durationMs: duration, tokens: estimateTokens(source), estimated: true, requests: 4 },
    traces: [
      { id: "retriever-local", agentId: "retriever", role: "检索员", subtitle: "定位原文事实、数字与行动线索", output: retrievalOutput, durationMs: 360, tokens: estimateTokens(source) * 0.35, estimated: true },
      { id: "summarizer-local", agentId: "summarizer", role: "总结员", subtitle: `按${ROLE_OPTIONS.summarizer[profile]}整理`, output: `已按“${template.label}”模板生成 ${core.length} 条核心结论、${discussion.length} 条讨论要点，并保留 ${citedIds.length} 条原文引用。`, durationMs: 540, tokens: estimateTokens(summary), estimated: true },
      { id: "tasker-local", agentId: "tasker", role: "任务拆解员", subtitle: `识别 ${tasks.length} 项行动并标注依据`, output: tasks.length ? tasks.map((task, i) => `${i + 1}. ${task.title}｜${task.owner}｜${task.due}｜${task.sourceIds.join(",")}`).join("\n") : "未识别到明确待办。", durationMs: 430, tokens: estimateTokens(tasks.map((task) => task.title).join(" ")), estimated: true },
      { id: "reviewer-local", agentId: "reviewer", role: "检查员", subtitle: `完成${ROLE_OPTIONS.reviewer[state.agentConfigs.reviewer.profile]}`, output: `发现 ${conflictItems.length} 条分歧、${unresolved.length} 项待确认信息。引用的原文行均已建立定位索引。`, durationMs: 320, tokens: 120, estimated: true }
    ]
  };
}

function setResultMetrics(result) {
  const citationCount = result.evidenceIds?.length || Object.keys(result.evidenceMap || {}).length;
  elements.metricCitations.textContent = String(citationCount);
  elements.metricTasks.textContent = String(result.tasks?.length || 0);
}

function renderResult(result, mode = "local") {
  state.result = result;
  state.lastMode = mode;
  state.hasResult = true;
  state.sourceBlocks = getSourceBlocks(result.source || state.lastSource);
  state.activeTab = "summary";

  elements.emptyState.hidden = true;
  elements.loadingState.hidden = true;
  elements.errorState.hidden = true;
  elements.resultContent.hidden = false;
  elements.resultActions.hidden = false;
  elements.exportSessionBtn.disabled = false;
  elements.resultSubtitle.textContent = "检查员已完成复核；点击引用可回看原文。";
  elements.resultModeBadge.textContent = result.modeLabel || (mode === "api" ? "模型生成" : "本地分析");
  elements.resultModeBadge.classList.toggle("api", mode === "api");
  elements.resultTemplateBadge.textContent = TEMPLATES[result.template || state.template]?.label || "常规会议";
  elements.resultTitle.textContent = "结构化结果";
  elements.resultDate.textContent = result.date || formatToday();
  elements.resultSource.textContent = result.sourceLabel || (mode === "api" ? "模型 API" : "本地分析");
  const duration = result.metrics?.durationMs || 0;
  const tokens = Math.round(result.metrics?.tokens || 0);
  elements.resultStats.textContent = `${result.evidenceIds?.length || 0} 条引用 · ${tokens.toLocaleString("zh-CN")} tokens · ${formatDuration(duration)}`;
  elements.summaryBody.innerHTML = markdownToHtml(result.summaryMarkdown);

  renderConflicts(result.conflicts || []);
  renderEvidence(result);
  renderTrace(result.traces || []);
  result.tasks = (result.tasks || []).map((task) => ({
    ...task,
    completed: Boolean(task.completed),
    sourceIds: Array.isArray(task.sourceIds) ? task.sourceIds : extractSourceIds(task.title),
    confidence: task.confidence || "inferred"
  }));
  renderTodoList();

  elements.traceTabBtn.hidden = !elements.showTrace.checked;
  selectTab("summary");
  elements.pipelineSummary.textContent = mode === "api" ? "模型协作完成" : "本地协作完成";
  elements.pipelineSummary.className = "pipeline-summary done";
  document.querySelectorAll(".agent-node").forEach((node) => {
    node.classList.remove("working");
    node.classList.add("done");
    const label = node.querySelector(".agent-state");
    if (label) label.textContent = "完成";
  });
  document.querySelectorAll(".agent-connector").forEach((connector) => connector.classList.add("complete"));
  setResultMetrics(result);
}

function renderConflicts(conflicts) {
  elements.conflictList.innerHTML = "";
  elements.conflictCountBadge.textContent = String(conflicts.length);
  if (!conflicts.length) {
    elements.conflictList.innerHTML = '<div class="empty-inline">本次讨论未识别到明确分歧。检查员仍建议复核隐含的反对意见或被弱化的约束。</div>';
    return;
  }
  conflicts.forEach((conflict, index) => {
    const card = document.createElement("article");
    card.className = "conflict-card";
    const title = document.createElement("h5");
    title.textContent = conflict.title || `分歧 ${index + 1}`;
    const copy = document.createElement("p");
    copy.textContent = conflict.text || conflict.description || "";
    const meta = document.createElement("div");
    meta.className = "item-meta-row";
    meta.appendChild(makeConfidenceBadge(conflict.confidence || "explicit"));
    (conflict.sourceIds || []).forEach((id) => meta.appendChild(makeCitationButton(id)));
    card.append(title, copy, meta);
    elements.conflictList.appendChild(card);
  });
}

function normalizeUncertainties(value) {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items.map((item, index) => {
    if (typeof item === "string") {
      return { id: `U${index + 1}`, text: item, confidence: "missing", sourceIds: extractSourceIds(item), kind: "general", taskIndex: null };
    }
    return {
      id: item.id || `U${index + 1}`,
      text: item.text || item.description || item.message || "需人工确认。",
      confidence: item.confidence || "missing",
      sourceIds: Array.isArray(item.sourceIds) ? item.sourceIds : extractSourceIds(item.text || ""),
      kind: item.kind || "general",
      taskIndex: Number.isInteger(item.taskIndex) ? item.taskIndex : null,
      resolved: Boolean(item.resolved)
    };
  });
}

function normalizeConflicts(value) {
  const items = Array.isArray(value) ? value : [];
  return items.map((item, index) => {
    if (typeof item === "string") {
      return { title: `分歧 ${index + 1}`, text: item, confidence: "explicit", sourceIds: extractSourceIds(item) };
    }
    return {
      title: item.title || `分歧 ${index + 1}`,
      text: item.text || item.description || "",
      confidence: item.confidence || "explicit",
      sourceIds: Array.isArray(item.sourceIds) ? item.sourceIds : extractSourceIds(item.text || "")
    };
  });
}

function makeConfidenceBadge(confidence) {
  const badge = document.createElement("span");
  badge.className = `confidence-badge ${confidence || "inferred"}`;
  badge.textContent = confidenceLabel(confidence);
  return badge;
}

function makeCitationButton(sourceId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `citation-button citation-${sourceIdFromConfidence(sourceId)}`;
  button.dataset.sourceId = sourceId;
  button.setAttribute("aria-label", `查看原文依据 ${sourceId}`);
  button.title = confidenceLabel(sourceIdFromConfidence(sourceId));
  button.textContent = sourceId;
  return button;
}

function renderEvidence(result) {
  const uncertainties = normalizeUncertainties(result.uncertainties || []);
  result.uncertainties = uncertainties;
  const evidenceIds = [...new Set([
    ...(result.evidenceIds || []),
    ...extractSourceIds(result.summaryMarkdown || ""),
    ...(result.tasks || []).flatMap((task) => task.sourceIds || []),
    ...(result.conflicts || []).flatMap((conflict) => conflict.sourceIds || []),
    ...uncertainties.flatMap((item) => item.sourceIds || [])
  ])];
  result.evidenceIds = evidenceIds;
  if (!result.evidenceMap || !Object.keys(result.evidenceMap).length) {
    result.evidenceMap = buildEvidenceIndex(state.sourceBlocks, evidenceIds);
  }
  elements.evidenceCountBadge.textContent = String(evidenceIds.length);

  elements.uncertaintyList.innerHTML = "";
  if (!uncertainties.length) {
    elements.uncertaintyList.innerHTML = '<div class="empty-inline">没有发现需要人工确认的字段。</div>';
  } else {
    uncertainties.forEach((item) => {
      const card = document.createElement("article");
      card.className = "uncertainty-item";
      if (item.sourceIds?.[0]) card.dataset.sourceId = item.sourceIds[0];
      card.dataset.uncertaintyIndex = String(uncertainties.indexOf(item));
      card.tabIndex = 0;
      card.innerHTML = `<h5>${escapeHtml(item.text)}</h5><div class="item-meta-row"><span class="confidence-badge ${item.confidence}">${confidenceLabel(item.confidence)}</span></div>`;
      if (item.sourceIds?.length) {
        const meta = card.querySelector(".item-meta-row");
        item.sourceIds.forEach((id) => meta.appendChild(makeCitationButton(id)));
      }
      const resolveButton = document.createElement("button");
      resolveButton.type = "button";
      resolveButton.className = "small-outline-button uncertainty-resolve-button";
      resolveButton.textContent = "补充并复核";
      resolveButton.addEventListener("click", (event) => {
        event.stopPropagation();
        openResolutionDialog(uncertainties.indexOf(item));
      });
      card.appendChild(resolveButton);
      elements.uncertaintyList.appendChild(card);
    });
  }

  const manualResolutions = result.manualResolutions || [];
  manualResolutions.forEach((item) => {
    const card = document.createElement("article");
    card.className = "uncertainty-item resolved";
    card.innerHTML = `<h5>${escapeHtml(item.text)}</h5><div class="item-meta-row"><span class="confidence-badge ${item.confidence || "manual"}">${confidenceLabel(item.confidence || "manual")}</span><span>已完成重新校验</span></div>`;
    if (item.sourceIds?.length) {
      const meta = card.querySelector(".item-meta-row");
      item.sourceIds.forEach((id) => meta.appendChild(makeCitationButton(id)));
    }
    elements.uncertaintyList.appendChild(card);
  });

  elements.evidenceList.innerHTML = "";
  if (!evidenceIds.length) {
    elements.evidenceList.innerHTML = '<div class="empty-inline">当前结果没有建立原文引用。</div>';
  } else {
    evidenceIds.forEach((id) => {
      const evidence = result.evidenceMap[id];
      if (!evidence) return;
      const card = document.createElement("article");
      card.className = "evidence-item";
      card.innerHTML = `<h5>${id} · 第 ${evidence.line} 行</h5><p>${escapeHtml(evidence.text)}</p><div class="item-meta-row"><span class="confidence-badge ${evidence.confidence}">${confidenceLabel(evidence.confidence)}</span><button class="citation-button" type="button" data-source-id="${id}" aria-label="查看 ${id} 上下文">定位</button></div>`;
      elements.evidenceList.appendChild(card);
    });
  }
  elements.reviseResultBtn.disabled = !uncertainties.length && !(result.conflicts || []).length;
}

function renderTrace(traces) {
  elements.traceList.innerHTML = "";
  traces.forEach((trace, index) => {
    const item = document.createElement("details");
    item.className = "trace-item";
    item.open = index === 0;
    const summary = document.createElement("summary");
    summary.innerHTML = `<span class="trace-index">${String(index + 1).padStart(2, "0")}</span><span class="trace-summary-copy"><strong>${escapeHtml(trace.role)}</strong><span>${escapeHtml(trace.subtitle || "")}</span></span><span class="trace-metrics">${formatDuration(trace.durationMs || 0)} · ${Math.round(trace.tokens || 0).toLocaleString("zh-CN")} tk</span><svg class="trace-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 9 5 5 5-5"></path></svg>`;
    const body = document.createElement("div");
    body.className = "trace-body";
    const output = document.createElement("pre");
    output.className = "trace-output";
    output.textContent = trace.output;
    const rerun = document.createElement("div");
    rerun.className = "trace-rerun";
    rerun.innerHTML = `<input type="text" data-rerun-instruction="${index}" placeholder="给${escapeHtml(trace.role)}补充一句调整要求" aria-label="重跑${escapeHtml(trace.role)}的补充指令" /><button type="button" data-rerun-index="${index}" data-rerun-agent="${trace.agentId || ""}">单独重跑</button>`;
    body.append(output, rerun);
    item.append(summary, body);
    elements.traceList.appendChild(item);
  });
}

function buildFactsFromTraces(traces) {
  const facts = {};
  for (const trace of traces) {
    if (trace.agentId === "retriever") facts.retrieval = `${facts.retrieval ? `${facts.retrieval}\n` : ""}${trace.output}`;
    if (trace.agentId === "summarizer") facts.summary = trace.output;
    if (trace.agentId === "tasker") facts.tasks = trace.output;
    if (trace.agentId === "reviewer") facts.final = trace.output;
  }
  return facts;
}

function normalizeTasks(value) {
  const candidates = Array.isArray(value) ? value : Array.isArray(value?.tasks) ? value.tasks : [];
  return candidates
    .map((task) => {
      if (typeof task === "string") {
        return { title: task, owner: "待确认", due: "待确认", priority: "medium", sourceIds: extractSourceIds(task), confidence: "missing", completed: false };
      }
      const title = task.title || task.task || task.content || task.事项 || "未命名任务";
      const owner = task.owner || task.assignee || task.负责人 || "待确认";
      const due = task.due || task.deadline || task.截止时间 || "待确认";
      const rawPriority = String(task.priority || task.优先级 || "medium").toLowerCase();
      const priority = /high|高/.test(rawPriority) ? "high" : /low|低/.test(rawPriority) ? "low" : "medium";
      const rawConfidence = String(task.confidence || task.依据类型 || "").toLowerCase();
      const confidence = /explicit|明确/.test(rawConfidence) ? "explicit" : /missing|缺失/.test(rawConfidence) ? "missing" : owner === "待确认" || due === "待确认" ? "missing" : "inferred";
      return {
        title,
        owner,
        due,
        priority,
        sourceIds: Array.isArray(task.sourceIds) ? task.sourceIds : extractSourceIds(title),
        confidence,
        completed: Boolean(task.completed),
        evidenceType: task.evidenceType || "original"
      };
    })
    .filter((task) => task.title)
    .slice(0, 30);
}

function renderTodoList() {
  const tasks = state.result?.tasks || [];
  elements.todoPanel.hidden = false;
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const remaining = total - completed;
  const progress = total ? Math.round((completed / total) * 100) : 0;

  elements.taskCountBadge.textContent = String(total);
  elements.taskDoneCount.textContent = String(completed);
  elements.todoProgressRing.style.setProperty("--todo-progress", `${progress * 3.6}deg`);
  elements.todoProgressRing.classList.toggle("complete", total > 0 && completed === total);
  elements.todoProgressText.textContent = total === 0 ? "没有待办" : completed === total ? "全部完成" : `${progress}% 完成`;
  elements.resetTodosBtn.disabled = completed === 0;

  populateOwnerFilter(tasks);
  const filtered = tasks
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => {
      if (state.todoFilter === "open" && task.completed) return false;
      if (state.todoFilter === "done" && !task.completed) return false;
      if (state.todoFilter === "high" && task.priority !== "high") return false;
      if (state.todoOwner !== "all" && (task.owner || "待确认") !== state.todoOwner) return false;
      return true;
    })
    .sort((a, b) => compareTodoItems(a, b));

  const ownerText = state.todoOwner === "all" ? "" : ` · 负责人：${state.todoOwner}`;
  const sortText = state.todoSort === "priorityTime" ? "优先级优先" : state.todoSort === "manual" ? "生成顺序" : "时间优先";
  elements.todoStatusText.textContent =
    total === 0
      ? "原文中没有识别到明确待办"
      : `${remaining === 0 ? `${completed} 项全部完成` : `${remaining} 项待处理 · ${completed} 项已完成`}${ownerText} · ${sortText}`;

  elements.todoList.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "todo-empty";
    empty.textContent = tasks.length ? "当前筛选条件下没有待办。" : "当前结果中没有待办，可点击“新增”手动补录。";
    elements.todoList.appendChild(empty);
    return;
  }

  let completedHeadingAdded = false;
  filtered.forEach(({ task, index }) => {
    if (task.completed && !completedHeadingAdded) {
      const heading = document.createElement("div");
      heading.className = "todo-completed-heading";
      heading.innerHTML = "<span>已完成</span><i></i>";
      elements.todoList.appendChild(heading);
      completedHeadingAdded = true;
    }

    if (state.taskEditingIndex === index) {
      const editor = document.createElement("div");
      editor.className = "todo-inline-editor";
      editor.innerHTML = `
        <label>任务<input data-inline-title value="${escapeHtml(task.title)}" maxlength="300" /></label>
        <label>负责人<input data-inline-owner value="${escapeHtml(task.owner === "待确认" ? "" : task.owner)}" maxlength="40" /></label>
        <label>截止<input data-inline-due value="${escapeHtml(task.due === "待确认" ? "" : task.due)}" maxlength="60" /></label>
        <label>优先级<select data-inline-priority>
          <option value="high"${task.priority === "high" ? " selected" : ""}>高</option>
          <option value="medium"${task.priority === "medium" ? " selected" : ""}>中</option>
          <option value="low"${task.priority === "low" ? " selected" : ""}>低</option>
        </select></label>
        <div class="todo-inline-actions">
          <button type="button" data-cancel-inline-task>取消</button>
          <button type="button" class="save" data-save-inline-task="${index}">保存</button>
        </div>`;
      elements.todoList.appendChild(editor);
      window.setTimeout(() => editor.querySelector("[data-inline-title]")?.focus(), 0);
      return;
    }

    const item = document.createElement("div");
    item.className = "todo-item";
    item.classList.toggle("done", Boolean(task.completed));

    const check = document.createElement("label");
    check.className = "todo-check";
    check.innerHTML = '<input type="checkbox" /><span class="todo-check-visual"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.2 2.8 3 6.2-6.4"></path></svg></span>';
    const checkbox = check.querySelector("input");
    checkbox.checked = Boolean(task.completed);
    checkbox.setAttribute("aria-label", `${task.completed ? "恢复" : "完成"}待办：${task.title}`);
    checkbox.addEventListener("change", () => {
      task.completed = checkbox.checked;
      state.lastCompletedTask = checkbox.checked ? index : null;
      renderTodoList();
      const next = elements.todoList.querySelectorAll("input[type=checkbox]")[Math.min(index, elements.todoList.querySelectorAll("input[type=checkbox]").length - 1)];
      if (next) next.focus({ preventScroll: true });
    });

    const copy = document.createElement("div");
    copy.className = "todo-copy";
    const titleRow = document.createElement("div");
    titleRow.className = "todo-title-row";
    const title = document.createElement("strong");
    title.textContent = task.title || "未命名任务";
    titleRow.append(title, makeConfidenceBadge(task.confidence || "inferred"));
    const meta = document.createElement("div");
    meta.className = "todo-meta";
    const owner = document.createElement("span");
    owner.textContent = `负责人 · ${task.owner || "待确认"}`;
    const due = document.createElement("span");
    due.textContent = `截止 · ${task.due || "待确认"}`;
    const priority = document.createElement("span");
    priority.className = `priority-badge ${task.priority || "medium"}`;
    priority.textContent = `${priorityLabel(task.priority)}优先级`;
    meta.append(owner, due, priority);
    (task.sourceIds || []).forEach((id) => meta.appendChild(makeCitationButton(id)));
    copy.append(titleRow, meta);

    const actions = document.createElement("div");
    actions.className = "todo-actions-cell";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "todo-action-button";
    edit.dataset.editTask = String(index);
    edit.setAttribute("aria-label", `编辑待办：${task.title}`);
    edit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 19 3.5-.8L19 7.7 16.3 5 5.8 15.5 5 19ZM14.8 6.5l2.7 2.7"></path></svg>';
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "todo-action-button delete";
    remove.dataset.deleteTask = String(index);
    remove.setAttribute("aria-label", `删除待办：${task.title}`);
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"></path></svg>';
    actions.append(edit, remove);

    item.append(check, copy, actions);
    elements.todoList.appendChild(item);
  });
}

function dueSortValue(value) {
  const text = String(value || "").trim();
  if (!text || /待确认|未明确|无期限|没有期限/.test(text)) return Number.MAX_SAFE_INTEGER;
  if (/尽快|紧急/.test(text)) return Date.now() - 60000;
  const hasDate =
    /(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日/.test(text) ||
    /(?:本|下)?周[一二三四五六日天]/.test(text) ||
    /今天|明天|后天|月底/.test(text);
  return hasDate ? parseDueDate(text).getTime() : Number.MAX_SAFE_INTEGER;
}

function priorityRank(value) {
  return value === "high" ? 0 : value === "low" ? 2 : 1;
}

function compareTodoItems(a, b) {
  const completeDifference = Number(Boolean(a.task.completed)) - Number(Boolean(b.task.completed));
  if (completeDifference) return completeDifference;
  if (state.todoSort === "manual") return a.index - b.index;
  if (state.todoSort === "priorityTime") {
    const priorityDifference = priorityRank(a.task.priority) - priorityRank(b.task.priority);
    if (priorityDifference) return priorityDifference;
    const dueDifference = dueSortValue(a.task.due) - dueSortValue(b.task.due);
    return dueDifference || a.index - b.index;
  }
  const dueDifference = dueSortValue(a.task.due) - dueSortValue(b.task.due);
  if (dueDifference) return dueDifference;
  const priorityDifference = priorityRank(a.task.priority) - priorityRank(b.task.priority);
  return priorityDifference || a.index - b.index;
}

function populateOwnerFilter(tasks) {
  const owners = [...new Set(tasks.map((task) => task.owner || "待确认"))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  if (state.todoOwner !== "all" && !owners.includes(state.todoOwner)) state.todoOwner = "all";
  elements.todoOwnerFilter.innerHTML = '<option value="all">全部负责人</option>';
  owners.forEach((owner) => {
    const option = document.createElement("option");
    option.value = owner;
    option.textContent = owner;
    option.selected = owner === state.todoOwner;
    elements.todoOwnerFilter.appendChild(option);
  });
}

function selectTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".result-tab").forEach((button) => {
    const active = button.dataset.tab === tabName;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll(".tab-pane").forEach((pane) => {
    const active = pane.id === `${tabName}Pane`;
    pane.hidden = !active;
    pane.classList.toggle("active", active);
  });
}

function openSourceEvidence(sourceId, fallbackText = "") {
  const block = state.sourceBlocks.find((item) => item.id === sourceId);
  state.dialogOpener = document.activeElement;
  elements.sourceDialogTitle.textContent = block ? `原文定位 · ${sourceId}` : "原文依据";
  if (block) {
    const confidence = state.result?.evidenceMap?.[sourceId]?.confidence || "explicit";
    elements.sourceDialogMeta.innerHTML = `<span class="confidence-badge ${confidence}">${confidenceLabel(confidence)}</span><span>第 ${block.index + 1} 行</span><span>已定位到原始记录</span>`;
    const adjacent = state.sourceBlocks.filter((item) => Math.abs(item.index - block.index) <= 1);
    elements.sourceContext.innerHTML = adjacent.map((item) => `
      <div class="source-line ${item.id === sourceId ? "current" : ""}">
        <span class="source-line-id">${item.id}</span>
        <span class="source-line-text">${escapeHtml(item.text)}</span>
      </div>
    `).join("");
  } else {
    elements.sourceDialogMeta.innerHTML = '<span class="confidence-badge missing">缺失待确认</span><span>未找到直接原文行</span>';
    elements.sourceContext.innerHTML = `<div class="source-line current"><span class="source-line-id">说明</span><span class="source-line-text">${escapeHtml(fallbackText || "该信息可能来自上下文推导，原文中没有直接表述。")}</span></div>`;
  }
  if (!elements.sourceDialog.open) elements.sourceDialog.showModal();
  elements.closeSourceDialogBtn.focus();
}

function openTaskEditor(index = null) {
  if (typeof index === "number") {
    state.taskEditingIndex = index;
    renderTodoList();
    return;
  }
  state.dialogOpener = document.activeElement;
  state.taskEditingIndex = null;
  elements.taskDialogTitle.textContent = "新增待办";
  elements.taskTitleInput.value = "";
  elements.taskOwnerInput.value = "";
  elements.taskDueInput.value = "";
  elements.taskPriorityInput.value = "medium";
  elements.taskFormError.hidden = true;
  if (!elements.taskDialog.open) elements.taskDialog.showModal();
  elements.taskTitleInput.focus();
}

function saveInlineTask(index) {
  const task = state.result?.tasks?.[index];
  if (!task) return;
  const title = elements.todoList.querySelector("[data-inline-title]")?.value.trim() || "";
  if (!title) {
    showToast("任务标题不能为空。", "error");
    elements.todoList.querySelector("[data-inline-title]")?.focus();
    return;
  }
  task.title = title;
  task.owner = elements.todoList.querySelector("[data-inline-owner]")?.value.trim() || "待确认";
  task.due = elements.todoList.querySelector("[data-inline-due]")?.value.trim() || "待确认";
  task.priority = elements.todoList.querySelector("[data-inline-priority]")?.value || "medium";
  task.confidence = task.confidence === "manual" ? "manual" : "inferred";
  state.taskEditingIndex = null;
  renderTodoList();
  setResultMetrics(state.result);
  showToast("待办已在列表中更新。");
}

function openResolutionDialog(uncertaintyIndex = null) {
  state.dialogOpener = document.activeElement;
  state.resolutionUncertaintyIndex = Number.isInteger(uncertaintyIndex) ? uncertaintyIndex : null;
  const uncertainty = state.resolutionUncertaintyIndex === null
    ? null
    : state.result?.uncertainties?.[state.resolutionUncertaintyIndex];
  const taskIndex = Number.isInteger(uncertainty?.taskIndex) ? uncertainty.taskIndex : null;
  const task = taskIndex === null ? null : state.result?.tasks?.[taskIndex];

  elements.resolutionTaskSelect.innerHTML = '<option value="">不关联具体行动</option>';
  (state.result?.tasks || []).forEach((item, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = item.title.slice(0, 80);
    option.selected = index === taskIndex;
    elements.resolutionTaskSelect.appendChild(option);
  });
  elements.resolutionIntro.textContent = uncertainty
    ? `正在补充：${uncertainty.text}。补充后会重新检查负责人、截止时间和原文依据。`
    : "补充后系统会重新检查缺失字段。人工补充不会伪装成原文原句。";
  elements.resolutionNoteInput.value = "";
  elements.resolutionOwnerInput.value = task && task.owner !== "待确认" ? task.owner : "";
  elements.resolutionDueInput.value = task && task.due !== "待确认" ? task.due : "";
  elements.resolutionSourceInput.value = uncertainty?.sourceIds?.[0] || "";
  elements.resolutionFormError.hidden = true;
  if (!elements.resolutionDialog.open) elements.resolutionDialog.showModal();
  elements.resolutionNoteInput.focus();
}

function rebuildTaskUncertainties(result, resolvedId = null) {
  const general = (result.uncertainties || []).filter((item) =>
    !String(item.kind || "general").startsWith("task-") && item.id !== resolvedId
  );
  const taskGaps = [];
  result.tasks.forEach((task, taskIndex) => {
    if (task.owner === "待确认") {
      taskGaps.push({
        id: `U-owner-${taskIndex}`,
        text: `待办“${task.title.slice(0, 36)}”缺少负责人。`,
        confidence: "missing",
        sourceIds: task.sourceIds || [],
        kind: "task-owner",
        taskIndex
      });
    }
    if (task.due === "待确认") {
      taskGaps.push({
        id: `U-due-${taskIndex}`,
        text: `待办“${task.title.slice(0, 36)}”缺少截止时间。`,
        confidence: "missing",
        sourceIds: task.sourceIds || [],
        kind: "task-due",
        taskIndex
      });
    }
  });
  result.uncertainties = [...general, ...taskGaps];
}

function saveResolution(event) {
  event.preventDefault();
  if (!state.result) return;
  const note = elements.resolutionNoteInput.value.trim();
  const taskIndexText = elements.resolutionTaskSelect.value;
  const taskIndex = taskIndexText === "" ? null : Number(taskIndexText);
  const task = taskIndex === null ? null : state.result.tasks[taskIndex];
  const owner = elements.resolutionOwnerInput.value.trim();
  const due = elements.resolutionDueInput.value.trim();
  const sourceId = elements.resolutionSourceInput.value.trim().toUpperCase();
  elements.resolutionFormError.hidden = true;

  if (!note && !owner && !due) {
    elements.resolutionFormError.hidden = false;
    elements.resolutionFormError.textContent = "请至少填写补充说明、负责人或截止时间。";
    elements.resolutionNoteInput.focus();
    return;
  }
  if (taskIndex === null && !note) {
    elements.resolutionFormError.hidden = false;
    elements.resolutionFormError.textContent = "未关联具体行动时，请填写一条补充说明。";
    elements.resolutionNoteInput.focus();
    return;
  }
  if (sourceId && !/^S\d+$/.test(sourceId)) {
    elements.resolutionFormError.hidden = false;
    elements.resolutionFormError.textContent = "原文依据编号格式应为 S 加行号，例如 S12。";
    elements.resolutionSourceInput.focus();
    return;
  }
  if (sourceId && !state.sourceBlocks.some((block) => block.id === sourceId)) {
    elements.resolutionFormError.hidden = false;
    elements.resolutionFormError.textContent = `没有找到原文依据 ${sourceId}，请检查行号。`;
    elements.resolutionSourceInput.focus();
    return;
  }

  if (task) {
    if (owner) task.owner = owner;
    if (due) task.due = due;
    if (sourceId && !(task.sourceIds || []).includes(sourceId)) {
      task.sourceIds = [...(task.sourceIds || []), sourceId];
    }
    task.confidence = sourceId ? "explicit" : "manual";
    task.manualResolution = true;
  }

  const sourceIds = sourceId ? [sourceId] : [];
  if (sourceId) {
    const block = state.sourceBlocks.find((item) => item.id === sourceId);
    state.result.evidenceMap = state.result.evidenceMap || {};
    state.result.evidenceMap[sourceId] = {
      id: sourceId,
      line: block.index + 1,
      text: block.text,
      confidence: "explicit"
    };
    state.result.evidenceIds = [...new Set([...(state.result.evidenceIds || []), sourceId])];
  }

  const resolutionText =
    note ||
    `${task.title.slice(0, 52)}：${[
      owner && `负责人补充为 ${owner}`,
      due && `截止时间补充为 ${due}`
    ].filter(Boolean).join("；")}`;
  state.result.manualResolutions = state.result.manualResolutions || [];
  state.result.manualResolutions.push({
    id: `M${state.result.manualResolutions.length + 1}`,
    text: resolutionText,
    sourceIds,
    confidence: sourceId ? "explicit" : "manual",
    taskIndex
  });

  const uncertainty = state.resolutionUncertaintyIndex === null
    ? null
    : state.result.uncertainties?.[state.resolutionUncertaintyIndex];
  rebuildTaskUncertainties(state.result, uncertainty?.id);
  closeDialog(elements.resolutionDialog);
  renderEvidence(state.result);
  renderTodoList();
  setResultMetrics(state.result);

  const remaining = state.result.uncertainties.length;
  showToast(
    remaining
      ? `已补充并重新校验，仍有 ${remaining} 项待确认。`
      : "补充信息已通过重新校验，缺失项已经清除。",
    "success",
    4200
  );
}

function closeDialog(dialog) {
  if (dialog?.open) dialog.close();
  if (state.dialogOpener instanceof HTMLElement) state.dialogOpener.focus();
}

function saveTaskFromDialog(event) {
  event.preventDefault();
  const title = elements.taskTitleInput.value.trim();
  if (!title) {
    elements.taskFormError.hidden = false;
    elements.taskFormError.textContent = "请填写任务标题。";
    elements.taskTitleInput.focus();
    return;
  }
  const task = {
    title,
    owner: elements.taskOwnerInput.value.trim() || "待确认",
    due: elements.taskDueInput.value.trim() || "待确认",
    priority: elements.taskPriorityInput.value,
    completed: state.taskEditingIndex === null ? false : Boolean(state.result.tasks[state.taskEditingIndex].completed),
    sourceIds: state.taskEditingIndex === null ? [] : state.result.tasks[state.taskEditingIndex].sourceIds || [],
    confidence: state.taskEditingIndex === null ? "manual" : state.result.tasks[state.taskEditingIndex].confidence || "inferred",
    evidenceType: state.taskEditingIndex === null ? "manual" : "original"
  };
  if (state.taskEditingIndex === null) state.result.tasks.unshift(task);
  else state.result.tasks[state.taskEditingIndex] = task;
  closeDialog(elements.taskDialog);
  renderTodoList();
  setResultMetrics(state.result);
  showToast(state.taskEditingIndex === null ? "待办已新增。" : "待办已更新。");
  state.taskEditingIndex = null;
}

function removeTask(index) {
  const task = state.result?.tasks?.[index];
  if (!task) return;
  if (!window.confirm(`确定删除“${task.title}”吗？`)) return;
  state.result.tasks.splice(index, 1);
  renderTodoList();
  setResultMetrics(state.result);
  showToast("待办已删除。");
}

function buildTaskText(tasks = state.result?.tasks || []) {
  return tasks.map((task, index) => `${task.completed ? "[x]" : "[ ]"} ${index + 1}. ${task.title}｜${task.owner || "待确认"}｜${task.due || "待确认"}｜${priorityLabel(task.priority)}${task.sourceIds?.length ? `｜${task.sourceIds.map((id) => `[${id}]`).join("")}` : ""}`).join("\n");
}

function makeResultMarkdown() {
  if (!state.result) return "";
  const uncertaintyLines = (state.result.uncertainties || []).map((item) => `- ${item.text || item}${item.sourceIds?.length ? ` ${item.sourceIds.map((id) => `[${id}]`).join(" ")}` : ""}`);
  const conflictLines = (state.result.conflicts || []).map((item) => `- ${item.title ? `**${item.title}**：` : ""}${item.text || ""}${item.sourceIds?.length ? ` ${item.sourceIds.map((id) => `[${id}]`).join(" ")}` : ""}`);
  const manualLines = (state.result.manualResolutions || []).map((item) => `- ${item.text}${item.sourceIds?.length ? ` ${item.sourceIds.map((id) => `[${id}]`).join(" ")}` : ""}（${confidenceLabel(item.confidence || "manual")}）`);
  const traceLines = (state.result.traces || []).map((trace) => `### ${trace.role}\n${trace.output}`);
  return [
    "## 结构化纪要",
    state.result.summaryMarkdown.replace(/\*\*/g, "").replace(/^#{1,4}\s+/gm, ""),
    "",
    `- 日期：${state.result.date}`,
    `- 模板：${TEMPLATES[state.result.template || state.template]?.description || "常规会议"}`,
    `- 引擎：${state.result.modeLabel || (state.lastMode === "api" ? "模型 API" : "本地协作")}`,
    "",
    "## 分歧与争议",
    conflictLines.length ? conflictLines.join("\n") : "- 未识别到明确分歧。",
    "",
    "## 依据与不确定",
    uncertaintyLines.length ? uncertaintyLines.join("\n") : "- 无。",
    manualLines.length ? manualLines.join("\n") : "",
    "",
    "## 原文附录",
    numberedSource(state.sourceBlocks),
    "",
    "## 协作过程",
    traceLines.join("\n\n"),
    "",
    "## 已经确定的行动",
    buildTaskText(state.result.tasks || []) || "- 没有待办。"
  ].join("\n");
}

async function copyText(text, successMessage) {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      document.execCommand("copy");
      helper.remove();
    }
    showToast(successMessage);
  } catch {
    showToast("复制失败，请手动选择文本。", "error");
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(value) {
  return String(value || "会议纪要").replace(/[\\/:*?"<>|]/g, "-").slice(0, 48);
}

function downloadMarkdown() {
  if (!state.result) return;
  downloadBlob(new Blob([makeResultMarkdown()], { type: "text/markdown;charset=utf-8" }), `${sanitizeFilename(state.result.title)}.md`);
  showToast("Markdown 已开始下载。");
}

function csvEscape(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function buildCSV() {
  const header = ["任务", "负责人", "截止时间", "优先级", "状态", "置信度", "原文引用"];
  const rows = (state.result?.tasks || []).map((task) => [
    task.title,
    task.owner || "待确认",
    task.due || "待确认",
    priorityLabel(task.priority),
    task.completed ? "已完成" : "未完成",
    confidenceLabel(task.confidence),
    (task.sourceIds || []).join(" ")
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n")}`;
}

function parseDueDate(value) {
  const text = String(value || "");
  const current = new Date();
  const absolute = text.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (absolute) return new Date(Number(absolute[1] || current.getFullYear()), Number(absolute[2]) - 1, Number(absolute[3]));
  const weekdays = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  const weekdayMatch = text.match(/(?:本|下)?周([一二三四五六日天])/);
  if (weekdayMatch) {
    const target = weekdays[weekdayMatch[1]];
    const result = new Date(current.getFullYear(), current.getMonth(), current.getDate());
    let delta = (target - result.getDay() + 7) % 7;
    if (text.includes("下周")) delta += 7;
    if (delta === 0 && text.includes("前")) delta = 7;
    result.setDate(result.getDate() + delta);
    return result;
  }
  if (/今天/.test(text)) return current;
  if (/明天/.test(text)) return new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
  if (/后天/.test(text)) return new Date(current.getFullYear(), current.getMonth(), current.getDate() + 2);
  if (/月底/.test(text)) return new Date(current.getFullYear(), current.getMonth() + 1, 0);
  const fallback = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 7);
  return fallback;
}

function icsDate(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function icsEscape(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function buildICS() {
  const now = new Date();
  const stamp = `${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`;
  const events = (state.result?.tasks || []).filter((task) => !task.completed).map((task, index) => {
    const start = parseDueDate(task.due);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    return [
      "BEGIN:VEVENT",
      `UID:meeting-studio-${Date.now()}-${index}@local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(start)}`,
      `DTEND;VALUE=DATE:${icsDate(end)}`,
      `SUMMARY:${icsEscape(task.title)}`,
      `DESCRIPTION:${icsEscape(`负责人：${task.owner || "待确认"}；优先级：${priorityLabel(task.priority)}`)}`,
      "END:VEVENT"
    ].join("\r\n");
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Meeting Studio//Agent Council//CN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
}

function buildSessionJSON() {
  return JSON.stringify({
    title: state.result?.title || "未命名会话",
    exportedAt: new Date().toISOString(),
    template: state.template,
    engineMode: state.engineMode,
    agentConfigs: state.agentConfigs,
    source: state.lastSource,
    result: state.result ? {
      ...state.result,
      source: undefined,
      apiKey: undefined
    } : null
  }, null, 2);
}

function buildZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const set16 = (view, pos, value) => view.setUint16(pos, value, true);
  const set32 = (view, pos, value) => view.setUint32(pos, value, true);

  files.forEach((file) => {
    const name = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    set32(lv, 0, 0x04034b50);
    set16(lv, 4, 20);
    set16(lv, 6, 0x0800);
    set16(lv, 8, 0);
    set16(lv, 10, dosTime);
    set16(lv, 12, dosDate);
    set32(lv, 14, crc);
    set32(lv, 18, data.length);
    set32(lv, 22, data.length);
    set16(lv, 26, name.length);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    localParts.push(local);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    set32(cv, 0, 0x02014b50);
    set16(cv, 4, 20);
    set16(cv, 6, 20);
    set16(cv, 8, 0x0800);
    set16(cv, 10, 0);
    set16(cv, 12, dosTime);
    set16(cv, 14, dosDate);
    set32(cv, 16, crc);
    set32(cv, 20, data.length);
    set32(cv, 24, data.length);
    set16(cv, 28, name.length);
    set32(cv, 42, offset);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length;
  });

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  set32(ev, 0, 0x06054b50);
  set16(ev, 8, files.length);
  set16(ev, 10, files.length);
  set32(ev, 12, centralSize);
  set32(ev, 16, offset);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function exportSessionPackage() {
  if (!state.result) return;
  const files = [
    { name: "summary.md", data: makeResultMarkdown() },
    { name: "todos.csv", data: buildCSV() },
    { name: "calendar.ics", data: buildICS() },
    { name: "session.json", data: buildSessionJSON() },
    { name: "transcript.txt", data: elements.sourceText.value }
  ];
  downloadBlob(buildZip(files), `${sanitizeFilename(state.result.title)}-session.zip`);
  showToast("完整会话包已导出。");
}

function normalizeApiResult(finalJson, summaryJson, taskJson, conflictJson, traces, source, metrics) {
  const summaryMarkdown = finalJson?.summaryMarkdown || finalJson?.summary || summaryJson?.summaryMarkdown || summaryJson?.summary || traces.at(-1)?.output || "未生成最终纪要。";
  const tasks = normalizeTasks(finalJson?.tasks || taskJson?.tasks || taskJson || []);
  const conflicts = normalizeConflicts(finalJson?.conflicts || conflictJson?.conflicts || conflictJson || []);
  const uncertainties = linkUncertaintiesToTasks(
    normalizeUncertainties(finalJson?.uncertainties || finalJson?.uncertainty || []),
    tasks
  );
  const sourceBlocks = getSourceBlocks(source);
  const evidenceIds = [...new Set([
    ...extractSourceIds(summaryMarkdown),
    ...tasks.flatMap((task) => task.sourceIds || []),
    ...conflicts.flatMap((conflict) => conflict.sourceIds || []),
    ...uncertainties.flatMap((item) => item.sourceIds || [])
  ])];
  return {
    title: String(finalJson?.title || summaryJson?.title || "会议纪要"),
    date: String(finalJson?.date || summaryJson?.date || formatToday()),
    modeLabel: "模型生成",
    sourceLabel: "模型 API + 原文定位",
    template: state.template,
    source,
    summaryMarkdown: String(summaryMarkdown),
    tasks,
    conflicts,
    uncertainties,
    evidenceMap: buildEvidenceIndex(sourceBlocks, evidenceIds),
    evidenceIds,
    metrics,
    traces
  };
}

function linkUncertaintiesToTasks(uncertainties, tasks) {
  return uncertainties.map((item) => {
    if (item.kind && item.kind !== "general") return item;
    const taskIndex = tasks.findIndex((task) =>
      task.title && item.text.includes(task.title.slice(0, Math.min(24, task.title.length)))
    );
    if (taskIndex < 0) return { ...item, kind: "general", taskIndex: null };
    const kind = /负责人|指派|assignee/.test(item.text)
      ? "task-owner"
      : /截止|日期|时间|deadline/.test(item.text)
        ? "task-due"
        : "general";
    return { ...item, kind, taskIndex };
  });
}

function buildMessages(agentId, source, traces, facts = {}, extraInstruction = "") {
  const rolePrompt = getRolePrompt(agentId);
  const template = TEMPLATES[state.template];
  const factText = [
    facts.retrieval ? `【检索结果】\n${facts.retrieval}` : "",
    facts.summary ? `【初步纪要】\n${facts.summary}` : "",
    facts.tasks ? `【初步待办】\n${facts.tasks}` : ""
  ].filter(Boolean).join("\n\n");
  const extra = extraInstruction ? `\n本次补充要求：${extraInstruction}` : "";

  if (agentId === "retriever") {
    return [
      { role: "system", content: `你是认真、克制的会议检索员。只依据带行号的原文提取信息，不编造事实。${rolePrompt}\n按模板“${template.description}”整理，保留 [S行号] 引用。` },
      { role: "user", content: `请提取这一段会议的：主题、时间、参会人、明确决策、关键观点、分歧、风险、行动线索和缺失信息，并标注每条信息的原文行号：\n\n${source}` }
    ];
  }

  if (agentId === "summarizer") {
    return [
      { role: "system", content: `你是严谨的会议纪要总结员。依据检索结果和原文生成中文纪要，不得添加原文没有的事实。${rolePrompt}${extra}\n每个关键结论必须带 [S行号] 引用。不同意见必须明确保留。仅输出 JSON，不要代码围栏：{"title":"...","date":"...","summaryMarkdown":"使用###小标题、Markdown列表和[S1]引用的纪要"}` },
      { role: "user", content: `${factText}\n\n【带行号原文】\n${source}` }
    ];
  }

  if (agentId === "tasker") {
    return [
      { role: "system", content: `你是会议任务拆解员。只提取明确的行动项，不编造负责人或期限，缺失写“待确认”。${rolePrompt}${extra}\n仅输出 JSON，不要代码围栏：{"tasks":[{"title":"...","owner":"...","due":"...","priority":"high|medium|low","sourceIds":["S3"],"confidence":"explicit|inferred|missing"}]}。最多 30 项。` },
      { role: "user", content: `${factText}\n\n【带行号原文】\n${source}` }
    ];
  }

  return [
    { role: "system", content: `你是独立的会议质量检查员。逐项核对原文、纪要、待办与分歧，修正明显的格式问题，标出遗漏、时间冲突、负责人缺失和无依据内容，但不承诺消除幻觉。${rolePrompt}${extra}\n每个关键结论必须带 [S行号] 引用。仅输出 JSON，不要代码围栏：{"title":"...","date":"...","summaryMarkdown":"最终纪要","tasks":[{"title":"...","owner":"...","due":"...","priority":"high|medium|low","sourceIds":["S3"],"confidence":"explicit|inferred|missing"}],"conflicts":[{"title":"分歧主题","text":"...","sourceIds":["S4"],"confidence":"explicit|inferred"}],"uncertainties":[{"text":"...","sourceIds":["S2"],"confidence":"explicit|inferred|missing"}]}` },
    { role: "user", content: `${factText}\n\n【带行号原文】\n${source}\n\n【已有角色记录】\n${traces.map((trace) => `${trace.role}：${trace.output}`).join("\n\n")}` }
  ];
}

function traceSubtitle(agentId, output, facts) {
  if (agentId === "retriever") return "逐行定位原文事实与行动线索";
  if (agentId === "summarizer") {
    const parsed = extractJson(output);
    return parsed?.title ? `形成纪要：${parsed.title}` : "组织结论、引用与讨论脉络";
  }
  if (agentId === "tasker") {
    const tasks = normalizeTasks(extractJson(output) || []);
    return `识别 ${tasks.length} 项行动并核对字段`;
  }
  return facts.uncertainties?.length ? "复核并标注不确定性" : "完成独立交叉复核";
}

function extractJson(raw) {
  const cleaned = String(raw || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try { return JSON.parse(cleaned); } catch {}
  const objectStart = cleaned.indexOf("{");
  const objectEnd = cleaned.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    try { return JSON.parse(cleaned.slice(objectStart, objectEnd + 1)); } catch {}
  }
  const arrayStart = cleaned.indexOf("[");
  const arrayEnd = cleaned.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    try { return JSON.parse(cleaned.slice(arrayStart, arrayEnd + 1)); } catch {}
  }
  return null;
}

function parseSSEChunk(buffer, onDelta) {
  let content = "";
  let usage = null;
  const lines = buffer.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const payload = JSON.parse(data);
      const delta = payload?.choices?.[0]?.delta?.content || payload?.choices?.[0]?.message?.content || "";
      if (delta) {
        content += delta;
        onDelta?.(delta);
      }
      if (payload?.usage) usage = payload.usage;
    } catch {}
  }
  return { content, usage };
}

async function callModel({ apiKey, baseUrl, model, messages, onDelta, signal }) {
  const started = performance.now();
  const fileMode = window.location.protocol === "file:";
  const streaming = elements.streamEnabled.checked;
  const endpoint = fileMode ? `${normalizeBaseUrl(baseUrl)}/chat/completions` : "/api/chat";
  const directEndpoint = `${normalizeBaseUrl(baseUrl)}/chat/completions`;
  const directBody = {
    model,
    messages,
    temperature: 0.2,
    stream: streaming,
    ...(streaming ? { stream_options: { include_usage: true } } : {})
  };
  const requestBody = {
    ...directBody
  };
  if (!fileMode) {
    requestBody.apiKey = apiKey;
    requestBody.baseUrl = normalizeBaseUrl(baseUrl);
  }

  const directRequest = () => fetch(directEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(directBody),
    signal
  });

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(fileMode ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify(fileMode ? directBody : requestBody),
      signal
    });
    if (!fileMode && [404, 405, 502].includes(response.status)) {
      response = await directRequest();
    }
  } catch (error) {
    if (fileMode) throw error;
    response = await directRequest();
  }

  if (!response.ok) {
    let payload = null;
    try { payload = await response.json(); } catch {}
    const detail = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    if (response.status === 401) throw new Error("API Key 无效或已失效，请检查后重试。");
    if (response.status === 403) throw new Error("当前 API Key 没有调用该模型的权限。");
    if (response.status === 404) throw new Error("接口地址或模型名称不正确，请检查 Base URL 与模型配置。");
    if (response.status === 429) throw new Error("请求过于频繁或额度不足，请稍后重试。");
    throw new Error(`模型接口返回错误：${detail}`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (streaming && contentType.includes("text/event-stream") && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let usage = null;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      for (const event of events) {
        const parsed = parseSSEChunk(event, onDelta);
        content += parsed.content;
        if (parsed.usage) usage = parsed.usage;
      }
    }
    if (buffer) {
      const parsed = parseSSEChunk(buffer, onDelta);
      content += parsed.content;
      if (parsed.usage) usage = parsed.usage;
    }
    if (!content.trim()) throw new Error("流式接口没有返回可用内容。");
    return {
      content: content.trim(),
      usage,
      durationMs: performance.now() - started,
      tokens: usage?.total_tokens || estimateTokens(content),
      estimatedTokens: !usage?.total_tokens,
      streamed: true
    };
  }

  const payload = await response.json().catch(() => null);
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("模型没有返回可用内容，请检查接口兼容性后重试。");
  onDelta?.(content);
  return {
    content: content.trim(),
    usage: payload.usage || null,
    durationMs: performance.now() - started,
    tokens: payload?.usage?.total_tokens || estimateTokens(content),
    estimatedTokens: !payload?.usage?.total_tokens,
    streamed: false
  };
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function runApiGeneration(source) {
  const apiKey = elements.apiKey.value.trim();
  const baseUrl = normalizeBaseUrl(elements.baseUrl.value);
  const model = elements.modelName.value.trim();
  if (!model) {
    showToast("请填写模型名称。", "error");
    elements.modelName.focus();
    return;
  }

  setLoadingUi(true);
  resetAgentPipeline();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT * 4);
  const sourceBlocks = getSourceBlocks(source);
  const fullNumberedSource = numberedSource(sourceBlocks);
  state.sourceBlocks = sourceBlocks;
  const traces = [];
  const facts = {};
  let requestsCompleted = 0;
  let totalTokens = 0;
  let totalDuration = 0;

  try {
    const shards = buildSourceShards(source);
    setAgentState("retriever", "working");
    setAgentLoading("retriever", "正在定位关键证据", shards.length > 1 ? `检索员正在并行处理 ${shards.length} 个片段。` : "检索员正在逐行提取事实、观点与行动线索。");
    const retrievalResults = await mapLimit(shards, 3, async (shard, index) => {
      const shardSource = numberedSource(shard);
      const result = await callModel({
        apiKey, baseUrl, model,
        messages: buildMessages("retriever", shardSource, traces, facts),
        onDelta: (delta) => appendStreamText(`\n[片段 ${index + 1}] ${delta}`),
        signal: controller.signal
      });
      requestsCompleted += 1;
      totalTokens += result.tokens;
      totalDuration += result.durationMs;
      state.liveTokens = totalTokens;
      updateLiveMetrics();
      const trace = {
        id: `retriever-${index + 1}`,
        agentId: "retriever",
        role: `检索员 · 片段 ${index + 1}`,
        subtitle: `定位第 ${shard[0]?.id || ""}–${shard.at(-1)?.id || ""} 行`,
        output: result.content,
        durationMs: result.durationMs,
        tokens: result.tokens,
        estimated: result.estimatedTokens
      };
      traces.push(trace);
      return result.content;
    });
    facts.retrieval = retrievalResults.join("\n\n");
    setAgentState("retriever", "done");

    const runRole = async (agentId) => {
      setAgentState(agentId, "working");
      setAgentLoading(agentId, `${ROLE_DEFINITIONS.find((role) => role.id === agentId).name}正在工作`, ROLE_DEFINITIONS.find((role) => role.id === agentId).name === "总结员" ? "正在整理共识、分歧与引用。" : ROLE_DEFINITIONS.find((role) => role.id === agentId).name === "任务拆解员" ? "正在建立行动项、负责人和期限。" : "正在独立核对事实、冲突与缺失字段。");
      const result = await callModel({
        apiKey, baseUrl, model,
        messages: buildMessages(agentId, fullNumberedSource, traces, facts),
        onDelta: (delta) => appendStreamText(delta),
        signal: controller.signal
      });
      requestsCompleted += 1;
      totalTokens += result.tokens;
      totalDuration += result.durationMs;
      state.liveTokens = totalTokens;
      updateLiveMetrics();
      const trace = {
        id: `${agentId}-${Date.now()}`,
        agentId,
        role: ROLE_DEFINITIONS.find((role) => role.id === agentId).name,
        subtitle: traceSubtitle(agentId, result.content, facts),
        output: result.content,
        durationMs: result.durationMs,
        tokens: result.tokens,
        estimated: result.estimatedTokens
      };
      traces.push(trace);
      facts[agentId === "summarizer" ? "summary" : agentId === "tasker" ? "tasks" : "final"] = result.content;
      setAgentState(agentId, "done");
      return result.content;
    };

    const summaryOutput = await runRole("summarizer");
    const taskOutput = await runRole("tasker");
    const finalOutput = await runRole("reviewer");
    const finalJson = extractJson(finalOutput);
    const summaryJson = extractJson(summaryOutput) || {};
    const taskJson = extractJson(taskOutput) || {};
    const conflictJson = extractJson(summaryOutput) || {};
    const result = normalizeApiResult(finalJson, summaryJson, taskJson, conflictJson, traces, source, {
      durationMs: totalDuration,
      tokens: totalTokens,
      estimated: traces.some((trace) => trace.estimated),
      requests: requestsCompleted
    });
    setLoadingUi(false);
    renderResult(result, "api");
    showToast("模型协作完成，引用、分歧和行动已汇总。");
  } catch (error) {
    let message = error?.name === "AbortError" ? "请求超时，请检查网络后重试。" : error?.message || "请求失败，请稍后重试。";
    if (error instanceof TypeError) message = "网络请求失败。请确认 Base URL 可访问，并允许浏览器跨域调用该接口。";
    showErrorState(`${message} 已完成 ${requestsCompleted} 个角色请求。`, traces);
    showToast("生成没有完成，请检查配置后重试。", "error", 4200);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function runLocalGeneration(source) {
  setLoadingUi(true);
  resetAgentPipeline();
  const started = performance.now();
  let tokens = 0;
  try {
    for (const agent of ROLE_DEFINITIONS) {
      setAgentState(agent.id, "working");
      setAgentLoading(agent.id,
        agent.id === "retriever" ? "正在定位原文证据" : agent.id === "summarizer" ? "正在结构化纪要" : agent.id === "tasker" ? "正在提取行动项" : "正在进行质量检查",
        agent.id === "retriever" ? "按行建立事实、发言人与行动线索索引。" : agent.id === "summarizer" ? "按当前模板汇聚结论、分歧和引用。" : agent.id === "tasker" ? "识别负责人、截止时间与置信度。" : "检查缺失字段、引用和分歧。"
      );
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      tokens += Math.round(estimateTokens(source) * (agent.id === "retriever" ? 0.4 : 0.22));
      state.liveTokens = tokens;
      updateLiveMetrics();
      setAgentState(agent.id, "done");
    }
    const result = parseMeetingSource(source);
    result.metrics.durationMs = performance.now() - started;
    result.metrics.tokens = tokens;
    setLoadingUi(false);
    renderResult(result, "local");
    showToast("本地协作完成。点击 S 编号即可回到原文。");
  } catch (error) {
    console.error(error);
    showErrorState("本地分析未能完成，请刷新页面后重试。");
  }
}

function startGeneration(forceLocal = false) {
  if (state.isRunning) return;
  const rawSource = elements.sourceText.value.trim();
  if (!rawSource) {
    showToast("请先粘贴会议原文或导入文稿。", "error");
    elements.sourceText.focus();
    return;
  }
  if (rawSource.length < 10) {
    showToast("原文内容过短，请至少输入 10 个字符。", "error");
    elements.sourceText.focus();
    return;
  }
  const source = rawSource.slice(0, HARD_CHAR_LIMIT);
  state.lastSource = source;
  state.template = elements.templateSelect.value;
  state.sourceBlocks = getSourceBlocks(source);
  if (rawSource.length > HARD_CHAR_LIMIT) showToast(`原文超过 ${HARD_CHAR_LIMIT.toLocaleString("zh-CN")} 字，本次处理前 ${HARD_CHAR_LIMIT.toLocaleString("zh-CN")} 字。`, "error", 4500);

  if (forceLocal || state.engineMode !== "api") {
    runLocalGeneration(source);
    return;
  }
  if (!elements.apiKey.value.trim()) {
    showToast("当前选择模型 API，请填写 Key，或切换回本地协作。", "error", 4200);
    elements.apiConfigGroup.hidden = false;
    elements.apiKey.focus();
    return;
  }
  runApiGeneration(source);
}

async function rerunAgent(index) {
  const trace = state.result?.traces?.[index];
  if (!trace) return;
  const button = elements.traceList.querySelector(`[data-rerun-index="${index}"]`);
  const input = elements.traceList.querySelector(`[data-rerun-instruction="${index}"]`);
  const extraInstruction = input?.value.trim() || "";
  if (button) {
    button.disabled = true;
    button.textContent = "重跑中…";
  }
  try {
    if (state.lastMode === "local") {
      const regenerated = parseMeetingSource(state.lastSource);
      const replacement = regenerated.traces.find((item) => item.agentId === trace.agentId) || regenerated.traces[0];
      trace.output = `${replacement.output}${extraInstruction ? `\n\n补充要求：${extraInstruction}` : ""}`;
      trace.durationMs = replacement.durationMs;
      trace.tokens = replacement.tokens;
      renderTrace(state.result.traces);
      showToast("该角色的本地结果已更新。");
      return;
    }
    if (!elements.apiKey.value.trim()) throw new Error("模型 API 需要先填写 Key。");
    const facts = buildFactsFromTraces(state.result.traces);
    const source = numberedSource(getSourceBlocks(state.lastSource));
    const result = await callModel({
      apiKey: elements.apiKey.value.trim(),
      baseUrl: normalizeBaseUrl(elements.baseUrl.value),
      model: elements.modelName.value.trim(),
      messages: buildMessages(trace.agentId, source, state.result.traces, facts, extraInstruction),
      onDelta: () => {},
      signal: new AbortController().signal
    });
    trace.output = result.content;
    trace.durationMs = result.durationMs;
    trace.tokens = result.tokens;
    trace.subtitle = `${trace.subtitle} · 已单独重跑`;
    renderTrace(state.result.traces);
    showToast("该角色的中间结果已重跑。最终结果可按需再次修订。");
  } catch (error) {
    showToast(error.message || "单步重跑失败。", "error");
  }
}

async function reviseResult() {
  if (!state.result) return;
  if (state.lastMode === "local") {
    const regenerated = parseMeetingSource(state.lastSource);
    regenerated.uncertainties.push({ id: `U${regenerated.uncertainties.length + 1}`, text: "本地模式已完成第二次规则核验；深度自动修订需切换模型 API。", confidence: "inferred", sourceIds: [] });
    renderResult(regenerated, "local");
    showToast("本地结果已重新核验。");
    return;
  }
  if (!elements.apiKey.value.trim()) {
    showToast("自动修订需要模型 API Key。", "error");
    return;
  }
  elements.reviseResultBtn.disabled = true;
  elements.reviseResultBtn.textContent = "修订中…";
  try {
    const facts = buildFactsFromTraces(state.result.traces);
    const source = numberedSource(getSourceBlocks(state.lastSource));
    const revisionRequest = `请根据检查意见修订：${state.result.uncertainties.map((item) => item.text || item).join("；")}。不要删除正确内容。`;
    const summary = await callModel({ apiKey: elements.apiKey.value.trim(), baseUrl: normalizeBaseUrl(elements.baseUrl.value), model: elements.modelName.value.trim(), messages: buildMessages("summarizer", source, state.result.traces, facts, revisionRequest), onDelta: () => {}, signal: new AbortController().signal });
    facts.summary = summary.content;
    const tasker = await callModel({ apiKey: elements.apiKey.value.trim(), baseUrl: normalizeBaseUrl(elements.baseUrl.value), model: elements.modelName.value.trim(), messages: buildMessages("tasker", source, state.result.traces, facts, revisionRequest), onDelta: () => {}, signal: new AbortController().signal });
    facts.tasks = tasker.content;
    const reviewer = await callModel({ apiKey: elements.apiKey.value.trim(), baseUrl: normalizeBaseUrl(elements.baseUrl.value), model: elements.modelName.value.trim(), messages: buildMessages("reviewer", source, state.result.traces, facts, revisionRequest), onDelta: () => {}, signal: new AbortController().signal });
    const revised = normalizeApiResult(extractJson(reviewer.content), extractJson(summary.content) || {}, extractJson(tasker.content) || {}, {}, state.result.traces, state.lastSource, state.result.metrics);
    renderResult(revised, "api");
    showToast("已按检查意见完成修订。");
  } catch (error) {
    showToast(error.message || "自动修订失败。", "error");
  } finally {
    elements.reviseResultBtn.textContent = "按检查意见修订";
  }
}

function clearWorkspace() {
  if (state.isRunning) return;
  elements.sourceText.value = "";
  elements.fileInput.value = "";
  elements.fileName.textContent = "未选择文件";
  state.result = null;
  state.hasResult = false;
  state.lastSource = "";
  state.sourceBlocks = [];
  state.liveTokens = 0;
  resetAgentPipeline();
  showEmptyState();
  updateCharUi();
  elements.metricCitations.textContent = "0";
  elements.metricTasks.textContent = "0";
  elements.exportSessionBtn.disabled = true;
  elements.sourceText.focus();
  showToast("当前会话已清空。");
}

function parseSrtOrVtt(text) {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => {
      const value = line.trim();
      return value && value !== "WEBVTT" && !/^\d+$/.test(value) && !value.includes("-->");
    })
    .map((line) => line.replace(/<[^>]+>/g, "").trim())
    .filter((line, index, list) => line && line !== list[index - 1])
    .join("\n");
}

async function extractDocxText(file) {
  if (!("DecompressionStream" in window)) throw new Error("当前浏览器不支持 DOCX 浏览器端解析，请另存为 TXT 或 Markdown。");
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error("无法识别 DOCX 文件结构。");
  const entryCount = view.getUint16(eocd + 10, true);
  let centralOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");
  for (let i = 0; i < entryCount; i += 1) {
    if (view.getUint32(centralOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(centralOffset + 10, true);
    const compressedSize = view.getUint32(centralOffset + 20, true);
    const nameLength = view.getUint16(centralOffset + 28, true);
    const extraLength = view.getUint16(centralOffset + 30, true);
    const commentLength = view.getUint16(centralOffset + 32, true);
    const localOffset = view.getUint32(centralOffset + 42, true);
    const name = decoder.decode(bytes.slice(centralOffset + 46, centralOffset + 46 + nameLength));
    if (name === "word/document.xml") {
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.slice(dataStart, dataStart + compressedSize);
      let xmlBytes = compressed;
      if (method === 8) {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error(`DOCX 使用了不支持的压缩方式：${method}`);
      }
      const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), "application/xml");
      return Array.from(xml.getElementsByTagNameNS("*", "p"))
        .map((paragraph) => {
          let value = "";
          paragraph.querySelectorAll("*").forEach((node) => {
            if (node.localName === "t") value += node.textContent || "";
            if (node.localName === "tab") value += "\t";
            if (node.localName === "br") value += "\n";
          });
          return value.trim();
        })
        .filter(Boolean)
        .join("\n");
    }
    centralOffset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error("DOCX 中没有找到正文内容。");
}

async function handleFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    showToast("文件超过 5 MB，请压缩后重试。", "error");
    return;
  }
  const extension = file.name.toLowerCase().split(".").pop();
  if (!["txt", "md", "docx", "srt", "vtt"].includes(extension)) {
    showToast("仅支持 TXT、Markdown、DOCX、SRT 和 VTT 文件。", "error");
    elements.fileInput.value = "";
    return;
  }
  try {
    let text = "";
    if (extension === "docx") text = await extractDocxText(file);
    else {
      const raw = await file.text();
      text = extension === "srt" || extension === "vtt" ? parseSrtOrVtt(raw) : raw;
    }
    if (!text.trim()) throw new Error("文件中没有可读取的文本。");
    setSourceText(text, file.name);
    showToast(`已导入 ${file.name}。`);
  } catch (error) {
    showToast(error.message || "文件读取失败。", "error", 4500);
  }
}

function openSidebar() {
  elements.sidebar.classList.add("open");
  document.body.style.overflow = "hidden";
  window.setTimeout(() => elements.closeSidebarBtn.focus(), 50);
}

function closeSidebar() {
  elements.sidebar.classList.remove("open");
  document.body.style.overflow = "";
}

function recoverAfterError() {
  if (state.lastSource) elements.sourceText.value = state.lastSource;
  updateCharUi();
  resetAgentPipeline();
  showEmptyState();
}

function isElement(target, selector) {
  return target instanceof Element && target.closest(selector);
}

function bindEvents() {
  elements.mobileMenuBtn.addEventListener("click", openSidebar);
  elements.closeSidebarBtn.addEventListener("click", closeSidebar);
  elements.sidebarOverlay.addEventListener("click", closeSidebar);
  elements.engineModeInputs.forEach((input) => input.addEventListener("change", () => input.checked && setEngineMode(input.value)));
  elements.toggleKeyBtn.addEventListener("click", () => {
    const revealed = elements.apiKey.type === "text";
    elements.apiKey.type = revealed ? "password" : "text";
    elements.toggleKeyBtn.classList.toggle("revealed", !revealed);
    elements.toggleKeyBtn.setAttribute("aria-label", revealed ? "显示 API Key" : "隐藏 API Key");
  });
  elements.apiKey.addEventListener("input", updateModeUi);
  elements.savePresetBtn.addEventListener("click", saveCurrentPreset);
  elements.deletePresetBtn.addEventListener("click", deleteSelectedPreset);
  elements.presetSelect.addEventListener("change", applySelectedPreset);
  elements.roleProfiles.forEach((select) => select.addEventListener("change", () => {
    const role = select.dataset.roleProfile;
    state.agentConfigs[role].profile = select.value;
    updateRoleLabels();
  }));
  elements.roleInstructions.forEach((input) => input.addEventListener("input", () => {
    state.agentConfigs[input.dataset.roleInstruction].instruction = input.value;
  }));
  elements.showTrace.addEventListener("change", () => {
    if (!state.hasResult) return;
    elements.traceTabBtn.hidden = !elements.showTrace.checked;
    if (!elements.showTrace.checked && state.activeTab === "trace") selectTab("summary");
  });
  elements.templateSelect.addEventListener("change", () => { state.template = elements.templateSelect.value; });
  elements.sourceText.addEventListener("input", updateCharUi);
  elements.sourceText.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      startGeneration(false);
    }
  });
  elements.loadSampleBtn.addEventListener("click", () => {
    setSourceText(SAMPLE_TEXT, "示例_课程项目评审会.txt");
    showToast("示例已载入。");
  });
  const focusWorkspaceInput = () => {
    const inputPanel = elements.sourceText.closest(".input-panel");
    inputPanel?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    window.setTimeout(() => elements.sourceText.focus(), 260);
    elements.sourceText.closest(".source-wrap")?.classList.add("attention-pulse");
    window.setTimeout(() => {
      elements.sourceText.closest(".source-wrap")?.classList.remove("attention-pulse");
    }, 1200);
  };
  elements.heroStartBtn.addEventListener("click", focusWorkspaceInput);
  elements.heroSampleBtn.addEventListener("click", () => {
    setSourceText(SAMPLE_TEXT, "示例_课程项目评审会.txt");
    showToast("示例已载入，可以开始协作。");
    focusWorkspaceInput();
  });
  elements.clearBtn.addEventListener("click", clearWorkspace);
  elements.generateBtn.addEventListener("click", () => startGeneration(false));
  elements.emptyDemoBtn.addEventListener("click", () => {
    elements.templateSelect.value = "review";
    state.template = "review";
    setSourceText(SAMPLE_TEXT, "示例_课程项目评审会.txt");
    startGeneration(true);
  });
  elements.retryBtn.addEventListener("click", () => { recoverAfterError(); startGeneration(false); });
  elements.useDemoBtn.addEventListener("click", () => { setEngineMode("local", false); recoverAfterError(); startGeneration(true); });
  elements.fileInput.addEventListener("change", () => handleFile(elements.fileInput.files?.[0]));
  ["dragenter", "dragover"].forEach((name) => elements.dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    if (!state.isRunning) elements.dropZone.classList.add("dragging");
  }));
  ["dragleave", "drop"].forEach((name) => elements.dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("dragging");
  }));
  elements.dropZone.addEventListener("drop", (event) => { if (!state.isRunning) handleFile(event.dataTransfer?.files?.[0]); });
  document.querySelectorAll(".result-tab").forEach((button) => button.addEventListener("click", () => selectTab(button.dataset.tab)));
  elements.copyResultBtn.addEventListener("click", () => {
    if (state.activeTab === "trace") copyText(state.result.traces.map((trace) => `【${trace.role}】\n${trace.output}`).join("\n\n"), "协作过程已复制。");
    else copyText(makeResultMarkdown(), "完整结果已复制。");
  });
  elements.copySummaryBtn.addEventListener("click", () => copyText(makeResultMarkdown(), "完整结果已复制。"));
  elements.downloadResultBtn.addEventListener("click", downloadMarkdown);
  elements.copyTasksBtn.addEventListener("click", () => copyText(buildTaskText(), "待办清单已复制。"));
  elements.resetTodosBtn.addEventListener("click", () => {
    state.result.tasks.forEach((task) => { task.completed = false; });
    renderTodoList();
    showToast("完成进度已重置。");
  });
  elements.addTaskBtn.addEventListener("click", () => openTaskEditor());
  elements.exportCsvBtn.addEventListener("click", () => {
    downloadBlob(new Blob([buildCSV()], { type: "text/csv;charset=utf-8" }), "待办清单.csv");
    showToast("CSV 已开始下载。");
  });
  elements.exportIcsBtn.addEventListener("click", () => {
    downloadBlob(new Blob([buildICS()], { type: "text/calendar;charset=utf-8" }), "待办提醒.ics");
    showToast("日历文件已开始下载。");
  });
  elements.exportSessionBtn.addEventListener("click", exportSessionPackage);
  document.querySelectorAll("[data-todo-filter]").forEach((button) => button.addEventListener("click", () => {
    state.todoFilter = button.dataset.todoFilter;
    document.querySelectorAll("[data-todo-filter]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    renderTodoList();
  }));
  elements.todoOwnerFilter.addEventListener("change", () => {
    state.todoOwner = elements.todoOwnerFilter.value;
    renderTodoList();
  });
  elements.todoSortSelect.addEventListener("change", () => {
    state.todoSort = elements.todoSortSelect.value;
    renderTodoList();
    showToast(`已经确定的行动已按${elements.todoSortSelect.selectedOptions[0]?.textContent || "时间与优先级"}排序。`, "success", 1800);
  });
  elements.todoList.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit-task]");
    if (edit) openTaskEditor(Number(edit.dataset.editTask));
    const remove = event.target.closest("[data-delete-task]");
    if (remove) removeTask(Number(remove.dataset.deleteTask));
    const save = event.target.closest("[data-save-inline-task]");
    if (save) saveInlineTask(Number(save.dataset.saveInlineTask));
    const cancel = event.target.closest("[data-cancel-inline-task]");
    if (cancel) {
      state.taskEditingIndex = null;
      renderTodoList();
    }
  });
  elements.taskForm.addEventListener("submit", saveTaskFromDialog);
  elements.closeTaskDialogBtn.addEventListener("click", () => closeDialog(elements.taskDialog));
  elements.cancelTaskDialogBtn.addEventListener("click", () => closeDialog(elements.taskDialog));
  elements.closeSourceDialogBtn.addEventListener("click", () => closeDialog(elements.sourceDialog));
  elements.sourceDialogDoneBtn.addEventListener("click", () => closeDialog(elements.sourceDialog));
  elements.openGuideBtn.addEventListener("click", () => {
    state.dialogOpener = document.activeElement;
    elements.guideDialog.showModal();
    elements.closeGuideDialogBtn.focus();
  });
  elements.closeGuideDialogBtn.addEventListener("click", () => closeDialog(elements.guideDialog));
  elements.guideDialogDoneBtn.addEventListener("click", () => closeDialog(elements.guideDialog));
  elements.addEvidenceBtn.addEventListener("click", () => openResolutionDialog(null));
  elements.resolutionForm.addEventListener("submit", saveResolution);
  elements.closeResolutionDialogBtn.addEventListener("click", () => closeDialog(elements.resolutionDialog));
  elements.cancelResolutionDialogBtn.addEventListener("click", () => closeDialog(elements.resolutionDialog));
  elements.reviseResultBtn.addEventListener("click", reviseResult);
  elements.traceList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-rerun-index]");
    if (button) rerunAgent(Number(button.dataset.rerunIndex));
  });
  document.addEventListener("click", (event) => {
    const citation = event.target.closest("[data-source-id]");
    if (citation) {
      event.preventDefault();
      openSourceEvidence(citation.dataset.sourceId, citation.closest(".uncertainty-item")?.textContent || "");
    }
    const uncertainty = event.target.closest(".uncertainty-item");
    if (uncertainty && !citation) openSourceEvidence(uncertainty.dataset.sourceId || "", uncertainty.textContent || "");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && elements.sidebar.classList.contains("open")) closeSidebar();
    const uncertainty = event.target.closest?.(".uncertainty-item");
    if (uncertainty && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openSourceEvidence(uncertainty.dataset.sourceId || "", uncertainty.textContent || "");
    }
  });
  const media = window.matchMedia("(min-width: 1181px)");
  media.addEventListener("change", (event) => {
    if (event.matches) closeSidebar();
  });
}

function init() {
  bindEvents();
  loadPresets();
  updateRoleLabels();
  setEngineMode("local", false);
  updateCharUi();
  resetAgentPipeline();
  state.sourceBlocks = [];
  window.addEventListener("error", (event) => {
    if (state.isRunning) showErrorState(`页面脚本发生异常：${event.message || "未知错误"}`);
  });
}

init();
