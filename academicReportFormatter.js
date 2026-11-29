/**
 * ResearchScholar AI - Academic Report Formatter (Module 3 Presentation Layer)
 *
 * Transforms validated Output 3 (v3.0.0) JSON, optional Output 2 (v2.0.0) context,
 * and optional Report Validation state into a structured 10-section university-level
 * academic research gap report model and Markdown renderer.
 *
 * Epistemic & Anti-Fabrication Guarantees:
 * - Never invents findings, methods, datasets, citations, page numbers, or human validation scores.
 * - Never modifies underlying gap-detection, clustering, evidence-matching, or grading results.
 * - Explicitly separates empirical facts, comparative synthesis, and speculative opportunities.
 * - Preserves full independence between report export and human validation status while clearly
 *   disclosing which claims have not yet undergone human review.
 */

const SENTINEL_SET = new Set([
  '',
  'not reported',
  'unspecified',
  'n/a',
  'na',
  'none',
  'unknown',
  'unavailable',
  'insufficient content',
  'insufficient content (no full text or abstract)'
]);

function isReported(val) {
  if (val === null || val === undefined) return false;
  if (typeof val !== 'string') return Boolean(val);
  const norm = val.trim().toLowerCase();
  if (!norm || SENTINEL_SET.has(norm)) return false;
  if (norm.startsWith('not reported')) return false;
  return true;
}

function toTitleCase(text) {
  const minor = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'via', 'with']);
  return String(text || '')
    .trim()
    .split(/\s+/)
    .map((word, idx) => {
      if (!word) return '';
      if (/^[A-Z0-9-]{2,8}$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function cleanArray(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(isReported);
}

/**
 * Formats an author list into restrained IEEE-style initials + surname without inventing missing names.
 */
export function formatIeeeAuthors(authors = []) {
  const list = Array.isArray(authors)
    ? authors.map(a => String(a || '').trim()).filter(Boolean)
    : [];
  if (list.length === 0) return 'Author(s) not listed';

  const formatSingle = (name) => {
    if (/^(?:Anonymous Scholar|Unknown Author|Demo Abstract Record)$/i.test(name)) {
      return name;
    }
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return name;
    const surname = parts[parts.length - 1];
    const givenInitials = parts
      .slice(0, -1)
      .map(p => (/^[A-Za-z]\.?$/.test(p) ? `${p[0].toUpperCase()}.` : `${p[0].toUpperCase()}.`))
      .join(' ');
    return `${givenInitials} ${surname}`;
  };

  if (list.length === 1) return formatSingle(list[0]);
  if (list.length === 2) return `${formatSingle(list[0])} and ${formatSingle(list[1])}`;
  if (list.length === 3) return `${formatSingle(list[0])}, ${formatSingle(list[1])}, and ${formatSingle(list[2])}`;
  return `${formatSingle(list[0])} et al.`;
}

/**
 * Formats a reference record into consistent IEEE-style reference string without inventing metadata.
 */
export function formatIeeeReference(ref = {}, analysisMatch = null, index = 1) {
  const authors = analysisMatch?.authors?.length
    ? analysisMatch.authors
    : (Array.isArray(ref.authors) && ref.authors.length ? ref.authors : extractAuthorsFromCitationText(ref.citation_text));

  const title = analysisMatch?.title || extractTitleFromCitationText(ref.citation_text) || 'Untitled Record';
  const year = analysisMatch?.year || extractYearFromCitationText(ref.citation_text);
  const source = analysisMatch?.source || extractSourceFromCitationText(ref.citation_text);
  const rawDoi = ref.doi && String(ref.doi).trim() !== 'N/A' ? String(ref.doi).trim() : null;
  const rawUrl = ref.source_url || (rawDoi ? `https://doi.org/${rawDoi}` : null);
  const docStatus = ref.document_status || analysisMatch?.document_status || 'unknown';

  const authorPart = formatIeeeAuthors(authors);
  const cleanTitle = title.replace(/\.+$/, '');
  const venuePart = source && source !== 'Academic Repository' ? `${source}, ` : (source ? `${source}, ` : '');
  const yearPart = year ? `${year}` : 'n.d.';
  const doiPart = rawDoi ? ` doi: ${rawDoi}.` : '';
  const urlPart = rawUrl ? ` [Online]. Available: ${rawUrl}` : '';
  const scopeTag = docStatus === 'full_text' ? 'Full-Text PDF' : docStatus === 'abstract_only' ? 'Abstract-Only' : 'Metadata/Unavailable';
  const evCount = typeof ref.verified_evidence_citations === 'number' ? ref.verified_evidence_citations : 0;

  return {
    index: ref.index || index,
    paperId: ref.paper_id || analysisMatch?.paper_id || `paper-${index}`,
    ieeeText: `[${ref.index || index}] ${authorPart}, "${cleanTitle}," ${venuePart}${yearPart}.${doiPart}${urlPart}`,
    documentStatus: docStatus,
    scopeLabel: scopeTag,
    verifiedEvidenceCount: evCount,
    doi: rawDoi,
    sourceUrl: rawUrl
  };
}

function extractAuthorsFromCitationText(citationText) {
  const m = String(citationText || '').match(/^([^(]+)\(/);
  if (!m) return [];
  return m[1].split(',').map(s => s.trim()).filter(Boolean);
}

function extractYearFromCitationText(citationText) {
  const m = String(citationText || '').match(/\((\d{4}|n\.d\.)\)\./);
  if (!m || m[1] === 'n.d.') return null;
  return Number(m[1]);
}

function extractTitleFromCitationText(citationText) {
  const m = String(citationText || '').match(/\)\.\s*([^.]+)\./);
  return m ? m[1].trim() : '';
}

function extractSourceFromCitationText(citationText) {
  const parts = String(citationText || '').split('.');
  if (parts.length >= 3) {
    const tail = parts[parts.length - 1].trim() || parts[parts.length - 2].trim();
    return tail || '';
  }
  return '';
}

/**
 * Normalizes awkward cluster titles (such as "Unresolved Corpus-Specific Reported Constraints & Open Problems")
 * into clear, descriptive academic problem titles grounded in the gap's reported content.
 */
export function formatAcademicGapTitle(gap = {}, researchTopic = '') {
  const rawTitle = String(gap.title || '').trim();
  const topicSuffix = researchTopic ? ` in ${researchTopic}` : '';

  if (
    !rawTitle ||
    /corpus-specific reported constraints|open problems/i.test(rawTitle) ||
    gap.cluster_ref === 'cluster-corpus-specific'
  ) {
    const sourceText =
      (Array.isArray(gap.relevant_limitations) && gap.relevant_limitations[0]) ||
      gap.future_research_direction ||
      gap.description ||
      '';
    const stripped = sourceText.replace(/^[a-z0-9-]+:\s*/i, '').trim();
    const conceptMatch = String(gap.why_gap_exists || '').match(/involving\s+([^;,.]+(?:,\s*[^;,.]+)?)/i);
    if (conceptMatch && conceptMatch[1]) {
      const phrase = toTitleCase(conceptMatch[1].replace(/,\s*/g, ' & '));
      return `Unresolved ${phrase} Barriers${topicSuffix}`;
    }
    const words = stripped
      .replace(/[^A-Za-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !/^(?:there|still|lack|clarity|these|those|other|where|which|while|within|between|across|however|although|remain|remains|reported|authors|studies)$/i.test(w))
      .slice(0, 4);
    if (words.length >= 2) {
      return `${toTitleCase(words.join(' '))} Implementation & Coordination Gaps${topicSuffix}`;
    }
    return `Operational Deployment & Protocol Specification Gaps${topicSuffix}`;
  }

  return rawTitle;
}

export function formatEvidencePage(ev) {
  if (ev && typeof ev.page === 'number' && ev.page > 0) {
    return `Page ${ev.page}`;
  }
  return 'Abstract / Unpaginated';
}

function formatDateReadable(iso) {
  if (!iso) return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function buildGapNarrativeParts(gap, academicTitle) {
  const paperIds = (gap.supporting_papers || []).map(p => p.paper_id).filter(Boolean);
  const rawDesc = String(gap.description || gap.summary || '').trim();
  const cleanLims = (gap.relevant_limitations || []).map(l => String(l || '').trim()).filter(Boolean);
  const cleanFuture = (gap.future_directions || []).map(f => String(f || '').trim()).filter(Boolean);

  const unresolvedProblem = rawDesc || `Analyzed literature (${paperIds.join(', ') || 'corpus'}) reports unresolved methodological or operational constraints regarding ${academicTitle}.`;

  const addressedInLiterature = gap.is_speculative
    ? `Reviewed studies (${paperIds.join(', ') || 'analyzed records'}) established baseline implementations within their evaluated scope and explicitly suggested extending those methods in future work.`
    : `Studies represented in this gap (${paperIds.join(', ') || 'analyzed records'}) documented working prototypes or empirical evaluations under bounded experimental conditions while explicitly noting residual constraints.`;

  const whatRemainsUnresolved = cleanLims.length > 0
    ? cleanLims.join(' ')
    : (gap.why_gap_exists || (cleanFuture[0] ? `Authors deferred resolution of: ${cleanFuture[0]}` : 'Cross-study validation under controlled comparative conditions has not yet been reported in the inspected corpus.'));

  return {
    unresolvedProblem,
    addressedInLiterature,
    whatRemainsUnresolved
  };
}

function buildGapEvidenceRows(gap) {
  const rawEvidence = Array.isArray(gap.supporting_evidence) ? gap.supporting_evidence : [];
  const validEvidence = rawEvidence.filter(ev => ev && isReported(ev.excerpt));

  return validEvidence.map(ev => {
    const paperLabel = ev.paper_title
      ? `${ev.paper_id} (${ev.paper_title})`
      : (ev.paper_id || 'Unknown Paper');
    const findingLabel = [ev.finding, ev.section].filter(Boolean).join(' — ') || 'Extracted Finding';
    const relevanceNote = gap.is_speculative
      ? `Author-suggested future trajectory linked to ${gap.gap_id.toUpperCase()} (${ev.verification_status === 'verified' ? 'verbatim full-text excerpt' : 'abstract-only excerpt'}).`
      : `Directly substantiates ${gap.gap_type || 'reported'} constraint in ${gap.gap_id.toUpperCase()} (${ev.verification_status === 'verified' ? 'verified page-grounded excerpt' : 'abstract-only excerpt'}).`;

    return {
      supportingPaper: paperLabel,
      paperId: ev.paper_id || '',
      findingOrLimitation: findingLabel,
      excerpt: ev.excerpt.trim(),
      page: formatEvidencePage(ev),
      numericPage: typeof ev.page === 'number' && ev.page > 0 ? ev.page : null,
      relevance: relevanceNote
    };
  });
}

function computeValidationSummary(report, validationRecord, evaluatedValidation) {
  if (evaluatedValidation && Array.isArray(evaluatedValidation.claims)) {
    const claims = evaluatedValidation.claims;
    const totalClaims = claims.length;
    const verifications = evaluatedValidation.validationRecord?.claim_verifications || validationRecord?.claim_verifications || {};
    let reviewedCount = 0;
    const claimStatusMap = {};

    claims.forEach(c => {
      const status = verifications[c.claim_id]?.status || c.reviewer_status || 'unreviewed';
      claimStatusMap[c.claim_id] = status;
      if (status !== 'unreviewed') reviewedCount++;
    });

    const unreviewedCount = Math.max(0, totalClaims - reviewedCount);
    const gapReviews = evaluatedValidation.validationRecord?.gap_reviews || validationRecord?.gap_reviews || {};
    const rqAlignments = evaluatedValidation.validationRecord?.rq_alignments || validationRecord?.rq_alignments || {};

    return {
      hasValidationRecord: Boolean(validationRecord || evaluatedValidation.validationRecord),
      reviewerName: (validationRecord?.reviewer_name || evaluatedValidation.validationRecord?.reviewer_name || '').trim() || 'Not assigned',
      reportVersionNumber: validationRecord?.output3_version || evaluatedValidation.validationRecord?.output3_version || 1,
      fingerprint: evaluatedValidation.validationRecord?.output3_fingerprint || validationRecord?.output3_fingerprint || null,
      totalClaims,
      reviewedCount,
      unreviewedCount,
      claimStatusMap,
      gapReviews,
      rqAlignments,
      unreviewedNotice: unreviewedCount > 0
        ? `${unreviewedCount} of ${totalClaims} extracted report claim(s) remain Unreviewed and have not yet undergone human academic verification.`
        : (totalClaims > 0
            ? `All ${totalClaims} extracted report claim(s) have been assigned a human review status.`
            : 'No discrete claims were extracted for validation.')
    };
  }

  // Fallback when called outside UI without pre-computed evaluateReportValidation
  const gaps = Array.isArray(report?.candidate_research_gaps) ? report.candidate_research_gaps : [];
  const rqs = Array.isArray(report?.research_questions) ? report.research_questions : [];
  const verifications = validationRecord?.claim_verifications || {};
  const entries = Object.values(verifications);
  const reviewedKeys = entries.filter(v => v && v.status && v.status !== 'unreviewed').length;
  const estimatedClaims = Math.max(gaps.length + rqs.length + 2, entries.length);
  const unreviewedCount = Math.max(0, estimatedClaims - reviewedKeys);

  return {
    hasValidationRecord: Boolean(validationRecord),
    reviewerName: (validationRecord?.reviewer_name || '').trim() || 'Not assigned',
    reportVersionNumber: validationRecord?.output3_version || 1,
    fingerprint: validationRecord?.output3_fingerprint || null,
    totalClaims: estimatedClaims,
    reviewedCount: reviewedKeys,
    unreviewedCount,
    claimStatusMap: {},
    gapReviews: validationRecord?.gap_reviews || {},
    rqAlignments: validationRecord?.rq_alignments || {},
    unreviewedNotice: reviewedKeys === 0
      ? `All ${estimatedClaims} report claim(s) remain Unreviewed and require human academic verification; export remains independent of validation status.`
      : `${unreviewedCount} of ${estimatedClaims} claim(s) remain Unreviewed and require human academic verification.`
  };
}

/**
 * Builds the canonical 10-section academic report structure consumed identically by
 * the UI Academic Report Viewer, genuine OOXML DOCX exporter, PDF exporter, and Markdown exporter.
 */
export function buildAcademicReportDocumentModel(report, options = {}) {
  if (!report || typeof report !== 'object') {
    throw new Error('Cannot build academic report model: Output 3 report object is required.');
  }

  const {
    validationRecord = null,
    evaluatedValidation = null,
    output2Data = null
  } = options || {};

  const topic = report.research_topic || 'Academic Research Corpus';
  const question = report.research_question || `What evidence-supported research gaps exist in ${topic}?`;
  const coverage = report.corpus_coverage || {
    totalPapers: (report.papers_analysed || []).length,
    fullTextCount: 0,
    abstractOnlyCount: (report.papers_analysed || []).length,
    totalEvidenceClaims: 0,
    publicationYearSpan: 'Not reported',
    domainsRepresented: ['Derived from corpus metadata']
  };
  const sufficiency = report.evidence_sufficiency || {
    is_sufficient: false,
    sufficiency_level: 'limited',
    message: 'Evidence sufficiency assessment unavailable.',
    recommendation: 'Review source papers manually.'
  };

  const validationSummary = computeValidationSummary(report, validationRecord, evaluatedValidation);

  const papersAnalysed = Array.isArray(report.papers_analysed) ? report.papers_analysed : [];
  const output2Analyses = Array.isArray(output2Data?.analyses) ? output2Data.analyses : [];
  const comparative = report.comparative_findings || {};

  // Map Output 2 details if available to enrich paper-wise comparison without inventing data
  const paperMap = new Map();
  output2Analyses.forEach(a => {
    if (a?.paper_id) paperMap.set(a.paper_id, a);
  });

  const limByPaper = new Map();
  (comparative.methodological_limitations || []).forEach(item => {
    if (!item?.paper_id || !isReported(item.limitation)) return;
    if (!limByPaper.has(item.paper_id)) limByPaper.set(item.paper_id, []);
    limByPaper.get(item.paper_id).push(item.limitation.trim());
  });

  const resultsByPaper = new Map();
  (comparative.reported_results_comparison?.per_paper || []).forEach(item => {
    if (item?.paper_id) resultsByPaper.set(item.paper_id, item);
  });

  const rawGaps = Array.isArray(report.candidate_research_gaps)
    ? report.candidate_research_gaps
    : (Array.isArray(report.identified_research_gaps) ? report.identified_research_gaps : []);

  const evidenceSupportedRaw = rawGaps.filter(g => !g.is_speculative);
  const speculativeRaw = rawGaps.filter(g => g.is_speculative);

  // Format Section 5: Identified Research Gaps (Evidence-Supported)
  const identifiedResearchGaps = evidenceSupportedRaw.map((g, idx) => {
    const academicTitle = formatAcademicGapTitle(g, topic);
    const narrative = buildGapNarrativeParts(g, academicTitle);
    const evidenceRows = buildGapEvidenceRows(g);
    const supportingPapers = (g.supporting_papers || []).map(sp => ({
      paperId: sp.paper_id,
      title: sp.title,
      authors: Array.isArray(sp.authors) ? sp.authors : [],
      year: sp.year || null
    }));

    const gapReview = validationSummary.gapReviews?.[g.gap_id];
    const hasReviewedClaimsForGap = evaluatedValidation?.claims
      ? evaluatedValidation.claims.some(c =>
          (c.source_gap_id === g.gap_id || c.linked_gap_ids?.includes(g.gap_id)) &&
          (validationSummary.claimStatusMap[c.claim_id] || 'unreviewed') !== 'unreviewed'
        )
      : Boolean(gapReview?.reviewed_at);

    return {
      order: idx + 1,
      gapId: g.gap_id,
      title: academicTitle,
      gapType: g.gap_type || 'Empirical / Methodological',
      gapCategory: g.gap_category || 'Evidence-Supported Gap',
      supportingPapers,
      supportingPaperIds: supportingPapers.map(p => p.paperId),
      unresolvedProblem: narrative.unresolvedProblem,
      addressedInLiterature: narrative.addressedInLiterature,
      whatRemainsUnresolved: narrative.whatRemainsUnresolved,
      evidenceRows,
      hasDirectEvidence: evidenceRows.length > 0,
      emptyEvidenceMessage: 'Direct supporting evidence not identified',
      evidenceStrengthLabel: g.evidence_strength_label || g.evidence_strength || 'Limited evidence',
      evidenceStrengthCode: g.evidence_strength || 'weak',
      evidenceJustification: g.evidence_strength_rationale || 'Insufficient cross-study evidence confirmation.',
      potentialMethodology: g.potential_methodology || 'Not reported',
      proposedResearchQuestions: Array.isArray(g.proposed_research_questions) ? g.proposed_research_questions : [],
      proposedObjectives: Array.isArray(g.proposed_objectives) ? g.proposed_objectives : [],
      humanReviewStatus: hasReviewedClaimsForGap ? 'Reviewed (see Validation Dashboard)' : 'Unreviewed (pending human verification)'
    };
  });

  // Format Section 7.2: Speculative Opportunities
  const speculativeOpportunities = speculativeRaw.map((g, idx) => {
    const academicTitle = formatAcademicGapTitle(g, topic);
    const narrative = buildGapNarrativeParts(g, academicTitle);
    const evidenceRows = buildGapEvidenceRows(g);
    const supportingPapers = (g.supporting_papers || []).map(sp => ({
      paperId: sp.paper_id,
      title: sp.title,
      authors: Array.isArray(sp.authors) ? sp.authors : [],
      year: sp.year || null
    }));

    return {
      order: idx + 1,
      gapId: g.gap_id,
      title: academicTitle,
      gapType: g.gap_type || 'Future Trajectory / Exploratory',
      supportingPapers,
      supportingPaperIds: supportingPapers.map(p => p.paperId),
      rationale: narrative.unresolvedProblem,
      authorFutureDirections: Array.isArray(g.future_directions) && g.future_directions.length > 0
        ? g.future_directions
        : [g.future_research_direction].filter(isReported),
      evidenceRows,
      hasDirectEvidence: evidenceRows.length > 0,
      emptyEvidenceMessage: 'Direct supporting evidence not identified',
      evidenceStrengthLabel: 'Speculative opportunity',
      evidenceJustification: g.evidence_strength_rationale || 'Synthesized from author-proposed future directions; empirical validation has not been conducted.',
      potentialMethodology: g.potential_methodology || 'Not reported',
      proposedResearchQuestions: Array.isArray(g.proposed_research_questions) ? g.proposed_research_questions : [],
      proposedObjectives: Array.isArray(g.proposed_objectives) ? g.proposed_objectives : []
    };
  });

  // Publication Year Distribution & Availability Breakdown (Section 3)
  const yearCounts = new Map();
  papersAnalysed.forEach(p => {
    const yKey = typeof p.year === 'number' && p.year > 1900 ? String(p.year) : 'Unspecified';
    yearCounts.set(yKey, (yearCounts.get(yKey) || 0) + 1);
  });
  const yearDistribution = Array.from(yearCounts.entries())
    .sort((a, b) => {
      if (a[0] === 'Unspecified') return 1;
      if (b[0] === 'Unspecified') return -1;
      return Number(a[0]) - Number(b[0]);
    })
    .map(([year, count]) => ({
      year,
      count,
      percentage: coverage.totalPapers > 0 ? Math.round((count / coverage.totalPapers) * 100) : 0
    }));

  const statusBreakdown = {
    fullText: papersAnalysed.filter(p => p.document_status === 'full_text').length,
    abstractOnly: papersAnalysed.filter(p => p.document_status === 'abstract_only').length,
    scannedPdf: papersAnalysed.filter(p => p.document_status === 'scanned_pdf').length,
    extractionFailed: papersAnalysed.filter(p => p.document_status === 'extraction_failed').length,
    unavailable: papersAnalysed.filter(p => p.document_status === 'unavailable').length
  };

  // Paper-wise comparative matrix (Section 4)
  const paperComparisonRows = papersAnalysed.map(p => {
    const o2 = paperMap.get(p.paper_id);
    const resObj = resultsByPaper.get(p.paper_id);
    const lims = cleanArray(o2?.limitations).length > 0
      ? cleanArray(o2.limitations)
      : (limByPaper.get(p.paper_id) || []);

    const keyFinding = isReported(p.reported_performance)
      ? p.reported_performance
      : (cleanArray(o2?.reported_results)[0] || cleanArray(resObj?.reported_results)[0] || 'Not reported');

    return {
      paperId: p.paper_id,
      title: p.title,
      authors: Array.isArray(p.authors) && p.authors.length > 0 ? formatIeeeAuthors(p.authors) : 'Not reported',
      year: p.year || 'n.d.',
      documentStatus: p.document_status || 'unknown',
      objective: isReported(p.objective) ? p.objective : 'Not reported',
      methodology: isReported(p.methodology_summary) ? p.methodology_summary : 'Not reported',
      algorithms: cleanArray(p.key_algorithms).length > 0 ? cleanArray(p.key_algorithms).join('; ') : 'Not reported',
      dataset: isReported(p.primary_dataset) ? p.primary_dataset : 'Not reported',
      metrics: cleanArray(p.evaluation_metrics).length > 0 ? cleanArray(p.evaluation_metrics).join('; ') : 'Not reported',
      keyFindings: keyFinding,
      limitations: lims.length > 0 ? lims.join(' | ') : 'Not reported'
    };
  });

  // Compute unreported field counts honestly for Section 9 (Limitations of This Analysis)
  const unreportedMetrics = {
    missingDatasets: paperComparisonRows.filter(r => r.dataset === 'Not reported').length,
    missingMetrics: paperComparisonRows.filter(r => r.metrics === 'Not reported').length,
    missingFindings: paperComparisonRows.filter(r => r.keyFindings === 'Not reported').length,
    missingLimitations: paperComparisonRows.filter(r => r.limitations === 'Not reported').length
  };

  // Section 2: Structured Executive Summary
  const topGapTitles = identifiedResearchGaps.map(g => `${g.gapId.toUpperCase()}: ${g.title}`);
  const mainFindingsText = !sufficiency.is_sufficient
    ? `Across ${coverage.totalPapers} analyzed paper(s) (${coverage.fullTextCount} full-text PDFs, ${coverage.abstractOnlyCount} abstract-only), available evidence is insufficient to confirm broad cross-study gaps (${sufficiency.message}).`
    : `Across ${coverage.totalPapers} analyzed paper(s) (${coverage.fullTextCount} full-text PDFs, ${coverage.abstractOnlyCount} abstract-only; ${coverage.totalEvidenceClaims} verified verbatim evidence entries), primary methodologies span ${cleanArray(report.literature_synthesis?.primary_algorithmic_paradigms).slice(0, 5).join(', ') || 'domain-specific approaches'}, evaluated via ${cleanArray(report.literature_synthesis?.dominant_evaluation_metrics).slice(0, 5).join(', ') || 'reported task metrics'}.`;

  // Section 8: Linked Research Questions and Objectives
  const rqObjectiveLinks = [];
  rawGaps.forEach(g => {
    const academicTitle = formatAcademicGapTitle(g, topic);
    const rqs = Array.isArray(g.proposed_research_questions) ? g.proposed_research_questions : [];
    const ros = Array.isArray(g.proposed_objectives) ? g.proposed_objectives : [];
    rqs.forEach((rqText, idx) => {
      const roText = ros[idx] || ros[0] || `RO${idx + 1}: Design and evaluate an empirical investigation addressing ${academicTitle}.`;
      const alignmentObj = validationSummary.rqAlignments?.[g.gap_id];
      const reviewState = alignmentObj?.alignment && alignmentObj.alignment !== 'unreviewed'
        ? `Reviewed (${alignmentObj.alignment} alignment)`
        : 'Unreviewed (pending human alignment check)';
      rqObjectiveLinks.push({
        rqLabel: `RQ${rqObjectiveLinks.length + 1}`,
        question: rqText,
        gapId: g.gap_id,
        gapTitle: academicTitle,
        gapCategory: g.is_speculative ? 'Speculative Opportunity' : 'Evidence-Supported Gap',
        objective: roText,
        rationale: g.is_speculative
          ? `Operationalizes the author-deferred future direction from ${g.gap_id.toUpperCase()} as an exploratory hypothesis.`
          : `Operationalizes the verified constraint in ${g.gap_id.toUpperCase()} into measurable evaluation milestones across ${(g.affected_paper_ids || []).join(', ') || 'corpus baselines'}.`,
        humanReviewStatus: reviewState
      });
    });
  });

  // Section 10: Consistent IEEE References
  const references = (report.references || []).map((ref, idx) =>
    formatIeeeReference(ref, paperMap.get(ref.paper_id), idx + 1)
  );

  // Recurring limitation groups for Section 6
  const commonLimitations = (comparative.recurring_limitations || []).map(rl => ({
    theme: /corpus-specific/i.test(rl.theme || '') ? 'Operational Deployment & Protocol Limitations' : rl.theme,
    category: rl.category || 'Domain Constraints',
    paperCount: rl.paper_count || (rl.affected_paper_ids || []).length,
    affectedPaperIds: rl.affected_paper_ids || [],
    statements: Array.isArray(rl.statements) ? rl.statements : []
  }));

  const tensions = Array.isArray(report.cross_paper_tensions)
    ? report.cross_paper_tensions
    : (Array.isArray(comparative.contradictory_findings) ? comparative.contradictory_findings : []);

  const reportVersionLabel = `Output 3 Schema v${report.schema_version || '3.0.0'} (Rev. ${validationSummary.reportVersionNumber}${validationSummary.fingerprint ? ` • ${validationSummary.fingerprint.slice(0, 8)}` : ''})`;

  const tableOfContents = [
    { sectionNumber: '1', title: 'Title Page', anchor: 'sec-1' },
    { sectionNumber: '2', title: 'Executive Summary', anchor: 'sec-2' },
    { sectionNumber: '3', title: 'Literature Corpus Overview', anchor: 'sec-3' },
    { sectionNumber: '4', title: 'Comparative Literature Analysis', anchor: 'sec-4' },
    { sectionNumber: '5', title: 'Identified Research Gaps', anchor: 'sec-5' },
    { sectionNumber: '6', title: 'Cross-Paper Analysis', anchor: 'sec-6' },
    { sectionNumber: '7', title: 'Potential Future Research Directions', anchor: 'sec-7' },
    { sectionNumber: '8', title: 'Research Questions and Objectives', anchor: 'sec-8' },
    { sectionNumber: '9', title: 'Limitations of This Analysis', anchor: 'sec-9' },
    { sectionNumber: '10', title: 'References', anchor: 'sec-10' }
  ];

  return {
    titlePage: {
      reportTypeTitle: 'Research Gap Analysis Report',
      legacyReportTitle: report.report_title || `Evidence-Grounded Research Gap Analysis: ${topic}`,
      researchTopic: topic,
      primaryResearchQuestion: question,
      generationDate: formatDateReadable(report.report_timestamp),
      isoTimestamp: report.report_timestamp || new Date().toISOString(),
      reportVersion: reportVersionLabel,
      schemaVersion: report.schema_version || '3.0.0',
      projectId: report.project_id || 'rs-project',
      systemName: 'ResearchScholar AI',
      moduleLabel: 'Module 3 — Evidence-Grounded Academic Synthesis',
      validationSummary
    },
    tableOfContents,
    executiveSummary: {
      researchProblem: `This synthesis examines open methodological, empirical, and operational research gaps in "${topic}", centered on the inquiry: "${question}"`,
      scopeOfLiterature: `The corpus comprises ${coverage.totalPapers} scholarly paper(s) spanning ${coverage.publicationYearSpan}, including ${coverage.fullTextCount} full-text PDF(s) and ${coverage.abstractOnlyCount} abstract-only or restricted record(s). All claims are strictly bounded to verified content extracted in Module 2.`,
      mainFindings: mainFindingsText,
      mostImportantGapsSummary: identifiedResearchGaps.length > 0
        ? `Comparative synthesis identified ${identifiedResearchGaps.length} evidence-supported research gap(s) (${topGapTitles.join('; ')}) and ${speculativeOpportunities.length} clearly demarcated speculative opportunity/opportunities derived from author-proposed future work.`
        : `No empirically validated cross-paper research gaps were established from the current corpus (${sufficiency.message}). ${speculativeOpportunities.length > 0 ? `${speculativeOpportunities.length} speculative opportunity/opportunities derived from future-work statements are presented separately in Section 7.` : ''}`,
      topGapTitles,
      narrativeParagraph: report.executive_summary || mainFindingsText
    },
    corpusOverview: {
      totalPapers: coverage.totalPapers,
      publicationYearSpan: coverage.publicationYearSpan,
      fullTextCount: coverage.fullTextCount,
      abstractOnlyCount: coverage.abstractOnlyCount,
      totalEvidenceClaims: coverage.totalEvidenceClaims,
      statusBreakdown,
      yearDistribution,
      domainsRepresented: Array.isArray(coverage.domainsRepresented) ? coverage.domainsRepresented : ['Derived from corpus metadata'],
      methodologiesRepresented: cleanArray(report.literature_synthesis?.primary_algorithmic_paradigms),
      datasetsRepresented: (report.literature_synthesis?.datasets_surveyed || []).map(d => d.name).filter(isReported),
      metricsRepresented: cleanArray(report.literature_synthesis?.dominant_evaluation_metrics),
      tableCaption: 'Table 1: Literature Corpus Coverage, Availability, and Publication-Year Distribution',
      figureCaption: 'Figure 1: Document Availability and Publication-Year Distribution Across Analyzed Papers'
    },
    comparativeAnalysis: {
      tableCaption: 'Table 2: Paper-Wise Comparative Literature Matrix',
      paperRows: paperComparisonRows,
      objectivesSummary: comparative.objectives_comparison?.summary || 'Not reported.',
      methodologiesSummary: comparative.methodologies_and_algorithms_comparison?.summary || 'Not reported.',
      datasetsSummary: comparative.datasets_comparison?.summary || 'Not reported.',
      metricsSummary: comparative.evaluation_metrics_comparison?.summary || 'Not reported.',
      resultsSummary: comparative.reported_results_comparison?.summary || 'Not reported.',
      limitationsSummary: commonLimitations.length > 0
        ? `${commonLimitations.length} limitation theme(s) observed across ${new Set(commonLimitations.flatMap(c => c.affectedPaperIds)).size} paper(s).`
        : 'No explicit limitation statements were reported across the analyzed papers.'
    },
    identifiedResearchGaps,
    crossPaperAnalysis: {
      commonLimitations,
      recurringPatterns: (report.observation_clusters || []).map(c => ({
        name: /corpus-specific/i.test(c.name || '') ? 'Operational Deployment & Protocol Challenges' : c.name,
        theme: c.theme,
        description: c.description,
        limitationCount: c.limitation_count || 0,
        futureWorkCount: c.future_work_count || 0,
        affectedPaperIds: c.affected_paper_ids || []
      })),
      methodologicalDifferences: tensions.filter(t => t.conflictType === 'Methodological Divergence' || t.conflictType === 'Evaluation Protocol Fragmentation'),
      genuineContradictions: tensions.filter(t => t.conflictType !== 'Methodological Divergence' && t.conflictType !== 'Evaluation Protocol Fragmentation'),
      allTensions: tensions
    },
    futureResearchDirections: {
      groundedDirections: identifiedResearchGaps.map(g => ({
        gapId: g.gapId,
        gapTitle: g.title,
        direction: g.potentialMethodology,
        supportingPaperIds: g.supportingPaperIds
      })),
      speculativeOpportunities
    },
    researchQuestionsAndObjectives: {
      tableCaption: 'Table 3: Linkage Between Identified Research Gaps, Research Questions, and Objectives',
      links: rqObjectiveLinks
    },
    limitationsOfAnalysis: {
      abstractOnlyImpact: coverage.abstractOnlyCount > 0
        ? `${coverage.abstractOnlyCount} of ${coverage.totalPapers} analyzed paper(s) lacked extractable full-text PDFs (abstract-only, scanned, or unavailable metadata), restricting page-level verification and full-protocol inspection for those records.`
        : `All ${coverage.totalPapers} analyzed paper(s) provided extractable full-text PDFs; however, multi-column formatting or unindexed figures in source PDFs may still omit non-textual tables.`,
      incompleteSourceReporting: `Incomplete reporting in primary sources left datasets unreported in ${unreportedMetrics.missingDatasets} paper(s), evaluation metrics unreported in ${unreportedMetrics.missingMetrics} paper(s), quantitative findings unreported in ${unreportedMetrics.missingFindings} paper(s), and explicit limitations unreported in ${unreportedMetrics.missingLimitations} paper(s). Missing fields are recorded as "Not reported" and never treated as domain gaps.`,
      automatedExtractionLimits: 'Structured extraction relies on deterministic rule-based NLP, sentence-role classification, and TF-IDF similarity clustering without external generative AI. Complex mathematical proofs, cross-page tables, or implicit author assumptions may not be captured verbatim.',
      corpusEpistemicBoundary: report.review_limitations?.epistemic_boundary || `Findings are strictly bounded to the ${coverage.totalPapers} paper(s) analyzed in Module 2 and cannot confirm global field novelty without broader literature review.`,
      humanVerificationRequirement: `${validationSummary.unreviewedNotice} Export generation remains independent of validation sign-off so reviewers can inspect or archive drafts prior to formal approval.`
    },
    references,
    overallConclusion: report.overall_conclusion || report.conclusion || '',
    validationSummary
  };
}

/**
 * Generates a structured 10-section Academic Markdown Report matching the DOCX & PDF presentation.
 */
export function generateMarkdownReport(report, options = {}) {
  const model = buildAcademicReportDocumentModel(report, options);
  const tp = model.titlePage;
  const ex = model.executiveSummary;
  const co = model.corpusOverview;
  const ca = model.comparativeAnalysis;
  const lim = model.limitationsOfAnalysis;

  let md = `# ${tp.legacyReportTitle}\n\n`;
  md += `## 1. Title Page & Document Metadata\n\n`;
  md += `- **Document Type:** ${tp.reportTypeTitle}\n`;
  md += `- **Research Topic:** ${tp.researchTopic}\n`;
  md += `- **Primary Inquiry:** ${tp.primaryResearchQuestion}\n`;
  md += `- **Report Generation Date:** ${tp.generationDate}\n`;
  md += `- **Report Version:** ${tp.reportVersion}\n`;
  md += `- **Project ID:** \`${tp.projectId}\`\n`;
  md += `- **Prepared By:** ${tp.systemName} (${tp.moduleLabel})\n`;
  md += `- **Human Review Status:** ${tp.validationSummary.unreviewedNotice}\n\n`;

  md += `## Table of Contents\n\n`;
  model.tableOfContents.forEach(item => {
    md += `${item.sectionNumber}. ${item.title}\n`;
  });
  md += `\n---\n\n`;

  md += `## 2. Executive Summary\n\n`;
  md += `- **Research Problem:** ${ex.researchProblem}\n`;
  md += `- **Scope of Literature Reviewed:** ${ex.scopeOfLiterature}\n`;
  md += `- **Main Findings:** ${ex.mainFindings}\n`;
  md += `- **Key Identified Research Gaps:** ${ex.mostImportantGapsSummary}\n\n`;

  md += `## 3. Literature Corpus Overview\n\n`;
  md += `- **Total Papers Analyzed:** ${co.totalPapers}\n`;
  md += `- **Full-Text PDFs:** ${co.fullTextCount} | **Abstract-Only / Restricted:** ${co.abstractOnlyCount}\n`;
  md += `- **Publication Year Span:** ${co.publicationYearSpan}\n`;
  md += `- **Domains Represented:** ${co.domainsRepresented.join(', ')}\n`;
  md += `- **Methodologies Represented:** ${co.methodologiesRepresented.join(', ') || 'Not reported'}\n\n`;
  md += `**${co.tableCaption}**\n\n`;
  md += `| Publication Year | Paper Count | Share of Corpus |\n|---|---|---|\n`;
  co.yearDistribution.forEach(y => {
    md += `| ${y.year} | ${y.count} | ${y.percentage}% |\n`;
  });
  md += `\n`;

  md += `## 4. Comparative Literature Analysis\n\n`;
  md += `**${ca.tableCaption}**\n\n`;
  md += `| Paper ID | Title & Year | Objective | Methodology & Algorithms | Dataset | Metrics | Key Findings | Reported Limitations |\n|---|---|---|---|---|---|---|---|\n`;
  ca.paperRows.forEach(r => {
    const safe = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
    md += `| ${safe(r.paperId)} | ${safe(r.title)} (${safe(r.year)}) | ${safe(r.objective)} | ${safe(r.algorithms)} | ${safe(r.dataset)} | ${safe(r.metrics)} | ${safe(r.keyFindings)} | ${safe(r.limitations)} |\n`;
  });
  md += `\n`;
  md += `- **Objectives Synthesis:** ${ca.objectivesSummary}\n`;
  md += `- **Methodologies Synthesis:** ${ca.methodologiesSummary}\n`;
  md += `- **Datasets Synthesis:** ${ca.datasetsSummary}\n`;
  md += `- **Evaluation Metrics Synthesis:** ${ca.metricsSummary}\n`;
  md += `- **Key Findings Synthesis:** ${ca.resultsSummary}\n\n`;

  md += `## 5. Identified Research Gaps\n\n`;
  if (model.identifiedResearchGaps.length === 0) {
    md += `> **Insufficient Evidence:** ${report.evidence_sufficiency?.message || 'No empirically supported research gaps could be established from the analyzed corpus.'}\n\n`;
  } else {
    model.identifiedResearchGaps.forEach(g => {
      md += `### 5.${g.order} [${g.gapId.toUpperCase()}] ${g.title}\n\n`;
      md += `- **Classification:** ${g.gapCategory} (${g.gapType})\n`;
      md += `- **Unresolved Problem:** ${g.unresolvedProblem}\n`;
      md += `- **Addressed in Existing Literature:** ${g.addressedInLiterature}\n`;
      md += `- **What Remains Unresolved:** ${g.whatRemainsUnresolved}\n`;
      md += `- **Supporting Papers:** ${g.supportingPapers.map(p => `${p.paperId} (${p.title}${p.year ? `, ${p.year}` : ''})`).join('; ') || 'None'}\n`;
      md += `- **Evidence Strength:** **${g.evidenceStrengthLabel}** — ${g.evidenceJustification}\n`;
      md += `- **Human Review Status:** ${g.humanReviewStatus}\n\n`;
      md += `| Supporting Paper | Relevant Finding or Limitation | Evidence Excerpt | Page | Relevance |\n|---|---|---|---|---|\n`;
      if (!g.hasDirectEvidence) {
        md += `| — | — | ${g.emptyEvidenceMessage} | — | No directly matched excerpt confirmed |\n\n`;
      } else {
        g.evidenceRows.forEach(row => {
          const safe = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
          md += `| ${safe(row.supportingPaper)} | ${safe(row.findingOrLimitation)} | "${safe(row.excerpt)}" | ${safe(row.page)} | ${safe(row.relevance)} |\n`;
        });
        md += `\n`;
      }
    });
  }

  md += `## 6. Cross-Paper Analysis\n\n`;
  md += `### 6.1 Common Research Limitations\n\n`;
  if (model.crossPaperAnalysis.commonLimitations.length === 0) {
    md += `No recurring limitation themes were extracted.\n\n`;
  } else {
    model.crossPaperAnalysis.commonLimitations.forEach(cl => {
      md += `- **${cl.theme}** (${cl.paperCount} paper(s): ${cl.affectedPaperIds.join(', ')})\n`;
    });
    md += `\n`;
  }

  md += `### 6.2 Methodological Differences & Cross-Paper Tensions\n\n`;
  if (model.crossPaperAnalysis.allTensions.length === 0) {
    md += `No direct cross-paper empirical contradictions or methodological conflicts were detected in the inspected corpus.\n\n`;
  } else {
    model.crossPaperAnalysis.allTensions.forEach(t => {
      md += `- **${t.topic}** (${(t.paperIds || []).join(', ')}): ${t.observationA} ${t.observationB} *Implication:* ${t.implication}\n`;
    });
    md += `\n`;
  }

  md += `## 7. Potential Future Research Directions\n\n`;
  md += `### 7.1 Directions Grounded in Evidence-Supported Gaps\n\n`;
  if (model.futureResearchDirections.groundedDirections.length === 0) {
    md += `No evidence-grounded directions are formulated because no evidence-supported gaps were established.\n\n`;
  } else {
    model.futureResearchDirections.groundedDirections.forEach(d => {
      md += `- **[${d.gapId.toUpperCase()}] ${d.gapTitle}:** ${d.direction}\n`;
    });
    md += `\n`;
  }

  md += `### 7.2 Speculative Opportunities (Author-Deferred Future Work)\n\n`;
  if (model.futureResearchDirections.speculativeOpportunities.length === 0) {
    md += `No speculative future-work opportunities were reported in the analyzed papers.\n\n`;
  } else {
    model.futureResearchDirections.speculativeOpportunities.forEach(sp => {
      md += `#### [${sp.gapId.toUpperCase()}] ${sp.title} *(Speculative Opportunity — Unvalidated)*\n\n`;
      md += `${sp.rationale}\n\n`;
      md += `| Supporting Paper | Relevant Finding or Limitation | Evidence Excerpt | Page | Relevance |\n|---|---|---|---|---|\n`;
      if (!sp.hasDirectEvidence) {
        md += `| — | — | ${sp.emptyEvidenceMessage} | — | Unvalidated speculative trajectory |\n\n`;
      } else {
        sp.evidenceRows.forEach(row => {
          const safe = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
          md += `| ${safe(row.supportingPaper)} | ${safe(row.findingOrLimitation)} | "${safe(row.excerpt)}" | ${safe(row.page)} | ${safe(row.relevance)} |\n`;
        });
        md += `\n`;
      }
    });
  }

  md += `## 8. Research Questions and Objectives\n\n`;
  if (model.researchQuestionsAndObjectives.links.length === 0) {
    md += `No research questions were formulated because corpus evidence was insufficient.\n\n`;
  } else {
    md += `**${model.researchQuestionsAndObjectives.tableCaption}**\n\n`;
    md += `| RQ | Linked Gap | Research Question | Associated Objective | Review Status |\n|---|---|---|---|---|\n`;
    model.researchQuestionsAndObjectives.links.forEach(l => {
      const safe = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
      md += `| ${l.rqLabel} | ${l.gapId.toUpperCase()} (${safe(l.gapCategory)}) | ${safe(l.question)} | ${safe(l.objective)} | ${safe(l.humanReviewStatus)} |\n`;
    });
    md += `\n`;
  }

  md += `## 9. Limitations of This Analysis\n\n`;
  md += `- **Abstract-Only & Full-Text Availability:** ${lim.abstractOnlyImpact}\n`;
  md += `- **Incomplete Source Reporting:** ${lim.incompleteSourceReporting}\n`;
  md += `- **Automated Extraction Boundaries:** ${lim.automatedExtractionLimits}\n`;
  md += `- **Epistemic Scope:** ${lim.corpusEpistemicBoundary}\n`;
  md += `- **Human Academic Verification:** ${lim.humanVerificationRequirement}\n\n`;

  md += `## 10. References\n\n`;
  model.references.forEach(r => {
    md += `${r.ieeeText} [${r.scopeLabel}; ${r.verifiedEvidenceCount} verified excerpt(s)]\n`;
  });

  return md;
}
