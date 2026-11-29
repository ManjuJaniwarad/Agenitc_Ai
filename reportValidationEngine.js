/**
 * ResearchScholar AI - Phase 2: Report Validation & Quality Assessment Engine
 *
 * Strictly separates automated structural/provenance checks from human expert judgments.
 * Never fabricates human evaluation scores, never labels metrics as "AI accuracy",
 * and never auto-marks claims as verified merely because a paper reference exists.
 */

import { isReportedValue, isExcerptRelevantToGap } from './researchGapEngine.js';

export const CLAIM_VERIFICATION_STATUSES = [
  'unreviewed',
  'supported',
  'partially_supported',
  'unsupported',
  'requires_further_investigation'
];

export const CLAIM_STATUS_LABELS = {
  unreviewed: 'Unreviewed',
  supported: 'Supported',
  partially_supported: 'Partially supported',
  unsupported: 'Unsupported',
  requires_further_investigation: 'Requires further investigation'
};

export const CLAIM_CATEGORIES = [
  { id: 'all', label: 'All Sections' },
  { id: 'evidence_supported_gaps', label: 'Candidate Gaps' },
  { id: 'speculative_opportunities', label: 'Speculative Opportunities' },
  { id: 'executive_summary', label: 'Executive Summary' },
  { id: 'comparative_findings', label: 'Comparative Findings' },
  { id: 'research_questions', label: 'Research Questions' },
  { id: 'objectives', label: 'Objectives' },
  { id: 'conclusions', label: 'Conclusions' }
];

export const PROVENANCE_CLASSIFICATIONS = {
  direct_evidence: 'Direct Empirical Evidence',
  comparative_synthesis: 'Comparative Synthesis',
  speculative_extrapolation: 'Speculative Extrapolation'
};

export const GAP_REVIEW_CRITERIA = [
  { key: 'relevance', label: 'Relevance', description: 'Alignment with the stated research topic and inquiry scope.' },
  { key: 'evidence_support', label: 'Evidence support', description: 'Degree to which cited excerpts and paper findings substantiate the gap.' },
  { key: 'clarity', label: 'Clarity', description: 'Precision and unambiguous framing of the problem and boundary conditions.' },
  { key: 'researchability', label: 'Researchability', description: 'Feasibility of formulating testable hypotheses, experiments, or evaluations.' },
  {
    key: 'novelty_potential',
    label: 'Novelty potential',
    description: 'Requires broader literature verification beyond the analyzed corpus and expert domain judgment.'
  }
];

export const RQ_ALIGNMENT_LEVELS = [
  { value: 'unreviewed', label: 'Pending review' },
  { value: 'strong', label: 'Strong alignment' },
  { value: 'moderate', label: 'Moderate alignment' },
  { value: 'weak', label: 'Weak alignment' },
  { value: 'missing', label: 'Missing / disconnected' }
];

export const NOVELTY_DISCLOSURE =
  'Novelty potential cannot be confirmed from the analyzed corpus alone; it requires broader literature verification and expert domain judgment.';

export const EPISTEMIC_VALIDATION_DISCLAIMER =
  'Validation metrics measure human-reviewed evidence traceability, reviewer quality ratings, and structural completeness. They do not represent AI accuracy and do not prove scientific validity.';

export const CLAIM_EXTRACTION_SCOPE_DISCLOSURE =
  'Automated extraction decomposes all 8 Output 3 report sections (Candidate Gaps, Speculative Opportunities, Executive Summary, Comparative Findings across 10 dimensions, Research Questions, Objectives, and Conclusions) into discrete claims while filtering headings and boilerplate. Direct evidence, comparative synthesis, and speculative extrapolations remain separated, and all claims begin as Unreviewed.';

const VOLATILE_FINGERPRINT_KEYS = new Set([
  'report_timestamp',
  'analysis_timestamp',
  'search_timestamp',
  'exported_at',
  'created_at',
  'updated_at'
]);

function canonicalizeValue(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val.map(item => canonicalizeValue(item));
  }
  if (typeof val === 'object') {
    const out = {};
    const keys = Object.keys(val)
      .filter(k => !VOLATILE_FINGERPRINT_KEYS.has(k))
      .sort();
    for (const k of keys) {
      out[k] = canonicalizeValue(val[k]);
    }
    return out;
  }
  return String(val);
}

function fnv1aHex(inputStr, seed = 2166136261) {
  let hash = seed >>> 0;
  for (let i = 0; i < inputStr.length; i++) {
    hash ^= inputStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a deterministic 64-bit fingerprint over canonicalized Output 3 report content across all sections,
 * excluding volatile timestamps. Any change to executive summary, comparative findings, gaps, tensions,
 * research questions, objectives, conclusions, papers analysed, or references changes this fingerprint.
 */
export function computeOutput3Fingerprint(report) {
  if (!report || typeof report !== 'object' || Object.keys(report).length === 0) {
    return 'empty-report';
  }
  const canonicalPayload = canonicalizeValue({
    schema_version: report.schema_version || '3.0.0',
    project_id: report.project_id || '',
    report_title: report.report_title || '',
    research_topic: report.research_topic || '',
    research_question: report.research_question || '',
    executive_summary: report.executive_summary || '',
    evidence_sufficiency: report.evidence_sufficiency || null,
    papers_analysed: report.papers_analysed || [],
    comparative_findings: report.comparative_findings || null,
    candidate_research_gaps: getReportGaps(report),
    cross_paper_tensions: report.cross_paper_tensions || [],
    supporting_evidence: report.supporting_evidence || [],
    research_questions: report.research_questions || [],
    objectives: report.objectives || [],
    proposed_future_methodology: report.proposed_future_methodology || [],
    overall_conclusion: report.overall_conclusion || '',
    conclusion: report.conclusion || '',
    review_limitations: report.review_limitations || null,
    references: report.references || []
  });
  const serialized = JSON.stringify(canonicalPayload);
  const h1 = fnv1aHex(serialized, 2166136261);
  const h2 = fnv1aHex(serialized.split('').reverse().join(''), 33554467);
  return `${h1}${h2}`;
}

/**
 * Generates a deterministic structural signature and storage key for an Output 3 report
 * bound to exact project_id and canonical Output 3 content fingerprint without mutating Output 3.
 */
export function buildReportValidationKey(report) {
  if (!report || typeof report !== 'object' || Object.keys(report).length === 0) {
    return 'rs-validation::empty';
  }
  const projectId = report.project_id || 'unknown-project';
  const fingerprint = computeOutput3Fingerprint(report);
  return `rs-val::${projectId}::${fingerprint}`;
}

export function getReportGaps(report) {
  if (!report || typeof report !== 'object') return [];
  if (Array.isArray(report.candidate_research_gaps)) return report.candidate_research_gaps;
  if (Array.isArray(report.identified_research_gaps)) return report.identified_research_gaps;
  return [];
}

/**
 * Detects whether Output 3 content has changed relative to previously persisted validation records
 * for the same project_id, preventing stale assessments from silently applying to modified reports.
 */
export function detectValidationVersionMismatch(report, historyRecords = []) {
  const currentFingerprint = computeOutput3Fingerprint(report);
  const currentStorageKey = buildReportValidationKey(report);
  const list = Array.isArray(historyRecords) ? historyRecords : [];

  const exactMatch = list.find(
    r => r && (r.output3_fingerprint === currentFingerprint || r.storage_key === currentStorageKey)
  ) || null;

  const staleRecords = list
    .filter(r => r && r.storage_key !== currentStorageKey && r.output3_fingerprint !== currentFingerprint)
    .sort((a, b) => {
      const tA = Date.parse(a.updated_at || a.created_at || 0) || 0;
      const tB = Date.parse(b.updated_at || b.created_at || 0) || 0;
      return tB - tA;
    });

  const maxVersion = list.reduce((max, r) => {
    const v = Number(r?.output3_version);
    return Number.isFinite(v) && v > max ? v : max;
  }, 0);

  return {
    currentFingerprint,
    currentStorageKey,
    hasExactMatch: Boolean(exactMatch),
    exactMatchRecord: exactMatch,
    hasPriorVersionsForDifferentContent: staleRecords.length > 0,
    isModifiedReport: staleRecords.length > 0 && !exactMatch,
    staleRecords,
    latestStaleRecord: staleRecords[0] || null,
    nextVersionNumber: exactMatch?.output3_version || maxVersion + 1
  };
}

/**
 * Creates a fresh, empty validation record (no fabricated scores or pre-verified claims).
 */
export function createEmptyValidationRecord(report, reviewerName = '', options = {}) {
  const now = new Date().toISOString();
  const storageKey = buildReportValidationKey(report);
  const fingerprint = computeOutput3Fingerprint(report);
  return {
    schema_version: '1.0.0',
    validation_id: `val-${Date.now().toString(36)}`,
    storage_key: storageKey,
    project_id: report?.project_id || '',
    output3_fingerprint: fingerprint,
    output3_version: Number(options?.output3_version) || 1,
    report_title: report?.report_title || '',
    report_timestamp: report?.report_timestamp || null,
    reviewer_name: String(reviewerName || '').trim(),
    created_at: now,
    updated_at: now,
    claim_verifications: {},
    gap_reviews: {},
    rq_alignments: {},
    removed_claim_ids: [],
    edited_claims: {}
  };
}

function normalizeClaimTextKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isBoilerplateOrHeading(text) {
  const clean = String(text || '').trim();
  if (!clean || !isReportedValue(clean)) return true;
  if (clean.length < 18) return true;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 3) return true;
  if (/^(?:\d+\.\s*)?(?:executive summary|introduction|methodology|results|limitations|future work|conclusion|references|comparative findings)$/i.test(clean)) {
    return true;
  }
  if (/^in accordance with strict anti-fabrication rules/i.test(clean)) {
    return true;
  }
  return false;
}

function splitSubstantiveSentences(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .replace(/\r?\n+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map(s => s.trim())
    .filter(s => !isBoilerplateOrHeading(s));
}

function normalizeExcerpt(ev, papersMap) {
  const page = typeof ev?.page === 'number' && ev.page > 0 ? ev.page : null;
  const section = ev?.section || (page ? 'Body' : 'Abstract');
  const evidenceStatus = ev?.evidence_status || (page ? 'verbatim_full_text' : 'verbatim_abstract');
  const verificationStatus = ev?.verification_status || (page ? 'verified' : 'abstract_only');
  const isAbstractOnly = !page && (
    evidenceStatus === 'verbatim_abstract' ||
    verificationStatus === 'abstract_only' ||
    /\babstract\b/i.test(section)
  );
  return {
    paper_id: ev?.paper_id || 'Unknown',
    paper_title: ev?.paper_title || papersMap.get(ev?.paper_id)?.title || 'Unknown Title',
    finding: ev?.finding || null,
    excerpt: ev?.excerpt || '',
    page,
    section,
    evidence_status: evidenceStatus,
    verification_status: verificationStatus,
    is_abstract_only: isAbstractOnly
  };
}

const MATCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'across', 'under', 'over',
  'between', 'among', 'study', 'studies', 'paper', 'papers', 'research', 'analysis', 'reported',
  'evidence', 'results', 'findings', 'method', 'methods', 'approach', 'approaches', 'using',
  'based', 'model', 'models', 'data', 'corpus', 'comparison', 'comparative', 'gap', 'gaps',
  'claim', 'claims', 'without', 'within', 'their', 'these', 'those', 'were', 'have', 'been',
  'more', 'most', 'only', 'such', 'than', 'also', 'when', 'where', 'which', 'while', 'what', 'how',
  'fundamental', 'limitation', 'limitations', 'conventional', 'traditional', 'existing', 'general',
  'specific', 'potential', 'challenge', 'challenges', 'however', 'thereby', 'including'
]);

function tokenizeMeaningfulTerms(text) {
  return Array.from(new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 3 && !MATCH_STOPWORDS.has(t))
  ));
}

function computeTokenOverlap(textA, textB) {
  const tokensA = tokenizeMeaningfulTerms(textA);
  const tokensB = new Set(tokenizeMeaningfulTerms(textB));
  if (tokensA.length === 0 || tokensB.size === 0) return { sharedCount: 0, ratio: 0 };
  let sharedCount = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) sharedCount++;
  }
  const denom = Math.min(tokensA.length, tokensB.size);
  return { sharedCount, ratio: denom > 0 ? sharedCount / denom : 0 };
}

function inferEvidenceCategory(ev) {
  const finding = String(ev?.finding || '').toLowerCase();
  const section = String(ev?.section || '').toLowerCase();

  if (/dataset|corpus|cohort|benchmark/.test(finding)) return 'datasets';
  if (/metric|evaluation/.test(finding)) return 'metrics';
  if (/limitation|problem|weakness|constraint|drawback/.test(finding) || /limitation/.test(section)) return 'limitations';
  if (/future|opportunit|direction/.test(finding) || /future/.test(section)) return 'future_work';
  if (/method|algorithm|architecture|protocol/.test(finding) || /\b(?:method|methodology|architecture)\b/.test(section)) return 'methodology';
  if (/result|performance|experiment/.test(finding) || /\b(?:results?|experiments?)\b/.test(section)) return 'results';
  if (/objective|aim|purpose/.test(finding) || /\bobjective\b/.test(section)) return 'objectives';
  return 'general';
}

function buildEvidencePool(report, output2Data, papersMap) {
  const pool = [];
  const byKey = new Map();

  const register = (rawEv, fallbackPaperId = null, fallbackPaperTitle = null) => {
    if (!rawEv || !isReportedValue(rawEv.excerpt)) return;
    const norm = normalizeExcerpt(
      {
        ...rawEv,
        paper_id: rawEv.paper_id || fallbackPaperId,
        paper_title: rawEv.paper_title || fallbackPaperTitle
      },
      papersMap
    );
    const key = `${norm.paper_id}::${normalizeClaimTextKey(norm.excerpt).slice(0, 100)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, norm);
      pool.push(norm);
    } else {
      // Enrich missing metadata (prefer specific finding and full-text page number)
      if (!existing.finding && norm.finding) existing.finding = norm.finding;
      if (!existing.page && norm.page) {
        existing.page = norm.page;
        existing.evidence_status = norm.evidence_status;
        existing.verification_status = norm.verification_status;
        existing.is_abstract_only = norm.is_abstract_only;
      }
    }
  };

  (output2Data?.analyses || []).forEach(a => {
    (a?.evidence || []).forEach(ev => register(ev, a.paper_id, a.title));
  });
  (report?.supporting_evidence || []).forEach(ev => register(ev));
  getReportGaps(report).forEach(g => {
    (g?.supporting_evidence || []).forEach(ev => register(ev));
  });

  return pool;
}

/**
 * Matches ONLY genuinely relevant evidence excerpts for a claim based on explicit paper IDs,
 * evidence category (datasets, metrics, methodology, results, limitations, future_work, objectives),
 * and lexical content overlap. Never returns arbitrary global first-N ledger excerpts.
 */
function matchEvidenceForClaim(evidencePool, {
  paperIds = [],
  allowedCategories = null,
  claimText = '',
  referenceTerms = [],
  requireLexicalOverlap = false,
  minSharedTokens = 2,
  maxCount = 3
} = {}) {
  if (!Array.isArray(evidencePool) || evidencePool.length === 0) return [];
  const allowedPaperSet = new Set((paperIds || []).filter(Boolean));
  if (allowedPaperSet.size === 0) return [];

  const categorySet = Array.isArray(allowedCategories) && allowedCategories.length > 0
    ? new Set(allowedCategories)
    : null;

  const queryText = `${claimText || ''} ${(referenceTerms || []).filter(isReportedValue).join(' ')}`.trim();
  const refLowerTerms = (referenceTerms || [])
    .filter(isReportedValue)
    .map(t => String(t).toLowerCase().trim())
    .filter(t => t.length >= 2);

  const scored = [];
  for (const ev of evidencePool) {
    if (!allowedPaperSet.has(ev.paper_id)) continue;

    const evCategory = inferEvidenceCategory(ev);
    const excerptLower = String(ev.excerpt || '').toLowerCase();
    const hasExplicitTermMatch = refLowerTerms.some(term => excerptLower.includes(term));

    if (categorySet) {
      const directCategoryHit = categorySet.has(evCategory);
      // Allow explicit named dataset/metric/algorithm match ONLY when excerpt is generic OR in an adjacent non-conflicting role
      const adjacentDatasetMatch = categorySet.has('datasets') &&
        evCategory === 'general' &&
        (hasExplicitTermMatch || /\b(dataset|corpus|cohort|benchmark)\b/.test(excerptLower));
      const adjacentMetricMatch = categorySet.has('metrics') &&
        (evCategory === 'general' || evCategory === 'results') &&
        hasExplicitTermMatch;
      const adjacentMethodMatch = categorySet.has('methodology') &&
        evCategory === 'general' &&
        hasExplicitTermMatch;

      if (!directCategoryHit && !adjacentDatasetMatch && !adjacentMetricMatch && !adjacentMethodMatch) {
        continue;
      }
    }

    const overlap = queryText ? computeTokenOverlap(queryText, ev.excerpt) : { sharedCount: 0, ratio: 0 };
    if (requireLexicalOverlap && !hasExplicitTermMatch && overlap.sharedCount < minSharedTokens) {
      continue;
    }

    let score = 0;
    if (categorySet && categorySet.has(evCategory)) score += 4;
    if (hasExplicitTermMatch) score += 4;
    score += overlap.sharedCount * 1.5 + overlap.ratio * 2;
    if (ev.page) score += 0.5;

    scored.push({ ev, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map(item => item.ev);
}

function collectMatchedGapEvidence(gap, paperIds, evidencePool, papersMap, isSpeculative = false) {
  const allowedPapers = new Set(paperIds || []);
  const allowResults = gap?.cluster_ref === 'cross-paper-tension';
  const relevantLims = Array.isArray(gap?.relevant_limitations) ? gap.relevant_limitations.join(' ') : '';
  const gapQueryText = `${relevantLims} ${gap?.description || gap?.summary || ''} ${gap?.title || ''}`.trim();

  const directGapEvidence = (gap?.supporting_evidence || [])
    .map(ev => normalizeExcerpt(ev, papersMap))
    .filter(ev =>
      isReportedValue(ev.excerpt) &&
      (allowedPapers.size === 0 || allowedPapers.has(ev.paper_id)) &&
      isExcerptRelevantToGap(ev, gapQueryText, { isSpeculative, allowResults })
    );

  if (directGapEvidence.length > 0) {
    return directGapEvidence.slice(0, 6);
  }

  const matched = matchEvidenceForClaim(evidencePool, {
    paperIds,
    allowedCategories: isSpeculative
      ? ['future_work', 'limitations']
      : (allowResults ? ['limitations', 'results', 'methodology'] : ['limitations']),
    claimText: gapQueryText,
    requireLexicalOverlap: true,
    minSharedTokens: 2,
    maxCount: 4
  });

  return matched.filter(ev => isExcerptRelevantToGap(ev, gapQueryText, { isSpeculative, allowResults }));
}

function buildProvenanceNote(excerpts, paperIds, defaultNote) {
  const hasExcerpts = excerpts.some(e => isReportedValue(e.excerpt));
  const fullTextExcerpts = excerpts.filter(e => typeof e.page === 'number' && e.page > 0);
  const abstractOnlyExcerpts = excerpts.filter(e => !(typeof e.page === 'number' && e.page > 0));
  const pages = Array.from(new Set(fullTextExcerpts.map(e => e.page)));

  if (pages.length > 0 && abstractOnlyExcerpts.length > 0) {
    return `Automated check: ${excerpts.length} matched excerpt(s) (${fullTextExcerpts.length} full-text at ${pages.map(p => `p. ${p}`).join(', ')}; ${abstractOnlyExcerpts.length} abstract-only). Requires human verification.`;
  }
  if (pages.length > 0) {
    return `Automated check: ${fullTextExcerpts.length} directly matched full-text excerpt(s) with page reference(s) (${pages.map(p => `p. ${p}`).join(', ')}). Requires human verification.`;
  }
  if (hasExcerpts) {
    return `Automated check: ${excerpts.length} directly matched abstract-only/unpaginated excerpt(s) across ${paperIds.length || 'referenced'} paper(s) (no page numbers). Requires human verification.`;
  }
  return defaultNote || 'No directly matched evidence excerpt found. General paper references preserved separately; human investigation required.';
}

/**
 * Extracts reviewable claims across ALL 8 Output 3 sections for human evidence verification:
 *   1. Candidate research gaps (evidence-supported)
 *   2. Speculative research opportunities (clearly demarcated)
 *   3. Executive summary
 *   4. Comparative findings & 10 comparative dimensions (+ cross-paper tensions)
 *   5. Research questions
 *   6. Research objectives
 *   7. Evidence-based conclusions
 *   (Plus provenance links to papers_analysed & supporting_evidence ledger)
 *
 * Automated provenance checks are kept strictly separate from human verification status (which starts 'unreviewed').
 * When `validationRecord` is supplied, reviewer edits (`edited_claims`) and exclusions (`removed_claim_ids`) are applied
 * strictly in the validation view without mutating Output 3.
 */
export function extractReportClaims(report, output2Data = null, validationRecord = null) {
  if (!report || typeof report !== 'object' || Object.keys(report).length === 0) return [];

  const papersMap = new Map();
  (report.papers_analysed || []).forEach(p => {
    if (p?.paper_id) papersMap.set(p.paper_id, p);
  });
  (output2Data?.analyses || []).forEach(a => {
    if (a?.paper_id) {
      const existing = papersMap.get(a.paper_id);
      papersMap.set(a.paper_id, existing ? { ...existing, ...a } : a);
    }
  });

  const allCorpusPaperIds = Array.from(papersMap.keys());
  const evidencePool = buildEvidencePool(report, output2Data, papersMap);
  const rawClaims = [];
  const seenTextKeys = new Set();
  const seenClaimIds = new Set();

  const pushClaim = (claimObj) => {
    const cleanText = String(claimObj.claim_text || '').trim();
    if (!cleanText || !isReportedValue(cleanText)) return;

    const textKey = normalizeClaimTextKey(cleanText);
    if (!textKey || seenTextKeys.has(textKey)) return;

    let candidateId = claimObj.claim_id;
    let suffix = 2;
    while (seenClaimIds.has(candidateId)) {
      candidateId = `${claimObj.claim_id}-${suffix++}`;
    }

    seenTextKeys.add(textKey);
    seenClaimIds.add(candidateId);

    const excerpts = Array.isArray(claimObj.evidence_excerpts) ? claimObj.evidence_excerpts : [];
    const pageNumbers = Array.from(
      new Set(excerpts.map(e => e.page).filter(p => typeof p === 'number' && p > 0))
    );

    rawClaims.push({
      ...claimObj,
      claim_id: candidateId,
      claim_text: cleanText,
      evidence_excerpts: excerpts,
      has_direct_evidence: excerpts.length > 0,
      page_numbers: pageNumbers
    });
  };

  // 1 & 2. Candidate Research Gaps & Speculative Opportunities
  const gaps = getReportGaps(report);
  const gapByRqText = new Map();
  const gapByObjText = new Map();

  gaps.forEach((gap, idx) => {
    const gapId = gap.gap_id || `gap-${String(idx + 1).padStart(3, '0')}`;
    const rawPaperIds = Array.isArray(gap.affected_paper_ids) && gap.affected_paper_ids.length > 0
      ? gap.affected_paper_ids
      : (gap.supporting_papers || []).map(sp => sp.paper_id).filter(Boolean);
    const paperIds = Array.from(new Set(rawPaperIds));

    const supportingPapers = (gap.supporting_papers || []).length > 0
      ? gap.supporting_papers.map(sp => ({
          paper_id: sp.paper_id,
          title: sp.title || papersMap.get(sp.paper_id)?.title || 'Unknown Title'
        }))
      : paperIds.map(id => ({
          paper_id: id,
          title: papersMap.get(id)?.title || 'Unknown Title'
        }));

    const isSpec = Boolean(gap.is_speculative || gap.gap_category === 'Speculative Opportunity');
    const evidenceExcerpts = collectMatchedGapEvidence(gap, paperIds, evidencePool, papersMap, isSpec);

    (gap.proposed_research_questions || []).forEach(rq => {
      if (isReportedValue(rq)) gapByRqText.set(normalizeClaimTextKey(rq), { gap, gapId, paperIds, supportingPapers, evidenceExcerpts, isSpec });
    });
    (gap.proposed_objectives || []).forEach(obj => {
      if (isReportedValue(obj)) gapByObjText.set(normalizeClaimTextKey(obj), { gap, gapId, paperIds, supportingPapers, evidenceExcerpts, isSpec });
    });

    pushClaim({
      claim_id: `claim-${gapId}`,
      claim_type: isSpec ? 'Speculative Opportunity Claim' : 'Research Gap Claim',
      claim_category: isSpec ? 'speculative_opportunities' : 'evidence_supported_gaps',
      section_source: isSpec ? 'speculative_opportunities' : 'candidate_research_gaps',
      provenance_classification: isSpec ? 'speculative_extrapolation' : 'direct_evidence',
      provenance_label: isSpec ? PROVENANCE_CLASSIFICATIONS.speculative_extrapolation : PROVENANCE_CLASSIFICATIONS.direct_evidence,
      claim_text: gap.description || gap.summary || gap.title || '',
      gap_id: gapId,
      related_gap: gap.title || gapId,
      is_speculative: isSpec,
      supporting_paper_titles: supportingPapers.map(sp => sp.title),
      paper_ids: paperIds,
      evidence_excerpts: evidenceExcerpts,
      evidence_strength: gap.evidence_strength_label || gap.evidence_strength || (isSpec ? 'Speculative opportunity' : 'Unspecified'),
      automated_provenance_check: buildProvenanceNote(evidenceExcerpts, paperIds)
    });
  });

  // 3. Executive Summary Claims (only attach directly content-matched excerpts, never arbitrary corpus slicing)
  const execSentences = splitSubstantiveSentences(report.executive_summary);
  execSentences.forEach((sentence, idx) => {
    const isMetaCorpusSummary = /\b(this research gap analysis|examined \d+ paper|synthesizes findings across \d+ paper|evidence-supported research gap|speculative opportunity)\b/i.test(sentence);
    const excerpts = isMetaCorpusSummary
      ? []
      : matchEvidenceForClaim(evidencePool, {
          paperIds: allCorpusPaperIds,
          claimText: sentence,
          requireLexicalOverlap: true,
          minSharedTokens: 3,
          maxCount: 2
        });
    pushClaim({
      claim_id: `claim-exec-${idx + 1}`,
      claim_type: 'Executive Summary Claim',
      claim_category: 'executive_summary',
      section_source: 'executive_summary',
      provenance_classification: 'comparative_synthesis',
      provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
      claim_text: sentence,
      gap_id: null,
      related_gap: 'Executive Summary (Corpus Synthesis)',
      is_speculative: false,
      supporting_paper_titles: allCorpusPaperIds.map(id => papersMap.get(id)?.title || id),
      paper_ids: allCorpusPaperIds,
      evidence_excerpts: excerpts,
      evidence_strength: report.evidence_sufficiency?.sufficiency_level || 'Executive synthesis',
      automated_provenance_check: buildProvenanceNote(
        excerpts,
        allCorpusPaperIds,
        'No directly matched evidence excerpt found. Corpus-level summary statement references analyzed papers; human verification required.'
      )
    });
  });

  // 4. Comparative Findings across all 10 Dimensions + Cross-Paper Tensions
  const cf = report.comparative_findings && typeof report.comparative_findings === 'object'
    ? report.comparative_findings
    : {};

  const getDimensionConfig = (key, block) => {
    if (key === 'datasets_comparison') {
      const dsList = Array.isArray(block?.datasets_reported) ? block.datasets_reported : [];
      const dsPapers = Array.from(new Set(dsList.map(d => d?.paper_id).filter(Boolean)));
      const dsNames = dsList.map(d => d?.name).filter(isReportedValue);
      return {
        paperIds: dsPapers,
        allowedCategories: ['datasets'],
        referenceTerms: dsNames,
        requireLexicalOverlap: dsNames.length > 0,
        minSharedTokens: 1
      };
    }
    if (key === 'evaluation_metrics_comparison') {
      const perPaper = Array.isArray(block?.per_paper) ? block.per_paper : [];
      const metricPapers = perPaper
        .filter(p => Array.isArray(p?.metrics) && p.metrics.some(isReportedValue))
        .map(p => p.paper_id);
      const uniqueMetrics = Array.isArray(block?.unique_metrics) ? block.unique_metrics.filter(isReportedValue) : [];
      return {
        paperIds: metricPapers.length > 0 ? metricPapers : allCorpusPaperIds,
        allowedCategories: ['metrics'],
        referenceTerms: uniqueMetrics,
        requireLexicalOverlap: false,
        minSharedTokens: 1
      };
    }
    if (key === 'methodologies_and_algorithms_comparison') {
      const perPaper = Array.isArray(block?.per_paper) ? block.per_paper : [];
      const methPapers = perPaper
        .filter(p => isReportedValue(p?.methodology) || (Array.isArray(p?.algorithms) && p.algorithms.some(isReportedValue)))
        .map(p => p.paper_id);
      const uniqueAlgs = Array.isArray(block?.unique_algorithms) ? block.unique_algorithms.filter(isReportedValue) : [];
      return {
        paperIds: methPapers.length > 0 ? methPapers : allCorpusPaperIds,
        allowedCategories: ['methodology'],
        referenceTerms: uniqueAlgs,
        requireLexicalOverlap: false,
        minSharedTokens: 1
      };
    }
    if (key === 'objectives_comparison') {
      const perPaper = Array.isArray(block?.per_paper) ? block.per_paper : [];
      const objPapers = perPaper.filter(p => isReportedValue(p?.objective)).map(p => p.paper_id);
      return {
        paperIds: objPapers.length > 0 ? objPapers : allCorpusPaperIds,
        allowedCategories: ['objectives'],
        referenceTerms: [],
        requireLexicalOverlap: false,
        minSharedTokens: 1
      };
    }
    // reported_results_comparison
    const perPaper = Array.isArray(block?.per_paper) ? block.per_paper : [];
    const resPapers = perPaper
      .filter(p => isReportedValue(p?.reported_performance) || (Array.isArray(p?.reported_results) && p.reported_results.some(isReportedValue)))
      .map(p => p.paper_id);
    return {
      paperIds: resPapers.length > 0 ? resPapers : allCorpusPaperIds,
      allowedCategories: ['results'],
      referenceTerms: [],
      requireLexicalOverlap: false,
      minSharedTokens: 1
    };
  };

  const dimensionSummaries = [
    { key: 'objectives_comparison', label: 'Objectives Comparison' },
    { key: 'methodologies_and_algorithms_comparison', label: 'Methodologies & Algorithms Comparison' },
    { key: 'datasets_comparison', label: 'Datasets Comparison' },
    { key: 'evaluation_metrics_comparison', label: 'Evaluation Metrics Comparison' },
    { key: 'reported_results_comparison', label: 'Reported Results Comparison' }
  ];

  dimensionSummaries.forEach(({ key, label }) => {
    const block = cf[key];
    if (!block) return;

    if (typeof block === 'string' && !isBoilerplateOrHeading(block)) {
      const dimCfg = getDimensionConfig(key, null);
      const excerpts = matchEvidenceForClaim(evidencePool, {
        ...dimCfg,
        claimText: block,
        maxCount: 2
      });
      pushClaim({
        claim_id: `claim-cf-${key}`,
        claim_type: 'Comparative Dimension Claim',
        claim_category: 'comparative_findings',
        section_source: `comparative_findings.${key}`,
        provenance_classification: 'comparative_synthesis',
        provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
        claim_text: block,
        gap_id: null,
        related_gap: `Comparative Findings: ${label}`,
        is_speculative: false,
        supporting_paper_titles: dimCfg.paperIds.map(id => papersMap.get(id)?.title || id),
        paper_ids: dimCfg.paperIds,
        evidence_excerpts: excerpts,
        evidence_strength: 'Comparative synthesis',
        automated_provenance_check: buildProvenanceNote(excerpts, dimCfg.paperIds)
      });
    } else if (typeof block === 'object') {
      const dimCfg = getDimensionConfig(key, block);
      if (block.summary && !isBoilerplateOrHeading(block.summary)) {
        const excerpts = matchEvidenceForClaim(evidencePool, {
          ...dimCfg,
          claimText: block.summary,
          maxCount: 2
        });
        pushClaim({
          claim_id: `claim-cf-${key}-summary`,
          claim_type: 'Comparative Dimension Claim',
          claim_category: 'comparative_findings',
          section_source: `comparative_findings.${key}`,
          provenance_classification: 'comparative_synthesis',
          provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
          claim_text: block.summary,
          gap_id: null,
          related_gap: `Comparative Findings: ${label}`,
          is_speculative: false,
          supporting_paper_titles: dimCfg.paperIds.map(id => papersMap.get(id)?.title || id),
          paper_ids: dimCfg.paperIds,
          evidence_excerpts: excerpts,
          evidence_strength: 'Comparative synthesis',
          automated_provenance_check: buildProvenanceNote(excerpts, dimCfg.paperIds)
        });
      }

      // Per-paper reported results: strictly matched to that single paper AND 'results' category
      if (Array.isArray(block.per_paper) && key === 'reported_results_comparison') {
        block.per_paper.forEach((entry, pIdx) => {
          const perfText = isReportedValue(entry?.reported_performance) ? entry.reported_performance : '';
          const resultsList = Array.isArray(entry?.reported_results) ? entry.reported_results.filter(isReportedValue) : [];
          const combined = resultsList[0] || perfText;
          if (combined && !isBoilerplateOrHeading(combined)) {
            const pIds = entry.paper_id ? [entry.paper_id] : [];
            const excerpts = matchEvidenceForClaim(evidencePool, {
              paperIds: pIds,
              allowedCategories: ['results'],
              claimText: combined,
              maxCount: 2
            });
            pushClaim({
              claim_id: `claim-cf-res-${entry.paper_id || pIdx + 1}`,
              claim_type: 'Reported Results Claim',
              claim_category: 'comparative_findings',
              section_source: 'comparative_findings.reported_results_comparison',
              provenance_classification: 'direct_evidence',
              provenance_label: PROVENANCE_CLASSIFICATIONS.direct_evidence,
              claim_text: `${entry.paper_id || 'Study'}: ${combined}`,
              gap_id: null,
              related_gap: 'Comparative Findings: Reported Results',
              is_speculative: false,
              supporting_paper_titles: [entry.title || papersMap.get(entry.paper_id)?.title || 'Unknown Title'],
              paper_ids: pIds,
              evidence_excerpts: excerpts,
              evidence_strength: excerpts.some(e => e.page) ? 'Full-text reported result' : (excerpts.length > 0 ? 'Abstract/unpaginated reported result' : 'No directly matched result excerpt'),
              automated_provenance_check: buildProvenanceNote(excerpts, pIds)
            });
          }
        });
      }
    }
  });

  // Recurring Limitations (strictly affected papers + limitations category)
  if (Array.isArray(cf.recurring_limitations)) {
    cf.recurring_limitations.forEach((item, idx) => {
      const pIds = Array.from(new Set(item?.affected_paper_ids || []));
      const stmtText = Array.isArray(item?.statements) && item.statements.length > 0
        ? item.statements.map(s => `${s.paper_id}: ${s.text}`).slice(0, 2).join('; ')
        : '';
      const text = item?.theme
        ? `Recurring limitation (${item.theme}, ${item.paper_count || pIds.length} paper(s)): ${stmtText || item.category || ''}`.trim()
        : stmtText;
      if (!isBoilerplateOrHeading(text)) {
        const excerpts = matchEvidenceForClaim(evidencePool, {
          paperIds: pIds,
          allowedCategories: ['limitations'],
          claimText: stmtText || text,
          maxCount: 3
        });
        pushClaim({
          claim_id: `claim-cf-reclim-${idx + 1}`,
          claim_type: 'Recurring Limitation Claim',
          claim_category: 'comparative_findings',
          section_source: 'comparative_findings.recurring_limitations',
          provenance_classification: 'direct_evidence',
          provenance_label: PROVENANCE_CLASSIFICATIONS.direct_evidence,
          claim_text: text,
          gap_id: null,
          related_gap: 'Comparative Findings: Recurring Limitations',
          is_speculative: false,
          supporting_paper_titles: pIds.map(id => papersMap.get(id)?.title || id),
          paper_ids: pIds,
          evidence_excerpts: excerpts,
          evidence_strength: `${pIds.length} paper(s)`,
          automated_provenance_check: buildProvenanceNote(excerpts, pIds)
        });
      }
    });
  }

  // Methodological Limitations (strictly same paper + limitations category)
  if (Array.isArray(cf.methodological_limitations)) {
    cf.methodological_limitations.forEach((item, idx) => {
      const text = item?.limitation || item?.text || (typeof item === 'string' ? item : '');
      if (!isBoilerplateOrHeading(text)) {
        const pIds = item?.paper_id ? [item.paper_id] : [];
        const excerpts = matchEvidenceForClaim(evidencePool, {
          paperIds: pIds,
          allowedCategories: ['limitations'],
          claimText: text,
          maxCount: 2
        });
        pushClaim({
          claim_id: `claim-cf-methlim-${item?.paper_id || idx + 1}`,
          claim_type: 'Methodological Limitation Claim',
          claim_category: 'comparative_findings',
          section_source: 'comparative_findings.methodological_limitations',
          provenance_classification: 'direct_evidence',
          provenance_label: PROVENANCE_CLASSIFICATIONS.direct_evidence,
          claim_text: item?.paper_id ? `${item.paper_id}: ${text}` : text,
          gap_id: null,
          related_gap: 'Comparative Findings: Methodological Limitations',
          is_speculative: false,
          supporting_paper_titles: pIds.map(id => item?.title || papersMap.get(id)?.title || id),
          paper_ids: pIds,
          evidence_excerpts: excerpts,
          evidence_strength: excerpts.some(e => e.page) ? 'Full-text limitation' : (excerpts.length > 0 ? 'Abstract/unpaginated limitation' : 'No directly matched limitation excerpt'),
          automated_provenance_check: buildProvenanceNote(excerpts, pIds)
        });
      }
    });
  }

  // Underexplored Research Areas (strictly supporting_paper_ids + future_work/datasets/limitations with overlap)
  if (Array.isArray(cf.underexplored_research_areas)) {
    cf.underexplored_research_areas.forEach((item, idx) => {
      const text = item?.area || (typeof item === 'string' ? item : '');
      if (!isBoilerplateOrHeading(text)) {
        const pIds = Array.isArray(item?.supporting_paper_ids) ? Array.from(new Set(item.supporting_paper_ids)) : [];
        const excerpts = matchEvidenceForClaim(evidencePool, {
          paperIds: pIds,
          allowedCategories: ['future_work', 'limitations', 'datasets'],
          claimText: text,
          requireLexicalOverlap: true,
          minSharedTokens: 2,
          maxCount: 2
        });
        pushClaim({
          claim_id: `claim-cf-underexp-${idx + 1}`,
          claim_type: 'Underexplored Area Claim',
          claim_category: 'comparative_findings',
          section_source: 'comparative_findings.underexplored_research_areas',
          provenance_classification: 'comparative_synthesis',
          provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
          claim_text: item?.basis ? `${text} (Basis: ${item.basis})` : text,
          gap_id: null,
          related_gap: 'Comparative Findings: Underexplored Areas',
          is_speculative: false,
          supporting_paper_titles: pIds.map(id => papersMap.get(id)?.title || id),
          paper_ids: pIds,
          evidence_excerpts: excerpts,
          evidence_strength: item?.basis || 'Comparative observation',
          automated_provenance_check: buildProvenanceNote(excerpts, pIds)
        });
      }
    });
  }

  // Future Research Opportunities (strictly same paper + future_work category)
  if (Array.isArray(cf.future_research_opportunities)) {
    cf.future_research_opportunities.forEach((item, idx) => {
      const text = item?.opportunity || item?.text || (typeof item === 'string' ? item : '');
      if (!isBoilerplateOrHeading(text)) {
        const pIds = item?.paper_id ? [item.paper_id] : [];
        const excerpts = matchEvidenceForClaim(evidencePool, {
          paperIds: pIds,
          allowedCategories: ['future_work'],
          claimText: text,
          maxCount: 2
        });
        pushClaim({
          claim_id: `claim-cf-future-${item?.paper_id || idx + 1}`,
          claim_type: 'Future Opportunity Claim',
          claim_category: 'comparative_findings',
          section_source: 'comparative_findings.future_research_opportunities',
          provenance_classification: 'speculative_extrapolation',
          provenance_label: PROVENANCE_CLASSIFICATIONS.speculative_extrapolation,
          claim_text: item?.paper_id ? `${item.paper_id}: ${text}` : text,
          gap_id: null,
          related_gap: 'Comparative Findings: Future Research Opportunities',
          is_speculative: true,
          supporting_paper_titles: pIds.map(id => item?.title || papersMap.get(id)?.title || id),
          paper_ids: pIds,
          evidence_excerpts: excerpts,
          evidence_strength: 'Author-proposed future direction',
          automated_provenance_check: buildProvenanceNote(excerpts, pIds)
        });
      }
    });
  }

  // Cross-paper tensions (from cross_paper_tensions & comparative_findings.contradictory_findings, deduplicated)
  const rawTensions = [
    ...(Array.isArray(report.cross_paper_tensions) ? report.cross_paper_tensions : []),
    ...(Array.isArray(cf.contradictory_findings) ? cf.contradictory_findings : [])
  ];
  rawTensions.forEach((tension, idx) => {
    const tId = tension?.id || `tension-${idx + 1}`;
    const paperIds = Array.from(new Set(tension?.paperIds || []));
    const claimText = typeof tension === 'string'
      ? tension
      : `${tension?.topic || 'Cross-Paper Tension'}: ${tension?.observationA || ''} ${tension?.observationB || ''}`.trim();

    let tensionCategories = ['results', 'limitations'];
    if (/method|algorithm/i.test(tId) || /method/i.test(tension?.conflictType || '')) {
      tensionCategories = ['methodology'];
    } else if (/evaluation|dataset|metric/i.test(tId) || /evaluation/i.test(tension?.conflictType || '')) {
      tensionCategories = ['datasets', 'metrics', 'results'];
    }

    const matchedExcerpts = matchEvidenceForClaim(evidencePool, {
      paperIds,
      allowedCategories: tensionCategories,
      claimText,
      requireLexicalOverlap: true,
      minSharedTokens: 1,
      maxCount: 4
    });

    if (!isBoilerplateOrHeading(claimText)) {
      pushClaim({
        claim_id: `claim-${tId}`,
        claim_type: 'Comparative Tension Claim',
        claim_category: 'comparative_findings',
        section_source: 'comparative_findings.contradictory_findings',
        provenance_classification: 'comparative_synthesis',
        provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
        claim_text: claimText,
        gap_id: null,
        related_gap: 'Comparative Synthesis / Cross-Paper Tension',
        is_speculative: false,
        supporting_paper_titles: paperIds.map(id => papersMap.get(id)?.title || 'Unknown Title'),
        paper_ids: paperIds,
        evidence_excerpts: matchedExcerpts,
        evidence_strength: tension?.conflictType || 'Comparative observation',
        automated_provenance_check: buildProvenanceNote(
          matchedExcerpts,
          paperIds,
          'No directly matched evidence excerpt found. Derived from comparative field synthesis across referenced papers; human verification required.'
        )
      });
    }
  });

  // 5. Research Questions (combined per-gap + top-level, deduplicated)
  const allRqs = [
    ...gaps.flatMap(g => g.proposed_research_questions || []),
    ...(Array.isArray(report.research_questions) ? report.research_questions : [])
  ];
  allRqs.forEach((rqText, idx) => {
    if (!isReportedValue(rqText) || String(rqText).trim().length < 15) return;
    const match = gapByRqText.get(normalizeClaimTextKey(rqText));
    const pIds = match ? match.paperIds : [];
    const excerpts = match
      ? match.evidenceExcerpts
      : matchEvidenceForClaim(evidencePool, {
          paperIds: allCorpusPaperIds,
          claimText: rqText,
          requireLexicalOverlap: true,
          minSharedTokens: 3,
          maxCount: 2
        });
    const isSpec = Boolean(match?.isSpec);

    pushClaim({
      claim_id: `claim-rq-${idx + 1}`,
      claim_type: 'Research Question Claim',
      claim_category: 'research_questions',
      section_source: 'research_questions',
      provenance_classification: isSpec ? 'speculative_extrapolation' : 'comparative_synthesis',
      provenance_label: isSpec ? PROVENANCE_CLASSIFICATIONS.speculative_extrapolation : PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
      claim_text: rqText,
      gap_id: match?.gapId || null,
      related_gap: match ? (match.gap.title || match.gapId) : 'Top-level Research Questions',
      is_speculative: isSpec,
      supporting_paper_titles: match ? match.supportingPapers.map(sp => sp.title) : excerpts.map(e => e.paper_title),
      paper_ids: pIds.length > 0 ? pIds : Array.from(new Set(excerpts.map(e => e.paper_id))),
      evidence_excerpts: excerpts,
      evidence_strength: match ? (match.gap.evidence_strength_label || 'Proposed inquiry') : 'Proposed inquiry',
      automated_provenance_check: buildProvenanceNote(
        excerpts,
        pIds,
        'No directly matched evidence excerpt found. Proposed research question requires human verification.'
      )
    });
  });

  // 6. Research Objectives (combined per-gap + top-level, deduplicated)
  const allObjs = [
    ...gaps.flatMap(g => g.proposed_objectives || []),
    ...(Array.isArray(report.objectives) ? report.objectives : [])
  ];
  allObjs.forEach((objText, idx) => {
    if (!isReportedValue(objText) || String(objText).trim().length < 15) return;
    const match = gapByObjText.get(normalizeClaimTextKey(objText));
    const pIds = match ? match.paperIds : [];
    const excerpts = match
      ? match.evidenceExcerpts
      : matchEvidenceForClaim(evidencePool, {
          paperIds: allCorpusPaperIds,
          claimText: objText,
          requireLexicalOverlap: true,
          minSharedTokens: 3,
          maxCount: 2
        });
    const isSpec = Boolean(match?.isSpec);

    pushClaim({
      claim_id: `claim-obj-${idx + 1}`,
      claim_type: 'Research Objective Claim',
      claim_category: 'objectives',
      section_source: 'objectives',
      provenance_classification: isSpec ? 'speculative_extrapolation' : 'comparative_synthesis',
      provenance_label: isSpec ? PROVENANCE_CLASSIFICATIONS.speculative_extrapolation : PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
      claim_text: objText,
      gap_id: match?.gapId || null,
      related_gap: match ? (match.gap.title || match.gapId) : 'Top-level Research Objectives',
      is_speculative: isSpec,
      supporting_paper_titles: match ? match.supportingPapers.map(sp => sp.title) : excerpts.map(e => e.paper_title),
      paper_ids: pIds.length > 0 ? pIds : Array.from(new Set(excerpts.map(e => e.paper_id))),
      evidence_excerpts: excerpts,
      evidence_strength: match ? (match.gap.evidence_strength_label || 'Proposed objective') : 'Proposed objective',
      automated_provenance_check: buildProvenanceNote(
        excerpts,
        pIds,
        'No directly matched evidence excerpt found. Proposed research objective requires human verification.'
      )
    });
  });

  // 7. Evidence-Based Conclusions (strictly matched on meaningful content overlap, never arbitrary ledger excerpts)
  const conclusionBlocks = [report.overall_conclusion, report.conclusion].filter(isReportedValue);
  const conclusionSentences = [];
  const seenConcl = new Set();
  conclusionBlocks.forEach(block => {
    splitSubstantiveSentences(block).forEach(s => {
      const k = normalizeClaimTextKey(s);
      if (!seenConcl.has(k)) {
        seenConcl.add(k);
        conclusionSentences.push(s);
      }
    });
  });

  conclusionSentences.forEach((sentence, idx) => {
    const isHighLevelRecommendation = /\b(addressing the prioritized|clearest grounded path|corpus evidence.*is insufficient)\b/i.test(sentence);
    const excerpts = isHighLevelRecommendation
      ? []
      : matchEvidenceForClaim(evidencePool, {
          paperIds: allCorpusPaperIds,
          claimText: sentence,
          requireLexicalOverlap: true,
          minSharedTokens: 3,
          maxCount: 2
        });
    pushClaim({
      claim_id: `claim-concl-${idx + 1}`,
      claim_type: 'Conclusion Claim',
      claim_category: 'conclusions',
      section_source: 'overall_conclusion',
      provenance_classification: 'comparative_synthesis',
      provenance_label: PROVENANCE_CLASSIFICATIONS.comparative_synthesis,
      claim_text: sentence,
      gap_id: null,
      related_gap: 'Evidence-Based Conclusions',
      is_speculative: false,
      supporting_paper_titles: allCorpusPaperIds.map(id => papersMap.get(id)?.title || id),
      paper_ids: allCorpusPaperIds,
      evidence_excerpts: excerpts,
      evidence_strength: report.evidence_sufficiency?.sufficiency_level || 'Concluding synthesis',
      automated_provenance_check: buildProvenanceNote(
        excerpts,
        allCorpusPaperIds,
        'No directly matched evidence excerpt found. Concluding synthesis references analyzed papers; human verification required.'
      )
    });
  });

  // Apply reviewer edits / removals ONLY inside validation context (never mutates Output 3)
  const removedSet = new Set(Array.isArray(validationRecord?.removed_claim_ids) ? validationRecord.removed_claim_ids : []);
  const editedMap = validationRecord?.edited_claims && typeof validationRecord.edited_claims === 'object'
    ? validationRecord.edited_claims
    : {};

  return rawClaims
    .filter(c => !removedSet.has(c.claim_id))
    .map(c => {
      const edit = editedMap[c.claim_id];
      if (edit && typeof edit.claim_text === 'string' && edit.claim_text.trim()) {
        return {
          ...c,
          original_claim_text: c.claim_text,
          claim_text: edit.claim_text.trim(),
          is_edited: true,
          edited_at: edit.edited_at || null
        };
      }
      return {
        ...c,
        is_edited: false
      };
    });
}

/**
 * Extracts Research Question <-> Gap <-> Objective relationships for validation (Feature 4).
 * Automatically flags structurally missing or disconnected relationships.
 */
export function extractResearchQuestionLinks(report) {
  if (!report || typeof report !== 'object') return [];

  const links = [];
  const gaps = getReportGaps(report);
  const matchedRQs = new Set();
  const matchedObjs = new Set();

  gaps.forEach((gap, gIdx) => {
    const gapId = gap.gap_id || `gap-${String(gIdx + 1).padStart(3, '0')}`;
    const rqs = Array.isArray(gap.proposed_research_questions) ? gap.proposed_research_questions.filter(isReportedValue) : [];
    const objs = Array.isArray(gap.proposed_objectives) ? gap.proposed_objectives.filter(isReportedValue) : [];

    const maxLen = Math.max(rqs.length, objs.length);
    if (maxLen === 0) {
      links.push({
        rq_id: `rq-${gapId}-missing`,
        question_text: null,
        associated_gap_id: gapId,
        associated_gap_title: gap.title || gapId,
        corresponding_objective: null,
        auto_missing_gap: false,
        auto_missing_rq: true,
        auto_missing_objective: true,
        structural_issue: 'Gap has no proposed research question or objective.'
      });
      return;
    }

    for (let i = 0; i < maxLen; i++) {
      const rqText = rqs[i] || null;
      const objText = objs[i] || objs[0] || null;
      if (rqText) matchedRQs.add(rqText.trim());
      if (objText) matchedObjs.add(objText.trim());

      const missingRq = !rqText;
      const missingObj = !objs[i];
      let structuralIssue = null;
      if (missingRq) structuralIssue = 'Objective exists without a corresponding research question.';
      else if (missingObj) structuralIssue = 'Research question is missing a dedicated corresponding objective.';

      links.push({
        rq_id: `rq-${gapId}-${i + 1}`,
        question_text: rqText,
        associated_gap_id: gapId,
        associated_gap_title: gap.title || gapId,
        corresponding_objective: objText,
        auto_missing_gap: false,
        auto_missing_rq: missingRq,
        auto_missing_objective: missingObj,
        structural_issue: structuralIssue
      });
    }
  });

  // Catch top-level RQs not connected to any candidate gap
  const topLevelRqs = Array.isArray(report.research_questions) ? report.research_questions.filter(isReportedValue) : [];
  const topLevelObjs = Array.isArray(report.objectives) ? report.objectives.filter(isReportedValue) : [];

  topLevelRqs.forEach((rqText, idx) => {
    if (!matchedRQs.has(rqText.trim())) {
      const objText = topLevelObjs[idx] || null;
      if (objText) matchedObjs.add(objText.trim());
      links.push({
        rq_id: `rq-unlinked-${idx + 1}`,
        question_text: rqText,
        associated_gap_id: null,
        associated_gap_title: null,
        corresponding_objective: objText,
        auto_missing_gap: true,
        auto_missing_rq: false,
        auto_missing_objective: !objText,
        structural_issue: objText
          ? 'Research question is not linked to an identified research gap.'
          : 'Research question is missing both an associated gap and a corresponding objective.'
      });
    }
  });

  return links;
}

/**
 * Evaluates the 9-item Report Completeness Checklist (Feature 5).
 * Distinguishes applicable vs not-applicable items so Completeness = Completed applicable / Total applicable * 100.
 */
export function evaluateCompletenessChecklist(report, output2Data = null) {
  const isEmptyReport = !report || typeof report !== 'object' || Object.keys(report).length === 0;
  const gaps = getReportGaps(report);
  const speculativeGaps = gaps.filter(g => g.is_speculative === true || g.gap_category === 'Speculative Opportunity');
  const papersAnalysed = Array.isArray(report?.papers_analysed) ? report.papers_analysed : [];
  const references = Array.isArray(report?.references) ? report.references : [];
  const rqLinks = extractResearchQuestionLinks(report);
  const insufficientCorpus = report?.evidence_sufficiency?.is_sufficient === false && papersAnalysed.length > 0;

  // 1. Executive summary exists
  const hasExecSummary = isReportedValue(report?.executive_summary) && String(report.executive_summary).trim().length >= 20;

  // 2. All analyzed papers are represented appropriately
  let allPapersRepresented = false;
  let papersDetail = 'No analyzed papers recorded in report.';
  if (output2Data && Array.isArray(output2Data.analyses) && output2Data.analyses.length > 0) {
    const sourceIds = output2Data.analyses.map(a => a.paper_id).filter(Boolean);
    const reportIds = new Set(papersAnalysed.map(p => p.paper_id).filter(Boolean));
    const refIds = new Set(references.map(r => r.paper_id).filter(Boolean));
    const missingInReport = sourceIds.filter(id => !reportIds.has(id));
    const missingInRefs = sourceIds.filter(id => !refIds.has(id));
    allPapersRepresented = missingInReport.length === 0 && missingInRefs.length === 0;
    papersDetail = allPapersRepresented
      ? `All ${sourceIds.length} Module 2 paper(s) appear in both papers_analysed and references.`
      : `Missing paper representation for: ${Array.from(new Set([...missingInReport, ...missingInRefs])).join(', ')}.`;
  } else if (papersAnalysed.length > 0) {
    const refIds = new Set(references.map(r => r.paper_id).filter(Boolean));
    const missingInRefs = papersAnalysed.filter(p => !p.paper_id || !isReportedValue(p.title) || (references.length > 0 && !refIds.has(p.paper_id)));
    allPapersRepresented = missingInRefs.length === 0;
    papersDetail = allPapersRepresented
      ? `${papersAnalysed.length} analyzed paper(s) represented with IDs and titles.`
      : `${missingInRefs.length} analyzed paper(s) lack complete metadata or reference entry.`;
  }

  // 3. Comparative findings are present
  const cf = report?.comparative_findings;
  const hasComparative = Boolean(
    cf &&
      typeof cf === 'object' &&
      cf.objectives_comparison &&
      cf.methodologies_and_algorithms_comparison &&
      cf.datasets_comparison &&
      cf.evaluation_metrics_comparison &&
      cf.reported_results_comparison
  );

  // 4. Candidate gaps have evidence references
  const gapsApplicable = !isEmptyReport && (gaps.length > 0 || !insufficientCorpus);
  const gapsWithEvidence = gaps.filter(
    g => Array.isArray(g.supporting_papers) && g.supporting_papers.length > 0 &&
         Array.isArray(g.supporting_evidence) && g.supporting_evidence.length > 0
  );
  const allGapsHaveEvidence = gaps.length > 0 && gapsWithEvidence.length === gaps.length;

  // 5. Speculative opportunities are labelled
  const speculativeApplicable = speculativeGaps.length > 0;
  const allSpeculativeLabelled = speculativeApplicable && speculativeGaps.every(
    g => g.is_speculative === true &&
         (g.gap_category === 'Speculative Opportunity' ||
          g.evidence_strength === 'speculative' ||
          g.evidence_strength_label === 'Speculative opportunity')
  );

  // 6. Research questions are connected to gaps
  const topRqs = Array.isArray(report?.research_questions) ? report.research_questions.filter(isReportedValue) : [];
  const rqsApplicable = !isEmptyReport && (gaps.length > 0 || topRqs.length > 0 || !insufficientCorpus);
  const rqsConnected =
    rqLinks.length > 0 &&
    rqLinks.every(l => !l.auto_missing_gap && !l.auto_missing_rq) &&
    gaps.every(g => Array.isArray(g.proposed_research_questions) && g.proposed_research_questions.some(isReportedValue));

  // 7. Objectives are connected to questions
  const topObjs = Array.isArray(report?.objectives) ? report.objectives.filter(isReportedValue) : [];
  const objsApplicable = !isEmptyReport && (rqLinks.length > 0 || topObjs.length > 0 || !insufficientCorpus);
  const objsConnected =
    rqLinks.length > 0 &&
    rqLinks.every(l => !l.auto_missing_objective && !l.auto_missing_rq && isReportedValue(l.corresponding_objective));

  // 8. References are present
  const hasReferences =
    references.length > 0 &&
    references.every(r => isReportedValue(r.citation_text) && isReportedValue(r.paper_id));

  // 9. Evidence limitations are disclosed
  const hasLimitationsDisclosed = Boolean(
    report?.review_limitations &&
      isReportedValue(report.review_limitations.epistemic_boundary) &&
      isReportedValue(report.review_limitations.full_text_availability) &&
      report?.evidence_sufficiency &&
      isReportedValue(report.evidence_sufficiency.message)
  );

  return [
    {
      id: 'executive_summary_exists',
      label: 'Executive summary exists',
      applicable: true,
      completed: hasExecSummary,
      detail: hasExecSummary
        ? 'Executive summary is present and substantive.'
        : 'Executive summary is missing or too brief.'
    },
    {
      id: 'all_papers_represented',
      label: 'All analyzed papers are represented appropriately',
      applicable: true,
      completed: allPapersRepresented,
      detail: papersDetail
    },
    {
      id: 'comparative_findings_present',
      label: 'Comparative findings are present',
      applicable: true,
      completed: hasComparative,
      detail: hasComparative
        ? 'Comparative synthesis dimensions (objectives, methods, datasets, metrics, results) are present.'
        : 'Comparative cross-paper synthesis sections are missing or incomplete.'
    },
    {
      id: 'candidate_gaps_have_evidence',
      label: 'Candidate gaps have evidence references',
      applicable: gapsApplicable,
      completed: gapsApplicable ? allGapsHaveEvidence : false,
      detail: !gapsApplicable
        ? 'Not applicable: no candidate gaps formulated due to insufficient corpus evidence.'
        : gaps.length === 0
        ? 'No candidate gaps present in report.'
        : allGapsHaveEvidence
        ? `All ${gaps.length} candidate gap(s) include supporting papers and evidence excerpts.`
        : `${gaps.length - gapsWithEvidence.length} of ${gaps.length} candidate gap(s) lack supporting papers or evidence excerpts.`
    },
    {
      id: 'speculative_opportunities_labelled',
      label: 'Speculative opportunities are labelled',
      applicable: speculativeApplicable,
      completed: speculativeApplicable ? allSpeculativeLabelled : false,
      detail: !speculativeApplicable
        ? 'Not applicable: no speculative opportunities appear in this report.'
        : allSpeculativeLabelled
        ? `All ${speculativeGaps.length} speculative opportunity item(s) are explicitly demarcated.`
        : 'One or more speculative items lack explicit speculative classification labels.'
    },
    {
      id: 'rqs_connected_to_gaps',
      label: 'Research questions are connected to gaps',
      applicable: rqsApplicable,
      completed: rqsApplicable ? rqsConnected : false,
      detail: !rqsApplicable
        ? 'Not applicable: no gaps or research questions formulated due to insufficient corpus evidence.'
        : rqsConnected
        ? `All ${rqLinks.length} research question(s) trace directly to a candidate gap.`
        : 'One or more research questions are disconnected from gaps or a gap lacks a research question.'
    },
    {
      id: 'objectives_connected_to_questions',
      label: 'Objectives are connected to questions',
      applicable: objsApplicable,
      completed: objsApplicable ? objsConnected : false,
      detail: !objsApplicable
        ? 'Not applicable: no objectives formulated due to insufficient corpus evidence.'
        : objsConnected
        ? `All ${rqLinks.length} research question(s) have corresponding objectives.`
        : 'One or more research questions lack a corresponding objective (or vice versa).'
    },
    {
      id: 'references_present',
      label: 'References are present',
      applicable: true,
      completed: hasReferences,
      detail: hasReferences
        ? `${references.length} structured bibliographic reference(s) present.`
        : 'Bibliographic references section is empty or incomplete.'
    },
    {
      id: 'evidence_limitations_disclosed',
      label: 'Evidence limitations are disclosed',
      applicable: true,
      completed: hasLimitationsDisclosed,
      detail: hasLimitationsDisclosed
        ? 'Corpus boundaries, full-text vs abstract coverage, and epistemic limitations are explicitly disclosed.'
        : 'Evidence sufficiency or epistemic boundary disclosures are missing.'
    }
  ];
}

export function isValidReviewerRating(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 5;
}

function roundToOneDecimal(num) {
  return Math.round(num * 10) / 10;
}

/**
 * Computes all Phase 2 Quality Metrics strictly per specification (Feature 6).
 *
 * - Evidence Support Rate = Supported claims / Total reviewed claims × 100 (null if 0 reviewed)
 * - Unreviewed claims are NEVER counted as supported
 * - Reviewer Quality Score = Mean of all valid human reviewer ratings (1-5) (null if 0 valid ratings)
 * - Report Completeness = Completed applicable checklist items / Total applicable checklist items × 100
 */
export function computeQualityMetrics(claims = [], validationRecord = null, gaps = [], checklist = [], removedClaimsCount = 0) {
  const claimVerifications = validationRecord?.claim_verifications || {};
  const gapReviews = validationRecord?.gap_reviews || {};

  let supportedClaims = 0;
  let partiallySupportedClaims = 0;
  let unsupportedClaims = 0;
  let requiresFurtherInvestigationClaims = 0;
  let unreviewedClaims = 0;

  claims.forEach(c => {
    const status = claimVerifications[c.claim_id]?.status || 'unreviewed';
    if (status === 'supported') supportedClaims++;
    else if (status === 'partially_supported') partiallySupportedClaims++;
    else if (status === 'unsupported') unsupportedClaims++;
    else if (status === 'requires_further_investigation') requiresFurtherInvestigationClaims++;
    else unreviewedClaims++;
  });

  const totalClaims = claims.length;
  const totalClaimsExtracted = totalClaims + (Number(removedClaimsCount) || 0);
  const totalReviewedClaims =
    supportedClaims + partiallySupportedClaims + unsupportedClaims + requiresFurtherInvestigationClaims;

  const evidenceSupportRate =
    totalReviewedClaims > 0 ? roundToOneDecimal((supportedClaims / totalReviewedClaims) * 100) : null;

  // Reviewer Quality Score: mean of all valid 1-5 ratings across candidate gaps
  const validRatings = [];
  const gapAverageScores = {};

  (gaps || []).forEach(g => {
    const rev = gapReviews[g.gap_id] || {};
    const gapScores = [];
    GAP_REVIEW_CRITERIA.forEach(crit => {
      const val = rev[crit.key];
      if (isValidReviewerRating(val)) {
        validRatings.push(val);
        gapScores.push(val);
      }
    });
    gapAverageScores[g.gap_id] =
      gapScores.length > 0
        ? roundToOneDecimal(gapScores.reduce((sum, n) => sum + n, 0) / gapScores.length)
        : null;
  });

  if (!gaps || gaps.length === 0) {
    Object.entries(gapReviews).forEach(([gId, rev]) => {
      if (!rev || typeof rev !== 'object') return;
      const gapScores = [];
      GAP_REVIEW_CRITERIA.forEach(crit => {
        const val = rev[crit.key];
        if (isValidReviewerRating(val)) {
          validRatings.push(val);
          gapScores.push(val);
        }
      });
      gapAverageScores[gId] =
        gapScores.length > 0
          ? roundToOneDecimal(gapScores.reduce((sum, n) => sum + n, 0) / gapScores.length)
          : null;
    });
  }

  const reviewerQualityScore =
    validRatings.length > 0
      ? roundToOneDecimal(validRatings.reduce((sum, n) => sum + n, 0) / validRatings.length)
      : null;

  // Report Completeness = Completed applicable / Total applicable * 100
  const applicableItems = (checklist || []).filter(item => item.applicable);
  const completedApplicableItems = applicableItems.filter(item => item.completed);
  const reportCompletenessRate =
    applicableItems.length > 0
      ? roundToOneDecimal((completedApplicableItems.length / applicableItems.length) * 100)
      : 0;

  return {
    totalClaims,
    totalClaimsExtracted,
    removedClaimsCount: Number(removedClaimsCount) || 0,
    totalReviewedClaims,
    supportedClaims,
    partiallySupportedClaims,
    unsupportedClaims,
    requiresFurtherInvestigationClaims,
    unreviewedClaims,
    evidenceSupportRate,
    reviewerQualityScore,
    totalValidRatings: validRatings.length,
    gapAverageScores,
    reportCompletenessRate,
    completedApplicableCount: completedApplicableItems.length,
    totalApplicableCount: applicableItems.length
  };
}

/**
 * Runs complete Phase 2 Report Validation evaluation combining Output 3 extraction,
 * automated completeness checks, and current human validation record.
 */
export function evaluateReportValidation(report, validationRecord = null, output2Data = null) {
  const gaps = getReportGaps(report);
  const allExtracted = extractReportClaims(report, output2Data, null);
  const removedSet = new Set(Array.isArray(validationRecord?.removed_claim_ids) ? validationRecord.removed_claim_ids : []);
  const removedClaims = allExtracted.filter(c => removedSet.has(c.claim_id));
  const claims = extractReportClaims(report, output2Data, validationRecord);

  const rqLinks = extractResearchQuestionLinks(report);
  const checklist = evaluateCompletenessChecklist(report, output2Data);
  const metrics = computeQualityMetrics(claims, validationRecord, gaps, checklist, removedClaims.length);

  const rqAlignments = validationRecord?.rq_alignments || {};
  const enrichedRqLinks = rqLinks.map(link => {
    const saved = rqAlignments[link.rq_id] || {};
    const alignmentLevel = saved.alignment_level || 'unreviewed';
    const hasAutoIssue = link.auto_missing_gap || link.auto_missing_rq || link.auto_missing_objective;
    const isWeakOrMissing =
      hasAutoIssue ||
      alignmentLevel === 'weak' ||
      alignmentLevel === 'missing' ||
      Boolean(saved.flagged_weak_or_missing);

    return {
      ...link,
      alignment_level: alignmentLevel,
      flagged_weak_or_missing: isWeakOrMissing,
      reviewer_notes: saved.notes || '',
      reviewed_at: saved.reviewed_at || null
    };
  });

  const flaggedRqCount = enrichedRqLinks.filter(l => l.flagged_weak_or_missing).length;

  const categoryCounts = claims.reduce((acc, c) => {
    const cat = c.claim_category || 'other';
    acc[cat] = (acc[cat] || 0) + 1;
    return acc;
  }, {});

  return {
    claims,
    removedClaims,
    categoryCounts,
    gaps,
    rqLinks: enrichedRqLinks,
    flaggedRqCount,
    checklist,
    metrics
  };
}

/**
 * Builds the exported Validation Summary JSON payload (Feature 7).
 */
export function buildValidationExportJson(report, validationRecord = null, output2Data = null) {
  const evaluated = evaluateReportValidation(report, validationRecord, output2Data);
  const record = validationRecord || createEmptyValidationRecord(report);
  const claimVerifications = record.claim_verifications || {};
  const gapReviews = record.gap_reviews || {};

  return {
    schema_version: '1.0.0',
    export_type: 'ResearchScholar_Report_Validation_Summary',
    exported_at: new Date().toISOString(),
    project_id: report?.project_id || record.project_id || '',
    output3_fingerprint: computeOutput3Fingerprint(report),
    output3_version: record.output3_version || 1,
    report_title: report?.report_title || record.report_title || '',
    report_timestamp: report?.report_timestamp || record.report_timestamp || null,
    reviewer_name: record.reviewer_name || '',
    epistemic_disclaimer: EPISTEMIC_VALIDATION_DISCLAIMER,
    novelty_disclosure: NOVELTY_DISCLOSURE,
    quality_metrics: {
      total_claims_extracted: evaluated.metrics.totalClaimsExtracted,
      total_claims: evaluated.metrics.totalClaims,
      removed_claims_count: evaluated.metrics.removedClaimsCount,
      total_claims_reviewed: evaluated.metrics.totalReviewedClaims,
      supported_claims: evaluated.metrics.supportedClaims,
      partially_supported_claims: evaluated.metrics.partiallySupportedClaims,
      unsupported_claims: evaluated.metrics.unsupportedClaims,
      requires_further_investigation_claims: evaluated.metrics.requiresFurtherInvestigationClaims,
      unreviewed_claims: evaluated.metrics.unreviewedClaims,
      evidence_support_rate: evaluated.metrics.evidenceSupportRate,
      reviewer_quality_score: evaluated.metrics.reviewerQualityScore,
      total_valid_ratings: evaluated.metrics.totalValidRatings,
      report_completeness_rate: evaluated.metrics.reportCompletenessRate,
      completed_applicable_checklist_items: evaluated.metrics.completedApplicableCount,
      total_applicable_checklist_items: evaluated.metrics.totalApplicableCount,
      flagged_rq_relationships: evaluated.flaggedRqCount
    },
    claim_verifications: evaluated.claims.map(c => {
      const rev = claimVerifications[c.claim_id] || {};
      return {
        claim_id: c.claim_id,
        claim_type: c.claim_type,
        claim_category: c.claim_category,
        section_source: c.section_source,
        provenance_classification: c.provenance_classification,
        claim_text: c.claim_text,
        is_edited: Boolean(c.is_edited),
        original_claim_text: c.original_claim_text || null,
        related_gap: c.related_gap,
        paper_ids: c.paper_ids,
        supporting_paper_titles: c.supporting_paper_titles,
        evidence_excerpts: c.evidence_excerpts,
        has_direct_evidence: Boolean(c.evidence_excerpts?.length),
        page_numbers: c.page_numbers,
        evidence_strength: c.evidence_strength,
        automated_provenance_check: c.automated_provenance_check,
        verification_status: rev.status || 'unreviewed',
        verification_status_label: CLAIM_STATUS_LABELS[rev.status || 'unreviewed'] || 'Unreviewed',
        reviewer_notes: rev.notes || '',
        reviewed_at: rev.reviewed_at || null
      };
    }),
    gap_reviews: evaluated.gaps.map(g => {
      const rev = gapReviews[g.gap_id] || {};
      const scores = {};
      GAP_REVIEW_CRITERIA.forEach(crit => {
        scores[crit.key] = isValidReviewerRating(rev[crit.key]) ? rev[crit.key] : null;
      });
      return {
        gap_id: g.gap_id,
        title: g.title,
        is_speculative: Boolean(g.is_speculative),
        evidence_strength: g.evidence_strength_label || g.evidence_strength || '',
        scores,
        average_score: evaluated.metrics.gapAverageScores[g.gap_id] ?? null,
        reviewer_notes: rev.notes || '',
        reviewed_at: rev.reviewed_at || null
      };
    }),
    research_question_validations: evaluated.rqLinks,
    completeness_checklist: evaluated.checklist
  };
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates RFC-4180 CSV of all reviewer assessments (Feature 7).
 */
export function generateValidationCsv(report, validationRecord = null, output2Data = null) {
  const summary = buildValidationExportJson(report, validationRecord, output2Data);
  const headers = [
    'Section',
    'Item ID',
    'Title / Claim',
    'Related Gap / Papers',
    'Criterion / Check',
    'Score / Rate',
    'Status / Flag',
    'Reviewer Notes',
    'Reviewed At'
  ];

  const rows = [headers];

  rows.push([
    'Summary Metric',
    summary.project_id,
    summary.report_title,
    `Fingerprint: ${summary.output3_fingerprint} (v${summary.output3_version})`,
    'Evidence Support Rate (%)',
    summary.quality_metrics.evidence_support_rate !== null ? summary.quality_metrics.evidence_support_rate : 'Pending',
    `${summary.quality_metrics.supported_claims}/${summary.quality_metrics.total_claims_reviewed} reviewed`,
    summary.reviewer_name ? `Reviewer: ${summary.reviewer_name}` : 'Reviewer not specified',
    summary.exported_at
  ]);
  rows.push([
    'Summary Metric',
    summary.project_id,
    summary.report_title,
    '',
    'Reviewer Quality Score (1-5)',
    summary.quality_metrics.reviewer_quality_score !== null ? summary.quality_metrics.reviewer_quality_score : 'Pending',
    `${summary.quality_metrics.total_valid_ratings} ratings`,
    '',
    summary.exported_at
  ]);
  rows.push([
    'Summary Metric',
    summary.project_id,
    summary.report_title,
    '',
    'Report Completeness (%)',
    summary.quality_metrics.report_completeness_rate,
    `${summary.quality_metrics.completed_applicable_checklist_items}/${summary.quality_metrics.total_applicable_checklist_items} applicable`,
    '',
    summary.exported_at
  ]);

  summary.claim_verifications.forEach(c => {
    const pagesText = c.page_numbers.length > 0 ? `Pages: ${c.page_numbers.join(', ')}` : 'Pages: Unpaginated/Abstract';
    rows.push([
      'Claim Verification',
      c.claim_id,
      c.claim_text,
      `${c.related_gap} | Source: ${c.section_source} | Papers: ${c.paper_ids.join(', ')} | ${pagesText}`,
      c.evidence_strength,
      '',
      c.verification_status_label,
      c.reviewer_notes,
      c.reviewed_at || ''
    ]);
  });

  summary.gap_reviews.forEach(g => {
    GAP_REVIEW_CRITERIA.forEach(crit => {
      rows.push([
        'Gap Review',
        g.gap_id,
        g.title,
        g.is_speculative ? 'Speculative Opportunity' : 'Evidence-Supported Gap',
        crit.label,
        g.scores[crit.key] !== null ? g.scores[crit.key] : 'Pending',
        g.average_score !== null ? `Gap Avg: ${g.average_score}/5` : 'Pending',
        g.reviewer_notes,
        g.reviewed_at || ''
      ]);
    });
  });

  summary.research_question_validations.forEach(rq => {
    rows.push([
      'RQ & Objective Alignment',
      rq.rq_id,
      rq.question_text || 'Missing Research Question',
      `Gap: ${rq.associated_gap_title || 'Missing'} | Objective: ${rq.corresponding_objective || 'Missing'}`,
      'Logical Alignment',
      rq.alignment_level,
      rq.flagged_weak_or_missing ? 'FLAGGED: Weak/Missing' : 'OK',
      rq.reviewer_notes,
      rq.reviewed_at || ''
    ]);
  });

  summary.completeness_checklist.forEach(item => {
    rows.push([
      'Completeness Checklist',
      item.id,
      item.label,
      '',
      item.applicable ? 'Applicable' : 'Not Applicable',
      item.applicable ? (item.completed ? '1' : '0') : 'N/A',
      !item.applicable ? 'N/A' : item.completed ? 'Completed' : 'Missing',
      item.detail,
      ''
    ]);
  });

  return rows.map(r => r.map(escapeCsvCell).join(',')).join('\n');
}

/**
 * Generates a human-readable Markdown validation report (Feature 7).
 */
export function generateValidationMarkdown(report, validationRecord = null, output2Data = null) {
  const summary = buildValidationExportJson(report, validationRecord, output2Data);
  const m = summary.quality_metrics;

  let md = `# Report Validation & Quality Assessment\n\n`;
  md += `**Report Title:** ${summary.report_title || 'Untitled Report'}  \n`;
  md += `**Project ID:** \`${summary.project_id || 'N/A'}\`  \n`;
  md += `**Report Fingerprint:** \`${summary.output3_fingerprint}\` (v${summary.output3_version})  \n`;
  md += `**Reviewer:** ${summary.reviewer_name || 'Not specified'}  \n`;
  md += `**Exported:** ${summary.exported_at}\n\n`;
  md += `> **Epistemic Notice:** ${summary.epistemic_disclaimer}\n\n`;
  md += `---\n\n`;

  md += `## 1. Validation Summary Metrics\n\n`;
  md += `| Metric | Value |\n| :--- | :--- |\n`;
  md += `| Total Claims Extracted | ${m.total_claims_extracted} (${m.removed_claims_count} removed by reviewer) |\n`;
  md += `| Active Claims | ${m.total_claims} |\n`;
  md += `| Total Claims Reviewed | ${m.total_claims_reviewed} |\n`;
  md += `| Supported Claims | ${m.supported_claims} |\n`;
  md += `| Partially Supported Claims | ${m.partially_supported_claims} |\n`;
  md += `| Unsupported Claims | ${m.unsupported_claims} |\n`;
  md += `| Requires Further Investigation | ${m.requires_further_investigation_claims} |\n`;
  md += `| Unreviewed Claims | ${m.unreviewed_claims} |\n`;
  md += `| Evidence Support Rate | ${m.evidence_support_rate !== null ? `${m.evidence_support_rate}%` : 'Pending review'} |\n`;
  md += `| Average Human Reviewer Score | ${m.reviewer_quality_score !== null ? `${m.reviewer_quality_score} / 5` : 'Pending review'} |\n`;
  md += `| Report Completeness | ${m.report_completeness_rate}% (${m.completed_applicable_checklist_items}/${m.total_applicable_checklist_items} applicable) |\n\n`;

  md += `## 2. Claim-Level Evidence Verification\n\n`;
  if (summary.claim_verifications.length === 0) {
    md += `_No claims available in this report._\n\n`;
  } else {
    summary.claim_verifications.forEach((c, idx) => {
      md += `### 2.${idx + 1} [${c.claim_id}] ${c.verification_status_label}\n\n`;
      md += `- **Section Source:** ${c.section_source} (${c.provenance_classification})\n`;
      md += `- **Claim:** ${c.claim_text}\n`;
      md += `- **Related Gap:** ${c.related_gap}\n`;
      md += `- **Supporting Papers:** ${c.supporting_paper_titles.join('; ') || 'None'} (${c.paper_ids.join(', ') || 'None'})\n`;
      md += `- **Page Numbers:** ${c.page_numbers.length > 0 ? c.page_numbers.join(', ') : 'Not available (abstract-only / unpaginated)'}\n`;
      md += `- **Evidence Strength:** ${c.evidence_strength}\n`;
      md += `- **Automated Provenance Check:** ${c.automated_provenance_check}\n`;
      if (c.reviewer_notes) {
        md += `- **Reviewer Notes:** ${c.reviewer_notes}\n`;
      }
      md += `\n`;
    });
  }

  md += `## 3. Human Review of Research Gaps\n\n`;
  md += `> **Novelty Disclosure:** ${summary.novelty_disclosure}\n\n`;
  if (summary.gap_reviews.length === 0) {
    md += `_No candidate research gaps present in this report._\n\n`;
  } else {
    summary.gap_reviews.forEach(g => {
      md += `### [${g.gap_id.toUpperCase()}] ${g.title}\n\n`;
      md += `- **Average Reviewer Score:** ${g.average_score !== null ? `${g.average_score} / 5` : 'Pending review'}\n`;
      GAP_REVIEW_CRITERIA.forEach(crit => {
        const s = g.scores[crit.key];
        md += `- **${crit.label}:** ${s !== null ? `${s} / 5` : 'Pending'}\n`;
      });
      if (g.reviewer_notes) md += `- **Notes:** ${g.reviewer_notes}\n`;
      md += `\n`;
    });
  }

  md += `## 4. Research Question & Objective Alignment\n\n`;
  if (summary.research_question_validations.length === 0) {
    md += `_No research questions recorded in this report._\n\n`;
  } else {
    summary.research_question_validations.forEach(rq => {
      md += `- **${rq.rq_id}:** ${rq.question_text || '_Missing research question_'}\n`;
      md += `  - **Associated Gap:** ${rq.associated_gap_title || '_Missing associated gap_'}\n`;
      md += `  - **Corresponding Objective:** ${rq.corresponding_objective || '_Missing corresponding objective_'}\n`;
      md += `  - **Logical Alignment:** ${rq.alignment_level} ${rq.flagged_weak_or_missing ? '**[FLAGGED: Weak or Missing Relationship]**' : ''}\n`;
      if (rq.reviewer_notes) md += `  - **Notes:** ${rq.reviewer_notes}\n`;
    });
    md += `\n`;
  }

  md += `## 5. Report Completeness Checklist (Automated Structural Audit)\n\n`;
  summary.completeness_checklist.forEach(item => {
    const mark = !item.applicable ? '[N/A]' : item.completed ? '[x]' : '[ ]';
    md += `- ${mark} **${item.label}** — ${item.detail}\n`;
  });

  return md;
}
