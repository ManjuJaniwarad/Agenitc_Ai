import React, { useState, useEffect, useMemo } from 'react';
import {
  Brain,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Download,
  Copy,
  Check,
  ArrowRight,
  TrendingUp,
  ChevronDown,
  ChevronRight,
  Printer,
  Code,
  GitCompare,
  RefreshCw,
  ClipboardCheck
} from 'lucide-react';
import ReportValidationDashboard from './ReportValidationDashboard.jsx';
import {
  validateOutput2Payload,
  normalizeObservations,
  clusterObservations,
  detectContradictionsAndTensions,
  formulateCandidateGaps,
  buildFinalGapReport,
  buildAcademicReportDocumentModel,
  generateDocxBlob,
  generatePdfBlob,
  generateMarkdownReport
} from '../utils/researchGapEngine.js';
import { evaluateReportValidation, buildReportValidationKey } from '../utils/reportValidationEngine.js';
import { getValidationRecord } from '../utils/storage.js';
import { copyToClipboard } from '../utils/clipboard.js';

export default function Module3GapAnalyzer({
  importedData = null,
  output3Data = null,
  isSynthesizing = false,
  gapError = null,
  onReRunGapAnalysis,
  onNavigateToModule2,
  showToast = () => {}
}) {
  const [activeTab, setActiveTab] = useState('gaps'); // 'gaps', 'compare', 'report'
  const [expandedGapId, setExpandedGapId] = useState(null);
  const [copiedSection, setCopiedSection] = useState(null);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [isExportingDocx, setIsExportingDocx] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const output2Validation = importedData ? validateOutput2Payload(importedData) : { valid: false, errors: [] };
  const hasData = output2Validation.valid;

  // Deterministic grounded baseline only used when App.jsx hasn't populated output3Data yet
  const deterministicResult = useMemo(() => {
    if (!hasData) {
      return { clusters: [], tensions: [], candidateGaps: [], finalReport: null };
    }
    const norm = normalizeObservations(importedData.analyses);
    const cls = clusterObservations(norm, importedData.analyses);
    const tns = detectContradictionsAndTensions(importedData.analyses, norm);
    const gps = formulateCandidateGaps(cls, norm, importedData.analyses, importedData.research_topic, tns);
    const rpt = buildFinalGapReport(importedData, gps, cls, tns, norm);
    return { clusters: cls, tensions: tns, candidateGaps: gps, finalReport: rpt };
  }, [importedData, hasData]);

  const activeResult = output3Data || deterministicResult;
  const { tensions, candidateGaps, finalReport } = activeResult;

  const validationKey = useMemo(
    () => (finalReport ? buildReportValidationKey(finalReport) : null),
    [finalReport]
  );

  const validationRecord = useMemo(() => {
    if (!validationKey) return null;
    return getValidationRecord(validationKey);
  }, [validationKey, activeTab]);

  const evaluatedValidation = useMemo(() => {
    if (!finalReport) return null;
    return evaluateReportValidation(finalReport, validationRecord, importedData);
  }, [finalReport, validationRecord, importedData]);

  const academicReport = useMemo(() => {
    if (!finalReport) return null;
    return buildAcademicReportDocumentModel(finalReport, {
      validationRecord,
      evaluatedValidation,
      output2Data: importedData
    });
  }, [finalReport, validationRecord, evaluatedValidation, importedData]);

  const exportOptions = useMemo(
    () => ({ validationRecord, evaluatedValidation, output2Data: importedData }),
    [validationRecord, evaluatedValidation, importedData]
  );

  useEffect(() => {
    if (candidateGaps && candidateGaps.length > 0) {
      setExpandedGapId(prev =>
        candidateGaps.some(g => g.gap_id === prev) ? prev : candidateGaps[0].gap_id
      );
    } else {
      setExpandedGapId(null);
    }
  }, [candidateGaps]);

  const formatEvidenceLocation = (ev) => {
    const pagePart = ev && typeof ev.page === 'number' && ev.page > 0 ? `Page ${ev.page}` : 'Abstract / Unpaginated';
    return `${pagePart}, ${ev?.section || 'Body'}`;
  };

  const getStrengthBadgeClasses = (gap) => {
    if (gap.is_speculative || gap.evidence_strength === 'speculative') {
      return 'bg-purple-100 text-purple-900 border border-purple-200';
    }
    if (gap.evidence_strength === 'strong') {
      return 'bg-emerald-100 text-emerald-900 border border-emerald-200';
    }
    if (gap.evidence_strength === 'moderate') {
      return 'bg-blue-100 text-blue-900 border border-blue-200';
    }
    return 'bg-amber-100 text-amber-900 border border-amber-200';
  };

  // Export handlers (never gated on validation status)
  const triggerBlobDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadDocx = async () => {
    if (!finalReport || isExportingDocx) return;
    setIsExportingDocx(true);
    try {
      const blob = await generateDocxBlob(finalReport, exportOptions);
      triggerBlobDownload(blob, `ResearchScholar_Output3_GapReport_${finalReport.project_id || 'report'}.docx`);
      showToast('Downloaded academic Word document (.docx).', 'success');
    } catch (err) {
      console.error('DOCX export failed:', err);
      showToast(`Failed to generate DOCX: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!finalReport || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const blob = generatePdfBlob(finalReport, exportOptions);
      triggerBlobDownload(blob, `ResearchScholar_Output3_GapReport_${finalReport.project_id || 'report'}.pdf`);
      showToast('Downloaded formatted academic PDF report (.pdf).', 'success');
    } catch (err) {
      console.error('PDF export failed:', err);
      showToast(`Failed to generate PDF: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!finalReport) return;
    const md = generateMarkdownReport(finalReport, exportOptions);
    await copyToClipboard(md);
    setCopiedSection('markdown');
    showToast('Copied 10-section Markdown report to clipboard.', 'success');
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCopyJson = async () => {
    if (!finalReport) return;
    await copyToClipboard(JSON.stringify(finalReport, null, 2));
    setCopiedSection('json');
    showToast('Copied Output 3 JSON report to clipboard.', 'success');
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const handleDownloadJson = () => {
    if (!finalReport) return;
    const blob = new Blob([JSON.stringify(finalReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ResearchScholar_Output3_GapReport_${finalReport.project_id || 'report'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Downloaded Output 3 JSON report.', 'success');
  };

  const sufficiency = finalReport?.evidence_sufficiency;
  const comparative = finalReport?.comparative_findings;

  return (
    <div className="min-h-screen bg-[#F8FAF9] text-[#1D2A24] pb-24">
      {/* Module 3 Header Banner */}
      <section className="no-print bg-gradient-to-r from-[#123D32] via-[#176B50] to-[#123D32] text-white pt-8 pb-10 px-4 sm:px-6 lg:px-8 border-b border-[#245D4B] shadow-inner">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center space-x-2 bg-emerald-950/60 border border-emerald-400/30 px-3 py-1 rounded-full text-xs font-mono text-emerald-300 mb-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                <span>STEP 3: GAP IDENTIFICATION AGENT</span>
                <span>•</span>
                <span>EVIDENCE-BASED REASONING</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight">
                Module 3: Research Gap Identification
              </h1>
              <p className="text-emerald-100/90 text-sm mt-1 max-w-2xl leading-relaxed font-sans">
                Compares actual findings from Module 2 across objectives, methods, datasets, metrics, results, limitations, and tensions to formulate <strong className="text-white font-semibold">traceable research gaps and the Final Report</strong>.
              </p>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center space-x-3">
              {hasData && onReRunGapAnalysis && (
                <button
                  disabled={isSynthesizing}
                  onClick={onReRunGapAnalysis}
                  className="bg-[#0D2D25] hover:bg-[#15463A] border border-emerald-500/40 text-emerald-100 text-xs px-3.5 py-2.5 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSynthesizing ? 'animate-spin' : ''}`} />
                  <span>{isSynthesizing ? 'Synthesizing...' : 'Re-Synthesize Gaps'}</span>
                </button>
              )}
              {hasData && (
                <button
                  onClick={() => setActiveTab('report')}
                  className="bg-emerald-500 hover:bg-emerald-400 text-[#0E3027] text-xs px-4 py-2.5 rounded-lg font-bold transition-colors flex items-center space-x-1.5 cursor-pointer shadow"
                >
                  <FileText className="w-4 h-4 text-[#0E3027]" />
                  <span>View Final Gap Report</span>
                </button>
              )}
            </div>
          </div>

          {/* Pipeline Breadcrumb */}
          <div className="mt-6 bg-[#0E3027]/90 border border-[#2B7A63] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-2 text-emerald-200">
              <span className="text-emerald-300/80">1. Discovery Completed</span>
              <span className="text-emerald-400 font-bold">➔</span>
              <span className="text-emerald-300/80">2. Analysis Completed</span>
              <span className="text-emerald-400 font-bold">➔</span>
              <span className="bg-emerald-400 text-[#123D32] font-bold px-2 py-0.5 rounded text-[11px]">
                3. Gap Identification Active
              </span>
            </div>

            <div className="text-[11px] font-mono text-emerald-300">
              {hasData
                ? `${candidateGaps.length} item(s) formulated from ${importedData.analyses?.length} papers (${finalReport?.analysis_engine || 'Grounded Comparator'})`
                : 'Waiting for Module 2'}
            </div>
          </div>
        </div>
      </section>

      {/* Sub-navigation tabs */}
      {hasData && (
        <div className="no-print bg-white border-b border-[#D7E8DC] relative z-30 shadow-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
              <button
                onClick={() => setActiveTab('gaps')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'gaps'
                    ? 'bg-[#123D32] text-white font-semibold'
                    : 'text-[#2D4A3E] hover:bg-[#E8F1EA]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>1. Identified Research Gaps</span>
                <span className="bg-emerald-100 text-[#123D32] px-1.5 py-0.2 rounded-full text-[10px] font-bold">
                  {candidateGaps.length}
                </span>
              </button>

              <button
                onClick={() => setActiveTab('compare')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'compare'
                    ? 'bg-[#123D32] text-white font-semibold'
                    : 'text-[#2D4A3E] hover:bg-[#E8F1EA]'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>2. Comparative Analysis &amp; Tensions</span>
              </button>

              <button
                onClick={() => setActiveTab('report')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'report'
                    ? 'bg-[#123D32] text-white font-semibold'
                    : 'text-[#2D4A3E] hover:bg-[#E8F1EA]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>3. Final Report &amp; Export</span>
              </button>

              <button
                onClick={() => setActiveTab('validation')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'validation'
                    ? 'bg-[#123D32] text-white font-semibold'
                    : 'text-[#2D4A3E] hover:bg-[#E8F1EA]'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Report Validation</span>
              </button>

              <button
                onClick={() => setShowJsonModal(!showJsonModal)}
                className="text-[#2D4A3E] hover:bg-[#E8F1EA] px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center space-x-1.5"
              >
                <Code className="w-3.5 h-3.5 text-gray-500" />
                <span>View Raw Output 3 JSON</span>
              </button>
            </div>

            <div className="text-xs text-emerald-800 font-medium">
              Topic: <span className="font-bold">{importedData.research_topic}</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {/* Validation Error Banner */}
        {gapError && (
          <div className="mb-5 bg-red-50 border border-red-300 text-red-900 rounded-xl p-4 flex items-start space-x-3 text-xs shadow-xs">
            <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-bold uppercase tracking-wider text-[11px]">Module 3 Input / Synthesis Error</div>
              <p className="mt-0.5">{gapError}</p>
            </div>
          </div>
        )}

        {/* Active Synthesis Progress Banner */}
        {isSynthesizing && (
          <div className="mb-5 bg-[#0E3027] text-emerald-100 rounded-xl p-4 flex items-center justify-between text-xs shadow-sm border border-emerald-500/40">
            <div className="flex items-center space-x-3">
              <RefreshCw className="w-4 h-4 text-emerald-300 animate-spin flex-shrink-0" />
              <span>Comparing Module 2 paper findings across all 10 analytical dimensions and verifying citations...</span>
            </div>
            <span className="font-mono text-[11px] text-emerald-300 uppercase">Synthesizing</span>
          </div>
        )}

        {/* EMPTY / GATED STATE */}
        {!hasData && (
          <div className="text-center py-16 px-4 bg-white rounded-2xl border border-[#D7E8DC] shadow-xs max-w-2xl mx-auto my-12 space-y-4">
            <div className="w-16 h-16 rounded-full bg-[#E8F1EA] text-[#123D32] flex items-center justify-center mx-auto">
              <Brain className="w-8 h-8 text-[#176B50]" />
            </div>
            <h2 className="text-xl font-serif font-bold text-[#123D32]">
              Waiting for Analyzed Papers
            </h2>
            <p className="text-gray-600 text-sm max-w-md mx-auto leading-relaxed">
              Module 3 compares papers analyzed in Module 2 to identify genuine research gaps and build your final report. Analyze papers in Module 2 first.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-3">
              {onNavigateToModule2 && (
                <button
                  onClick={onNavigateToModule2}
                  className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-5 py-2.5 rounded-lg font-bold transition-colors flex items-center space-x-2 cursor-pointer shadow"
                >
                  <span>Go to Module 2: Paper Analysis</span>
                  <ArrowRight className="w-4 h-4 text-emerald-300" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sufficiency Notice Banner (when insufficient or limited evidence) */}
        {hasData && sufficiency && (!sufficiency.is_sufficient || sufficiency.sufficiency_level === 'limited') && (
          <div className={`mb-5 rounded-xl border p-4 flex items-start space-x-3 text-xs ${
            !sufficiency.is_sufficient
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-blue-50 border-blue-200 text-blue-950'
          }`}>
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-600" />
            <div className="space-y-1">
              <div className="font-bold uppercase tracking-wider text-[11px]">
                Corpus Evidence Status: {sufficiency.sufficiency_level}
              </div>
              <p>{sufficiency.message}</p>
              <p className="font-medium opacity-90">{sufficiency.recommendation}</p>
            </div>
          </div>
        )}

        {/* TAB 1: IDENTIFIED RESEARCH GAPS */}
        {hasData && activeTab === 'gaps' && (
          <div className="space-y-6">
            {/* Overview Card */}
            <div className="bg-white rounded-xl border border-[#D7E8DC] p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-mono uppercase bg-[#E8F1EA] text-[#123D32] px-2 py-0.5 rounded font-semibold">
                  Evidence-Grounded Synthesis • {finalReport?.gap_breakdown?.evidence_supported_count || 0} Evidence-Supported, {finalReport?.gap_breakdown?.speculative_opportunities_count || 0} Speculative
                </span>
                <h2 className="text-lg font-serif font-bold text-[#123D32] mt-1">
                  Identified Research Gaps &amp; Opportunities ({candidateGaps.length})
                </h2>
                <p className="text-xs text-gray-600 mt-0.5">
                  Synthesized from {importedData.analyses?.length} analyzed paper(s) on "{importedData.research_topic}". Missing metadata ("Not reported") is excluded from gap claims.
                </p>
              </div>

              <button
                onClick={() => setActiveTab('report')}
                className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-4 py-2 rounded-lg font-bold transition-colors flex items-center space-x-1.5 cursor-pointer shadow-xs self-start md:self-auto"
              >
                <span>Generate Final Report</span>
                <ArrowRight className="w-4 h-4 text-emerald-300" />
              </button>
            </div>

            {candidateGaps.length === 0 ? (
              <div className="bg-white rounded-xl border border-amber-200 p-8 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
                <h3 className="text-base font-serif font-bold text-[#123D32]">
                  Insufficient Evidence for Cross-Paper Research Gaps
                </h3>
                <p className="text-xs text-gray-600 max-w-xl mx-auto leading-relaxed">
                  {sufficiency?.message || 'The analyzed papers did not report sufficient explicit limitations, problem statements, or experimental evidence. More research papers or full-text PDFs are needed.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {candidateGaps.map((gap) => {
                  const isExpanded = expandedGapId === gap.gap_id;
                  return (
                    <div
                      key={gap.gap_id}
                      className="bg-white rounded-xl border border-[#D7E8DC] hover:border-[#176B50] shadow-xs overflow-hidden transition-all"
                    >
                      {/* Clickable Header */}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedGapId(isExpanded ? null : gap.gap_id)}
                        className="w-full text-left p-5 flex items-start justify-between cursor-pointer hover:bg-[#FAFDFB] transition-colors"
                      >
                        <div className="space-y-1.5 flex-1 pr-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs uppercase px-2 py-0.5 rounded font-bold bg-[#E8F1EA] text-[#123D32]">
                              {gap.gap_id.toUpperCase()}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                              gap.is_speculative
                                ? 'bg-purple-50 text-purple-800 border border-purple-200'
                                : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                            }`}>
                              {gap.is_speculative ? 'Speculative Opportunity' : 'Evidence-Supported Gap'}
                            </span>
                            <span className="text-xs font-semibold text-gray-600">{gap.gap_type}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${getStrengthBadgeClasses(gap)}`}>
                              {gap.evidence_strength_label || gap.evidence_strength}
                            </span>
                          </div>

                          <h3 className="text-base font-bold text-[#123D32]">{gap.title}</h3>
                          <p className="text-xs text-gray-700 leading-relaxed">{gap.description || gap.summary}</p>
                        </div>

                        <div className="flex items-center space-x-2 flex-shrink-0">
                          <span className="hidden sm:inline text-xs text-gray-500 font-mono">
                            {(gap.supporting_papers || []).length} paper(s) • {(gap.supporting_evidence || []).length} excerpt(s)
                          </span>
                          {isExpanded ? (
                            <ChevronDown className="w-5 h-5 text-gray-400" />
                          ) : (
                            <ChevronRight className="w-5 h-5 text-gray-400" />
                          )}
                        </div>
                      </button>

                      {/* Expanded Drawer */}
                      {isExpanded && (
                        <div className="px-5 pb-5 pt-3 border-t border-gray-100 bg-[#FCFDFC] space-y-4 text-xs">
                          {/* Evidence Strength Rationale */}
                          <div className="bg-white p-3 rounded-lg border border-gray-200">
                            <span className="font-bold text-[#123D32] uppercase text-[11px] block mb-0.5">
                              Evidence Strength Rating ({gap.evidence_strength_label || gap.evidence_strength}):
                            </span>
                            <p className="text-gray-700">{gap.evidence_strength_rationale}</p>
                          </div>

                          {/* Why Gap Exists & Significance */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="bg-white p-3 rounded-lg border border-gray-200">
                              <h4 className="font-bold text-gray-800 uppercase text-[11px] mb-1">Why This Gap Exists</h4>
                              <p className="text-gray-700 leading-relaxed">{gap.why_gap_exists}</p>
                            </div>
                            <div className="bg-white p-3 rounded-lg border border-gray-200">
                              <h4 className="font-bold text-gray-800 uppercase text-[11px] mb-1">Research Significance</h4>
                              <p className="text-gray-700 leading-relaxed">{gap.research_significance}</p>
                            </div>
                          </div>

                          {/* Supporting Papers & Relevant Limitations */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="bg-white p-3 rounded-lg border border-gray-200">
                              <h4 className="font-bold text-gray-800 uppercase text-[11px] mb-1">
                                Supporting Papers ({(gap.supporting_papers || []).length})
                              </h4>
                              <ul className="list-disc list-inside space-y-1 text-gray-700">
                                {(gap.supporting_papers || []).map((sp, i) => (
                                  <li key={i}>
                                    <strong className="font-mono text-[#123D32]">{sp.paper_id}</strong>: {sp.title}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div className="bg-white p-3 rounded-lg border border-gray-200">
                              <h4 className="font-bold text-gray-800 uppercase text-[11px] mb-1">
                                Relevant Limitations Extracted
                              </h4>
                              <ul className="list-disc list-inside space-y-1 text-gray-700">
                                {(gap.relevant_limitations || []).map((lim, i) => (
                                  <li key={i}>{lim}</li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          {/* Supporting Evidence Excerpts */}
                          <div>
                            <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider mb-2 flex items-center space-x-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Supporting Verbatim Evidence ({(gap.supporting_evidence || []).length})</span>
                            </h4>
                            <div className="space-y-2">
                              {(gap.supporting_evidence || []).map((ev, i) => (
                                <div key={i} className="bg-white p-3 rounded-lg border-l-4 border-l-[#176B50] border border-gray-200">
                                  <p className="italic text-gray-800 text-xs font-serif">"{ev.excerpt}"</p>
                                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                                    <span>
                                      <strong>{ev.paper_id}</strong> ({ev.paper_title}) • {formatEvidenceLocation(ev)}
                                    </span>
                                    <span className="font-mono text-emerald-700 font-semibold">
                                      ✓ {ev.verification_status}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Methodology, Direction, RQs & Objectives */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                            <div className="bg-[#FAFDFB] p-3 rounded-lg border border-emerald-200">
                              <span className="font-bold text-[#123D32] block mb-1">Potential Methodology:</span>
                              <p className="text-gray-800 text-[11px] leading-relaxed">{gap.potential_methodology}</p>
                            </div>
                            <div className="bg-[#FAFDFB] p-3 rounded-lg border border-emerald-200">
                              <span className="font-bold text-[#123D32] block mb-1">Future Research Direction:</span>
                              <p className="text-gray-800 text-[11px] leading-relaxed">
                                {gap.future_research_direction || (gap.future_directions || []).join('; ')}
                              </p>
                            </div>
                            <div className="bg-[#FAFDFB] p-3 rounded-lg border border-emerald-200">
                              <span className="font-bold text-[#123D32] block mb-1">Possible Research Questions:</span>
                              <p className="font-mono text-gray-800 text-[11px]">
                                {(gap.proposed_research_questions || []).join(' ')}
                              </p>
                            </div>
                            <div className="bg-[#FAFDFB] p-3 rounded-lg border border-emerald-200">
                              <span className="font-bold text-[#123D32] block mb-1">Suggested Objectives:</span>
                              <p className="text-gray-800 text-[11px]">
                                {(gap.proposed_objectives || []).join(' ')}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COMPARATIVE ANALYSIS & TENSIONS */}
        {hasData && activeTab === 'compare' && comparative && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border border-[#D7E8DC] p-5 shadow-xs space-y-4">
              <div>
                <h2 className="text-lg font-serif font-bold text-[#123D32]">
                  10-Dimension Comparative Paper Synthesis
                </h2>
                <p className="text-xs text-gray-600">
                  Cross-paper comparison derived strictly from Module 2 extracted fields on "{importedData.research_topic}".
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC]">
                  <h3 className="font-bold text-[#123D32] mb-1">1. Research Objectives Comparison</h3>
                  <p className="text-gray-700 mb-2">{comparative.objectives_comparison?.summary}</p>
                  <ul className="space-y-1 text-[11px] text-gray-700">
                    {(comparative.objectives_comparison?.per_paper || []).map(p => (
                      <li key={p.paper_id}><strong>{p.paper_id}:</strong> {p.objective}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC]">
                  <h3 className="font-bold text-[#123D32] mb-1">2. Methodologies &amp; Algorithms</h3>
                  <p className="text-gray-700 mb-2">{comparative.methodologies_and_algorithms_comparison?.summary}</p>
                  <ul className="space-y-1 text-[11px] text-gray-700">
                    {(comparative.methodologies_and_algorithms_comparison?.per_paper || []).map(p => (
                      <li key={p.paper_id}><strong>{p.paper_id}:</strong> {p.algorithms.join(', ')}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC]">
                  <h3 className="font-bold text-[#123D32] mb-1">3. Datasets Comparison</h3>
                  <p className="text-gray-700 mb-2">{comparative.datasets_comparison?.summary}</p>
                  <ul className="space-y-1 text-[11px] text-gray-700">
                    {(comparative.datasets_comparison?.datasets_reported || []).map((d, i) => (
                      <li key={i}><strong>{d.paper_id}:</strong> {d.name} ({d.domain})</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC]">
                  <h3 className="font-bold text-[#123D32] mb-1">4. Evaluation Metrics Comparison</h3>
                  <p className="text-gray-700 mb-2">{comparative.evaluation_metrics_comparison?.summary}</p>
                  <ul className="space-y-1 text-[11px] text-gray-700">
                    {(comparative.evaluation_metrics_comparison?.per_paper || []).map(p => (
                      <li key={p.paper_id}><strong>{p.paper_id}:</strong> {p.metrics.join(', ')}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="p-3.5 bg-[#F8FAF9] rounded-lg border border-[#D7E8DC] text-xs">
                <h3 className="font-bold text-[#123D32] mb-1">5. Reported Results Comparison</h3>
                <p className="text-gray-700 mb-2">{comparative.reported_results_comparison?.summary}</p>
                <div className="space-y-1.5 text-[11px]">
                  {(comparative.reported_results_comparison?.per_paper || []).map(p => (
                    <div key={p.paper_id} className="bg-white p-2 rounded border border-gray-200">
                      <strong className="text-[#123D32]">{p.paper_id}</strong> ({p.document_status}): {p.reported_performance !== 'Not reported' ? p.reported_performance : (p.reported_results[0] || 'Not reported')}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Contradictory Findings & Methodological Limitations */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-white rounded-xl border border-[#D7E8DC] p-5 shadow-xs space-y-2">
                <h3 className="text-sm font-serif font-bold text-[#123D32]">
                  6–7. Contradictory Findings &amp; Cross-Paper Tensions ({tensions.length})
                </h3>
                {tensions.length === 0 ? (
                  <p className="text-gray-600">No direct cross-paper empirical contradictions detected in current corpus.</p>
                ) : (
                  tensions.map(t => (
                    <div key={t.id} className="p-3 bg-[#FAFDFB] rounded-lg border border-gray-200 space-y-1">
                      <div className="font-bold text-[#123D32]">{t.topic}</div>
                      <p className="text-gray-700">• {t.observationA}</p>
                      <p className="text-gray-700">• {t.observationB}</p>
                      <p className="text-[11px] font-mono text-emerald-800">Papers: {(t.paperIds || []).join(', ')}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="bg-white rounded-xl border border-[#D7E8DC] p-5 shadow-xs space-y-2">
                <h3 className="text-sm font-serif font-bold text-[#123D32]">
                  8–10. Underexplored Areas &amp; Future Opportunities
                </h3>
                <ul className="space-y-1.5 text-gray-700">
                  {(comparative.underexplored_research_areas || []).map((u, idx) => (
                    <li key={idx} className="p-2 bg-[#FAFDFB] rounded border border-gray-200">
                      <span className="font-semibold text-[#123D32]">[{u.basis}]</span> {u.area}
                    </li>
                  ))}
                  {(comparative.future_research_opportunities || []).length === 0 && (comparative.underexplored_research_areas || []).length === 0 && (
                    <li className="text-gray-600">No explicit future directions reported in the analyzed text.</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FINAL REPORT & EXPORT */}
        {hasData && activeTab === 'report' && finalReport && academicReport && (
          <div className="space-y-6">
            {/* Export Toolbar */}
            <div className="no-print bg-white rounded-xl border border-[#D7E8DC] p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center space-x-2.5">
                <FileText className="w-5 h-5 text-[#176B50] shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-[#123D32]">
                    Output 3: Academic Research Gap Report
                  </h2>
                  <p className="text-xs text-[#4A5D54] font-mono tabular-nums">
                    {academicReport.titlePage.projectId} · {academicReport.titlePage.reportVersion}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isExportingDocx}
                  onClick={handleDownloadDocx}
                  className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-4 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingDocx ? 'Generating DOCX...' : 'Download DOCX (.docx)'}</span>
                </button>

                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={handleDownloadPdf}
                  className="bg-[#176B50] hover:bg-[#123D32] text-white text-xs px-4 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF (.pdf)'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="bg-[#E8F1EA] hover:bg-[#D7E8DC] text-[#123D32] text-xs px-3.5 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Code className="w-3.5 h-3.5" />
                  <span>Download JSON (.json)</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="bg-[#E8F1EA] hover:bg-[#D7E8DC] text-[#123D32] text-xs px-3.5 py-2 rounded-lg font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedSection === 'markdown' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSection === 'markdown' ? 'Copied Markdown' : 'Copy Markdown'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  className="bg-white border border-[#D1DFD6] hover:bg-[#F7FAF8] text-[#1D2A24] text-xs px-3.5 py-2 rounded-lg font-medium transition-colors flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print View</span>
                </button>
              </div>
            </div>

            {/* 10-Section Scholarly Report Document */}
            <article className="academic-report-document bg-white rounded-xl border border-[#D1DFD6] shadow-sm p-6 sm:p-12 max-w-5xl mx-auto text-[#1A2822] space-y-10 leading-relaxed">
              {/* SECTION 1: TITLE PAGE */}
              <section id="sec-1" className="report-section border-b-2 border-[#123D32] pb-8 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A5D54] border-b border-[#D1DFD6] pb-3">
                  <span className="font-semibold text-[#123D32] tracking-wide">
                    {academicReport.titlePage.systemName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{academicReport.titlePage.moduleLabel}</span>
                  <span className="ml-auto font-mono tabular-nums">{academicReport.titlePage.generationDate}</span>
                </div>

                <div className="space-y-2 pt-2">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#176B50]">
                    {academicReport.titlePage.reportTypeTitle}
                  </p>
                  <h1 className="text-2xl sm:text-4xl font-serif font-bold text-[#123D32] leading-tight max-w-3xl">
                    {academicReport.titlePage.researchTopic}
                  </h1>
                  <p className="text-sm text-[#4A5D54] font-serif italic">
                    {academicReport.titlePage.primaryResearchQuestion}
                  </p>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-[#F7FAF8] border border-[#D1DFD6] rounded-lg p-4 text-xs">
                  <div>
                    <dt className="text-[#4A5D54] font-medium">Report Version</dt>
                    <dd className="font-semibold text-[#123D32] mt-0.5 tabular-nums">{academicReport.titlePage.reportVersion}</dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5D54] font-medium">Project ID</dt>
                    <dd className="font-mono text-[#123D32] mt-0.5">{academicReport.titlePage.projectId}</dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5D54] font-medium">Literature Scope</dt>
                    <dd className="font-semibold text-[#123D32] mt-0.5 tabular-nums">
                      {academicReport.corpusOverview.totalPapers} papers ({academicReport.corpusOverview.fullTextCount} full-text, {academicReport.corpusOverview.abstractOnlyCount} abstract-only)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5D54] font-medium">Verified Excerpts</dt>
                    <dd className="font-semibold text-[#123D32] mt-0.5 tabular-nums">
                      {academicReport.corpusOverview.totalEvidenceClaims} grounded claims
                    </dd>
                  </div>
                </dl>

                <div className="bg-[#FEF9E7] border border-[#E5C97B] rounded-lg p-4 text-xs text-[#6B4E00] space-y-1">
                  <div className="font-semibold text-[#123D32]">
                    Human Verification Disclosure
                  </div>
                  <p>{academicReport.validationSummary.unreviewedNotice}</p>
                  <p className="text-[11px] text-[#5F5023]">
                    Assigned Reviewer: {academicReport.validationSummary.reviewerName}. All exports remain available prior to formal validation sign-off.
                  </p>
                </div>

                {/* Interactive Table of Contents */}
                <nav aria-label="Report Table of Contents" className="bg-[#F7FAF8] border border-[#D1DFD6] rounded-lg p-5">
                  <h2 className="text-sm font-serif font-bold text-[#123D32] mb-3">
                    Table of Contents
                  </h2>
                  <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs">
                    {academicReport.tableOfContents.map(item => (
                      <li key={item.sectionNumber} className="flex items-baseline justify-between border-b border-dotted border-[#D1DFD6] pb-1">
                        <a
                          href={`#${item.anchor}`}
                          className="text-[#123D32] hover:text-[#176B50] hover:underline font-medium"
                        >
                          {item.sectionNumber}. {item.title}
                        </a>
                        <span className="text-[11px] font-mono text-[#4A5D54] tabular-nums">§{item.sectionNumber}</span>
                      </li>
                    ))}
                  </ol>
                </nav>
              </section>

              {/* SECTION 2: EXECUTIVE SUMMARY */}
              <section id="sec-2" className="report-section space-y-4">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  2. Executive Summary
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm leading-relaxed">
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#176B50]">2.1 Research Problem</h3>
                    <p className="text-[#1A2822] font-serif">{academicReport.executiveSummary.researchProblem}</p>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#176B50]">2.2 Scope of Literature Reviewed</h3>
                    <p className="text-[#1A2822] font-serif">{academicReport.executiveSummary.scopeOfLiterature}</p>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#176B50]">2.3 Main Findings</h3>
                    <p className="text-[#1A2822] font-serif">{academicReport.executiveSummary.mainFindings}</p>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#176B50]">2.4 Most Important Identified Gaps</h3>
                    <p className="text-[#1A2822] font-serif">{academicReport.executiveSummary.mostImportantGapsSummary}</p>
                  </div>
                </div>
              </section>

              {/* SECTION 3: LITERATURE CORPUS OVERVIEW */}
              <section id="sec-3" className="report-section space-y-5">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  3. Literature Corpus Overview
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="border border-[#D1DFD6] rounded-lg p-3 bg-[#F7FAF8]">
                    <div className="text-[#4A5D54]">Total Papers</div>
                    <div className="text-xl font-serif font-bold text-[#123D32] tabular-nums mt-0.5">{academicReport.corpusOverview.totalPapers}</div>
                  </div>
                  <div className="border border-[#D1DFD6] rounded-lg p-3 bg-[#F7FAF8]">
                    <div className="text-[#4A5D54]">Full-Text PDFs</div>
                    <div className="text-xl font-serif font-bold text-[#176B50] tabular-nums mt-0.5">{academicReport.corpusOverview.fullTextCount}</div>
                  </div>
                  <div className="border border-[#D1DFD6] rounded-lg p-3 bg-[#F7FAF8]">
                    <div className="text-[#4A5D54]">Abstract-Only / Limited</div>
                    <div className="text-xl font-serif font-bold text-[#123D32] tabular-nums mt-0.5">{academicReport.corpusOverview.abstractOnlyCount}</div>
                  </div>
                  <div className="border border-[#D1DFD6] rounded-lg p-3 bg-[#F7FAF8]">
                    <div className="text-[#4A5D54]">Publication Span</div>
                    <div className="text-base font-serif font-bold text-[#123D32] tabular-nums mt-1">{academicReport.corpusOverview.publicationYearSpan}</div>
                  </div>
                </div>

                <div className="text-xs space-y-1.5 text-[#1A2822]">
                  <p>
                    <strong className="text-[#123D32]">Domains Represented:</strong>{' '}
                    {academicReport.corpusOverview.domainsRepresented.join(', ') || 'Derived from corpus metadata'}
                  </p>
                  <p>
                    <strong className="text-[#123D32]">Methodologies &amp; Paradigms Represented:</strong>{' '}
                    {academicReport.corpusOverview.methodologiesRepresented.join(', ') || 'Not reported in extracted fields'}
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <div>
                    <p className="text-xs font-serif italic font-semibold text-[#123D32] mb-2">
                      {academicReport.corpusOverview.tableCaption}
                    </p>
                    <div className="overflow-x-auto border border-[#D1DFD6] rounded-lg">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-[#123D32] text-white">
                          <tr>
                            <th className="py-2 px-3 font-semibold">Publication Year</th>
                            <th className="py-2 px-3 font-semibold text-right">Paper Count</th>
                            <th className="py-2 px-3 font-semibold text-right">Share</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D1DFD6]">
                          {academicReport.corpusOverview.yearDistribution.map((y, idx) => (
                            <tr key={y.year} className={idx % 2 === 1 ? 'bg-[#F7FAF8]' : 'bg-white'}>
                              <td className="py-2 px-3 font-medium tabular-nums">{y.year}</td>
                              <td className="py-2 px-3 text-right tabular-nums">{y.count}</td>
                              <td className="py-2 px-3 text-right tabular-nums">{y.percentage}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Figure 1: Vector SVG Corpus Breakdown Chart */}
                  <figure className="border border-[#D1DFD6] rounded-lg p-4 bg-[#F7FAF8]">
                    {(() => {
                      const co = academicReport.corpusOverview;
                      const chartRows = [
                        { label: 'Full-Text PDFs', count: co.fullTextCount, color: '#123D32' },
                        { label: 'Abstract-Only', count: co.abstractOnlyCount, color: '#176B50' },
                        ...co.yearDistribution.slice(0, 5).map(y => ({
                          label: `Year ${y.year}`,
                          count: y.count,
                          color: '#5B9279'
                        }))
                      ];
                      const maxVal = Math.max(1, co.totalPapers, ...chartRows.map(r => r.count));
                      const svgH = chartRows.length * 28 + 16;
                      return (
                        <svg
                          viewBox={`0 0 420 ${svgH}`}
                          className="w-full h-auto"
                          role="img"
                          aria-label={co.figureCaption}
                        >
                          {chartRows.map((row, idx) => {
                            const y = idx * 28 + 10;
                            const barW = Math.max(row.count > 0 ? 6 : 0, Math.round((row.count / maxVal) * 210));
                            return (
                              <g key={row.label}>
                                <text x="4" y={y + 13} fontSize="11" fill="#1A2822" fontFamily="sans-serif">
                                  {row.label}
                                </text>
                                <rect x="135" y={y + 2} width="210" height="14" rx="2" fill="#E2ECE6" />
                                <rect x="135" y={y + 2} width={barW} height="14" rx="2" fill={row.color} />
                                <text x="355" y={y + 13} fontSize="11" fontWeight="bold" fill="#123D32" fontFamily="monospace">
                                  {row.count}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
                    <figcaption className="text-xs font-serif italic text-[#4A5D54] mt-2">
                      {academicReport.corpusOverview.figureCaption}
                    </figcaption>
                  </figure>
                </div>
              </section>

              {/* SECTION 4: COMPARATIVE LITERATURE ANALYSIS */}
              <section id="sec-4" className="report-section space-y-5">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  4. Comparative Literature Analysis
                </h2>
                <div>
                  <p className="text-xs font-serif italic font-semibold text-[#123D32] mb-2">
                    {academicReport.comparativeAnalysis.tableCaption}
                  </p>
                  <div className="overflow-x-auto border border-[#D1DFD6] rounded-lg">
                    <table className="w-full text-[11px] text-left border-collapse">
                      <thead className="bg-[#123D32] text-white">
                        <tr>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[140px]">Paper</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[150px]">Objectives</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[160px]">Methodologies &amp; Algorithms</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[110px]">Datasets</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[110px]">Evaluation Metrics</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[150px]">Key Findings</th>
                          <th className="py-2.5 px-2.5 font-semibold min-w-[160px]">Reported Limitations</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D1DFD6]">
                        {academicReport.comparativeAnalysis.paperRows.map((row, idx) => (
                          <tr key={row.paperId} className={idx % 2 === 1 ? 'bg-[#F7FAF8] align-top' : 'bg-white align-top'}>
                            <td className="py-2.5 px-2.5">
                              <div className="font-mono font-bold text-[#123D32]">{row.paperId} ({row.year})</div>
                              <div className="font-medium text-[#1A2822] mt-0.5">{row.title}</div>
                            </td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">{row.objective}</td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">
                              <div>{row.methodology}</div>
                              {row.algorithms !== 'Not reported' && (
                                <div className="text-[10px] text-[#4A5D54] mt-1">Algorithms: {row.algorithms}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">{row.dataset}</td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">{row.metrics}</td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">{row.keyFindings}</td>
                            <td className="py-2.5 px-2.5 text-[#1A2822]">{row.limitations}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs bg-[#F7FAF8] border border-[#D1DFD6] rounded-lg p-4">
                  <div>
                    <strong className="text-[#123D32]">Objectives Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.objectivesSummary}</span>
                  </div>
                  <div>
                    <strong className="text-[#123D32]">Methodologies Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.methodologiesSummary}</span>
                  </div>
                  <div>
                    <strong className="text-[#123D32]">Datasets Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.datasetsSummary}</span>
                  </div>
                  <div>
                    <strong className="text-[#123D32]">Evaluation Metrics Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.metricsSummary}</span>
                  </div>
                  <div>
                    <strong className="text-[#123D32]">Key Findings Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.resultsSummary}</span>
                  </div>
                  <div>
                    <strong className="text-[#123D32]">Reported Limitations Synthesis:</strong>{' '}
                    <span>{academicReport.comparativeAnalysis.limitationsSummary}</span>
                  </div>
                </div>
              </section>

              {/* SECTION 5: IDENTIFIED RESEARCH GAPS */}
              <section id="sec-5" className="report-section space-y-6">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  5. Identified Research Gaps
                </h2>

                {academicReport.identifiedResearchGaps.length === 0 ? (
                  <div className="bg-[#FEF9E7] border border-[#E5C97B] rounded-lg p-4 text-xs text-[#6B4E00]">
                    {finalReport.evidence_sufficiency?.message || 'No empirically supported research gaps were established from the analyzed corpus.'}
                  </div>
                ) : (
                  <div className="space-y-6">
                    {academicReport.identifiedResearchGaps.map(gap => (
                      <div key={gap.gapId} className="gap-card border border-[#D1DFD6] rounded-lg p-5 bg-[#FCFDFC] space-y-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#D1DFD6] pb-3">
                          <h3 className="text-base font-serif font-bold text-[#123D32]">
                            5.{gap.order} [{gap.gapId.toUpperCase()}] {gap.title}
                          </h3>
                          <div className="text-xs text-[#4A5D54]">
                            <span>{gap.gapType}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-semibold text-[#123D32]">{gap.evidenceStrengthLabel}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{gap.humanReviewStatus}</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                          <div>
                            <div className="font-semibold text-[#123D32] mb-1">Unresolved Problem</div>
                            <p className="text-[#1A2822] leading-relaxed">{gap.unresolvedProblem}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-[#123D32] mb-1">Addressed in Literature</div>
                            <p className="text-[#1A2822] leading-relaxed">{gap.addressedInLiterature}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-[#123D32] mb-1">What Remains Unresolved</div>
                            <p className="text-[#1A2822] leading-relaxed">{gap.whatRemainsUnresolved}</p>
                          </div>
                        </div>

                        <div className="text-xs space-y-1 text-[#1A2822]">
                          <p>
                            <strong className="text-[#123D32]">Supporting Papers:</strong>{' '}
                            {gap.supportingPapers.map(p => `${p.paperId} (${p.title}${p.year ? `, ${p.year}` : ''})`).join('; ') || 'None'}
                          </p>
                          <p>
                            <strong className="text-[#123D32]">Evidence Strength &amp; Justification:</strong>{' '}
                            {gap.evidenceStrengthLabel} — {gap.evidenceJustification}
                          </p>
                        </div>

                        {/* 5-Column Evidence Table */}
                        <div className="overflow-x-auto border border-[#D1DFD6] rounded-lg">
                          <table className="w-full text-[11px] text-left border-collapse">
                            <thead className="bg-[#123D32] text-white">
                              <tr>
                                <th className="py-2 px-2.5 font-semibold min-w-[130px]">Supporting Paper</th>
                                <th className="py-2 px-2.5 font-semibold min-w-[130px]">Relevant Finding or Limitation</th>
                                <th className="py-2 px-2.5 font-semibold min-w-[240px]">Evidence Excerpt</th>
                                <th className="py-2 px-2.5 font-semibold min-w-[85px]">Page</th>
                                <th className="py-2 px-2.5 font-semibold min-w-[150px]">Relevance</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#D1DFD6]">
                              {!gap.hasDirectEvidence ? (
                                <tr className="bg-[#FEF9E7]">
                                  <td className="py-2.5 px-2.5 text-[#4A5D54]">{gap.supportingPaperIds.join(', ') || 'Analyzed Corpus'}</td>
                                  <td className="py-2.5 px-2.5 text-[#4A5D54]">Reported Limitation Theme</td>
                                  <td className="py-2.5 px-2.5 font-medium italic text-[#7D5A00]">{gap.emptyEvidenceMessage}</td>
                                  <td className="py-2.5 px-2.5 text-[#4A5D54]">—</td>
                                  <td className="py-2.5 px-2.5 text-[#4A5D54]">No directly matched excerpt confirmed; human inspection required.</td>
                                </tr>
                              ) : (
                                gap.evidenceRows.map((row, rIdx) => (
                                  <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-[#F7FAF8] align-top' : 'bg-white align-top'}>
                                    <td className="py-2.5 px-2.5 font-medium text-[#123D32]">{row.supportingPaper}</td>
                                    <td className="py-2.5 px-2.5 text-[#1A2822]">{row.findingOrLimitation}</td>
                                    <td className="py-2.5 px-2.5 font-serif italic text-[#1A2822]">"{row.excerpt}"</td>
                                    <td className="py-2.5 px-2.5 font-mono tabular-nums text-[#123D32]">{row.page}</td>
                                    <td className="py-2.5 px-2.5 text-[#4A5D54]">{row.relevance}</td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* SECTION 6: CROSS-PAPER ANALYSIS */}
              <section id="sec-6" className="report-section space-y-5">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  6. Cross-Paper Analysis
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                  <div className="border border-[#D1DFD6] rounded-lg p-4 bg-[#F7FAF8] space-y-2">
                    <h3 className="text-sm font-serif font-bold text-[#123D32]">6.1 Common Limitations &amp; Recurring Patterns</h3>
                    {academicReport.crossPaperAnalysis.commonLimitations.length === 0 ? (
                      <p className="text-[#4A5D54]">No recurring limitation themes were extracted.</p>
                    ) : (
                      <ul className="space-y-2">
                        {academicReport.crossPaperAnalysis.commonLimitations.map((cl, idx) => (
                          <li key={idx}>
                            <strong className="text-[#123D32]">{cl.theme}</strong> ({cl.paperCount} paper(s): {cl.affectedPaperIds.join(', ')})
                            {cl.statements[0]?.text && (
                              <span className="block text-[#4A5D54] mt-0.5">— "{cl.statements[0].text}"</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="border border-[#D1DFD6] rounded-lg p-4 bg-[#F7FAF8] space-y-2">
                    <h3 className="text-sm font-serif font-bold text-[#123D32]">6.2 Methodological Differences &amp; Contradictions</h3>
                    {academicReport.crossPaperAnalysis.allTensions.length === 0 ? (
                      <p className="text-[#4A5D54]">No direct cross-paper empirical contradictions or methodological conflicts were detected in the inspected corpus.</p>
                    ) : (
                      <ul className="space-y-2">
                        {academicReport.crossPaperAnalysis.allTensions.map(t => (
                          <li key={t.id}>
                            <strong className="text-[#123D32]">{t.conflictType}: {t.topic}</strong>
                            <p className="text-[#1A2822] mt-0.5">{t.observationA} {t.observationB}</p>
                            <p className="text-[#4A5D54] italic mt-0.5">Implication: {t.implication}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>

              {/* SECTION 7: POTENTIAL FUTURE RESEARCH DIRECTIONS */}
              <section id="sec-7" className="report-section space-y-5">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  7. Potential Future Research Directions
                </h2>

                <div className="space-y-2 text-xs">
                  <h3 className="text-sm font-serif font-bold text-[#123D32]">7.1 Directions Grounded in Evidence-Supported Gaps</h3>
                  {academicReport.futureResearchDirections.groundedDirections.length === 0 ? (
                    <p className="text-[#4A5D54]">No evidence-grounded directions were formulated because no evidence-supported gaps were established.</p>
                  ) : (
                    <ul className="space-y-2 list-disc list-inside text-[#1A2822]">
                      {academicReport.futureResearchDirections.groundedDirections.map(d => (
                        <li key={d.gapId}>
                          <strong className="text-[#123D32]">[{d.gapId.toUpperCase()}] {d.gapTitle}:</strong> {d.direction}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <h3 className="text-sm font-serif font-bold text-[#123D32]">7.2 Speculative Opportunities (Author-Deferred Future Work)</h3>
                  <p className="text-[#6B4E00] bg-[#FEF9E7] border border-[#E5C97B] rounded p-3">
                    Epistemic Distinction: Entries below originate from author-proposed future work rather than empirically demonstrated failures and remain unvalidated hypotheses.
                  </p>
                  {academicReport.futureResearchDirections.speculativeOpportunities.length === 0 ? (
                    <p className="text-[#4A5D54]">No speculative future-work opportunities were reported in the analyzed corpus.</p>
                  ) : (
                    academicReport.futureResearchDirections.speculativeOpportunities.map(sp => (
                      <div key={sp.gapId} className="border border-[#D1DFD6] rounded-lg p-4 bg-white space-y-3">
                        <div className="font-serif font-bold text-sm text-[#123D32]">
                          [{sp.gapId.toUpperCase()}] {sp.title}
                        </div>
                        <p className="text-[#1A2822]">{sp.rationale}</p>
                        <p className="text-[#4A5D54]">
                          <strong className="text-[#123D32]">Proposed Exploratory Direction:</strong> {sp.potentialMethodology}
                        </p>
                        <div className="overflow-x-auto border border-[#D1DFD6] rounded-lg">
                          <table className="w-full text-[11px] text-left border-collapse">
                            <thead className="bg-[#123D32] text-white">
                              <tr>
                                <th className="py-2 px-2.5 font-semibold">Supporting Paper</th>
                                <th className="py-2 px-2.5 font-semibold">Relevant Finding or Limitation</th>
                                <th className="py-2 px-2.5 font-semibold">Evidence Excerpt</th>
                                <th className="py-2 px-2.5 font-semibold">Page</th>
                                <th className="py-2 px-2.5 font-semibold">Relevance</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#D1DFD6]">
                              {!sp.hasDirectEvidence ? (
                                <tr className="bg-[#FEF9E7]">
                                  <td className="py-2 px-2.5 text-[#4A5D54]">{sp.supportingPaperIds.join(', ') || 'Corpus'}</td>
                                  <td className="py-2 px-2.5 text-[#4A5D54]">Future Work Note</td>
                                  <td className="py-2 px-2.5 italic font-medium text-[#7D5A00]">{sp.emptyEvidenceMessage}</td>
                                  <td className="py-2 px-2.5 text-[#4A5D54]">—</td>
                                  <td className="py-2 px-2.5 text-[#4A5D54]">Author-deferred speculative trajectory.</td>
                                </tr>
                              ) : (
                                sp.evidenceRows.map((row, idx) => (
                                  <tr key={idx} className={idx % 2 === 1 ? 'bg-[#F7FAF8] align-top' : 'bg-white align-top'}>
                                    <td className="py-2 px-2.5 font-medium text-[#123D32]">{row.supportingPaper}</td>
                                    <td className="py-2 px-2.5">{row.findingOrLimitation}</td>
                                    <td className="py-2 px-2.5 font-serif italic">"{row.excerpt}"</td>
                                    <td className="py-2 px-2.5 font-mono tabular-nums">{row.page}</td>
                                    <td className="py-2 px-2.5 text-[#4A5D54]">{row.relevance}</td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* SECTION 8: RESEARCH QUESTIONS AND OBJECTIVES */}
              <section id="sec-8" className="report-section space-y-4">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  8. Research Questions and Objectives
                </h2>
                {academicReport.researchQuestionsAndObjectives.links.length === 0 ? (
                  <p className="text-xs text-[#4A5D54]">No research questions or objectives were formulated because corpus evidence was insufficient.</p>
                ) : (
                  <div>
                    <p className="text-xs font-serif italic font-semibold text-[#123D32] mb-2">
                      {academicReport.researchQuestionsAndObjectives.tableCaption}
                    </p>
                    <div className="overflow-x-auto border border-[#D1DFD6] rounded-lg">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-[#123D32] text-white">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold min-w-[95px]">RQ / Gap</th>
                            <th className="py-2.5 px-3 font-semibold min-w-[230px]">Research Question</th>
                            <th className="py-2.5 px-3 font-semibold min-w-[210px]">Associated Research Objective</th>
                            <th className="py-2.5 px-3 font-semibold min-w-[180px]">Rationale &amp; Review Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D1DFD6]">
                          {academicReport.researchQuestionsAndObjectives.links.map((link, idx) => (
                            <tr key={link.rqLabel} className={idx % 2 === 1 ? 'bg-[#F7FAF8] align-top' : 'bg-white align-top'}>
                              <td className="py-2.5 px-3">
                                <div className="font-mono font-bold text-[#123D32]">{link.rqLabel}</div>
                                <div className="font-mono text-[11px] text-[#176B50]">{link.gapId.toUpperCase()}</div>
                                <div className="text-[11px] text-[#4A5D54]">{link.gapCategory}</div>
                              </td>
                              <td className="py-2.5 px-3 font-serif text-[#1A2822]">{link.question}</td>
                              <td className="py-2.5 px-3 text-[#1A2822]">{link.objective}</td>
                              <td className="py-2.5 px-3 text-[#4A5D54]">
                                <div>{link.rationale}</div>
                                <div className="mt-1 font-medium text-[#123D32]">{link.humanReviewStatus}</div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              {/* SECTION 9: LIMITATIONS OF THIS ANALYSIS */}
              <section id="sec-9" className="report-section space-y-3 text-xs">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  9. Limitations of This Analysis
                </h2>
                <ul className="space-y-2.5 text-[#1A2822] leading-relaxed">
                  <li>
                    <strong className="text-[#123D32]">9.1 Abstract-Only &amp; Full-Text Availability:</strong>{' '}
                    {academicReport.limitationsOfAnalysis.abstractOnlyImpact}
                  </li>
                  <li>
                    <strong className="text-[#123D32]">9.2 Incomplete Source Reporting:</strong>{' '}
                    {academicReport.limitationsOfAnalysis.incompleteSourceReporting}
                  </li>
                  <li>
                    <strong className="text-[#123D32]">9.3 Automated Extraction Boundaries:</strong>{' '}
                    {academicReport.limitationsOfAnalysis.automatedExtractionLimits}
                  </li>
                  <li>
                    <strong className="text-[#123D32]">9.4 Corpus Epistemic Boundary:</strong>{' '}
                    {academicReport.limitationsOfAnalysis.corpusEpistemicBoundary}
                  </li>
                  <li>
                    <strong className="text-[#123D32]">9.5 Human Academic Verification Notice:</strong>{' '}
                    {academicReport.limitationsOfAnalysis.humanVerificationRequirement}
                  </li>
                </ul>
              </section>

              {/* SECTION 10: REFERENCES (IEEE FORMAT) */}
              <section id="sec-10" className="report-section space-y-3 text-xs text-[#1A2822]">
                <h2 className="text-xl font-serif font-bold text-[#123D32] border-b border-[#D1DFD6] pb-2">
                  10. References
                </h2>
                {academicReport.references.length === 0 ? (
                  <p className="text-[#4A5D54]">No corpus references recorded.</p>
                ) : (
                  <ol className="space-y-2 list-none pl-0">
                    {academicReport.references.map(ref => (
                      <li key={ref.index} className="pl-6 -indent-6 leading-relaxed">
                        <span>{ref.ieeeText}</span>{' '}
                        <span className="font-mono text-[11px] text-[#176B50]">
                          [{ref.scopeLabel}; {ref.verifiedEvidenceCount} verified excerpt(s)]
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </article>
          </div>
        )}

        {/* TAB 4: REPORT VALIDATION & QUALITY ASSESSMENT */}
        {hasData && activeTab === 'validation' && finalReport && (
          <ReportValidationDashboard
            finalReport={finalReport}
            output2Data={importedData}
            showToast={showToast}
          />
        )}

        {/* Raw JSON inspection modal with Copy & Download */}
        {showJsonModal && finalReport && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-xl max-w-3xl w-full p-6 shadow-xl max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 gap-2">
                <h3 className="text-sm font-bold text-[#123D32]">Output 3 JSON Manifest (Final Report)</h3>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={handleCopyJson}
                    className="bg-[#E8F1EA] hover:bg-[#D7E8DC] text-[#123D32] text-xs px-3 py-1 rounded-md font-semibold flex items-center space-x-1 cursor-pointer"
                  >
                    {copiedSection === 'json' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSection === 'json' ? 'Copied!' : 'Copy JSON'}</span>
                  </button>
                  <button
                    onClick={handleDownloadJson}
                    className="bg-[#123D32] hover:bg-[#176B50] text-white text-xs px-3 py-1 rounded-md font-semibold flex items-center space-x-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                  <button
                    onClick={() => setShowJsonModal(false)}
                    className="text-gray-400 hover:text-gray-600 text-sm font-bold cursor-pointer px-1"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <pre className="mt-3 bg-[#0D2D25] text-emerald-200 p-4 rounded-lg font-mono text-xs overflow-auto flex-1">
                {JSON.stringify(finalReport, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
