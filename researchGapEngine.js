/**
 * ResearchScholar AI - Module 3: Research Gap Identification Engine
 * Evidence-grounded cross-paper synthesis and research gap analysis.
 *
 * Strictly compares actual Module 2 (Output 2 v2.0.0) findings without
 * fabricating limitations, datasets, citations, percentages, or page numbers,
 * and never treats "Not reported" / missing metadata as proof of a domain gap.
 */

import { clusterObservationsByTfIdf } from '../ml/index.js';
import {
  buildAcademicReportDocumentModel,
  generateMarkdownReport,
  formatAcademicGapTitle
} from './academicReportFormatter.js';
import {
  generateDocxBlob,
  generatePdfBlob
} from './reportExportEngine.js';

export {
  buildAcademicReportDocumentModel,
  generateMarkdownReport,
  generateDocxBlob,
  generatePdfBlob
};

const SENTINEL_VALUES = new Set([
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

export function isReportedValue(val) {
  if (val === null || val === undefined) return false;
  if (typeof val !== 'string') return Boolean(val);
  const norm = val.trim().toLowerCase();
  if (!norm || SENTINEL_VALUES.has(norm)) return false;
  if (norm.startsWith('not reported')) return false;
  return true;
}

function cleanArrayValues(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(v => isReportedValue(v));
}

const GENERIC_FILLER_WORDS = new Set([
  // Short stopwords & determiners/prepositions/pronouns
  'the', 'for', 'and', 'are', 'but', 'not', 'our', 'out', 'can', 'has', 'had', 'was',
  'may', 'via', 'per', 'new', 'one', 'two', 'use', 'way', 'who', 'all', 'any', 'how',
  'its', 'yet', 'now', 'non', 'etc', 'due', 'low', 'few', 'own', 'far', 'off', 'see',
  // Standard academic filler terms
  'that', 'this', 'with', 'from', 'have', 'been', 'were', 'which', 'their', 'about',
  'into', 'using', 'used', 'based', 'study', 'studies', 'paper', 'papers', 'research',
  'results', 'model', 'models', 'approach', 'approaches', 'method', 'methods', 'analysis',
  'evaluation', 'reported', 'across', 'through', 'between', 'under', 'over', 'when',
  'where', 'while', 'such', 'than', 'more', 'most', 'only', 'also', 'well', 'high',
  'large', 'limited', 'lack', 'lacks', 'remaining', 'future', 'work', 'further',
  'direction', 'directions', 'however', 'current', 'currently', 'either', 'both',
  'since', 'thus', 'therefore', 'although', 'despite', 'many', 'some', 'several',
  'various', 'different', 'other', 'often', 'still', 'even', 'because', 'could',
  'would', 'should', 'there', 'these', 'those', 'they', 'them', 'what', 'each',
  'every', 'very', 'much', 'make', 'made', 'need', 'needs', 'show', 'shows', 'shown',
  'present', 'presents', 'propose', 'proposed', 'existing', 'previous', 'recent',
  'mechanism', 'mechanisms', 'framework', 'system', 'systems', 'performance',
  'additional', 'significant', 'investigate', 'explore', 'exploring', 'property',
  'opens', 'multitude', 'regarding', 'toward', 'towards', 'within', 'without', 'among',
  // Generic academic, structural outline & adjectival filler terms
  'section', 'sections', 'chapter', 'explores', 'explored', 'advances', 'pitfalls',
  'offering', 'outlining', 'services', 'addressed', 'unique', 'impose', 'assumptions',
  'smart', 'survey', 'review', 'overview', 'concludes', 'discusses', 'summarizes',
  'fundamental', 'fundamentals', 'limitation', 'limitations', 'conventional', 'traditional',
  'standard', 'general', 'central', 'critical', 'major', 'minor', 'primary', 'secondary',
  'main', 'core', 'basic', 'novel', 'improved', 'effective', 'efficient', 'effectiveness',
  'efficiency', 'challenge', 'challenges', 'barrier', 'barriers', 'issue', 'issues',
  'problem', 'problems', 'drawback', 'drawbacks', 'constraint', 'constraints',
  'shortcoming', 'shortcomings', 'aspect', 'aspects', 'factor', 'factors', 'context',
  'setting', 'settings', 'scenario', 'scenarios', 'condition', 'conditions', 'environment',
  'environments', 'potential', 'possible', 'overall', 'particular', 'specific', 'typically',
  'commonly', 'widely', 'largely', 'mostly', 'mainly', 'essentially', 'inherently',
  'thereby', 'protecting', 'including', 'involving', 'requiring', 'causing', 'leading',
  'resulting', 'preventing', 'limiting', 'restricting', 'addressing', 'overcoming',
  'solving', 'mitigating', 'improving', 'reducing', 'increasing', 'achieving',
  'demonstrating', 'indicating', 'suggesting', 'observing', 'reporting', 'evaluating',
  'testing', 'training', 'applying', 'building', 'developing', 'designing', 'creating',
  'utilized', 'employing', 'compared', 'comparative', 'baseline', 'baselines',
  'literature', 'works', 'authors', 'findings', 'outcomes', 'isolating', 'conducted',
  'observed', 'remain', 'remains', 'cannot', 'does', 'real', 'world', 'beyond', 'around',
  'above', 'below', 'against', 'important', 'crucial', 'essential', 'needed', 'necessary',
  'encompass', 'characterised', 'characterized', 'variants', 'compatible', 'precise',
  'offer', 'offers', 'individual', 'clarity', 'understanding', 'underlying',
  'especially', 'relevant', 'particularly', 'notably', 'specifically', 'highly',
  'follows', 'strategy', 'strategies'
]);

const JOURNAL_CONTAMINATION_REGEX =
  /(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*[-–/]\s*(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))?[-\s,]+\d{4}[,;\s]+\d+\s*\(\d+\)\s*:\s*\d+\s*[-–]\s*\d+/i;

export function extractKeywords(text) {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^-+|-+$/g, '').replace(/^([a-z]{3,})\d+$/i, '$1'))
    .filter(w => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC_FILLER_WORDS.has(w));
  return Array.from(new Set(tokens));
}

function extractTechnicalConcepts(text, fallback = 'domain constraints') {
  const cleaned = String(text || '').trim();
  if (!cleaned) return fallback;

  const origWords = cleaned
    .replace(/[^A-Za-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^-+|-+$/g, '').replace(/^([A-Za-z]{3,})\d+$/, '$1'))
    .filter(Boolean);

  const isTechToken = (orig) => {
    const lower = orig.toLowerCase();
    if (!lower || /^\d+$/.test(lower) || GENERIC_FILLER_WORDS.has(lower)) return false;
    if (lower.length >= 4) return true;
    // Allow 2-3 char uppercase technical acronyms (e.g., FL, DP, EHR, IID, IoT, GNN, AUC)
    return orig.length >= 2 && /^[A-Z0-9-]{2,6}$/.test(orig);
  };

  // Extract informative domain bigrams where both words are genuine technical tokens
  const bigrams = [];
  for (let i = 0; i < origWords.length - 1; i++) {
    const o1 = origWords[i];
    const o2 = origWords[i + 1];
    if (isTechToken(o1) && isTechToken(o2)) {
      bigrams.push(`${o1.toLowerCase()} ${o2.toLowerCase()}`);
    }
  }

  const unigrams = extractKeywords(cleaned);
  if (bigrams.length > 0) {
    const selected = [bigrams[0]];
    for (const u of unigrams) {
      if (!bigrams[0].includes(u) && selected.length < 3) {
        selected.push(u);
      }
    }
    return selected.join(', ');
  }

  return unigrams.slice(0, 3).join(', ') || fallback;
}

function isSubstantiveGapStatement(text) {
  const s = String(text || '').trim();
  if (!isReportedValue(s)) return false;
  if (s.length < 24 || s.length > 650) return false;
  if (JOURNAL_CONTAMINATION_REGEX.test(s)) return false;
  // Reject isolated lowercase continuation fragments, clipped tails, or bibliography entries
  if (/^[a-z•▪◦‣●]/.test(s)) return false;
  if (!/[.!?]["')\]]*$/.test(s)) return false;
  if (/^\[\d+\]\s+[A-Z]/.test(s)) return false;
  if (/\b(?:and|or|but|with|for|the|a|an|of|to|in|on|by|from|our|their|its|his|her|that|which|where|while|thereby|however)\s*[.,;:-]?$/i.test(s)) return false;
  // Reject paper outline / roadmap sentences, figure/diagram artifacts, and math display dumps
  if (
    /^(?:finally,?\s*)?(?:section|chapter)\s+\d+(?:\.\d+)?\b/i.test(s) ||
    /\b(?:section|chapter)\s+\d+(?:\.\d+)?\s+(?:explores|presents|discusses|summarizes|reviews|introduces|covers|outlines|describes|concludes|highlights|examines|focuses|provides)\b/i.test(s)
  ) {
    return false;
  }
  if (/\b(?:figure|fig\.|table)\s+\d+\s*:|\b(?:[A-Z]\s+){3,}[A-Z]\b|[≤≥∑∏∈∀∃]/i.test(s)) return false;
  // Reject positive privacy-guarantee explanations mistaken for limitations
  if (/\bcannot\s+(?:be\s+)?(?:reliably\s+)?(?:detected|reconstructed|inferred|inspected|reversed|inverted)\b|\b(?:server|aggregator|adversary)\s+cannot\s+(?:inspect|access|see|reconstruct|infer)\b/i.test(s)) {
    return false;
  }
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;
  if (extractKeywords(s).length === 0) return false;
  return true;
}

/**
 * Validates Output 2 JSON payload imported from Module 2
 */
export function validateOutput2Payload(payload) {
  if (!payload) {
    return { valid: false, errors: ['Input is empty. Please provide Output 2 JSON from Module 2.'] };
  }

  let data = payload;
  if (typeof payload === 'string') {
    try {
      data = JSON.parse(payload);
    } catch (e) {
      return { valid: false, errors: [`JSON parse error: ${e.message}`] };
    }
  }

  if (typeof data !== 'object' || data === null) {
    return { valid: false, errors: ['Invalid Output 2 structure: Root must be a valid JSON object.'] };
  }

  const errors = [];

  if (data.schema_version !== '2.0.0') {
    errors.push(`Invalid schema_version: Expected "2.0.0", received "${data.schema_version || 'undefined'}".`);
  }
  if (!data.project_id) {
    errors.push('Missing "project_id".');
  }
  if (!data.research_topic) {
    errors.push('Missing "research_topic".');
  }
  if (!Array.isArray(data.analyses)) {
    errors.push('Missing "analyses" array.');
  } else if (data.analyses.length === 0) {
    errors.push('"analyses" array is empty. At least 1 analyzed paper is required.');
  } else {
    const seenIds = new Set();
    data.analyses.forEach((a, idx) => {
      const pId = a.paper_id || `#${idx + 1}`;
      if (!a.paper_id) {
        errors.push(`Analysis ${pId}: Missing "paper_id".`);
      } else if (seenIds.has(a.paper_id)) {
        errors.push(`Analysis ${pId}: Duplicate paper_id "${a.paper_id}". Paper IDs must be unique.`);
      } else {
        seenIds.add(a.paper_id);
      }
      if (!a.title) errors.push(`Analysis ${pId}: Missing "title".`);
      if (!a.methodology) errors.push(`Analysis ${pId}: Missing "methodology".`);
      if (!Array.isArray(a.evidence)) errors.push(`Analysis ${pId}: Missing "evidence" array.`);
    });
  }

  let fullTextCount = 0;
  let abstractOnlyCount = 0;
  let scannedCount = 0;
  let failedCount = 0;
  let unavailableCount = 0;
  let totalEvidence = 0;

  if (Array.isArray(data.analyses)) {
    data.analyses.forEach(a => {
      const status = (a.document_status || '').toLowerCase();
      if (status === 'full_text') fullTextCount++;
      else if (status === 'scanned_pdf') scannedCount++;
      else if (status === 'extraction_failed') failedCount++;
      else if (status === 'unavailable') unavailableCount++;
      else abstractOnlyCount++;

      if (Array.isArray(a.evidence)) {
        totalEvidence += a.evidence.length;
      }
    });
  }

  const coverage = {
    totalPapers: data.analyses ? data.analyses.length : 0,
    fullTextCount,
    abstractOnlyCount,
    scannedCount,
    failedCount,
    unavailableCount,
    totalEvidence,
    coverageRatio: data.analyses && data.analyses.length > 0
      ? Math.round((fullTextCount / data.analyses.length) * 100)
      : 0
  };

  return {
    valid: errors.length === 0,
    errors,
    data,
    coverage
  };
}

/**
 * Normalizes genuine observations across all imported paper analyses.
 * Strictly strips "Not reported" placeholders and preserves null pages for abstract-only items.
 */
export function normalizeObservations(analyses = []) {
  const observations = {
    objectives: [],
    problemStatements: [],
    methodologies: [],
    algorithms: new Set(),
    datasets: [],
    metrics: new Set(),
    reportedResults: [],
    reportedPerformance: [],
    limitations: [],
    futureWork: [],
    evidenceBank: [],
    paperAlgorithmMap: {},
    paperMetricMap: {},
    paperDatasetMap: {},
    unreportedSummary: {
      algorithmsMissingPapers: [],
      datasetMissingPapers: [],
      metricsMissingPapers: [],
      resultsMissingPapers: [],
      limitationsMissingPapers: [],
      futureWorkMissingPapers: []
    }
  };

  analyses.forEach(a => {
    const pId = a.paper_id;
    const title = a.title;
    const year = a.year || null;
    const docStatus = a.document_status || 'abstract_only';

    if (isReportedValue(a.objective)) {
      observations.objectives.push({ paper_id: pId, title, year, document_status: docStatus, text: a.objective.trim() });
    }
    if (isReportedValue(a.problem_statement)) {
      observations.problemStatements.push({ paper_id: pId, title, year, document_status: docStatus, text: a.problem_statement.trim() });
    }
    if (isReportedValue(a.methodology)) {
      observations.methodologies.push({ paper_id: pId, title, year, document_status: docStatus, text: a.methodology.trim() });
    }

    const algs = cleanArrayValues(a.algorithms);
    observations.paperAlgorithmMap[pId] = algs;
    if (algs.length > 0) {
      algs.forEach(alg => observations.algorithms.add(alg));
    } else {
      observations.unreportedSummary.algorithmsMissingPapers.push(pId);
    }

    // Support both Module 2 `dataset` object and `datasets` array
    const dsEntries = [];
    if (a.dataset && isReportedValue(a.dataset.name)) {
      dsEntries.push({
        paper_id: pId,
        paper_title: title,
        name: a.dataset.name.trim(),
        size: isReportedValue(a.dataset.size) ? a.dataset.size.trim() : 'Not reported',
        domain: isReportedValue(a.dataset.domain) ? a.dataset.domain.trim() : 'Not reported'
      });
    } else if (Array.isArray(a.datasets)) {
      cleanArrayValues(a.datasets).forEach(dsName => {
        dsEntries.push({
          paper_id: pId,
          paper_title: title,
          name: dsName,
          size: 'Not reported',
          domain: 'Not reported'
        });
      });
    }
    observations.paperDatasetMap[pId] = dsEntries.map(d => d.name);
    if (dsEntries.length > 0) {
      observations.datasets.push(...dsEntries);
    } else {
      observations.unreportedSummary.datasetMissingPapers.push(pId);
    }

    const paperMetrics = cleanArrayValues(a.evaluation_metrics || a.metrics);
    observations.paperMetricMap[pId] = paperMetrics;
    if (paperMetrics.length > 0) {
      paperMetrics.forEach(m => observations.metrics.add(m));
    } else {
      observations.unreportedSummary.metricsMissingPapers.push(pId);
    }

    const results = cleanArrayValues(a.reported_results);
    if (results.length > 0) {
      results.forEach(res => {
        observations.reportedResults.push({ paper_id: pId, title, year, document_status: docStatus, text: res });
      });
    } else {
      observations.unreportedSummary.resultsMissingPapers.push(pId);
    }

    if (isReportedValue(a.reported_performance)) {
      observations.reportedPerformance.push({ paper_id: pId, title, document_status: docStatus, text: a.reported_performance.trim() });
    }

    const lims = cleanArrayValues(a.limitations).filter(isSubstantiveGapStatement);
    if (lims.length > 0) {
      lims.forEach(lim => {
        observations.limitations.push({ paper_id: pId, title, year, document_status: docStatus, text: lim });
      });
    } else {
      observations.unreportedSummary.limitationsMissingPapers.push(pId);
    }

    const fws = cleanArrayValues(a.future_work).filter(isSubstantiveGapStatement);
    if (fws.length > 0) {
      fws.forEach(fw => {
        observations.futureWork.push({ paper_id: pId, title, year, document_status: docStatus, text: fw });
      });
    } else {
      observations.unreportedSummary.futureWorkMissingPapers.push(pId);
    }

    if (Array.isArray(a.evidence)) {
      a.evidence.forEach(ev => {
        if (!ev || !isReportedValue(ev.excerpt)) return;
        const validPage = typeof ev.page === 'number' && ev.page > 0 ? ev.page : null;
        observations.evidenceBank.push({
          paper_id: pId,
          paper_title: title,
          finding: ev.finding || 'Extracted Claim',
          page: validPage,
          section: ev.section || (validPage ? 'Body' : 'Abstract'),
          excerpt: ev.excerpt.trim(),
          evidence_status: ev.evidence_status || (validPage ? 'verbatim_full_text' : 'verbatim_abstract'),
          verification_status: ev.verification_status || (validPage ? 'verified' : 'abstract_only')
        });
      });
    }
  });

  return {
    ...observations,
    algorithms: Array.from(observations.algorithms),
    metrics: Array.from(observations.metrics)
  };
}

const DOMAIN_AGNOSTIC_THEMES = [
  {
    id: 'cluster-privacy-security-governance',
    name: 'Privacy, Security & Decentralized Governance Constraints',
    theme: 'Privacy & Data Governance',
    description: 'Reported constraints involving data centralization risks, patient privacy leakage, regulatory compliance, or secure aggregation.',
    keywords: ['privacy', 'confidential', 'encrypt', 'centraliz', 'hipaa', 'gdpr', 'security', 'leakage', 'consent', 'governance', 'sensitive health']
  },
  {
    id: 'cluster-scalability-efficiency',
    name: 'Computational, Communication & Scalability Constraints',
    theme: 'Scalability & Efficiency',
    description: 'Reported constraints regarding computational cost, communication overhead, memory footprint, throughput, latency, or scaling behavior.',
    keywords: ['computational', 'communication', 'bandwidth', 'overhead', 'memory', 'quadratic', 'complexity', 'latency', 'scalab', 'throughput', 'cost', 'expensive', 'resource', 'energy', 'vram', 'runtime']
  },
  {
    id: 'cluster-generalization-robustness',
    name: 'Generalization, Heterogeneity & External Validity Boundaries',
    theme: 'Generalization & Robustness',
    description: 'Reported sensitivity to distribution shifts, non-IID heterogeneity, noisy real-world inputs, degradation mechanisms, or restricted validation scope.',
    keywords: ['generaliz', 'robust', 'distribution', 'non-iid', 'heterogen', 'noise', 'drift', 'shift', 'stability', 'degrad', 'in vivo', 'in vitro', 'external validity', 'overfit', 'adversarial', 'real-world', 'out-of-domain', 'single-center']
  },
  {
    id: 'cluster-data-sample-scarcity',
    name: 'Data Availability, Annotation Scarcity & Cohort Bias',
    theme: 'Data & Measurement Quality',
    description: 'Reported dependence on large labeled cohorts, annotation scarcity, small sample sizes, class imbalance, or incomplete measurement coverage.',
    keywords: ['labeled', 'unlabeled', 'annotat', 'ground truth', 'scarce', 'scarcity', 'small sample', 'sample size', 'imbalance', 'bias', 'missing data', 'cohort', 'dataset']
  },
  {
    id: 'cluster-methodological-design',
    name: 'Methodological, Architectural & Mechanistic Limitations',
    theme: 'Methodological Constraints',
    description: 'Explicit limitations in experimental protocol, control baselines, hyperparameter sensitivity, or underlying physical/algorithmic mechanisms.',
    keywords: ['hyperparameter', 'baseline', 'ablation', 'initialization', 'assumption', 'parameter', 'calibration', 'off-target', 'efficiency', 'yield', 'precision', 'selectivity', 'specificity', 'convergence']
  },
  {
    id: 'cluster-evaluation-interpretability',
    name: 'Evaluation Consistency, Reproducibility & Interpretability',
    theme: 'Evaluation & Theory',
    description: 'Challenges related to metric comparability, benchmark fragmentation, causal interpretability, or theoretical guarantees.',
    keywords: ['metric', 'benchmark', 'split', 'reproduc', 'interpret', 'explainab', 'causal', 'theoretical', 'faithfulness', 'standardiz', 'comparison']
  },
  {
    id: 'cluster-deployment-translation',
    name: 'Practical Deployment, Hardware & Translational Barriers',
    theme: 'Translation & Deployment',
    description: 'Barriers preventing laboratory or simulated methods from transferring to operational, clinical, industrial, or constrained environments.',
    keywords: ['deploy', 'clinical', 'patient', 'hardware', 'edge', 'fabrication', 'manufactur', 'regulatory', 'safety', 'toxicity', 'long-term', 'field', 'operational', 'viability']
  }
];

/**
 * Dynamically clusters ONLY genuine observations from the analyzed corpus.
 * Never returns unpopulated boilerplate clusters.
 */
export function clusterObservations(normalized, analyses = []) {
  const clustersMap = new Map();

  const addToCluster = (template, item, bucket) => {
    if (!clustersMap.has(template.id)) {
      clustersMap.set(template.id, {
        id: template.id,
        name: template.name,
        theme: template.theme,
        description: template.description,
        matchedLimitations: [],
        matchedProblemStatements: [],
        matchedFutureWork: [],
        paperIds: new Set()
      });
    }
    const c = clustersMap.get(template.id);
    c[bucket].push(item);
    if (item.paper_id) c.paperIds.add(item.paper_id);
  };

  const matchTheme = (text) => {
    const lower = (text || '').toLowerCase();
    for (const theme of DOMAIN_AGNOSTIC_THEMES) {
      if (theme.keywords.some(kw => lower.includes(kw))) {
        return theme;
      }
    }
    return {
      id: 'cluster-corpus-specific',
      name: 'Corpus-Specific Reported Constraints & Open Problems',
      theme: 'Domain-Specific Challenges',
      description: 'Specific domain constraints and open challenges directly stated in the analyzed literature.'
    };
  };

  (normalized.limitations || []).forEach(lim => {
    addToCluster(matchTheme(lim.text), lim, 'matchedLimitations');
  });

  // Include explicit problem statements ONLY if there are also limitations or future work,
  // or to contextualize papers where limitations were summarized in problem framing
  (normalized.problemStatements || []).forEach(prob => {
    const lower = prob.text.toLowerCase();
    for (const theme of DOMAIN_AGNOSTIC_THEMES) {
      if (theme.keywords.some(kw => lower.includes(kw))) {
        addToCluster(theme, prob, 'matchedProblemStatements');
        break;
      }
    }
  });

  (normalized.futureWork || []).forEach(fw => {
    addToCluster(matchTheme(fw.text), fw, 'matchedFutureWork');
  });

  return Array.from(clustersMap.values())
    .map(c => {
      const limSubclusters = clusterObservationsByTfIdf(c.matchedLimitations || [], 0.14);
      return {
        ...c,
        paperIds: Array.from(c.paperIds),
        semantic_subclusters: limSubclusters.length
      };
    })
    .sort((a, b) => {
      const scoreA = a.matchedLimitations.length * 3 + a.paperIds.length * 2 + a.matchedFutureWork.length;
      const scoreB = b.matchedLimitations.length * 3 + b.paperIds.length * 2 + b.matchedFutureWork.length;
      return scoreB - scoreA;
    });
}

/**
 * Detects genuine cross-paper tensions, trade-offs, and disagreements
 * derived strictly from the analyzed papers (never fabricated numbers or fake IDs).
 */
export function detectContradictionsAndTensions(analyses = [], normalizedInput = null) {
  if (!Array.isArray(analyses) || analyses.length < 2) {
    return [];
  }

  const normalized = normalizedInput || normalizeObservations(analyses);
  const tensions = [];

  // 1. Positive empirical results vs explicitly reported operational limitations across the corpus
  const papersWithResults = analyses.filter(a => cleanArrayValues(a.reported_results).length > 0);
  const papersWithLimitations = analyses.filter(a => cleanArrayValues(a.limitations).length > 0);
  if (papersWithResults.length > 0 && papersWithLimitations.length > 0) {
    const sampleRes = cleanArrayValues(papersWithResults[0].reported_results)[0];
    const sampleLim = cleanArrayValues(papersWithLimitations[0].limitations)[0];
    const involvedIds = Array.from(new Set([
      ...papersWithResults.slice(0, 3).map(a => a.paper_id),
      ...papersWithLimitations.slice(0, 3).map(a => a.paper_id)
    ]));
    tensions.push({
      id: 'tension-efficacy-vs-constraints',
      topic: 'Reported Efficacy Gains vs Documented Practical Limitations',
      observationA: `${papersWithResults.length} analyzed paper(s) report positive outcomes (e.g., ${papersWithResults[0].paper_id}: "${sampleRes.slice(0, 180)}").`,
      observationB: `${papersWithLimitations.length} analyzed paper(s) simultaneously document operational or methodological constraints (e.g., ${papersWithLimitations[0].paper_id}: "${sampleLim.slice(0, 180)}").`,
      paperIds: involvedIds,
      conflictType: 'Performance vs Practicality Trade-off',
      implication: 'Reported gains under controlled study settings remain bounded by the unresolved constraints documented by the authors.'
    });
  }

  // 2. Methodological / Algorithmic Divergence across papers
  const paperAlgsEntries = Object.entries(normalized.paperAlgorithmMap || {})
    .filter(([, algs]) => algs.length > 0);
  if (paperAlgsEntries.length >= 2) {
    const [pA, algsA] = paperAlgsEntries[0];
    const divergentEntry = paperAlgsEntries.find(([, algs]) => algs.some(alg => !algsA.includes(alg)));
    if (divergentEntry) {
      const [pB, algsB] = divergentEntry;
      tensions.push({
        id: 'tension-methodological-divergence',
        topic: 'Methodological & Algorithmic Divergence Without Direct Cross-Benchmarking',
        observationA: `${pA} employs ${algsA.join(', ')}.`,
        observationB: `${pB} instead utilizes ${algsB.join(', ')}.`,
        paperIds: [pA, pB],
        conflictType: 'Methodological Divergence',
        implication: 'Studies pursue distinct modeling or experimental paradigms without evaluating competing approaches under identical controlled conditions.'
      });
    }
  }

  // 3. Evaluation Metric & Dataset Fragmentation (prevents direct cross-paper comparison)
  const reportedDatasets = normalized.datasets || [];
  const uniqueDatasetNames = Array.from(new Set(reportedDatasets.map(d => d.name)));
  const reportedMetrics = normalized.metrics || [];
  if (uniqueDatasetNames.length >= 2 || (reportedDatasets.length >= 2 && reportedMetrics.length >= 2)) {
    const dsPapers = Array.from(new Set(reportedDatasets.map(d => d.paper_id)));
    tensions.push({
      id: 'tension-evaluation-incomparability',
      topic: 'Disjoint Datasets & Evaluation Metrics Limiting Cross-Study Comparability',
      observationA: `Reported datasets span ${uniqueDatasetNames.slice(0, 4).join(', ')}.`,
      observationB: `Evaluation relies on varied metrics (${reportedMetrics.slice(0, 4).join(', ')}), preventing standardized head-to-head comparison.`,
      paperIds: dsPapers.slice(0, 4),
      conflictType: 'Evaluation Protocol Fragmentation',
      implication: 'Cross-paper performance rankings cannot be reliably synthesized until studies adopt shared benchmarks and consistent metrics.'
    });
  }

  // 4. Direct directional tension (improvement/stability vs degradation/failure)
  const failurePapers = analyses.filter(a => {
    const text = [...cleanArrayValues(a.limitations), ...cleanArrayValues(a.reported_results)].join(' ');
    return /\b(fail|degrad|worse|insufficient|unstable|collapse|drop|sensitivity|poor)\b/i.test(text);
  });
  const successPapers = analyses.filter(a => {
    const text = cleanArrayValues(a.reported_results).join(' ');
    return /\b(outperform|achieve|improv|superior|higher|significant|robust)\b/i.test(text);
  });
  if (failurePapers.length > 0 && successPapers.length > 0 && (failurePapers[0].paper_id !== successPapers[0].paper_id || failurePapers.length > 1)) {
    const fPaper = failurePapers.find(p => p.paper_id !== successPapers[0].paper_id) || failurePapers[0];
    const sPaper = successPapers[0];
    const fQuote = cleanArrayValues(fPaper.limitations)[0] || cleanArrayValues(fPaper.reported_results)[0];
    const sQuote = cleanArrayValues(sPaper.reported_results)[0];
    if (fQuote && sQuote && fPaper.paper_id !== sPaper.paper_id) {
      tensions.push({
        id: 'tension-contextual-disagreement',
        topic: 'Context-Dependent Outcome Divergence Across Studies',
        observationA: `${sPaper.paper_id} reports strong outcomes: "${sQuote.slice(0, 170)}".`,
        observationB: `${fPaper.paper_id} highlights degradation or sensitivity issues: "${fQuote.slice(0, 170)}".`,
        paperIds: [sPaper.paper_id, fPaper.paper_id],
        conflictType: 'Empirical Tension',
        implication: 'Method effectiveness depends heavily on experimental conditions, highlighting boundary conditions requiring systematic ablation.'
      });
    }
  }

  return tensions;
}

/**
 * Generates the complete 10-dimension Comparative Analysis across all analyzed papers.
 */
export function compareCorpusDimensions(analyses = [], normalizedInput = null, clusters = [], tensions = []) {
  const normalized = normalizedInput || normalizeObservations(analyses);

  const objectivesPerPaper = analyses.map(a => ({
    paper_id: a.paper_id,
    title: a.title,
    document_status: a.document_status,
    objective: isReportedValue(a.objective) ? a.objective : 'Not reported'
  }));

  const methPerPaper = analyses.map(a => ({
    paper_id: a.paper_id,
    title: a.title,
    methodology: isReportedValue(a.methodology) ? a.methodology : 'Not reported',
    algorithms: normalized.paperAlgorithmMap[a.paper_id]?.length
      ? normalized.paperAlgorithmMap[a.paper_id]
      : ['Not reported']
  }));

  const datasetsReported = normalized.datasets;
  const unreportedDsCount = normalized.unreportedSummary.datasetMissingPapers.length;
  const metricsPerPaper = analyses.map(a => ({
    paper_id: a.paper_id,
    title: a.title,
    metrics: normalized.paperMetricMap[a.paper_id]?.length
      ? normalized.paperMetricMap[a.paper_id]
      : ['Not reported']
  }));

  const resultsPerPaper = analyses.map(a => ({
    paper_id: a.paper_id,
    title: a.title,
    document_status: a.document_status,
    reported_results: cleanArrayValues(a.reported_results),
    reported_performance: isReportedValue(a.reported_performance) ? a.reported_performance : 'Not reported'
  }));

  const recurringLimitations = clusters
    .filter(c => c.matchedLimitations.length > 0)
    .map(c => ({
      theme: c.name,
      category: c.theme,
      paper_count: c.paperIds.length,
      affected_paper_ids: c.paperIds,
      statements: c.matchedLimitations.map(l => ({
        paper_id: l.paper_id,
        text: l.text
      }))
    }));

  const methodologicalLimitations = normalized.limitations.map(l => ({
    paper_id: l.paper_id,
    title: l.title,
    limitation: l.text
  }));

  const futureResearchOpportunities = normalized.futureWork.map(fw => ({
    paper_id: fw.paper_id,
    title: fw.title,
    opportunity: fw.text
  }));

  // Underexplored research areas derived ONLY from observed future work & disjoint benchmark coverage
  const underexploredAreas = [];
  if (normalized.futureWork.length > 0) {
    normalized.futureWork.slice(0, 4).forEach(fw => {
      underexploredAreas.push({
        area: fw.text,
        basis: 'Explicit Future Work Suggestion',
        supporting_paper_ids: [fw.paper_id]
      });
    });
  }
  if (normalized.algorithms.length >= 2 && Array.from(new Set(datasetsReported.map(d => d.name))).length <= 1 && datasetsReported.length > 0) {
    underexploredAreas.push({
      area: `Cross-benchmark generalization across multiple independent datasets beyond ${datasetsReported[0].name}`,
      basis: 'Observed Single-Dataset Concentration in Corpus',
      supporting_paper_ids: Array.from(new Set(datasetsReported.map(d => d.paper_id)))
    });
  }

  return {
    objectives_comparison: {
      summary: `${normalized.objectives.length} of ${analyses.length} papers reported explicit research objectives.`,
      per_paper: objectivesPerPaper
    },
    methodologies_and_algorithms_comparison: {
      summary: normalized.algorithms.length > 0
        ? `Identified ${normalized.algorithms.length} distinct algorithmic/modeling approaches across ${analyses.length} papers: ${normalized.algorithms.join(', ')}.`
        : `Explicit algorithm names were not reported across the retrieved records (${normalized.methodologies.length} reported methodology summaries).`,
      unique_algorithms: normalized.algorithms,
      per_paper: methPerPaper
    },
    datasets_comparison: {
      summary: datasetsReported.length > 0
        ? `${datasetsReported.length} explicit dataset reference(s) reported across ${new Set(datasetsReported.map(d => d.paper_id)).size} paper(s)${unreportedDsCount > 0 ? ` (${unreportedDsCount} paper(s) did not report datasets in available text — treated as missing data, not a research gap).` : '.'}`
        : `No specific named datasets were reported in the available extracted text across ${analyses.length} papers (missing metadata due to abstract-only scope or unstated datasets is NOT treated as a research gap).`,
      datasets_reported: datasetsReported,
      unreported_paper_ids: normalized.unreportedSummary.datasetMissingPapers
    },
    evaluation_metrics_comparison: {
      summary: normalized.metrics.length > 0
        ? `${normalized.metrics.length} evaluation metric(s) identified: ${normalized.metrics.join(', ')}.`
        : 'No explicit quantitative evaluation metrics were reported in the analyzed text.',
      unique_metrics: normalized.metrics,
      per_paper: metricsPerPaper
    },
    reported_results_comparison: {
      summary: normalized.reportedResults.length > 0
        ? `${normalized.reportedResults.length} experimental result statement(s) extracted across ${new Set(normalized.reportedResults.map(r => r.paper_id)).size} paper(s).`
        : 'No explicit experimental result statements were reported in the available paper text.',
      per_paper: resultsPerPaper
    },
    recurring_limitations: recurringLimitations,
    contradictory_findings: tensions,
    underexplored_research_areas: underexploredAreas,
    methodological_limitations: methodologicalLimitations,
    future_research_opportunities: futureResearchOpportunities
  };
}

/**
 * Evaluates whether the imported papers provide sufficient evidence
 * to support valid research-gap synthesis without speculation.
 */
export function assessEvidenceSufficiency(analyses = [], normalizedInput = null, gaps = []) {
  const normalized = normalizedInput || normalizeObservations(analyses);
  const totalPapers = analyses.length;
  const fullTextCount = analyses.filter(a => a.document_status === 'full_text').length;
  const abstractOnlyCount = totalPapers - fullTextCount;
  const papersWithLimitations = new Set(normalized.limitations.map(l => l.paper_id)).size;
  const papersWithResults = new Set(normalized.reportedResults.map(r => r.paper_id)).size;
  const evidenceSupportedGaps = gaps.filter(g => !g.is_speculative).length;

  if (totalPapers === 0) {
    return {
      is_sufficient: false,
      sufficiency_level: 'insufficient',
      message: 'No analyzed papers provided. More research papers are needed.',
      recommendation: 'Discover and analyze at least 2–3 relevant research papers in Modules 1 & 2.',
      full_text_papers: 0,
      abstract_only_papers: 0,
      papers_with_limitations: 0
    };
  }

  if (totalPapers < 2) {
    return {
      is_sufficient: false,
      sufficiency_level: 'insufficient',
      message: `Only ${totalPapers} paper was analyzed. More research papers are needed (at least 2–3 papers) to perform cross-paper comparison and validate recurring gaps.`,
      recommendation: 'Add additional peer-reviewed papers or upload full-text PDFs in Modules 1 & 2.',
      full_text_papers: fullTextCount,
      abstract_only_papers: abstractOnlyCount,
      papers_with_limitations: papersWithLimitations
    };
  }

  if (normalized.limitations.length === 0 && normalized.problemStatements.length === 0 && normalized.futureWork.length === 0) {
    return {
      is_sufficient: false,
      sufficiency_level: 'insufficient',
      message: `Insufficient evidence in the ${totalPapers} analyzed papers: no explicit limitations, problem bottlenecks, or future directions were reported in the extracted text (${abstractOnlyCount} abstract-only). Missing information is NOT treated as proof of a research gap; more research papers or full-text PDFs are needed.`,
      recommendation: 'Upload full-text PDFs in Module 2 or retrieve additional open-access papers in Module 1.',
      full_text_papers: fullTextCount,
      abstract_only_papers: abstractOnlyCount,
      papers_with_limitations: 0
    };
  }

  if (fullTextCount === 0 || evidenceSupportedGaps === 0) {
    return {
      is_sufficient: evidenceSupportedGaps > 0,
      sufficiency_level: 'limited',
      message: `Limited corpus depth (${fullTextCount} full-text PDFs, ${abstractOnlyCount} abstract-only records; ${papersWithLimitations} paper(s) state explicit limitations). Findings are bounded by available abstracts; more full-text research papers are needed for strong evidence confirmation.`,
      recommendation: 'Upload full-text PDFs in Module 2 to strengthen evidence verification and page-level citations.',
      full_text_papers: fullTextCount,
      abstract_only_papers: abstractOnlyCount,
      papers_with_limitations: papersWithLimitations
    };
  }

  return {
    is_sufficient: true,
    sufficiency_level: fullTextCount >= Math.ceil(totalPapers * 0.5) && papersWithLimitations >= 2 ? 'sufficient' : 'moderate',
    message: `Corpus provides grounded comparative coverage (${fullTextCount} of ${totalPapers} full-text papers; ${papersWithLimitations} papers reporting explicit limitations).`,
    recommendation: abstractOnlyCount > 0 ? `Uploading full-text PDFs for the remaining ${abstractOnlyCount} abstract-only paper(s) would further increase confidence.` : 'Corpus well-grounded with full-text evidence.',
    full_text_papers: fullTextCount,
    abstract_only_papers: abstractOnlyCount,
    papers_with_limitations: papersWithLimitations
  };
}

function stemToken(token) {
  const t = String(token || '').toLowerCase();
  if (t.length <= 5) return t;
  return t.replace(/(?:izations?|isation|abilities?|ability|alities?|ality|ations?|ation|ments?|ness|ities?|ity|ingly|edly|ing|ies|ied|ers?|ed|ly|es|s)$/i, '') || t.slice(0, 5);
}

function getRelevanceTokens(text) {
  return Array.from(new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .map(w => w.replace(/^-+|-+$/g, ''))
      .filter(w => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC_FILLER_WORDS.has(w))
  ));
}

function countSharedConcepts(textA, textB) {
  const tokA = getRelevanceTokens(textA);
  const tokB = getRelevanceTokens(textB);
  if (tokA.length === 0 || tokB.length === 0) return { sharedCount: 0, ratio: 0, matchedTokens: [] };

  const setB = new Set(tokB);
  const stemsB = new Set(tokB.map(stemToken));
  const matchedTokens = [];

  for (const t of tokA) {
    const s = stemToken(t);
    if (setB.has(t) || (s.length >= 4 && stemsB.has(s))) {
      matchedTokens.push(t);
    }
  }

  const denom = Math.min(tokA.length, tokB.length);
  return {
    sharedCount: matchedTokens.length,
    ratio: denom > 0 ? matchedTokens.length / denom : 0,
    matchedTokens
  };
}

/**
 * Verifies whether a candidate evidence excerpt genuinely supports a specific gap/limitation/topic
 * rather than being an unrelated excerpt from the same paper or cluster.
 */
export function isExcerptRelevantToGap(ev, queryText, { isSpeculative = false, allowResults = false } = {}) {
  if (!ev || !isReportedValue(ev.excerpt)) return false;
  const excerpt = String(ev.excerpt).trim();
  if (JOURNAL_CONTAMINATION_REGEX.test(excerpt)) return false;
  if (/^[a-z]/.test(excerpt)) return false;

  const findingLower = String(ev.finding || '').toLowerCase();
  const isResultExcerpt = /result|performance/.test(findingLower);
  const hasNegativeOrTensionCue = /\b(limitation|degrad|fail|drop|bottleneck|overhead|scarce|scarcity|restrict|incomparab|insufficient|cannot|without|bias|variance|risk|cost|viability|lower)\b/i.test(excerpt);

  if (!allowResults && !isSpeculative && isResultExcerpt && !hasNegativeOrTensionCue) {
    return false;
  }

  const q = String(queryText || '').trim();
  if (!q) return true;

  // Domain-topic compatibility vetoes prevent cross-topic bleed (e.g. labeled-data gap vs centralized-privacy or communication-overhead)
  const qLabeledData = /\b(label(?:ed|ing)?|annotat\w*|ground truth|unlabeled|supervis\w*|data scarcity|scarce data)\b/i.test(q);
  const eLabeledData = /\b(label\w*|annotat\w*|ground truth|unlabeled|supervis\w*|scarce|scarcity|imbalanc\w*|small (?:sample|cohort|dataset)|insufficient data|few-shot|weakly)\b/i.test(excerpt);
  if (qLabeledData && !eLabeledData) {
    return false;
  }

  const qPrivacy = /\b(privacy|centraliz\w*|confidential\w*|encrypt\w*|hipaa|gdpr|leakage|raw data sharing)\b/i.test(q);
  const ePrivacy = /\b(privacy|centraliz\w*|confidential\w*|encrypt\w*|hipaa|gdpr|leakage|sensitive|decentraliz\w*|federat\w*|local(?:ly)?)\b/i.test(excerpt);
  if (qPrivacy && !ePrivacy) {
    return false;
  }

  const qCommOrCompute = /\b(communication|bandwidth|latency|quadratic|memory|vram|computational overhead|throughput|flops)\b/i.test(q);
  const eCommOrCompute = /\b(communication|bandwidth|latency|quadratic|memory|vram|comput\w*|overhead|throughput|flops|footprint|resource|cost|scal\w*)\b/i.test(excerpt);
  if (qCommOrCompute && !eCommOrCompute && !allowResults) {
    return false;
  }

  const overlap = countSharedConcepts(q, excerpt);
  const qTokens = getRelevanceTokens(q);
  const isLimOrFutureFinding = /limitation|problem|future|objective/.test(findingLower);

  if (qTokens.length <= 2) {
    return overlap.sharedCount >= 1;
  }
  if (overlap.sharedCount >= 2) {
    return true;
  }
  if (
    overlap.sharedCount === 1 &&
    (isLimOrFutureFinding || isSpeculative) &&
    (overlap.ratio >= 0.16 || (isSpeculative && overlap.matchedTokens.some(t => t.length >= 7)))
  ) {
    return true;
  }
  return false;
}

/**
 * Helper to gather ONLY verified, topic-relevant evidence excerpts from specific paper IDs.
 * Rejects unrelated or contradictory excerpts; returns [] when no directly matched excerpt exists.
 */
export function collectSupportingEvidenceForPapers(
  paperIds,
  analyses,
  preferredFindings = [],
  options = {}
) {
  const {
    queryText = '',
    isSpeculative = false,
    allowResults = false,
    requireRelevanceMatch = Boolean(queryText),
    maxCount = 6
  } = options || {};

  const candidates = [];
  const seen = new Set();

  paperIds.forEach(pId => {
    const paper = analyses.find(a => a.paper_id === pId);
    if (!paper || !Array.isArray(paper.evidence)) return;

    paper.evidence.forEach(ev => {
      if (!ev || !isReportedValue(ev.excerpt)) return;
      const key = `${pId}::${ev.excerpt.slice(0, 60)}`;
      if (seen.has(key)) return;

      if (requireRelevanceMatch && !isExcerptRelevantToGap(ev, queryText, { isSpeculative, allowResults })) {
        return;
      }

      seen.add(key);

      const validPage = paper.document_status === 'full_text' && typeof ev.page === 'number' && ev.page > 0
        ? ev.page
        : null;

      const findingLower = (ev.finding || '').toLowerCase();
      const prefIndex = preferredFindings.findIndex(f => findingLower.includes(f));
      const prefBoost = prefIndex >= 0 ? (preferredFindings.length - prefIndex) * 2 : 0;
      const overlap = queryText ? countSharedConcepts(queryText, ev.excerpt) : { sharedCount: 0, ratio: 0 };
      const score = prefBoost + overlap.sharedCount * 3 + overlap.ratio * 2 + (validPage ? 0.5 : 0);

      candidates.push({
        score,
        item: {
          paper_id: pId,
          paper_title: paper.title,
          finding: ev.finding || 'Supporting Claim',
          excerpt: ev.excerpt.trim(),
          page: validPage,
          section: ev.section || (validPage ? 'Body' : 'Abstract'),
          evidence_status: ev.evidence_status || (validPage ? 'verbatim_full_text' : 'verbatim_abstract'),
          verification_status: validPage ? 'verified' : 'abstract_only'
        }
      });
    });
  });

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, maxCount).map(c => c.item);
}

/**
 * Grades evidence strength strictly from distinct papers contributing genuinely relevant evidence excerpts.
 *
 * Explicit Grading Criteria:
 *   - 'speculative' ("Speculative opportunity"): Synthesized from future work or unvalidated hypotheses.
 *   - 'strong' ("Strong evidence"): >= 3 distinct papers with gap-relevant evidence excerpts AND >= 2 distinct
 *     full-text papers providing page-grounded relevant excerpts. Multiple excerpts from the same paper do not inflate count.
 *   - 'moderate' ("Moderate evidence"): >= 2 distinct papers with gap-relevant evidence excerpts (at least 1 full-text
 *     paper or >= 2 distinct papers with verified abstract-only excerpts).
 *   - 'weak' ("Limited evidence"): 0 or 1 distinct papers with genuinely relevant evidence excerpts.
 */
export function gradeEvidenceStrength({ supportingPaperIds = [], supportingEvidence = [], analyses = [], isSpeculative = false }) {
  if (isSpeculative) {
    const distinctRefCount = Array.from(new Set(supportingPaperIds)).length;
    return {
      code: 'speculative',
      label: 'Speculative opportunity',
      rationale: `Speculative opportunity synthesized from future-work trajectories or cross-paper gaps across ${distinctRefCount} paper(s); not directly established as an empirical failure in the current corpus.`
    };
  }

  const referencedPapers = Array.from(new Set(supportingPaperIds.filter(Boolean)));
  const relevantExcerpts = (supportingEvidence || []).filter(ev => ev && isReportedValue(ev.excerpt));
  const relevantPaperIds = Array.from(new Set(relevantExcerpts.map(ev => ev.paper_id).filter(Boolean)));

  const fullTextRelevantPapers = relevantPaperIds.filter(id => {
    const p = analyses.find(a => a.paper_id === id);
    const hasPageGroundedExcerpt = relevantExcerpts.some(ev => ev.paper_id === id && typeof ev.page === 'number' && ev.page > 0);
    return p && p.document_status === 'full_text' && hasPageGroundedExcerpt;
  }).length;
  const abstractRelevantPapers = Math.max(0, relevantPaperIds.length - fullTextRelevantPapers);
  const fullTextEvidenceCount = relevantExcerpts.filter(e => typeof e.page === 'number' && e.page > 0).length;

  if (relevantPaperIds.length === 0) {
    return {
      code: 'weak',
      label: 'Limited evidence',
      rationale: `Limited evidence: 0 directly matched relevant evidence excerpts confirmed across ${referencedPapers.length} referenced paper(s). General paper references are preserved separately; human verification against source papers is required.`
    };
  }

  if (relevantPaperIds.length >= 3 && fullTextRelevantPapers >= 2 && fullTextEvidenceCount >= 2) {
    return {
      code: 'strong',
      label: 'Strong evidence',
      rationale: `Strong evidence: verified by ${relevantPaperIds.length} distinct papers with gap-relevant excerpts (${fullTextRelevantPapers} full-text PDF(s), ${abstractRelevantPapers} abstract-only) across ${fullTextEvidenceCount} page-grounded verbatim excerpt(s).`
    };
  }

  if (relevantPaperIds.length >= 2) {
    return {
      code: 'moderate',
      label: 'Moderate evidence',
      rationale: `Moderate evidence: verified by ${relevantPaperIds.length} distinct papers with gap-relevant excerpts (${fullTextRelevantPapers} full-text, ${abstractRelevantPapers} abstract-only). ${fullTextRelevantPapers < 2 ? 'At least 3 distinct papers including 2 full-text sources with relevant excerpts are required for Strong evidence.' : 'At least 3 distinct papers with relevant excerpts are required for Strong evidence.'}`
    };
  }

  return {
    code: 'weak',
    label: 'Limited evidence',
    rationale: `Limited evidence: only ${relevantPaperIds.length} distinct paper (${fullTextRelevantPapers} full-text, ${abstractRelevantPapers} abstract-only) contributes gap-relevant evidence (${relevantExcerpts.length} excerpt(s)); independent cross-study replication across additional papers is needed.`
  };
}

function buildCompleteResearchQuestion(rqIndex, researchTopic, primaryPaperId, rawStatement, focusConcepts) {
  const clean = String(rawStatement || '')
    .trim()
    .replace(/\s*\[\d+(?:,\s*\d+)*\]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .trim();

  if (clean.length > 0 && clean.length <= 150) {
    const loweredLead = clean.charAt(0).toLowerCase() + clean.slice(1);
    return `RQ${rqIndex}: How can ${researchTopic} methods address the constraint reported in ${primaryPaperId} that ${loweredLead} without compromising task performance?`;
  }

  return `RQ${rqIndex}: How can ${researchTopic} approaches mitigate bottlenecks in ${focusConcepts} identified in ${primaryPaperId} while preserving empirical performance?`;
}

/**
 * Formulates evidence-grounded candidate research gaps and clearly labeled speculative opportunities.
 * Never fabricates generic domain gaps, accepts malformed fragments, or derives gaps from "Not reported" fields.
 */
export function formulateCandidateGaps(clusters = [], normalizedInput = null, analyses = [], researchTopic = 'Research Corpus', tensions = []) {
  const normalized = normalizedInput || normalizeObservations(analyses);
  if (!analyses || analyses.length === 0) return [];

  const gaps = [];
  let gapCounter = 1;

  // 1. Evidence-Supported Gaps from clusters that have real, substantive reported limitations
  const limitationClusters = (clusters || []).filter(c =>
    Array.isArray(c.matchedLimitations) && c.matchedLimitations.some(l => isSubstantiveGapStatement(l.text))
  );

  limitationClusters.slice(0, 4).forEach(cluster => {
    const validClusterLims = cluster.matchedLimitations.filter(l => isSubstantiveGapStatement(l.text));
    if (validClusterLims.length === 0) return;

    const firstLim = validClusterLims[0].text;

    // Group coherent limitations within the cluster so disparate subtopics do not contaminate one gap
    const coherentLims = validClusterLims.filter((l, idx) =>
      idx === 0 || countSharedConcepts(firstLim, l.text).sharedCount >= 1
    );
    const activeLims = coherentLims.length > 0 ? coherentLims : [validClusterLims[0]];

    const supportingPaperIds = Array.from(new Set(activeLims.map(l => l.paper_id)));
    const relevantLimitations = activeLims.map(l => `${l.paper_id}: ${l.text}`);
    const supportingPapers = supportingPaperIds
      .map(id => analyses.find(a => a.paper_id === id))
      .filter(Boolean)
      .map(a => ({
        paper_id: a.paper_id,
        title: a.title,
        authors: a.authors || [],
        year: a.year || null
      }));

    const gapQueryText = activeLims.map(l => l.text).join(' ');
    const supportingEvidence = collectSupportingEvidenceForPapers(
      supportingPaperIds,
      analyses,
      ['limitation', 'problem', 'future', 'objective'],
      {
        queryText: gapQueryText,
        isSpeculative: false,
        allowResults: false,
        requireRelevanceMatch: true,
        maxCount: 6
      }
    );

    const relatedFuture = (cluster.matchedFutureWork || [])
      .filter(f => isSubstantiveGapStatement(f.text) && (supportingPaperIds.includes(f.paper_id) || countSharedConcepts(gapQueryText, f.text).sharedCount >= 1))
      .map(f => f.text);

    const algsInvolved = Array.from(new Set(
      supportingPaperIds.flatMap(id => normalized.paperAlgorithmMap[id] || [])
    ));
    const datasetsInvolved = Array.from(new Set(
      supportingPaperIds.flatMap(id => normalized.paperDatasetMap[id] || [])
    ));

    const strength = gradeEvidenceStrength({
      supportingPaperIds,
      supportingEvidence,
      analyses,
      isSpeculative: false
    });

    const gapIdx = gapCounter++;
    const gapId = `gap-${String(gapIdx).padStart(3, '0')}`;
    const focusKeyword = extractTechnicalConcepts(firstLim, cluster.theme.toLowerCase());
    const verificationWarning = supportingEvidence.length === 0
      ? 'No directly matched supporting excerpt was confirmed in the analyzed evidence ledger; general paper references are preserved separately and human verification is required.'
      : null;

    const whyGapExistsText = `Analyzed studies (${supportingPaperIds.join(', ')})${algsInvolved.length ? ` applying ${algsInvolved.slice(0, 3).join(', ')}` : ''} document unresolved constraints involving ${focusKeyword}; within the inspected corpus, cross-study resolution across${datasetsInvolved.length ? ` ${datasetsInvolved.slice(0, 3).join(', ')}` : ' independent comparative benchmarks'} has not been reported.`;
    const gapTitle = cluster.id === 'cluster-corpus-specific'
      ? formatAcademicGapTitle(
          {
            title: `Unresolved ${cluster.name} in ${researchTopic}`,
            cluster_ref: cluster.id,
            relevant_limitations: relevantLimitations,
            description: firstLim,
            why_gap_exists: whyGapExistsText
          },
          researchTopic
        )
      : `Unresolved ${cluster.name} in ${researchTopic}`;

    gaps.push({
      gap_id: gapId,
      title: gapTitle,
      gap_type: cluster.theme,
      is_speculative: false,
      gap_category: 'Evidence-Supported Gap',
      domain: researchTopic,
      description: `Across ${supportingPaperIds.length} of ${analyses.length} analyzed paper(s), authors explicitly report constraints in ${cluster.theme.toLowerCase()}—specifically: "${firstLim}".`,
      summary: `Across ${supportingPaperIds.length} of ${analyses.length} analyzed paper(s), authors explicitly report constraints in ${cluster.theme.toLowerCase()}—specifically: "${firstLim}".`,
      cluster_ref: cluster.id,
      recurring_frequency: `${supportingPaperIds.length} of ${analyses.length} paper(s) report related limitations`,
      supporting_papers: supportingPapers,
      affected_paper_ids: supportingPaperIds,
      supporting_evidence: supportingEvidence,
      contradictory_evidence: [],
      relevant_limitations: relevantLimitations,
      verification_warning: verificationWarning,
      why_gap_exists: whyGapExistsText,
      research_significance: `Addressing this limitation directly resolves an explicitly documented barrier affecting ${supportingPaperIds.length} ${supportingPaperIds.length === 1 ? 'study' : 'studies'} in ${researchTopic}, improving empirical reliability and practical applicability.`,
      methodological_weakness: relevantLimitations.join(' | '),
      evidence_strength: strength.code,
      evidence_strength_label: strength.label,
      evidence_strength_rationale: strength.rationale,
      potential_methodology: relatedFuture.length > 0
        ? `Design a controlled comparative study targeting ${focusKeyword} by building on author recommendations ("${relatedFuture[0]}") and benchmarking against baselines in ${supportingPaperIds.join(', ')}${algsInvolved.length ? ` (${algsInvolved.slice(0, 2).join(', ')})` : ''}.`
        : `Conduct controlled ablation and comparative experiments targeting ${focusKeyword} across standardized evaluation splits${datasetsInvolved.length ? ` (${datasetsInvolved.slice(0, 2).join(', ')})` : ''} against existing baselines in ${supportingPaperIds.join(', ')}.`,
      future_research_direction: relatedFuture.length > 0
        ? relatedFuture[0]
        : `Investigate targeted mechanisms to mitigate constraints around ${focusKeyword}.`,
      future_directions: relatedFuture.length > 0
        ? relatedFuture.slice(0, 3)
        : [`Investigate targeted mechanisms to mitigate constraints around ${focusKeyword}.`],
      proposed_research_questions: [
        buildCompleteResearchQuestion(gapIdx, researchTopic, supportingPaperIds[0], firstLim, focusKeyword)
      ],
      proposed_objectives: [
        `RO${gapIdx}: Formulate and empirically evaluate a mitigation strategy addressing ${focusKeyword} across reproducible ${researchTopic} benchmarks.`
      ]
    });
  });

  // 2. Evidence-Supported Gap from Empirical Tensions (if tensions identify evaluation/methodological divergence not already covered)
  const evalTension = (tensions || []).find(t => t.id === 'tension-evaluation-incomparability' || t.id === 'tension-contextual-disagreement');
  if (evalTension && analyses.length >= 2 && gaps.length < 4) {
    const pIds = evalTension.paperIds || analyses.slice(0, 2).map(a => a.paper_id);
    const supportingPapers = pIds
      .map(id => analyses.find(a => a.paper_id === id))
      .filter(Boolean)
      .map(a => ({ paper_id: a.paper_id, title: a.title, authors: a.authors || [], year: a.year || null }));
    const tensionQuery = `${evalTension.topic || ''} ${evalTension.observationA || ''} ${evalTension.observationB || ''}`;
    const supportingEvidence = collectSupportingEvidenceForPapers(
      pIds,
      analyses,
      ['result', 'limitation', 'method'],
      {
        queryText: tensionQuery,
        isSpeculative: false,
        allowResults: true,
        requireRelevanceMatch: true,
        maxCount: 6
      }
    );
    const strength = gradeEvidenceStrength({
      supportingPaperIds: pIds,
      supportingEvidence,
      analyses,
      isSpeculative: false
    });
    const gapIdx = gapCounter++;
    const gapId = `gap-${String(gapIdx).padStart(3, '0')}`;
    gaps.push({
      gap_id: gapId,
      title: `Cross-Study Evaluation & Protocol Standardization Gap in ${researchTopic}`,
      gap_type: 'Comparative / Evaluation',
      is_speculative: false,
      gap_category: 'Evidence-Supported Gap',
      domain: researchTopic,
      description: `${evalTension.observationA} However, ${evalTension.observationB}`,
      summary: `${evalTension.observationA} However, ${evalTension.observationB}`,
      cluster_ref: 'cross-paper-tension',
      recurring_frequency: `${pIds.length} of ${analyses.length} paper(s) exhibit evaluation divergence`,
      supporting_papers: supportingPapers,
      affected_paper_ids: pIds,
      supporting_evidence: supportingEvidence,
      contradictory_evidence: [],
      relevant_limitations: [evalTension.implication],
      verification_warning: supportingEvidence.length === 0
        ? 'No directly matched supporting excerpt was confirmed in the analyzed evidence ledger; general paper references are preserved separately and human verification is required.'
        : null,
      why_gap_exists: evalTension.implication,
      research_significance: `Unified evaluation protocols are essential so future researchers on ${researchTopic} can establish reliable, reproducible state-of-the-art comparisons.`,
      methodological_weakness: `${evalTension.observationA} ${evalTension.observationB}`,
      evidence_strength: strength.code,
      evidence_strength_label: strength.label,
      evidence_strength_rationale: strength.rationale,
      potential_methodology: `Establish a unified multi-dataset evaluation suite applying consistent metrics (${normalized.metrics.slice(0, 3).join(', ') || 'standardized task metrics'}) across the competing methods reported in ${pIds.join(', ')}.`,
      future_research_direction: 'Standardize shared evaluation protocols and unified benchmarks across competing approaches.',
      future_directions: ['Standardize shared evaluation protocols and unified benchmarks across competing approaches.'],
      proposed_research_questions: [
        `RQ${gapIdx}: Under a standardized benchmark and metric suite, how do the competing methods in ${pIds.join(' and ')} compare quantitatively?`
      ],
      proposed_objectives: [
        `RO${gapIdx}: Construct a reproducible head-to-head evaluation benchmark unifying the datasets and metrics identified in the corpus.`
      ]
    });
  }

  // 3. Clearly demarcated Speculative Opportunity from reported future_work or problem framing (never from missing/unreported fields)
  const validFutureWork = (normalized.futureWork || []).filter(fw => isSubstantiveGapStatement(fw.text));
  const validProblemStatements = (normalized.problemStatements || []).filter(ps => isSubstantiveGapStatement(ps.text));

  if (validFutureWork.length > 0 || (validProblemStatements.length > 0 && gaps.length === 0)) {
    const sourceItems = validFutureWork.length > 0 ? validFutureWork : validProblemStatements;
    const pIds = Array.from(new Set(sourceItems.map(i => i.paper_id))).slice(0, 3);
    const supportingPapers = pIds
      .map(id => analyses.find(a => a.paper_id === id))
      .filter(Boolean)
      .map(a => ({ paper_id: a.paper_id, title: a.title, authors: a.authors || [], year: a.year || null }));
    const specQueryText = sourceItems.slice(0, 3).map(s => s.text).join(' ');
    const supportingEvidence = collectSupportingEvidenceForPapers(
      pIds,
      analyses,
      ['future', 'limitation', 'problem', 'objective'],
      {
        queryText: specQueryText,
        isSpeculative: true,
        allowResults: false,
        requireRelevanceMatch: true,
        maxCount: 6
      }
    );
    const strength = gradeEvidenceStrength({
      supportingPaperIds: pIds,
      supportingEvidence,
      analyses,
      isSpeculative: true
    });
    const gapIdx = gapCounter++;
    const gapId = `gap-${String(gapIdx).padStart(3, '0')}`;
    const leadItem = sourceItems[0];
    const leadKeywords = extractKeywords(leadItem.text).slice(0, 3);
    const titleFocus = leadKeywords.length >= 2
      ? `${leadKeywords.map(k => k.charAt(0).toUpperCase() + k.slice(1)).join(' & ')} (${researchTopic})`
      : researchTopic;

    gaps.push({
      gap_id: gapId,
      title: `Exploratory Future Direction: ${titleFocus}`,
      gap_type: 'Future Trajectory / Exploratory',
      is_speculative: true,
      gap_category: 'Speculative Opportunity',
      domain: researchTopic,
      description: `Authors in ${pIds.join(', ')} suggest exploring future avenues beyond current experiments (e.g., "${leadItem.text}"). Because empirical validation has not been conducted yet, this is categorized as a speculative opportunity rather than an empirically proven flaw.`,
      summary: `Authors in ${pIds.join(', ')} suggest exploring future avenues beyond current experiments ("${leadItem.text}").`,
      cluster_ref: 'future-work-synthesis',
      recurring_frequency: `${pIds.length} paper(s) highlight future directions`,
      supporting_papers: supportingPapers,
      affected_paper_ids: pIds,
      supporting_evidence: supportingEvidence,
      contradictory_evidence: [],
      relevant_limitations: sourceItems.slice(0, 3).map(s => `${s.paper_id}: ${s.text}`),
      verification_warning: supportingEvidence.length === 0
        ? 'No directly matched supporting excerpt was confirmed in the analyzed evidence ledger; general paper references are preserved separately and human verification is required.'
        : null,
      why_gap_exists: `Current papers focus on foundational baselines and defer this direction ("${leadItem.text}") to future investigation.`,
      research_significance: `Pursuing author-proposed future directions opens novel methodological extensions in ${researchTopic}.`,
      methodological_weakness: 'Deferred to future work by original authors; empirical feasibility remains untested in the corpus.',
      evidence_strength: strength.code,
      evidence_strength_label: strength.label,
      evidence_strength_rationale: strength.rationale,
      potential_methodology: `Pilot an exploratory prototype testing "${leadItem.text}" and measure incremental improvements against the baselines in ${pIds.join(', ')}.`,
      future_research_direction: leadItem.text,
      future_directions: sourceItems.slice(0, 3).map(s => s.text),
      proposed_research_questions: [
        `RQ${gapIdx}: To what extent does pursuing the future direction noted by ${leadItem.paper_id} (${extractTechnicalConcepts(leadItem.text, researchTopic)}) improve outcomes over current ${researchTopic} baselines?`
      ],
      proposed_objectives: [
        `RO${gapIdx}: Prototype and evaluate an exploratory extension guided by the future work statements in ${pIds.join(', ')}.`
      ]
    });
  }

  return gaps;
}

/**
 * Compiles Output 3: The Comprehensive Final Research Gap Report (schema_version 3.0.0)
 */
export function buildFinalGapReport(output2Data, gaps = [], clusters = [], tensions = [], normalizedInput = null, preferences = {}) {
  const timestamp = new Date().toISOString();
  const projectId = output2Data.project_id || `rs-proj-${Date.now()}`;
  const topic = output2Data.research_topic || 'Academic Research Corpus';
  const question = output2Data.research_question || `What are the evidence-supported research gaps in ${topic}?`;
  const analyses = output2Data.analyses || [];
  const normalized = normalizedInput || normalizeObservations(analyses);

  const years = analyses.map(a => a.year).filter(y => typeof y === 'number' && y > 1900);
  const yearSpan = years.length > 0 ? `${Math.min(...years)} – ${Math.max(...years)}` : 'Not reported';

  const domainsRepresented = Array.from(
    new Set(normalized.datasets.map(d => d.domain).filter(isReportedValue))
  );

  const coverage = {
    totalPapers: analyses.length,
    fullTextCount: analyses.filter(a => a.document_status === 'full_text').length,
    abstractOnlyCount: analyses.filter(a => a.document_status !== 'full_text').length,
    totalEvidenceClaims: normalized.evidenceBank.length,
    publicationYearSpan: yearSpan,
    domainsRepresented: domainsRepresented.length > 0 ? domainsRepresented : ['Derived from corpus metadata']
  };

  const comparativeFindings = compareCorpusDimensions(analyses, normalized, clusters, tensions);
  const evidenceSufficiency = assessEvidenceSufficiency(analyses, normalized, gaps);

  const evidenceSupportedGaps = gaps.filter(g => !g.is_speculative);
  const speculativeOpportunities = gaps.filter(g => g.is_speculative);

  // Deduplicated supporting evidence across all formulated gaps
  const supportingEvidenceLedger = [];
  const seenLedgerKeys = new Set();
  gaps.forEach(g => {
    (g.supporting_evidence || []).forEach(ev => {
      const k = `${ev.paper_id}::${ev.excerpt.slice(0, 60)}`;
      if (!seenLedgerKeys.has(k)) {
        seenLedgerKeys.add(k);
        supportingEvidenceLedger.push({
          ...ev,
          linked_gap_ids: [g.gap_id]
        });
      }
    });
  });

  const evidenceStrengthRatings = gaps.map(g => ({
    gap_id: g.gap_id,
    title: g.title,
    rating: g.evidence_strength_label || g.evidence_strength,
    code: g.evidence_strength,
    is_speculative: Boolean(g.is_speculative),
    supporting_paper_count: (g.affected_paper_ids || g.supporting_papers || []).length,
    full_text_evidence_count: (g.supporting_evidence || []).filter(e => e.page !== null && e.page > 0).length,
    rationale: g.evidence_strength_rationale
  }));

  const executiveSummary = !evidenceSufficiency.is_sufficient
    ? `This Research Gap Analysis examined ${coverage.totalPapers} paper(s) on "${topic}" (${coverage.fullTextCount} full-text PDFs, ${coverage.abstractOnlyCount} abstract-only). ${evidenceSufficiency.message} In accordance with strict anti-fabrication rules, missing or unreported fields were excluded rather than treated as proof of domain gaps.`
    : `This evidence-grounded Research Gap Analysis synthesizes findings across ${coverage.totalPapers} paper(s) investigating "${topic}" (${coverage.fullTextCount} full-text PDFs, ${coverage.abstractOnlyCount} abstract-only; ${coverage.totalEvidenceClaims} verified verbatim claims). Cross-paper comparison identified ${evidenceSupportedGaps.length} evidence-supported research gap(s) and ${speculativeOpportunities.length} clearly demarcated speculative opportunity/opportunities derived strictly from reported methodologies, results, limitations, and future work.`;

  const overallConclusion = !evidenceSufficiency.is_sufficient
    ? `Current corpus evidence (${coverage.totalPapers} paper(s), ${coverage.fullTextCount} full-text) is insufficient to confirm broad cross-study research gaps in "${topic}". ${evidenceSufficiency.recommendation}`
    : `Synthesis of the ${coverage.totalPapers} analyzed papers on "${topic}" indicates that while studies report promising outcomes (${normalized.algorithms.slice(0, 3).join(', ') || 'domain-specific methodologies'}), verified limitations highlight ${evidenceSupportedGaps.map(g => g.title).slice(0, 2).join('; ') || 'methodological and evaluation constraints'}. Addressing the prioritized research questions with standardized comparative baselines represents the clearest grounded path forward.`;

  const researchQuestions = gaps.flatMap(g => g.proposed_research_questions || []);
  const objectives = gaps.flatMap(g => g.proposed_objectives || []);
  const proposedFutureMethodology = gaps.map(g => ({
    gap_id: g.gap_id,
    gap_title: g.title,
    potential_methodology: g.potential_methodology
  }));

  const papersAnalysed = analyses.map(a => ({
    paper_id: a.paper_id,
    title: a.title,
    authors: a.authors || [],
    year: a.year || null,
    doi: a.doi || null,
    document_status: a.document_status,
    analysis_scope_label: a.analysis_scope_label || (a.document_status === 'full_text' ? 'Full-Text PDF' : 'Abstract-Only'),
    objective: a.objective || 'Not reported',
    methodology_summary: a.methodology || 'Not reported',
    key_algorithms: cleanArrayValues(a.algorithms),
    primary_dataset: (a.dataset && isReportedValue(a.dataset.name)) ? a.dataset.name : (cleanArrayValues(a.datasets)[0] || 'Not reported'),
    evaluation_metrics: cleanArrayValues(a.evaluation_metrics || a.metrics),
    reported_performance: isReportedValue(a.reported_performance) ? a.reported_performance : 'Not reported',
    evidence_count: Array.isArray(a.evidence) ? a.evidence.length : 0,
    reported_limitations_count: cleanArrayValues(a.limitations).length
  }));

  const report = {
    schema_version: '3.0.0',
    module_source: 'ResearchScholar AI - Module 3: Research Gap Identification',
    project_id: projectId,
    report_timestamp: timestamp,
    report_title: `Evidence-Grounded Research Gap Analysis: ${topic}`,
    research_topic: topic,
    research_question: question,
    target_venue: preferences.targetVenue || 'Peer-Reviewed Academic Synthesis Standard',
    report_preferences: preferences,

    // Explicit Output 3 Required Top-Level Keys
    evidence_sufficiency: evidenceSufficiency,
    papers_analysed: papersAnalysed,
    comparative_findings: comparativeFindings,
    identified_research_gaps: gaps,
    supporting_evidence: supportingEvidenceLedger,
    evidence_strength_ratings: evidenceStrengthRatings,
    research_questions: researchQuestions,
    objectives: objectives,
    proposed_future_methodology: proposedFutureMethodology,
    overall_conclusion: overallConclusion,

    // Backward-compatible & Report Export Fields
    executive_summary: executiveSummary,
    research_scope: {
      primary_inquiry: question,
      thematic_focus: topic,
      corpus_boundaries: `Analysis strictly constrained to the ${coverage.totalPapers} validated records imported from Module 2 Output 2.`,
      anti_hallucination_guarantee: 'Every evidence-supported gap links to real analyzed paper IDs and verified excerpts. Missing fields ("Not reported") are never treated as proof of a research gap, and speculative opportunities are explicitly separated from evidence-supported gaps.'
    },
    corpus_coverage: coverage,
    literature_synthesis: {
      consensus_findings: output2Data.cross_paper_synthesis?.synthesized_consensus ||
        `Cross-paper review of ${coverage.totalPapers} papers examining ${topic}.`,
      primary_algorithmic_paradigms: normalized.algorithms,
      dominant_evaluation_metrics: normalized.metrics,
      datasets_surveyed: normalized.datasets
    },
    paper_comparison_matrix: papersAnalysed,
    observation_clusters: clusters.map(c => ({
      cluster_id: c.id,
      theme: c.theme,
      name: c.name,
      description: c.description,
      limitation_count: c.matchedLimitations.length,
      future_work_count: c.matchedFutureWork.length,
      affected_paper_ids: c.paperIds
    })),
    cross_paper_tensions: tensions,
    candidate_research_gaps: gaps,
    gap_breakdown: {
      total_gaps: gaps.length,
      evidence_supported_count: evidenceSupportedGaps.length,
      speculative_opportunities_count: speculativeOpportunities.length
    },
    future_research_roadmap: {
      research_directions: gaps.flatMap(g => g.future_directions || [g.future_research_direction].filter(Boolean)),
      proposed_research_questions: researchQuestions,
      proposed_objectives: objectives,
      proposed_methodologies: proposedFutureMethodology
    },
    review_limitations: {
      epistemic_boundary: `This synthesis is strictly bounded to the ${coverage.totalPapers} paper(s) analyzed in Module 2. It makes no claims about uninspected literature.`,
      full_text_availability: `${coverage.fullTextCount} of ${coverage.totalPapers} papers had full-text PDFs (${coverage.abstractOnlyCount} relied on abstract metadata or failed full-text extraction).`,
      distinction_policy: 'Evidence-supported gaps, speculative opportunities, and in-house statistical TF-IDF comparative synthesis are explicitly separated; unreported fields are never counted as gaps.'
    },
    conclusion: overallConclusion,
    references: analyses.map((a, idx) => ({
      index: idx + 1,
      paper_id: a.paper_id,
      citation_text: `${(a.authors && a.authors.length ? a.authors : ['Unknown Author']).join(', ')} (${a.year || 'n.d.'}). ${a.title}. ${a.source || 'Academic Repository'}.`,
      doi: a.doi || null,
      source_url: a.source_url || (a.doi ? `https://doi.org/${a.doi}` : null),
      document_status: a.document_status,
      verified_evidence_citations: Array.isArray(a.evidence) ? a.evidence.length : 0
    }))
  };

  return report;
}

/**
 * Sample Output 2 Demo Fixture (clearly labeled for optional 1-click demo only)
 */
export const SAMPLE_OUTPUT_2 = {
  schema_version: '2.0.0',
  module_source: 'ResearchScholar AI - Module 2: Demo Fixture',
  target_module: 'ResearchScholar AI - Module 3: Research Gap Identification',
  project_id: 'rs-demo-output2',
  research_topic: 'Attention Mechanisms in Deep Learning',
  research_question: 'How do linear attention mechanisms scale context length without quadratic complexity?',
  analysis_timestamp: '2026-11-12T04:57:25.086Z',
  analysis_metadata: {
    pipeline_version: '2.1.0',
    total_papers_analyzed: 3,
    full_text_count: 2,
    abstract_only_count: 1,
    evidence_claim_count: 6
  },
  analyses: [
    {
      paper_id: 'demo-paper-001',
      doi: '10.1109/tkde.2021.3126456',
      title: 'A General Survey on Attention Mechanisms in Deep Learning',
      authors: ['Gianni Brauwers', 'Flavius Frasincar'],
      year: 2021,
      source: 'OpenAlex',
      source_url: 'https://doi.org/10.1109/tkde.2021.3126456',
      document_status: 'full_text',
      analysis_status: 'complete',
      objective: 'Survey major attention architectures and taxonomy across NLP and vision tasks.',
      problem_statement: 'Standard dot-product self-attention incurs O(N^2) memory and compute scaling with sequence length.',
      methodology: 'Systematic comparative taxonomy of additive, multiplicative, and self-attention variants.',
      algorithms: ['Self-Attention / Multi-Head Attention'],
      dataset: { name: 'Not reported', size: 'Not reported', domain: 'Computer Science' },
      metrics: ['Accuracy', 'Latency / FLOPs'],
      reported_results: ['Synthesizes benchmark comparisons reported across prior attention formulations.'],
      reported_performance: 'Not reported',
      limitations: ['Standard self-attention exhibits quadratic computational and memory overhead for long sequences.'],
      future_work: ['Explore sparse and linear-complexity kernel approximations for long-context modeling.'],
      conclusion: 'Attention improves feature selection while motivating lower-complexity variants.',
      evidence: [
        {
          paper_id: 'demo-paper-001',
          finding: 'Limitations',
          page: 12,
          section: 'Limitations & Future Work',
          excerpt: 'Standard dot-product self-attention incurs quadratic memory complexity with sequence length.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    },
    {
      paper_id: 'demo-paper-002',
      doi: null,
      title: 'Transformers are RNNs: Fast Autoregressive Transformers with Linear Attention',
      authors: ['Angelos Katharopoulos', 'Apoorv Vyas', 'Nikolaos Pappas', 'Francois Fleuret'],
      year: 2020,
      source: 'arXiv',
      source_url: 'https://arxiv.org/abs/2006.16236',
      document_status: 'full_text',
      analysis_status: 'complete',
      objective: 'Express self-attention as a linear dot-product of kernel feature maps to achieve O(N) time and memory complexity.',
      problem_statement: 'Quadratic complexity limits Transformer training and inference on long sequences.',
      methodology: 'Kernelized causal linear attention formulated as a causal recurrent neural network.',
      algorithms: ['Linear Attention', 'Transformer'],
      dataset: { name: 'CIFAR-10 / Image Generation', size: 'Not reported', domain: 'Computer Vision & Sequence Modeling' },
      metrics: ['Perplexity', 'Inference Latency'],
      reported_results: ['Matches standard softmax transformer perplexity on autoregressive tasks with up to 4000x faster autoregressive inference on very long sequences.'],
      reported_performance: 'Linear O(N) scaling with comparable perplexity on CIFAR-10 and speech recognition.',
      limitations: ['Kernel approximation choice (elu+1) can underperform full softmax attention on associative recall tasks.'],
      future_work: ['Investigate learnable positive feature maps tailored to causal autoregressive sequences.'],
      conclusion: 'Linearized attention turns Transformers into fast RNNs during inference.',
      evidence: [
        {
          paper_id: 'demo-paper-002',
          finding: 'Experimental Results',
          page: 6,
          section: 'Experiments',
          excerpt: 'Linear Transformer achieves linear O(N) complexity and orders-of-magnitude faster autoregressive inference on long sequences.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        },
        {
          paper_id: 'demo-paper-002',
          finding: 'Limitations',
          page: 8,
          section: 'Discussion',
          excerpt: 'Kernel approximation choice (elu+1) can underperform full softmax attention on associative recall tasks.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    },
    {
      paper_id: 'demo-paper-003',
      doi: null,
      title: 'Attention Mechanisms on Embedded Sensor Streams',
      authors: ['Demo Abstract Record'],
      year: 2024,
      source: 'Semantic Scholar',
      source_url: 'https://www.semanticscholar.org/',
      document_status: 'abstract_only',
      analysis_status: 'abstract_only',
      objective: 'Evaluate compact attention heads for real-time time-series telemetry.',
      problem_statement: 'High memory footprint restricts deployment of multi-head attention on embedded hardware.',
      methodology: 'Empirical ablation of compact attention layers on sensor streams (abstract-only summary).',
      algorithms: ['Self-Attention / Multi-Head Attention'],
      dataset: { name: 'Not reported', size: 'Not reported', domain: 'Embedded Systems' },
      metrics: ['Not reported'],
      reported_results: ['Not reported'],
      reported_performance: 'Not reported',
      limitations: ['High memory footprint and lack of out-of-distribution robustness tests on noisy sensor hardware.'],
      future_work: ['Standardize noise-shift benchmarks for compact attention models.'],
      conclusion: 'Not reported',
      evidence: [
        {
          paper_id: 'demo-paper-003',
          finding: 'Limitations',
          page: null,
          section: 'Abstract',
          excerpt: 'High memory footprint restricts deployment of multi-head attention on embedded hardware without robustness guarantees.',
          evidence_status: 'verbatim_abstract',
          verification_status: 'abstract_only'
        }
      ]
    }
  ]
};

