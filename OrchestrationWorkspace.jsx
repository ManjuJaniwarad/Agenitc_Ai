import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Workflow,
  Play,
  Square,
  RotateCcw,
  ArrowLeft,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  SkipForward,
  FileCode,
  Copy,
  Check,
  Download,
  Terminal,
  Eye,
  AlertTriangle,
  BookOpen,
  History
} from 'lucide-react';
import { copyToClipboard } from '../utils/clipboard.js';

const AVAILABLE_SOURCES = ['OpenAlex', 'arXiv', 'Semantic Scholar', 'Crossref'];
const ACTIVE_ORCHESTRATION_STORAGE_KEY = 'rs_active_orchestration_id';

const RUNNING_EXECUTION_STATUSES = [
  'INITIALIZING',
  'DISCOVERY_RUNNING',
  'DISCOVERY_VALIDATION',
  'ANALYSIS_RUNNING',
  'ANALYSIS_VALIDATION',
  'GAP_ANALYSIS_RUNNING',
  'FINAL_VALIDATION'
];

function getStageVisual(status) {
  switch (status) {
    case 'Running':
      return {
        label: 'Running',
        cardBorder: 'border-[#176B50] bg-[#F4FAF6]',
        iconWrap: 'bg-[#176B50] text-white',
        statusText: 'text-[#176B50]',
        Icon: Loader2,
        spin: true
      };
    case 'Completed':
      return {
        label: 'Completed',
        cardBorder: 'border-[#B8D7C4] bg-white',
        iconWrap: 'bg-[#123D32] text-white',
        statusText: 'text-[#123D32]',
        Icon: CheckCircle2,
        spin: false
      };
    case 'Interrupted':
      return {
        label: 'Interrupted',
        cardBorder: 'border-amber-300 bg-amber-50/60',
        iconWrap: 'bg-amber-600 text-white',
        statusText: 'text-amber-800',
        Icon: AlertTriangle,
        spin: false
      };
    case 'Failed':
      return {
        label: 'Failed',
        cardBorder: 'border-red-300 bg-red-50/50',
        iconWrap: 'bg-red-700 text-white',
        statusText: 'text-red-700',
        Icon: XCircle,
        spin: false
      };
    case 'Skipped':
      return {
        label: 'Skipped',
        cardBorder: 'border-amber-200 bg-amber-50/40',
        iconWrap: 'bg-amber-600 text-white',
        statusText: 'text-amber-800',
        Icon: SkipForward,
        spin: false
      };
    default:
      return {
        label: 'Waiting',
        cardBorder: 'border-[#D7E8DC] bg-white',
        iconWrap: 'bg-[#E8F1EA] text-[#355A4B]',
        statusText: 'text-[#557063]',
        Icon: Clock,
        spin: false
      };
  }
}

function getLogLevelStyle(status) {
  if (status === 'completed') return 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (status === 'failed') return 'text-red-700 bg-red-50 border-red-200';
  if (status === 'warning' || status === 'cancelled') return 'text-amber-800 bg-amber-50 border-amber-200';
  if (status === 'running' || status === 'started') return 'text-[#123D32] bg-[#E8F1EA] border-[#C5DEC9]';
  return 'text-[#355A4B] bg-[#F8FAF9] border-[#D7E8DC]';
}

function formatTime(isoString) {
  if (!isoString) return '—';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return isoString;
  }
}

function saveActiveExecutionId(execId) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (execId) localStorage.setItem(ACTIVE_ORCHESTRATION_STORAGE_KEY, execId);
      else localStorage.removeItem(ACTIVE_ORCHESTRATION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota issues
  }
}

function loadActiveExecutionId() {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(ACTIVE_ORCHESTRATION_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
  return null;
}

export default function OrchestrationWorkspace({
  initialTopic = '',
  initialQuestion = '',
  onReturnToDiscovery,
  onOpenReportInModule3,
  showToast = () => {}
}) {
  const [researchTopic, setResearchTopic] = useState(initialTopic);
  const [researchQuestion, setResearchQuestion] = useState(initialQuestion);
  const [papersRequired, setPapersRequired] = useState(5);
  const [yearStart, setYearStart] = useState(2019);
  const [yearEnd, setYearEnd] = useState(2026);
  const [preferredSources, setPreferredSources] = useState(['OpenAlex', 'arXiv', 'Semantic Scholar', 'Crossref']);
  const [maxRetries, setMaxRetries] = useState(2);

  const [executionId, setExecutionId] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [logs, setLogs] = useState([]);
  const [resultData, setResultData] = useState(null);
  const [recentExecutions, setRecentExecutions] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requestError, setRequestError] = useState(null);
  const [activeOutputTab, setActiveOutputTab] = useState('output1');
  const [copiedJson, setCopiedJson] = useState(false);

  const eventSourceRef = useRef(null);
  const pollTimerRef = useRef(null);

  const closeStream = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => closeStream();
  }, [closeStream]);

  const refreshRecentExecutions = useCallback(async () => {
    try {
      const res = await fetch('/api/orchestrator/executions');
      if (!res.ok) return [];
      const data = await res.json();
      if (data?.success && Array.isArray(data.executions)) {
        setRecentExecutions(data.executions);
        return data.executions;
      }
    } catch {
      // Non-fatal
    }
    return [];
  }, []);

  const fetchExecutionResult = useCallback(async (execId) => {
    try {
      const res = await fetch(`/api/orchestrator/${encodeURIComponent(execId)}/result`);
      if (!res.ok) return;
      const payload = await res.json();
      if (payload?.success && payload?.result) {
        setResultData(payload.result);
        if (payload.result.output3?.finalReport) {
          setActiveOutputTab('output3');
        } else if (payload.result.output2) {
          setActiveOutputTab('output2');
        } else if (payload.result.output1) {
          setActiveOutputTab('output1');
        }
      }
    } catch {
      // Non-fatal fallback; status polling continues if active
    }
  }, []);

  const fetchSnapshotAndLogs = useCallback(async (execId) => {
    try {
      const [statusRes, logsRes] = await Promise.all([
        fetch(`/api/orchestrator/${encodeURIComponent(execId)}/status`),
        fetch(`/api/orchestrator/${encodeURIComponent(execId)}/logs`)
      ]);
      if (statusRes.ok) {
        const statusJson = await statusRes.json();
        if (statusJson?.state) {
          setSnapshot(statusJson.state);
          if (['COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED'].includes(statusJson.state.executionStatus)) {
            await fetchExecutionResult(execId);
            closeStream();
            refreshRecentExecutions();
          }
          return statusJson.state;
        }
      }
      if (logsRes.ok) {
        const logsJson = await logsRes.json();
        if (Array.isArray(logsJson?.logs)) {
          setLogs(logsJson.logs);
        }
      }
    } catch {
      // Transient network poll errors ignored while stream or next poll recovers
    }
    return null;
  }, [closeStream, fetchExecutionResult, refreshRecentExecutions]);

  const attachLiveUpdates = useCallback((execId) => {
    closeStream();

    if (typeof EventSource !== 'undefined') {
      const source = new EventSource(`/api/orchestrator/${encodeURIComponent(execId)}/stream`);
      eventSourceRef.current = source;

      source.addEventListener('snapshot', (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.snapshot) setSnapshot(data.snapshot);
          if (Array.isArray(data.logs)) setLogs(data.logs);
        } catch {}
      });

      source.addEventListener('state', (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.snapshot) setSnapshot(data.snapshot);
        } catch {}
      });

      source.addEventListener('log', (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.snapshot) setSnapshot(data.snapshot);
          if (data.latestLog) {
            setLogs((prev) => {
              if (prev.some((item) => item.id === data.latestLog.id)) return prev;
              return [...prev, data.latestLog];
            });
          }
        } catch {}
      });

      source.addEventListener('done', async () => {
        await fetchSnapshotAndLogs(execId);
        await fetchExecutionResult(execId);
        await refreshRecentExecutions();
        closeStream();
      });

      source.onerror = () => {
        if (eventSourceRef.current) {
          eventSourceRef.current.close();
          eventSourceRef.current = null;
        }
        if (!pollTimerRef.current) {
          pollTimerRef.current = setInterval(() => {
            fetchSnapshotAndLogs(execId);
          }, 1200);
        }
      };
    } else {
      pollTimerRef.current = setInterval(() => {
        fetchSnapshotAndLogs(execId);
      }, 1200);
    }
  }, [closeStream, fetchExecutionResult, fetchSnapshotAndLogs, refreshRecentExecutions]);

  const loadPersistedExecution = useCallback(async (execId) => {
    if (!execId) return;
    closeStream();
    setRequestError(null);
    setExecutionId(execId);
    saveActiveExecutionId(execId);

    const [statusRes, logsRes] = await Promise.all([
      fetch(`/api/orchestrator/${encodeURIComponent(execId)}/status`),
      fetch(`/api/orchestrator/${encodeURIComponent(execId)}/logs`)
    ]);

    if (!statusRes.ok) {
      saveActiveExecutionId(null);
      setExecutionId(null);
      return;
    }

    const statusJson = await statusRes.json();
    const state = statusJson?.state || null;
    if (!state) return;

    setSnapshot(state);
    if (state.researchTopic) setResearchTopic(state.researchTopic);
    if (state.researchQuestion !== undefined) setResearchQuestion(state.researchQuestion || '');

    if (logsRes.ok) {
      const logsJson = await logsRes.json();
      if (Array.isArray(logsJson?.logs)) {
        setLogs(logsJson.logs);
      }
    }

    await fetchExecutionResult(execId);

    if (RUNNING_EXECUTION_STATUSES.includes(state.executionStatus)) {
      attachLiveUpdates(execId);
    }
  }, [attachLiveUpdates, closeStream, fetchExecutionResult]);

  // Hydrate persisted orchestration execution on mount / page refresh
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const executions = await refreshRecentExecutions();
      if (cancelled) return;
      const savedExecId = loadActiveExecutionId();
      const targetId = savedExecId && executions.some(e => e.executionId === savedExecId)
        ? savedExecId
        : (executions.find(e => e.executionStatus === 'INTERRUPTED' || RUNNING_EXECUTION_STATUSES.includes(e.executionStatus))?.executionId || executions[0]?.executionId || null);

      if (targetId) {
        await loadPersistedExecution(targetId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadPersistedExecution, refreshRecentExecutions]);

  // Intermediate outputs fetch whenever snapshot reports new output flags
  useEffect(() => {
    if (!executionId || !snapshot) return;
    if (snapshot.hasOutput1 || snapshot.hasOutput2 || snapshot.hasOutput3) {
      fetchExecutionResult(executionId);
    }
  }, [executionId, snapshot?.hasOutput1, snapshot?.hasOutput2, snapshot?.hasOutput3, fetchExecutionResult]);

  const toggleSource = (srcName) => {
    setPreferredSources((prev) => {
      if (prev.includes(srcName)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== srcName);
      }
      return [...prev, srcName];
    });
  };

  const handleStartOrchestration = async (e) => {
    if (e) e.preventDefault();
    const cleanedTopic = researchTopic.trim();
    if (cleanedTopic.length < 2) {
      setRequestError('Enter a research topic of at least 2 characters before starting.');
      showToast('Enter a valid research topic.', 'warning');
      return;
    }

    setRequestError(null);
    setIsSubmitting(true);
    setResultData(null);
    setLogs([]);
    setSnapshot(null);

    try {
      const res = await fetch('/api/orchestrator/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          researchTopic: cleanedTopic,
          researchQuestion: researchQuestion.trim(),
          maxRetries: Number(maxRetries),
          preferences: {
            papersRequired: Number(papersRequired),
            yearRange: [Number(yearStart), Number(yearEnd)],
            preferredSources
          }
        })
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        const errMsg = data?.details?.join(' ') || data?.error || 'Failed to start orchestration.';
        setRequestError(errMsg);
        showToast(errMsg, 'error');
        return;
      }

      setExecutionId(data.executionId);
      saveActiveExecutionId(data.executionId);
      setSnapshot(data.state);
      attachLiveUpdates(data.executionId);
      refreshRecentExecutions();
      showToast('Orchestration pipeline started.', 'success');
    } catch (err) {
      setRequestError(err.message);
      showToast(`Orchestration start error: ${err.message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelExecution = async () => {
    if (!executionId) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/orchestrator/${encodeURIComponent(executionId)}/cancel`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error || 'Unable to cancel execution.', 'error');
        return;
      }
      if (data?.state) setSnapshot(data.state);
      await fetchSnapshotAndLogs(executionId);
      showToast('Cancellation signal sent to orchestrator.', 'info');
    } catch (err) {
      showToast(`Cancel error: ${err.message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResumeOrRetryExecution = async () => {
    if (!executionId) return;
    setRequestError(null);
    setIsSubmitting(true);
    const isInterrupted = snapshot?.executionStatus === 'INTERRUPTED';
    const endpoint = isInterrupted
      ? `/api/orchestrator/${encodeURIComponent(executionId)}/resume`
      : `/api/orchestrator/${encodeURIComponent(executionId)}/retry`;

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoRetry: false })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        const errMsg = data?.error || 'Resume rejected.';
        setRequestError(errMsg);
        showToast(errMsg, 'error');
        return;
      }
      setSnapshot(data.state);
      attachLiveUpdates(executionId);
      refreshRecentExecutions();
      showToast(
        isInterrupted
          ? 'Resuming interrupted execution from last safely completed stage.'
          : `Resuming execution from ${snapshot?.failedStage || 'failed stage'}.`,
        'success'
      );
    } catch (err) {
      showToast(`Resume error: ${err.message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executionStatus = snapshot?.executionStatus || 'IDLE';
  const isRunning = RUNNING_EXECUTION_STATUSES.includes(executionStatus);

  const canResumeInterrupted = executionStatus === 'INTERRUPTED';
  const canRetryFailed =
    executionStatus === 'FAILED' &&
    Boolean(snapshot?.errorDetails?.recoverable) &&
    (snapshot?.retryCount ?? 0) < (snapshot?.maxRetries ?? 0);
  const canResumeOrRetry = canResumeInterrupted || canRetryFailed;

  const stageResults = snapshot?.stageResults || {
    discovery: { status: 'Waiting' },
    analysis: { status: 'Waiting' },
    gapAnalysis: { status: 'Waiting' },
    finalValidation: { status: 'Waiting' }
  };

  const pipelineNodes = [
    {
      key: 'discovery',
      title: 'Discovery Agent',
      subtitle: 'Module 1 — Federated Academic Discovery & Ranking',
      data: stageResults.discovery,
      metric:
        stageResults.discovery?.paperCount > 0
          ? `${stageResults.discovery.paperCount} paper(s) retrieved`
          : null
    },
    {
      key: 'analysis',
      title: 'Analysis Agent',
      subtitle: 'Module 2 — PDF Extraction & Claim Grounding',
      data: stageResults.analysis,
      metric:
        stageResults.analysis?.analyzedCount > 0
          ? `${stageResults.analysis.analyzedCount} analyzed (${stageResults.analysis.fullTextCount || 0} full-text)`
          : null
    },
    {
      key: 'gapAnalysis',
      title: 'Research Gap Agent',
      subtitle: 'Module 3 — TF-IDF Clustering & Tension Detection',
      data: stageResults.gapAnalysis,
      metric:
        stageResults.gapAnalysis?.gapCount !== undefined && stageResults.gapAnalysis?.status === 'Completed'
          ? `${stageResults.gapAnalysis.gapCount} gap(s) · ${stageResults.gapAnalysis.sufficiencyLevel || 'evaluated'}`
          : null
    },
    {
      key: 'finalValidation',
      title: 'Final Research Report',
      subtitle: 'Output 3 Validation Gate & Traceability Verification',
      data: stageResults.finalValidation,
      metric: stageResults.finalValidation?.valid ? 'Schema v3.0.0 verified' : null
    }
  ];

  const previewJsonObj =
    activeOutputTab === 'output1'
      ? resultData?.output1 || null
      : activeOutputTab === 'output2'
      ? resultData?.output2 || null
      : resultData?.output3?.finalReport || null;

  const handleCopyPreview = async () => {
    if (!previewJsonObj) return;
    await copyToClipboard(JSON.stringify(previewJsonObj, null, 2));
    setCopiedJson(true);
    showToast(`Copied ${activeOutputTab.toUpperCase()} JSON.`, 'success');
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleDownloadPreview = () => {
    if (!previewJsonObj) return;
    const blob = new Blob([JSON.stringify(previewJsonObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ResearchScholar_${activeOutputTab}_${executionId || 'run'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${activeOutputTab.toUpperCase()} JSON.`, 'success');
  };

  const transparency = snapshot?.transparency || {
    activeModule: null,
    currentAction: 'Configure research topic and start orchestrated execution.',
    inputBeingProcessed: null,
    previousModuleSucceeded: null,
    nextModuleReason: null,
    stopReason: null
  };

  const pdfFailures = stageResults.analysis?.pdfFailures || [];
  const finalReport = resultData?.output3?.finalReport || null;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="bg-white border border-[#D7E8DC] rounded-xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#123D32] text-white flex items-center justify-center shrink-0">
            <Workflow className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <div className="text-[11px] font-mono text-[#176B50] font-semibold">
              In-House Deterministic Research Orchestrator
            </div>
            <h2 className="text-xl font-serif font-bold text-[#123D32] mt-0.5">
              Automated End-to-End Pipeline Workspace
            </h2>
            <p className="text-xs text-[#436154] mt-1 max-w-2xl leading-relaxed">
              Coordinates Module 1 Discovery, Module 2 PDF/NLP Grounding, and Module 3 Gap Synthesis with persistent checkpoints, schema validation gates, and stage-level recovery.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {recentExecutions.length > 0 && (
            <div className="flex items-center gap-1.5 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg px-2.5 py-1.5 text-xs">
              <History className="w-3.5 h-3.5 text-[#176B50] shrink-0" />
              <select
                aria-label="Persisted orchestration runs"
                value={executionId || ''}
                onChange={(e) => e.target.value && loadPersistedExecution(e.target.value)}
                className="bg-transparent text-xs font-medium text-[#123D32] max-w-[220px] truncate focus:outline-none cursor-pointer"
              >
                <option value="" disabled>Recent runs ({recentExecutions.length})</option>
                {recentExecutions.map((run) => (
                  <option key={run.executionId} value={run.executionId}>
                    [{run.executionStatus}] {run.researchTopic?.slice(0, 32) || run.executionId}
                  </option>
                ))}
              </select>
            </div>
          )}

          {executionId && (
            <div className="text-right font-mono text-[11px] text-[#355A4B] bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg px-3 py-1.5 tabular-nums">
              <div className="text-[10px] text-[#5E7A6D]">Execution ID</div>
              <div className="font-semibold text-[#123D32]">{executionId}</div>
            </div>
          )}

          <button
            type="button"
            onClick={onReturnToDiscovery}
            className="bg-white hover:bg-[#E8F1EA] text-[#123D32] border border-[#B8D7C4] text-xs px-4 py-2.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Discovery Workspace</span>
          </button>
        </div>
      </div>

      {/* Interrupted Execution Recovery Banner */}
      {executionStatus === 'INTERRUPTED' && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-amber-900">
                Pipeline Interrupted at {snapshot?.interruptedStage || snapshot?.currentStage || 'active stage'} — Checkpoint Preserved
              </div>
              <p className="leading-relaxed text-amber-900/90">
                This execution was active when the server restarted. Any completed upstream stage outputs ({snapshot?.hasOutput1 ? 'Output 1' : ''}{snapshot?.hasOutput1 && snapshot?.hasOutput2 ? ' & ' : ''}{snapshot?.hasOutput2 ? 'Output 2' : ''}{!snapshot?.hasOutput1 && !snapshot?.hasOutput2 ? 'none yet' : ''}) were preserved on disk and will not be rerun.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleResumeOrRetryExecution}
            className="bg-[#123D32] hover:bg-[#176B50] disabled:opacity-50 text-white text-xs px-4 py-2.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Resume from Last Completed Stage</span>
          </button>
        </div>
      )}

      {/* Section A & B: Research Input & Execution Controls */}
      <form
        onSubmit={handleStartOrchestration}
        className="bg-white border border-[#D7E8DC] rounded-xl p-6 shadow-xs space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E8F1EA]">
          <h3 className="text-sm font-bold text-[#123D32]">
            1. Research Parameters &amp; Pipeline Controls
          </h3>
          <div className="text-xs font-mono text-[#355A4B] tabular-nums">
            Status: <span className="font-bold text-[#123D32]">{executionStatus}</span>
            {snapshot ? ` · Retries: ${snapshot.retryCount}/${snapshot.maxRetries}` : ''}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <div>
              <label htmlFor="orchestrator-topic" className="block text-xs font-semibold text-[#123D32] mb-1.5">
                Research Topic <span className="text-red-600">*</span>
              </label>
              <input
                id="orchestrator-topic"
                type="text"
                value={researchTopic}
                onChange={(e) => setResearchTopic(e.target.value)}
                disabled={isRunning}
                placeholder="e.g., Federated learning privacy guarantees in clinical diagnostics"
                className="w-full rounded-lg border border-[#C5DEC9] bg-[#F8FAF9] px-3.5 py-2.5 text-sm text-[#123D32] focus:outline-none focus:ring-2 focus:ring-[#176B50] disabled:opacity-60"
              />
            </div>

            <div>
              <label htmlFor="orchestrator-question" className="block text-xs font-semibold text-[#123D32] mb-1.5">
                Specific Research Question (optional)
              </label>
              <input
                id="orchestrator-question"
                type="text"
                value={researchQuestion}
                onChange={(e) => setResearchQuestion(e.target.value)}
                disabled={isRunning}
                placeholder="e.g., How do differential privacy budgets affect multi-center model convergence?"
                className="w-full rounded-lg border border-[#C5DEC9] bg-[#F8FAF9] px-3.5 py-2.5 text-sm text-[#123D32] focus:outline-none focus:ring-2 focus:ring-[#176B50] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3.5 bg-[#F8FAF9] border border-[#E2EEE5] rounded-lg p-4">
            <div>
              <label htmlFor="orchestrator-papers-count" className="block text-[11px] font-semibold text-[#355A4B] mb-1">
                Target Papers (1–15)
              </label>
              <input
                id="orchestrator-papers-count"
                type="number"
                min={1}
                max={15}
                value={papersRequired}
                disabled={isRunning}
                onChange={(e) => setPapersRequired(Math.max(1, Math.min(15, Number(e.target.value) || 5)))}
                className="w-full rounded-md border border-[#C5DEC9] bg-white px-2.5 py-1.5 text-xs text-[#123D32] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="orchestrator-max-retries" className="block text-[11px] font-semibold text-[#355A4B] mb-1">
                Max Stage Retries (0–5)
              </label>
              <input
                id="orchestrator-max-retries"
                type="number"
                min={0}
                max={5}
                value={maxRetries}
                disabled={isRunning}
                onChange={(e) => setMaxRetries(Math.max(0, Math.min(5, Number(e.target.value) || 0)))}
                className="w-full rounded-md border border-[#C5DEC9] bg-white px-2.5 py-1.5 text-xs text-[#123D32] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="orchestrator-year-start" className="block text-[11px] font-semibold text-[#355A4B] mb-1">
                From Year
              </label>
              <input
                id="orchestrator-year-start"
                type="number"
                min={1990}
                max={2026}
                value={yearStart}
                disabled={isRunning}
                onChange={(e) => setYearStart(Number(e.target.value) || 2019)}
                className="w-full rounded-md border border-[#C5DEC9] bg-white px-2.5 py-1.5 text-xs text-[#123D32] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="orchestrator-year-end" className="block text-[11px] font-semibold text-[#355A4B] mb-1">
                To Year
              </label>
              <input
                id="orchestrator-year-end"
                type="number"
                min={1990}
                max={2026}
                value={yearEnd}
                disabled={isRunning}
                onChange={(e) => setYearEnd(Number(e.target.value) || 2026)}
                className="w-full rounded-md border border-[#C5DEC9] bg-white px-2.5 py-1.5 text-xs text-[#123D32] tabular-nums"
              />
            </div>

            <div className="col-span-2 pt-1">
              <div className="text-[11px] font-semibold text-[#355A4B] mb-1.5">Academic Indexes</div>
              <div className="flex flex-wrap gap-2">
                {AVAILABLE_SOURCES.map((src) => {
                  const checked = preferredSources.includes(src);
                  return (
                    <label
                      key={src}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                        checked
                          ? 'bg-[#E8F1EA] border-[#176B50] text-[#123D32]'
                          : 'bg-white border-[#D7E8DC] text-[#557063]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isRunning}
                        onChange={() => toggleSource(src)}
                        className="accent-[#123D32]"
                      />
                      <span>{src}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {requestError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{requestError}</span>
          </div>
        )}

        {/* Control Buttons */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={isRunning || isSubmitting}
            className="bg-[#123D32] hover:bg-[#176B50] disabled:opacity-50 text-white text-xs px-5 py-2.5 rounded-lg font-bold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>Start Full Research</span>
          </button>

          <button
            type="button"
            onClick={handleCancelExecution}
            disabled={!isRunning || isSubmitting}
            className="bg-white hover:bg-red-50 disabled:opacity-45 text-red-700 border border-red-300 text-xs px-4 py-2.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Cancel Execution</span>
          </button>

          <button
            type="button"
            onClick={handleResumeOrRetryExecution}
            disabled={!canResumeOrRetry || isSubmitting}
            className="bg-[#E8F1EA] hover:bg-[#D7E8DC] disabled:opacity-45 text-[#123D32] border border-[#B8D7C4] text-xs px-4 py-2.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{canResumeInterrupted ? 'Resume Interrupted Run' : 'Retry Failed Stage'}</span>
          </button>
        </div>
      </form>

      {/* Section C & D + Transparency: Pipeline Visualization & Execution Context */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pipeline Visualization */}
        <div className="lg:col-span-7 bg-white border border-[#D7E8DC] rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E8F1EA]">
            <h3 className="text-sm font-bold text-[#123D32]">
              2. Orchestration Pipeline Execution
            </h3>
            <span className="text-[11px] font-mono text-[#557063]">
              Deterministic State Machine
            </span>
          </div>

          <div className="space-y-2">
            {pipelineNodes.map((node, idx) => {
              const status = node.data?.status || 'Waiting';
              const visual = getStageVisual(status);
              const StatusIcon = visual.Icon;
              return (
                <React.Fragment key={node.key}>
                  <div className={`rounded-xl border p-4 transition-colors ${visual.cardBorder}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${visual.iconWrap}`}>
                          <StatusIcon className={`w-4 h-4 ${visual.spin ? 'animate-spin' : ''}`} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#123D32]">{node.title}</div>
                          <div className="text-xs text-[#4A6B5C]">{node.subtitle}</div>
                          {node.data?.summary && (
                            <p className="text-xs text-[#1D2A24] mt-1.5">{node.data.summary}</p>
                          )}
                          {node.data?.error && (
                            <p className={`text-xs mt-1.5 font-medium ${status === 'Interrupted' ? 'text-amber-800' : 'text-red-700'}`}>
                              {node.data.error}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-xs font-bold ${visual.statusText}`}>{visual.label}</div>
                        <div className="text-[11px] font-mono text-[#5E7A6D] mt-0.5 tabular-nums">
                          {node.data?.completedAt
                            ? formatTime(node.data.completedAt)
                            : node.data?.startedAt
                            ? `Started ${formatTime(node.data.startedAt)}`
                            : 'Queued'}
                        </div>
                        {node.metric && (
                          <div className="text-[11px] font-mono text-[#176B50] mt-1 tabular-nums">
                            {node.metric}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {idx < pipelineNodes.length - 1 && (
                    <div className="flex justify-center py-0.5">
                      <ArrowDown className="w-4 h-4 text-[#7EA893]" />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {pdfFailures.length > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Individual PDF Retrieval Notices ({pdfFailures.length})</span>
              </div>
              <ul className="mt-1.5 space-y-1 list-disc list-inside text-[11px] text-amber-900">
                {pdfFailures.map((item) => (
                  <li key={item.paper_id}>
                    <span className="font-mono font-semibold">{item.paper_id}</span> ({item.status}): {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Execution Transparency Panel */}
        <div className="lg:col-span-5 bg-white border border-[#D7E8DC] rounded-xl p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E8F1EA]">
              <h3 className="text-sm font-bold text-[#123D32] flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-[#176B50]" />
                <span>3. Execution Transparency</span>
              </h3>
              <span className="text-[11px] font-mono text-[#557063]">Zero External LLM</span>
            </div>

            <dl className="space-y-3 text-xs">
              <div className="bg-[#F8FAF9] border border-[#E4EFE7] rounded-lg p-3">
                <dt className="text-[10px] font-mono text-[#557063]">Active Module</dt>
                <dd className="font-semibold text-[#123D32] mt-0.5">
                  {transparency.activeModule || (executionStatus === 'COMPLETED' ? 'Pipeline Finished' : 'Standby')}
                </dd>
              </div>

              <div className="bg-[#F8FAF9] border border-[#E4EFE7] rounded-lg p-3">
                <dt className="text-[10px] font-mono text-[#557063]">Current Operation</dt>
                <dd className="text-[#1D2A24] mt-0.5 leading-relaxed">{transparency.currentAction}</dd>
              </div>

              {transparency.inputBeingProcessed && (
                <div className="bg-[#F8FAF9] border border-[#E4EFE7] rounded-lg p-3">
                  <dt className="text-[10px] font-mono text-[#557063]">Input Payload</dt>
                  <dd className="text-[#1D2A24] mt-0.5 font-mono text-[11px] break-words">
                    {transparency.inputBeingProcessed}
                  </dd>
                </div>
              )}

              {transparency.nextModuleReason && (
                <div className="bg-[#F4FAF6] border border-[#C5DEC9] rounded-lg p-3">
                  <dt className="text-[10px] font-mono text-[#176B50]">Routing Decision</dt>
                  <dd className="text-[#123D32] mt-0.5 leading-relaxed">{transparency.nextModuleReason}</dd>
                </div>
              )}

              {transparency.stopReason && (
                <div className={`rounded-lg p-3 border ${executionStatus === 'INTERRUPTED' ? 'bg-amber-50 border-amber-200' : 'bg-red-50 border-red-200'}`}>
                  <dt className={`text-[10px] font-mono ${executionStatus === 'INTERRUPTED' ? 'text-amber-800' : 'text-red-700'}`}>
                    Halt / Stop Reason
                  </dt>
                  <dd className={`mt-0.5 leading-relaxed ${executionStatus === 'INTERRUPTED' ? 'text-amber-950' : 'text-red-900'}`}>
                    {transparency.stopReason}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {snapshot?.errorDetails && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
              <div className="font-bold text-red-800">
                Failure Code: <span className="font-mono">{snapshot.errorDetails.code}</span>
              </div>
              <p className="mt-1">{snapshot.errorDetails.message}</p>
              <div className="mt-1.5 text-[11px] font-mono text-red-700">
                Recoverable: {snapshot.errorDetails.recoverable ? 'Yes (Retry Failed Stage available)' : 'No'}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section G: Completed Report Summary & Module 3 Handoff */}
      {executionStatus === 'COMPLETED' && finalReport && (
        <div className="bg-[#123D32] text-white rounded-xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[#245D4B]">
          <div>
            <div className="text-[11px] font-mono text-emerald-300">
              Final Research Report Verified (Schema v{finalReport.schema_version || '3.0.0'})
            </div>
            <h3 className="text-lg font-serif font-bold text-white mt-1">
              {finalReport.research_topic}
            </h3>
            <p className="text-xs text-emerald-100/90 mt-1.5 max-w-2xl leading-relaxed">
              Analyzed <strong className="text-white tabular-nums">{finalReport.papers_analysed?.length || 0}</strong> paper(s), identified{' '}
              <strong className="text-white tabular-nums">{finalReport.candidate_research_gaps?.length || 0}</strong> candidate gap(s)/opportunity(ies), with evidence sufficiency status:{' '}
              <strong className="text-emerald-300 font-mono">
                {finalReport.evidence_sufficiency?.sufficiency_level || 'evaluated'}
              </strong>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenReportInModule3 && onOpenReportInModule3(resultData)}
            className="bg-emerald-400 hover:bg-emerald-300 text-[#0E3027] text-xs px-5 py-3 rounded-lg font-bold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 shadow"
          >
            <BookOpen className="w-4 h-4" />
            <span>Open Report in Module 3</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section E & F: Execution Logs and Output Previews */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Execution Logs */}
        <div className="lg:col-span-6 bg-white border border-[#D7E8DC] rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E8F1EA]">
            <h3 className="text-sm font-bold text-[#123D32] flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-[#176B50]" />
              <span>4. Structured Execution Logs</span>
            </h3>
            <span className="text-[11px] font-mono text-[#557063] tabular-nums">
              {logs.length} event(s)
            </span>
          </div>

          {logs.length === 0 ? (
            <div className="text-xs text-[#557063] py-8 text-center bg-[#F8FAF9] rounded-lg border border-dashed border-[#C5DEC9]">
              Execution logs will stream here in chronological order once a run starts.
            </div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {logs.map((entry, idx) => (
                <div
                  key={entry.id || `${entry.timestamp}-${idx}`}
                  className="rounded-lg border border-[#E4EFE7] bg-[#F8FAF9] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-[#557063] tabular-nums">{formatTime(entry.timestamp)}</span>
                      <span className="font-bold text-[#123D32]">{entry.stage}</span>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${getLogLevelStyle(entry.status)}`}>
                      {entry.status}
                    </span>
                  </div>
                  <div className="font-semibold text-[#123D32] mt-1">{entry.action}</div>
                  {entry.details && <div className="text-[#355A4B] mt-0.5 text-[11px]">{entry.details}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Intermediate Output Previews */}
        <div className="lg:col-span-6 bg-white border border-[#D7E8DC] rounded-xl p-6 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-[#E8F1EA]">
            <h3 className="text-sm font-bold text-[#123D32] flex items-center gap-1.5">
              <FileCode className="w-4 h-4 text-[#176B50]" />
              <span>5. Output 1 / 2 / 3 JSON Previews</span>
            </h3>

            <div className="flex items-center gap-1.5">
              {[
                { id: 'output1', label: 'Output 1', available: Boolean(resultData?.output1) },
                { id: 'output2', label: 'Output 2', available: Boolean(resultData?.output2) },
                { id: 'output3', label: 'Output 3', available: Boolean(resultData?.output3?.finalReport) }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveOutputTab(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeOutputTab === tab.id
                      ? 'bg-[#123D32] text-white'
                      : tab.available
                      ? 'bg-[#E8F1EA] text-[#123D32] hover:bg-[#D7E8DC]'
                      : 'bg-[#F8FAF9] text-[#7D968A] border border-[#E4EFE7]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 mb-2.5">
            <button
              type="button"
              disabled={!previewJsonObj}
              onClick={handleCopyPreview}
              className="bg-[#E8F1EA] hover:bg-[#D7E8DC] disabled:opacity-45 text-[#123D32] text-[11px] px-3 py-1 rounded-md font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
            </button>

            <button
              type="button"
              disabled={!previewJsonObj}
              onClick={handleDownloadPreview}
              className="bg-[#123D32] hover:bg-[#176B50] disabled:opacity-45 text-white text-[11px] px-3 py-1 rounded-md font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>

          {previewJsonObj ? (
            <pre className="bg-[#0D2D25] text-emerald-200 p-4 rounded-lg font-mono text-[11px] overflow-auto max-h-80 flex-1">
              {JSON.stringify(previewJsonObj, null, 2)}
            </pre>
          ) : (
            <div className="text-xs text-[#557063] py-12 text-center bg-[#F8FAF9] rounded-lg border border-dashed border-[#C5DEC9] flex-1 flex items-center justify-center">
              {activeOutputTab.toUpperCase()} JSON will appear here as soon as that stage passes schema validation.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
