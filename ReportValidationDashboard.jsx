import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  FileText,
  FileSpreadsheet,
  FileJson,
  Flag,
  RotateCcw,
  Info,
  ShieldAlert,
  Pencil,
  Trash2,
  History,
  Undo2
} from 'lucide-react';
import {
  CLAIM_STATUS_LABELS,
  CLAIM_CATEGORIES,
  GAP_REVIEW_CRITERIA,
  RQ_ALIGNMENT_LEVELS,
  NOVELTY_DISCLOSURE,
  EPISTEMIC_VALIDATION_DISCLAIMER,
  CLAIM_EXTRACTION_SCOPE_DISCLOSURE,
  buildReportValidationKey,
  computeOutput3Fingerprint,
  detectValidationVersionMismatch,
  createEmptyValidationRecord,
  evaluateReportValidation,
  buildValidationExportJson,
  generateValidationCsv,
  generateValidationMarkdown,
  isValidReviewerRating
} from '../utils/reportValidationEngine.js';
import {
  getValidationRecord,
  getProjectValidationHistory,
  saveValidationRecord,
  deleteValidationRecord
} from '../utils/storage.js';

const CLAIM_STATUS_OPTIONS = [
  { value: 'supported', label: 'Supported' },
  { value: 'partially_supported', label: 'Partially supported' },
  { value: 'unsupported', label: 'Unsupported' },
  { value: 'requires_further_investigation', label: 'Requires further investigation' }
];

export default function ReportValidationDashboard({
  finalReport,
  output2Data = null,
  showToast = () => {}
}) {
  const storageKey = useMemo(() => buildReportValidationKey(finalReport), [finalReport]);
  const currentFingerprint = useMemo(() => computeOutput3Fingerprint(finalReport), [finalReport]);

  const [historyRecords, setHistoryRecords] = useState(() =>
    getProjectValidationHistory(finalReport?.project_id)
  );

  const versionMismatch = useMemo(
    () => detectValidationVersionMismatch(finalReport, historyRecords),
    [finalReport, historyRecords]
  );

  const [validationRecord, setValidationRecord] = useState(() => {
    const saved = getValidationRecord(storageKey);
    if (saved) return saved;
    const history = getProjectValidationHistory(finalReport?.project_id);
    const mismatch = detectValidationVersionMismatch(finalReport, history);
    return createEmptyValidationRecord(finalReport, '', {
      output3_version: mismatch.nextVersionNumber
    });
  });

  const [inspectingHistoryKey, setInspectingHistoryKey] = useState(null);
  const [claimFilter, setClaimFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [confirmReset, setConfirmReset] = useState(false);
  const [editingClaimId, setEditingClaimId] = useState(null);
  const [editDraftText, setEditDraftText] = useState('');
  const [showRemovedDrawer, setShowRemovedDrawer] = useState(false);

  // Sync loaded record and version history whenever Output 3 report / fingerprint changes
  useEffect(() => {
    const history = getProjectValidationHistory(finalReport?.project_id);
    setHistoryRecords(history);
    const mismatch = detectValidationVersionMismatch(finalReport, history);
    const saved = getValidationRecord(storageKey);
    setValidationRecord(
      saved ||
        createEmptyValidationRecord(finalReport, '', {
          output3_version: mismatch.nextVersionNumber
        })
    );
    setInspectingHistoryKey(null);
    setClaimFilter('all');
    setCategoryFilter('all');
    setConfirmReset(false);
    setEditingClaimId(null);
    setShowRemovedDrawer(false);
  }, [storageKey, finalReport]);

  const inspectedRecord = useMemo(() => {
    if (!inspectingHistoryKey) return null;
    return historyRecords.find(r => r.storage_key === inspectingHistoryKey) || null;
  }, [inspectingHistoryKey, historyRecords]);

  const activeRecord = inspectedRecord || validationRecord;
  const isReadOnlyHistoricalView = Boolean(inspectedRecord && inspectedRecord.storage_key !== storageKey);

  const persistRecord = (nextRecord) => {
    if (isReadOnlyHistoricalView) return;
    const stamped = {
      ...nextRecord,
      storage_key: storageKey,
      project_id: finalReport?.project_id || nextRecord.project_id || '',
      output3_fingerprint: currentFingerprint,
      output3_version: nextRecord.output3_version || versionMismatch.nextVersionNumber || 1,
      report_title: finalReport?.report_title || nextRecord.report_title || '',
      report_timestamp: finalReport?.report_timestamp || nextRecord.report_timestamp || null,
      updated_at: new Date().toISOString()
    };
    const saved = saveValidationRecord(storageKey, stamped);
    setValidationRecord(saved || stamped);
    setHistoryRecords(getProjectValidationHistory(finalReport?.project_id));
  };

  const evaluated = useMemo(
    () => evaluateReportValidation(finalReport, activeRecord, output2Data),
    [finalReport, activeRecord, output2Data]
  );

  const { claims, removedClaims = [], categoryCounts = {}, gaps, rqLinks, flaggedRqCount, checklist, metrics } = evaluated;

  const filteredClaims = useMemo(() => {
    return claims.filter(c => {
      const matchesCat = categoryFilter === 'all' || c.claim_category === categoryFilter;
      if (!matchesCat) return false;
      if (claimFilter === 'all') return true;
      const status = activeRecord?.claim_verifications?.[c.claim_id]?.status || 'unreviewed';
      return status === claimFilter;
    });
  }, [claims, categoryFilter, claimFilter, activeRecord]);

  // Handlers
  const handleReviewerNameChange = (name) => {
    persistRecord({
      ...validationRecord,
      reviewer_name: name
    });
  };

  const handleClaimStatusChange = (claimId, nextStatus) => {
    const existing = validationRecord?.claim_verifications?.[claimId] || {};
    const resolvedStatus = existing.status === nextStatus ? 'unreviewed' : nextStatus;
    persistRecord({
      ...validationRecord,
      claim_verifications: {
        ...(validationRecord?.claim_verifications || {}),
        [claimId]: {
          ...existing,
          status: resolvedStatus,
          reviewed_at: resolvedStatus === 'unreviewed' ? null : new Date().toISOString()
        }
      }
    });
  };

  const handleClaimNoteChange = (claimId, notes) => {
    const existing = validationRecord?.claim_verifications?.[claimId] || {};
    persistRecord({
      ...validationRecord,
      claim_verifications: {
        ...(validationRecord?.claim_verifications || {}),
        [claimId]: {
          status: existing.status || 'unreviewed',
          ...existing,
          notes
        }
      }
    });
  };

  const handleStartEditClaim = (claim) => {
    setEditingClaimId(claim.claim_id);
    setEditDraftText(claim.claim_text);
  };

  const handleSaveClaimEdit = (claimId) => {
    const trimmed = editDraftText.trim();
    if (!trimmed) return;
    persistRecord({
      ...validationRecord,
      edited_claims: {
        ...(validationRecord?.edited_claims || {}),
        [claimId]: {
          claim_text: trimmed,
          edited_at: new Date().toISOString()
        }
      }
    });
    setEditingClaimId(null);
    setEditDraftText('');
    showToast('Updated claim wording in validation workspace (Output 3 preserved).', 'success');
  };

  const handleRevertClaimEdit = (claimId) => {
    const nextEdits = { ...(validationRecord?.edited_claims || {}) };
    delete nextEdits[claimId];
    persistRecord({
      ...validationRecord,
      edited_claims: nextEdits
    });
    showToast('Restored original Output 3 claim wording.', 'info');
  };

  const handleRemoveClaim = (claimId) => {
    const existingRemoved = Array.isArray(validationRecord?.removed_claim_ids)
      ? validationRecord.removed_claim_ids
      : [];
    if (existingRemoved.includes(claimId)) return;
    persistRecord({
      ...validationRecord,
      removed_claim_ids: [...existingRemoved, claimId]
    });
    showToast('Excluded claim from validation review (Output 3 remains unmodified).', 'info');
  };

  const handleRestoreClaim = (claimId) => {
    const existingRemoved = Array.isArray(validationRecord?.removed_claim_ids)
      ? validationRecord.removed_claim_ids
      : [];
    persistRecord({
      ...validationRecord,
      removed_claim_ids: existingRemoved.filter(id => id !== claimId)
    });
    showToast('Restored claim to active validation review.', 'success');
  };

  const handleGapScoreChange = (gapId, criterionKey, scoreValue) => {
    const existing = validationRecord?.gap_reviews?.[gapId] || {};
    const nextScore = existing[criterionKey] === scoreValue ? null : scoreValue;
    persistRecord({
      ...validationRecord,
      gap_reviews: {
        ...(validationRecord?.gap_reviews || {}),
        [gapId]: {
          ...existing,
          [criterionKey]: nextScore,
          reviewed_at: new Date().toISOString()
        }
      }
    });
  };

  const handleGapNoteChange = (gapId, notes) => {
    const existing = validationRecord?.gap_reviews?.[gapId] || {};
    persistRecord({
      ...validationRecord,
      gap_reviews: {
        ...(validationRecord?.gap_reviews || {}),
        [gapId]: {
          ...existing,
          notes
        }
      }
    });
  };

  const handleRqAlignmentChange = (rqId, alignmentLevel) => {
    const existing = validationRecord?.rq_alignments?.[rqId] || {};
    const autoFlag = alignmentLevel === 'weak' || alignmentLevel === 'missing';
    persistRecord({
      ...validationRecord,
      rq_alignments: {
        ...(validationRecord?.rq_alignments || {}),
        [rqId]: {
          ...existing,
          alignment_level: alignmentLevel,
          flagged_weak_or_missing: autoFlag,
          reviewed_at: alignmentLevel === 'unreviewed' ? null : new Date().toISOString()
        }
      }
    });
  };

  const handleRqFlagToggle = (rqId, currentFlagged) => {
    const existing = validationRecord?.rq_alignments?.[rqId] || {};
    persistRecord({
      ...validationRecord,
      rq_alignments: {
        ...(validationRecord?.rq_alignments || {}),
        [rqId]: {
          ...existing,
          alignment_level: existing.alignment_level || 'unreviewed',
          flagged_weak_or_missing: !currentFlagged,
          reviewed_at: new Date().toISOString()
        }
      }
    });
  };

  const handleRqNoteChange = (rqId, notes) => {
    const existing = validationRecord?.rq_alignments?.[rqId] || {};
    persistRecord({
      ...validationRecord,
      rq_alignments: {
        ...(validationRecord?.rq_alignments || {}),
        [rqId]: {
          ...existing,
          alignment_level: existing.alignment_level || 'unreviewed',
          notes
        }
      }
    });
  };

  const handleResetValidation = () => {
    deleteValidationRecord(storageKey);
    const history = getProjectValidationHistory(finalReport?.project_id);
    setHistoryRecords(history);
    const mismatch = detectValidationVersionMismatch(finalReport, history);
    const fresh = createEmptyValidationRecord(finalReport, '', {
      output3_version: mismatch.nextVersionNumber
    });
    setValidationRecord(fresh);
    setConfirmReset(false);
    showToast('Validation assessments cleared for current report version.', 'info');
  };

  // Exports (Feature 7)
  const triggerDownload = (content, mimeType, filename) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = buildValidationExportJson(finalReport, activeRecord, output2Data);
    const projId = finalReport?.project_id || 'report';
    triggerDownload(
      JSON.stringify(payload, null, 2),
      'application/json',
      `ResearchScholar_ValidationSummary_${projId}_v${activeRecord?.output3_version || 1}.json`
    );
    showToast('Exported validation summary as JSON.', 'success');
  };

  const handleExportCsv = () => {
    const csv = generateValidationCsv(finalReport, activeRecord, output2Data);
    const projId = finalReport?.project_id || 'report';
    triggerDownload(
      csv,
      'text/csv;charset=utf-8',
      `ResearchScholar_ReviewerAssessment_${projId}_v${activeRecord?.output3_version || 1}.csv`
    );
    showToast('Exported reviewer assessment as CSV.', 'success');
  };

  const handleExportMarkdown = () => {
    const md = generateValidationMarkdown(finalReport, activeRecord, output2Data);
    const projId = finalReport?.project_id || 'report';
    triggerDownload(
      md,
      'text/markdown;charset=utf-8',
      `ResearchScholar_ValidationReport_${projId}_v${activeRecord?.output3_version || 1}.md`
    );
    showToast('Exported validation report as Markdown.', 'success');
  };

  const getStatusStyle = (status) => {
    if (status === 'supported') return 'bg-emerald-50 text-emerald-900 border-emerald-300';
    if (status === 'partially_supported') return 'bg-blue-50 text-blue-900 border-blue-300';
    if (status === 'unsupported') return 'bg-red-50 text-red-900 border-red-300';
    if (status === 'requires_further_investigation') return 'bg-amber-50 text-amber-900 border-amber-300';
    return 'bg-gray-50 text-gray-700 border-gray-300';
  };

  return (
    <div className="space-y-6">
      {/* Stale Assessment Prevention / Version Change Notice */}
      {versionMismatch.isModifiedReport && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-amber-900">
                Output 3 Content Changed — Fresh Validation Started (Version {versionMismatch.nextVersionNumber})
              </div>
              <p className="leading-relaxed text-amber-900/90">
                Previous human assessments for project <span className="font-mono font-semibold">{finalReport?.project_id}</span>{' '}
                (fingerprint <span className="font-mono">{versionMismatch.latestStaleRecord?.output3_fingerprint}</span>) were intentionally{' '}
                <strong>not</strong> applied to this modified report (fingerprint <span className="font-mono">{currentFingerprint}</span>) to prevent stale verification results.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isReadOnlyHistoricalView ? (
              <button
                type="button"
                onClick={() => setInspectingHistoryKey(null)}
                className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-3.5 py-2 rounded-lg font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Return to Current Report Review
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setInspectingHistoryKey(versionMismatch.latestStaleRecord?.storage_key)}
                className="bg-white hover:bg-amber-100 border border-amber-400 text-amber-950 text-xs px-3.5 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <History className="w-3.5 h-3.5" />
                <span>Inspect Preserved v{versionMismatch.latestStaleRecord?.output3_version || 1} Review</span>
              </button>
            )}
          </div>
        </div>
      )}

      {isReadOnlyHistoricalView && (
        <div className="bg-[#F2F7F4] border border-[#176B50] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#123D32]">
          <div>
            <strong>Read-Only Historical Inspection:</strong> Viewing preserved assessment{' '}
            <span className="font-mono">v{inspectedRecord.output3_version || 1}</span> (fingerprint{' '}
            <span className="font-mono">{inspectedRecord.output3_fingerprint}</span>). Switch back to edit the active report.
          </div>
          <button
            type="button"
            onClick={() => setInspectingHistoryKey(null)}
            className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            Back to Current Version
          </button>
        </div>
      )}

      {/* Header, Epistemic Notice & Export Bar */}
      <section className="bg-white rounded-xl border border-[#D7E8DC] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#2D4A3E]">
              <span className="font-mono font-semibold text-[#123D32]">Phase 2 Validation</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Project: {finalReport?.project_id || 'N/A'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Version {activeRecord?.output3_version || 1} ({currentFingerprint.slice(0, 8)})
              </span>
              <span aria-hidden="true">·</span>
              <span>Original Output 3 remains unmodified</span>
            </div>
            <h2 className="text-lg font-serif font-bold text-[#123D32]">
              Report Validation &amp; Quality Assessment
            </h2>
            <p className="text-xs text-gray-600 max-w-3xl leading-relaxed">
              {EPISTEMIC_VALIDATION_DISCLAIMER}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {historyRecords.length > 0 && (
              <div className="flex items-center gap-1.5 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg px-2.5 py-1.5 text-xs">
                <History className="w-3.5 h-3.5 text-[#176B50] shrink-0" />
                <select
                  aria-label="Validation version history"
                  value={inspectingHistoryKey || storageKey}
                  onChange={(e) =>
                    setInspectingHistoryKey(e.target.value === storageKey ? null : e.target.value)
                  }
                  className="bg-transparent text-xs font-medium text-[#123D32] focus:outline-none cursor-pointer"
                >
                  {!historyRecords.some(r => r.storage_key === storageKey) && (
                    <option value={storageKey}>
                      Current (v{versionMismatch.nextVersionNumber} · {currentFingerprint.slice(0, 8)})
                    </option>
                  )}
                  {historyRecords.map(rec => (
                    <option key={rec.storage_key} value={rec.storage_key}>
                      {rec.storage_key === storageKey ? 'Current ' : 'Saved '}
                      v{rec.output3_version || 1} · {(rec.output3_fingerprint || '').slice(0, 8)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleExportJson}
              className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-3.5 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="bg-[#E8F1EA] hover:bg-[#D7E8DC] text-[#123D32] text-xs px-3.5 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="bg-[#E8F1EA] hover:bg-[#D7E8DC] text-[#123D32] text-xs px-3.5 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export Markdown</span>
            </button>
            {!isReadOnlyHistoricalView && (!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 text-xs px-3 py-2 rounded-lg font-medium transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Review</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                <span className="text-[11px] text-red-900 font-medium">Clear saved review?</span>
                <button
                  type="button"
                  onClick={handleResetValidation}
                  className="text-[11px] font-bold text-red-700 hover:underline px-1.5 py-0.5 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-[11px] text-gray-600 hover:underline px-1 py-0.5 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Distinction between Automated Checks and Human Judgment + Reviewer Identity */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#E8F1EA] text-xs">
          <div className="bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg p-3">
            <div className="font-semibold text-[#123D32] mb-0.5">Automated Structural &amp; Provenance Checks</div>
            <p className="text-gray-600 text-[11px] leading-relaxed">
              Inspects Output 3 sections, paper coverage, page-level excerpts, and RQ-to-objective links. Does not verify factual truth.
            </p>
          </div>
          <div className="bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg p-3">
            <div className="font-semibold text-[#123D32] mb-0.5">Human Expert Assessment</div>
            <p className="text-gray-600 text-[11px] leading-relaxed">
              All claim verification statuses, 1–5 gap quality ratings, and alignment judgments remain Unreviewed until entered by a human reviewer.
            </p>
          </div>
          <div className="bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg p-3 flex flex-col justify-between">
            <label htmlFor="reviewer-name-input" className="font-semibold text-[#123D32] mb-1">
              Reviewer Name / Initials (Optional)
            </label>
            <input
              id="reviewer-name-input"
              type="text"
              disabled={isReadOnlyHistoricalView}
              value={activeRecord?.reviewer_name || ''}
              onChange={(e) => handleReviewerNameChange(e.target.value)}
              placeholder="Enter reviewer name for export..."
              className="w-full bg-white border border-[#D7E8DC] rounded-md px-2.5 py-1.5 text-xs text-[#1D2A24] focus:outline-none focus:border-[#176B50] disabled:opacity-60"
            />
          </div>
        </div>
      </section>

      {/* FEATURE 1: REPORT VALIDATION DASHBOARD METRICS */}
      <section aria-label="Report Validation Dashboard Metrics" className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-[#D7E8DC] rounded-xl p-3.5">
          <div className="text-[11px] text-gray-600 font-medium">Claims Reviewed</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#123D32] mt-1">
            {metrics.totalReviewedClaims}
            <span className="text-xs font-normal text-gray-500"> / {metrics.totalClaims}</span>
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5 font-mono tabular-nums">
            {metrics.totalClaimsExtracted} extracted ({metrics.removedClaimsCount} excluded)
          </div>
        </div>

        <div className="bg-white border border-[#D7E8DC] rounded-xl p-3.5">
          <div className="text-[11px] text-gray-600 font-medium">Supported / Partial</div>
          <div className="text-xl font-mono tabular-nums font-bold text-emerald-700 mt-1">
            {metrics.supportedClaims}
            <span className="text-xs font-normal text-blue-700"> · {metrics.partiallySupportedClaims} partial</span>
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5 font-mono tabular-nums">
            {metrics.unsupportedClaims} unsupported · {metrics.requiresFurtherInvestigationClaims} check
          </div>
        </div>

        <div className="bg-white border border-[#D7E8DC] rounded-xl p-3.5">
          <div className="text-[11px] text-gray-600 font-medium">Unreviewed Claims</div>
          <div className="text-xl font-mono tabular-nums font-bold text-gray-700 mt-1">
            {metrics.unreviewedClaims}
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5">
            Never auto-counted as supported
          </div>
        </div>

        <div className="bg-white border border-[#D7E8DC] rounded-xl p-3.5">
          <div className="text-[11px] text-gray-600 font-medium">Evidence Support Rate</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#123D32] mt-1">
            {metrics.evidenceSupportRate !== null ? `${metrics.evidenceSupportRate}%` : 'Pending'}
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5">
            {metrics.totalReviewedClaims > 0 ? 'Human-verified share (not AI accuracy)' : 'Awaiting claim review'}
          </div>
        </div>

        <div className="bg-white border border-[#D7E8DC] rounded-xl p-3.5">
          <div className="text-[11px] text-gray-600 font-medium">Avg Score &amp; Completeness</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#123D32] mt-1">
            {metrics.reviewerQualityScore !== null ? `${metrics.reviewerQualityScore}/5` : 'Pending'}
            <span className="text-xs font-normal text-gray-500"> · {metrics.reportCompletenessRate}%</span>
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5 font-mono tabular-nums">
            {metrics.totalValidRatings} ratings · {metrics.completedApplicableCount}/{metrics.totalApplicableCount} checks
          </div>
        </div>
      </section>

      {/* FEATURE 2: CLAIM-LEVEL EVIDENCE VERIFICATION */}
      <section className="bg-white rounded-xl border border-[#D7E8DC] p-5 space-y-4">
        <div className="space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-serif font-bold text-[#123D32]">
                1. Claim-Level Evidence Verification ({claims.length})
              </h3>
              <p className="text-xs text-gray-600 mt-0.5">
                {CLAIM_EXTRACTION_SCOPE_DISCLOSURE}
              </p>
            </div>

            {removedClaims.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRemovedDrawer(prev => !prev)}
                className="bg-[#F8FAF9] hover:bg-[#E8F1EA] border border-[#D7E8DC] text-[#123D32] text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {showRemovedDrawer ? 'Hide' : 'Show'} Excluded Claims ({removedClaims.length})
              </button>
            )}
          </div>

          {/* Section Category Filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC]">
            {CLAIM_CATEGORIES.map(cat => {
              const count = cat.id === 'all' ? claims.length : (categoryCounts[cat.id] || 0);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    categoryFilter === cat.id
                      ? 'bg-[#123D32] text-white'
                      : 'text-[#2D4A3E] hover:bg-white'
                  }`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Human Verification Status Filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F2F7F4] rounded-lg border border-[#D7E8DC] w-fit">
            {[
              { id: 'all', label: `All (${claims.length})` },
              { id: 'unreviewed', label: `Unreviewed (${metrics.unreviewedClaims})` },
              { id: 'supported', label: `Supported (${metrics.supportedClaims})` },
              { id: 'partially_supported', label: `Partial (${metrics.partiallySupportedClaims})` },
              { id: 'unsupported', label: `Unsupported (${metrics.unsupportedClaims})` },
              { id: 'requires_further_investigation', label: `Investigate (${metrics.requiresFurtherInvestigationClaims})` }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClaimFilter(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  claimFilter === tab.id
                    ? 'bg-[#123D32] text-white'
                    : 'text-[#2D4A3E] hover:bg-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Excluded Claims Restore Panel */}
        {showRemovedDrawer && removedClaims.length > 0 && (
          <div className="bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#123D32]">
              Claims Excluded by Reviewer (Validation Workspace Only)
            </div>
            <div className="divide-y divide-[#E8F1EA]">
              {removedClaims.map(rc => (
                <div key={rc.claim_id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[#123D32] mr-2">{rc.claim_id}</span>
                    <span className="text-gray-700">{rc.claim_text}</span>
                  </div>
                  {!isReadOnlyHistoricalView && (
                    <button
                      type="button"
                      onClick={() => handleRestoreClaim(rc.claim_id)}
                      className="text-xs font-semibold text-[#176B50] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {claims.length === 0 ? (
          <div className="p-6 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg text-center text-xs text-gray-600">
            No reviewable claims were extracted from Output 3.
          </div>
        ) : filteredClaims.length === 0 ? (
          <div className="p-6 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg text-center text-xs text-gray-600">
            No claims match the selected section and verification filters.
          </div>
        ) : (
          <div className="divide-y divide-[#E8F1EA] border border-[#D7E8DC] rounded-lg">
            {filteredClaims.map((claim, idx) => {
              const savedClaim = activeRecord?.claim_verifications?.[claim.claim_id] || {};
              const status = savedClaim.status || 'unreviewed';
              const statusLabel = CLAIM_STATUS_LABELS[status] || 'Unreviewed';
              const isEditing = editingClaimId === claim.claim_id;

              return (
                <div key={claim.claim_id} className="p-4 space-y-3 bg-white">
                  {/* Top metadata row (unboxed typographic metadata) */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#2D4A3E]">
                      <span className="font-mono font-bold text-[#123D32]">
                        {idx + 1}. {claim.claim_id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{claim.claim_type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-[#355A4B]">{claim.section_source}</span>
                      <span aria-hidden="true">·</span>
                      <span>{claim.provenance_label || 'Corpus Synthesis'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Strength: <strong className="text-[#123D32]">{claim.evidence_strength}</strong></span>
                      {claim.is_edited && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#176B50]">Edited in validation</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isReadOnlyHistoricalView && !isEditing && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStartEditClaim(claim)}
                            className="text-[11px] font-medium text-[#2D4A3E] hover:text-[#123D32] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            title="Refine extracted claim wording for review without modifying Output 3"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveClaim(claim.claim_id)}
                            className="text-[11px] font-medium text-gray-500 hover:text-red-700 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            title="Exclude irrelevant claim from validation review"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Exclude</span>
                          </button>
                        </>
                      )}
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 ${getStatusStyle(status)}`}>
                        Human status: {statusLabel}
                      </span>
                    </div>
                  </div>

                  {/* Claim text & related gap */}
                  <div className="space-y-1.5">
                    {isEditing ? (
                      <div className="space-y-2 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg p-3">
                        <textarea
                          rows={3}
                          value={editDraftText}
                          onChange={(e) => setEditDraftText(e.target.value)}
                          className="w-full rounded-md border border-[#C5DEC9] bg-white px-3 py-2 text-xs text-[#1D2A24] focus:outline-none focus:border-[#176B50]"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveClaimEdit(claim.claim_id)}
                            className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Save Validation Wording
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingClaimId(null)}
                            className="bg-white border border-gray-300 text-gray-700 text-xs px-3 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm text-[#1D2A24] font-medium leading-relaxed">
                          {claim.claim_text}
                        </p>
                        {claim.is_edited && !isReadOnlyHistoricalView && (
                          <button
                            type="button"
                            onClick={() => handleRevertClaimEdit(claim.claim_id)}
                            className="text-[11px] text-[#176B50] hover:underline cursor-pointer"
                          >
                            Restore original Output 3 text
                          </button>
                        )}
                      </div>
                    )}

                    <div className="text-xs text-gray-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span><strong className="text-[#123D32]">Section / Related Gap:</strong> {claim.related_gap}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-[#123D32]">Referenced Paper IDs:</strong>{' '}
                        <span className="font-mono">{claim.paper_ids.length > 0 ? claim.paper_ids.join(', ') : 'None'}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-[#123D32]">Matched Excerpt Pages:</strong>{' '}
                        <span className="font-mono tabular-nums">
                          {claim.page_numbers.length > 0
                            ? claim.page_numbers.map(p => `p. ${p}`).join(', ')
                            : claim.evidence_excerpts.length > 0
                            ? 'Not available (abstract-only / unpaginated)'
                            : 'None (no matched excerpt)'}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* General Paper References (context provenance — distinct from directly matched excerpts) */}
                  <div className="text-xs text-gray-700">
                    <strong className="text-[#123D32]">General Paper References (Context):</strong>{' '}
                    {claim.supporting_paper_titles.length > 0
                      ? claim.supporting_paper_titles.join(' | ')
                      : 'None listed'}
                  </div>

                  {/* Automated provenance notice */}
                  <div className="text-[11px] text-gray-600 bg-[#F8FAF9] border border-[#E8F1EA] rounded-md px-3 py-2 flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 text-[#176B50] shrink-0 mt-0.5" />
                    <span>{claim.automated_provenance_check}</span>
                  </div>

                  {/* Directly Matched Evidence Excerpts */}
                  {claim.evidence_excerpts.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#123D32]">
                        Directly Matched Evidence Excerpts ({claim.evidence_excerpts.length})
                      </div>
                      <div className="space-y-1.5">
                        {claim.evidence_excerpts.map((ev, evIdx) => {
                          const hasPage = typeof ev.page === 'number' && ev.page > 0;
                          const isAbstractOnly = Boolean(
                            ev.is_abstract_only ||
                            (!hasPage && (ev.verification_status === 'abstract_only' || ev.evidence_status === 'verbatim_abstract'))
                          );
                          return (
                            <div key={evIdx} className="bg-[#FAFDFB] border border-[#D7E8DC] rounded-md p-2.5 text-xs space-y-1">
                              <p className="italic font-serif text-gray-800">"{ev.excerpt}"</p>
                              <div className="text-[11px] text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-mono font-semibold text-[#123D32]">{ev.paper_id}</span>
                                <span>({ev.paper_title})</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums font-medium text-[#123D32]">
                                  {hasPage ? `Page ${ev.page}` : 'No page number'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>Section: {ev.section}</span>
                                {ev.finding && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Category: {ev.finding}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span className={isAbstractOnly ? 'text-amber-800 font-medium' : 'text-[#176B50] font-medium'}>
                                  {hasPage
                                    ? 'Full-Text PDF Evidence'
                                    : isAbstractOnly
                                    ? 'Abstract-Only Evidence'
                                    : 'Unpaginated Evidence'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                      <strong>No directly matched evidence excerpt found.</strong> General paper references above indicate synthesis scope only and do not automatically substantiate this claim; human investigation is required.
                    </div>
                  )}

                  {/* Reviewer Controls */}
                  <div className="pt-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Verify ${claim.claim_id}`}>
                      {CLAIM_STATUS_OPTIONS.map(opt => {
                        const isSelected = status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={isReadOnlyHistoricalView}
                            onClick={() => handleClaimStatusChange(claim.claim_id, opt.value)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                              isSelected
                                ? 'bg-[#123D32] text-white border-[#123D32]'
                                : 'bg-white text-[#2D4A3E] border-[#D7E8DC] hover:bg-[#E8F1EA]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      disabled={isReadOnlyHistoricalView}
                      value={savedClaim.notes || ''}
                      onChange={(e) => handleClaimNoteChange(claim.claim_id, e.target.value)}
                      placeholder="Reviewer justification / verification notes..."
                      className="flex-1 max-w-md bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg px-3 py-1.5 text-xs text-[#1D2A24] focus:outline-none focus:border-[#176B50] disabled:opacity-60"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* FEATURE 3: HUMAN REVIEW OF RESEARCH GAPS */}
      <section className="bg-white rounded-xl border border-[#D7E8DC] p-5 space-y-4">
        <div className="space-y-2">
          <h3 className="text-base font-serif font-bold text-[#123D32]">
            2. Human Review of Candidate Research Gaps ({gaps.length})
          </h3>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-950 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>Disclosure on Novelty Potential:</strong> {NOVELTY_DISCLOSURE}
            </div>
          </div>
        </div>

        {gaps.length === 0 ? (
          <div className="p-6 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg text-center text-xs text-gray-600">
            No candidate research gaps are present in Output 3 to score.
          </div>
        ) : (
          <div className="space-y-4">
            {gaps.map(gap => {
              const savedGap = activeRecord?.gap_reviews?.[gap.gap_id] || {};
              const avgScore = metrics.gapAverageScores[gap.gap_id];

              return (
                <div key={gap.gap_id} className="border border-[#D7E8DC] rounded-lg p-4 space-y-3 bg-[#FCFDFC]">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#2D4A3E] flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#123D32]">{gap.gap_id.toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span>{gap.is_speculative ? 'Speculative Opportunity' : 'Evidence-Supported Gap'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{gap.evidence_strength_label || gap.evidence_strength}</span>
                      </div>
                      <h4 className="text-sm font-bold text-[#123D32] mt-0.5">{gap.title}</h4>
                    </div>

                    <div className="text-xs font-mono tabular-nums bg-white border border-[#D7E8DC] px-3 py-1.5 rounded-lg shrink-0">
                      Average Score:{' '}
                      <strong className="text-[#123D32]">
                        {avgScore !== null && avgScore !== undefined ? `${avgScore} / 5` : 'Pending'}
                      </strong>
                    </div>
                  </div>

                  {/* 5 Criteria 1-5 Rating Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                    {GAP_REVIEW_CRITERIA.map(crit => {
                      const currentVal = savedGap[crit.key];
                      const hasScore = isValidReviewerRating(currentVal);
                      return (
                        <div key={crit.key} className="bg-white border border-[#D7E8DC] rounded-lg p-3 flex flex-col justify-between space-y-2">
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-semibold text-[#123D32]">{crit.label}</span>
                              <span className="text-xs font-mono tabular-nums text-gray-600">
                                {hasScore ? `${currentVal}/5` : 'Pending'}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">{crit.description}</p>
                          </div>

                          <div className="flex items-center gap-1" role="group" aria-label={`${gap.gap_id} ${crit.label}`}>
                            {[1, 2, 3, 4, 5].map(score => (
                              <button
                                key={score}
                                type="button"
                                disabled={isReadOnlyHistoricalView}
                                onClick={() => handleGapScoreChange(gap.gap_id, crit.key, score)}
                                className={`flex-1 py-1 rounded text-xs font-mono tabular-nums font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                                  currentVal === score
                                    ? 'bg-[#123D32] text-white border-[#123D32]'
                                    : 'bg-[#F8FAF9] text-[#2D4A3E] border-[#D7E8DC] hover:bg-[#E8F1EA]'
                                }`}
                              >
                                {score}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    disabled={isReadOnlyHistoricalView}
                    value={savedGap.notes || ''}
                    onChange={(e) => handleGapNoteChange(gap.gap_id, e.target.value)}
                    placeholder={`Reviewer notes for ${gap.gap_id.toUpperCase()} (e.g. literature overlap or feasibility notes)...`}
                    className="w-full bg-white border border-[#D7E8DC] rounded-lg px-3 py-1.5 text-xs text-[#1D2A24] focus:outline-none focus:border-[#176B50] disabled:opacity-60"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* FEATURE 4: RESEARCH QUESTION AND OBJECTIVE VALIDATION */}
      <section className="bg-white rounded-xl border border-[#D7E8DC] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-serif font-bold text-[#123D32]">
              3. Research Question &amp; Objective Alignment Validation ({rqLinks.length})
            </h3>
            <p className="text-xs text-gray-600 mt-0.5">
              Verify logical alignment between each proposed research question, its associated gap, and its corresponding objective.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums px-3 py-1.5 rounded-lg border border-[#D7E8DC] bg-[#F8FAF9]">
            Flagged weak/missing: <strong className={flaggedRqCount > 0 ? 'text-red-700' : 'text-[#123D32]'}>{flaggedRqCount}</strong>
          </div>
        </div>

        {rqLinks.length === 0 ? (
          <div className="p-6 bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg text-center text-xs text-gray-600">
            No research questions or objectives are present in Output 3.
          </div>
        ) : (
          <div className="divide-y divide-[#E8F1EA] border border-[#D7E8DC] rounded-lg">
            {rqLinks.map(link => (
              <div key={link.rq_id} className="p-4 space-y-3 bg-white">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#2D4A3E]">
                      <span className="font-mono font-bold text-[#123D32]">{link.rq_id}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Associated Gap:{' '}
                        {link.associated_gap_title ? (
                          <strong className="text-[#123D32]">[{link.associated_gap_id?.toUpperCase()}] {link.associated_gap_title}</strong>
                        ) : (
                          <span className="text-red-700 font-semibold">Missing associated research gap</span>
                        )}
                      </span>
                    </div>

                    <p className="text-xs font-medium text-[#1D2A24]">
                      <strong className="text-[#123D32]">Research Question:</strong>{' '}
                      {link.question_text || <span className="text-red-700">Missing research question</span>}
                    </p>
                    <p className="text-xs text-gray-700">
                      <strong className="text-[#123D32]">Corresponding Objective:</strong>{' '}
                      {link.corresponding_objective || <span className="text-red-700">Missing corresponding objective</span>}
                    </p>
                  </div>

                  {link.flagged_weak_or_missing && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-800 text-[11px] font-semibold whitespace-nowrap shrink-0">
                      <Flag className="w-3 h-3" />
                      <span>Flagged: Weak / Missing Link</span>
                    </span>
                  )}
                </div>

                {link.structural_issue && (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5">
                    Automated structural check: {link.structural_issue}
                  </div>
                )}

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {RQ_ALIGNMENT_LEVELS.map(lvl => (
                      <button
                        key={lvl.value}
                        type="button"
                        disabled={isReadOnlyHistoricalView}
                        onClick={() => handleRqAlignmentChange(link.rq_id, lvl.value)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                          link.alignment_level === lvl.value
                            ? 'bg-[#123D32] text-white border-[#123D32]'
                            : 'bg-white text-[#2D4A3E] border-[#D7E8DC] hover:bg-[#E8F1EA]'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={isReadOnlyHistoricalView}
                      onClick={() => handleRqFlagToggle(link.rq_id, link.flagged_weak_or_missing)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        link.flagged_weak_or_missing
                          ? 'bg-red-50 text-red-800 border-red-300'
                          : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      <Flag className="w-3 h-3" />
                      <span>{link.flagged_weak_or_missing ? 'Flagged' : 'Flag Relationship'}</span>
                    </button>
                  </div>

                  <input
                    type="text"
                    disabled={isReadOnlyHistoricalView}
                    value={link.reviewer_notes || ''}
                    onChange={(e) => handleRqNoteChange(link.rq_id, e.target.value)}
                    placeholder="Alignment notes..."
                    className="flex-1 max-w-sm bg-[#F8FAF9] border border-[#D7E8DC] rounded-lg px-3 py-1 text-xs text-[#1D2A24] focus:outline-none focus:border-[#176B50] disabled:opacity-60"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* FEATURE 5: REPORT COMPLETENESS CHECKLIST */}
      <section className="bg-white rounded-xl border border-[#D7E8DC] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-serif font-bold text-[#123D32]">
              4. Report Completeness Checklist (Automated Structural Audit)
            </h3>
            <p className="text-xs text-gray-600 mt-0.5">
              Verifies presence of required structural sections in Output 3. Completeness = Completed applicable / Total applicable × 100.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums px-3 py-1.5 rounded-lg border border-[#D7E8DC] bg-[#E8F1EA] text-[#123D32] font-bold">
            {metrics.reportCompletenessRate}% ({metrics.completedApplicableCount}/{metrics.totalApplicableCount} applicable)
          </div>
        </div>

        <div className="divide-y divide-[#E8F1EA] border border-[#D7E8DC] rounded-lg">
          {checklist.map(item => (
            <div key={item.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2.5">
                {!item.applicable ? (
                  <HelpCircle className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                ) : item.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-[#123D32]">{item.label}</div>
                  <div className="text-gray-600 text-[11px]">{item.detail}</div>
                </div>
              </div>

              <span className={`font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                !item.applicable
                  ? 'bg-gray-50 text-gray-600 border-gray-200'
                  : item.completed
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-red-50 text-red-800 border-red-200'
              }`}>
                {!item.applicable ? 'Not Applicable' : item.completed ? 'Completed' : 'Missing'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
