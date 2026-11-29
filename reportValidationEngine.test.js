import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeObservations,
  clusterObservations,
  detectContradictionsAndTensions,
  formulateCandidateGaps,
  buildFinalGapReport,
  SAMPLE_OUTPUT_2
} from './researchGapEngine.js';
import {
  buildReportValidationKey,
  computeOutput3Fingerprint,
  detectValidationVersionMismatch,
  createEmptyValidationRecord,
  extractReportClaims,
  extractResearchQuestionLinks,
  evaluateCompletenessChecklist,
  computeQualityMetrics,
  evaluateReportValidation,
  buildValidationExportJson,
  generateValidationCsv,
  generateValidationMarkdown
} from './reportValidationEngine.js';

function buildSampleReport() {
  const norm = normalizeObservations(SAMPLE_OUTPUT_2.analyses);
  const clusters = clusterObservations(norm, SAMPLE_OUTPUT_2.analyses);
  const tensions = detectContradictionsAndTensions(SAMPLE_OUTPUT_2.analyses, norm);
  const gaps = formulateCandidateGaps(clusters, norm, SAMPLE_OUTPUT_2.analyses, SAMPLE_OUTPUT_2.research_topic, tensions);
  return buildFinalGapReport(SAMPLE_OUTPUT_2, gaps, clusters, tensions, norm);
}

test('Claims start unreviewed even when supporting paper references and page-grounded excerpts exist', () => {
  const report = buildSampleReport();
  const emptyRecord = createEmptyValidationRecord(report);
  const evaluated = evaluateReportValidation(report, emptyRecord, SAMPLE_OUTPUT_2);

  assert.ok(evaluated.claims.length >= 2);
  assert.equal(evaluated.metrics.totalReviewedClaims, 0);
  assert.equal(evaluated.metrics.supportedClaims, 0);
  assert.equal(evaluated.metrics.unreviewedClaims, evaluated.claims.length);
  assert.equal(evaluated.metrics.evidenceSupportRate, null);
  assert.equal(evaluated.metrics.reviewerQualityScore, null);

  // Automated provenance check is populated separately from human review
  const firstGapClaim = evaluated.claims.find(c => c.claim_type === 'Research Gap Claim');
  assert.ok(firstGapClaim);
  assert.ok(firstGapClaim.paper_ids.length > 0);
  assert.ok(firstGapClaim.supporting_paper_titles.length > 0);
  assert.ok(firstGapClaim.evidence_excerpts.length > 0);
  assert.ok(firstGapClaim.automated_provenance_check.includes('Requires human verification'));
});

test('Evidence support rate calculations handle supported, partially supported, unsupported, requires_further_investigation, and unreviewed claims', () => {
  const claims = [
    { claim_id: 'c1' },
    { claim_id: 'c2' },
    { claim_id: 'c3' },
    { claim_id: 'c4' },
    { claim_id: 'c5' },
    { claim_id: 'c6' }
  ];

  const record = {
    claim_verifications: {
      c1: { status: 'supported' },
      c2: { status: 'supported' },
      c3: { status: 'partially_supported' },
      c4: { status: 'unsupported' },
      c5: { status: 'requires_further_investigation' }
      // c6 intentionally unreviewed
    },
    gap_reviews: {}
  };

  const metrics = computeQualityMetrics(claims, record, [], []);
  assert.equal(metrics.totalClaims, 6);
  assert.equal(metrics.totalReviewedClaims, 5);
  assert.equal(metrics.supportedClaims, 2);
  assert.equal(metrics.partiallySupportedClaims, 1);
  assert.equal(metrics.unsupportedClaims, 1);
  assert.equal(metrics.requiresFurtherInvestigationClaims, 1);
  assert.equal(metrics.unreviewedClaims, 1);
  // 2 supported / 5 reviewed * 100 = 40% (c6 unreviewed is NOT counted as supported or reviewed)
  assert.equal(metrics.evidenceSupportRate, 40);
});

test('Partially supported and unsupported claims remain separately visible and do not inflate supported rate', () => {
  const claims = [{ claim_id: 'c1' }, { claim_id: 'c2' }, { claim_id: 'c3' }];
  const record = {
    claim_verifications: {
      c1: { status: 'partially_supported' },
      c2: { status: 'unsupported' },
      c3: { status: 'partially_supported' }
    },
    gap_reviews: {}
  };

  const metrics = computeQualityMetrics(claims, record, [], []);
  assert.equal(metrics.totalReviewedClaims, 3);
  assert.equal(metrics.supportedClaims, 0);
  assert.equal(metrics.partiallySupportedClaims, 2);
  assert.equal(metrics.unsupportedClaims, 1);
  assert.equal(metrics.evidenceSupportRate, 0);
});

test('Unreviewed claims are never counted as supported and return null support rate when 0 claims are reviewed', () => {
  const claims = [{ claim_id: 'c1' }, { claim_id: 'c2' }];
  const record = { claim_verifications: {}, gap_reviews: {} };

  const metrics = computeQualityMetrics(claims, record, [], []);
  assert.equal(metrics.totalReviewedClaims, 0);
  assert.equal(metrics.supportedClaims, 0);
  assert.equal(metrics.unreviewedClaims, 2);
  assert.equal(metrics.evidenceSupportRate, null);
});

test('Empty report validation handles empty/null reports gracefully without fabricated scores', () => {
  const emptyEval = evaluateReportValidation({}, null, null);
  assert.equal(emptyEval.claims.length, 0);
  assert.equal(emptyEval.gaps.length, 0);
  assert.equal(emptyEval.rqLinks.length, 0);
  assert.equal(emptyEval.metrics.totalClaims, 0);
  assert.equal(emptyEval.metrics.totalReviewedClaims, 0);
  assert.equal(emptyEval.metrics.evidenceSupportRate, null);
  assert.equal(emptyEval.metrics.reviewerQualityScore, null);
  assert.equal(emptyEval.metrics.reportCompletenessRate, 0);

  const nullEval = evaluateReportValidation(null, null, null);
  assert.equal(nullEval.metrics.reportCompletenessRate, 0);
  assert.equal(nullEval.metrics.evidenceSupportRate, null);
});

test('Reviewer score calculations compute exact mean of valid 1-5 ratings and ignore null/invalid ratings', () => {
  const gaps = [{ gap_id: 'gap-001' }, { gap_id: 'gap-002' }];
  const record = {
    claim_verifications: {},
    gap_reviews: {
      'gap-001': {
        relevance: 5,
        evidence_support: 4,
        clarity: 4,
        researchability: 3,
        novelty_potential: 4 // sum = 20, avg = 4.0
      },
      'gap-002': {
        relevance: 2,
        evidence_support: null,
        clarity: 0, // invalid out-of-range
        researchability: 6, // invalid out-of-range
        novelty_potential: 4 // valid: 2 and 4 -> avg = 3.0
      }
    }
  };

  const metrics = computeQualityMetrics([], record, gaps, []);
  assert.equal(metrics.gapAverageScores['gap-001'], 4);
  assert.equal(metrics.gapAverageScores['gap-002'], 3);
  // Total valid ratings = [5, 4, 4, 3, 4, 2, 4] => sum = 26, count = 7 => 26/7 = 3.714 -> 3.7
  assert.equal(metrics.totalValidRatings, 7);
  assert.equal(metrics.reviewerQualityScore, 3.7);
});

test('Completeness checklist detects missing checklist fields and computes applicable percentage accurately', () => {
  const fullReport = buildSampleReport();
  const fullChecklist = evaluateCompletenessChecklist(fullReport, SAMPLE_OUTPUT_2);
  const fullMetrics = computeQualityMetrics([], null, fullReport.candidate_research_gaps, fullChecklist);
  assert.equal(fullMetrics.reportCompletenessRate, 100);

  // Remove executive_summary, references, and review_limitations
  const incompleteReport = {
    ...fullReport,
    executive_summary: '',
    references: [],
    review_limitations: null
  };
  const incompleteChecklist = evaluateCompletenessChecklist(incompleteReport, SAMPLE_OUTPUT_2);
  const execItem = incompleteChecklist.find(i => i.id === 'executive_summary_exists');
  const papersItem = incompleteChecklist.find(i => i.id === 'all_papers_represented');
  const refsItem = incompleteChecklist.find(i => i.id === 'references_present');
  const limItem = incompleteChecklist.find(i => i.id === 'evidence_limitations_disclosed');

  assert.equal(execItem.completed, false);
  assert.equal(papersItem.completed, false); // missing from references
  assert.equal(refsItem.completed, false);
  assert.equal(limItem.completed, false);

  const incompleteMetrics = computeQualityMetrics([], null, incompleteReport.candidate_research_gaps, incompleteChecklist);
  assert.ok(incompleteMetrics.reportCompletenessRate < 100);
  assert.equal(incompleteMetrics.totalApplicableCount, 9);
  assert.equal(incompleteMetrics.completedApplicableCount, 5);
  assert.equal(incompleteMetrics.reportCompletenessRate, 55.6);
});

test('Research question validation flags missing gaps or missing objectives automatically', () => {
  const partialReport = {
    candidate_research_gaps: [
      {
        gap_id: 'gap-001',
        title: 'Scalability Gap',
        proposed_research_questions: ['RQ1: How to reduce memory?'],
        proposed_objectives: [] // missing objective
      }
    ],
    research_questions: ['RQ1: How to reduce memory?', 'RQ2: Unlinked question?'],
    objectives: []
  };

  const links = extractResearchQuestionLinks(partialReport);
  assert.equal(links.length, 2);
  assert.equal(links[0].auto_missing_objective, true);
  assert.equal(links[1].auto_missing_gap, true);

  const evaluated = evaluateReportValidation(partialReport, null, null);
  assert.equal(evaluated.flaggedRqCount, 2);
});

test('Exported validation JSON, CSV, and Markdown structures contain required metadata, metrics, disclosures, and do not mutate Output 3', () => {
  const report = buildSampleReport();
  const originalSnapshot = JSON.stringify(report);
  const claims = extractReportClaims(report, SAMPLE_OUTPUT_2);

  const record = createEmptyValidationRecord(report, 'Dr. A. Reviewer');
  record.claim_verifications[claims[0].claim_id] = {
    status: 'supported',
    notes: 'Verified against page 12 excerpt.',
    reviewed_at: '2026-11-24T12:00:00.000Z'
  };
  record.gap_reviews[report.candidate_research_gaps[0].gap_id] = {
    relevance: 5,
    evidence_support: 4,
    clarity: 5,
    researchability: 4,
    novelty_potential: 3,
    notes: 'Strong grounding.'
  };

  const exportedJson = buildValidationExportJson(report, record, SAMPLE_OUTPUT_2);

  assert.equal(exportedJson.schema_version, '1.0.0');
  assert.equal(exportedJson.export_type, 'ResearchScholar_Report_Validation_Summary');
  assert.equal(exportedJson.project_id, report.project_id);
  assert.equal(exportedJson.reviewer_name, 'Dr. A. Reviewer');
  assert.ok(exportedJson.epistemic_disclaimer.toLowerCase().includes('do not represent ai accuracy'));
  assert.ok(exportedJson.novelty_disclosure.toLowerCase().includes('broader literature verification'));
  assert.equal(exportedJson.quality_metrics.supported_claims, 1);
  assert.equal(exportedJson.quality_metrics.total_claims_reviewed, 1);
  assert.equal(exportedJson.quality_metrics.evidence_support_rate, 100);
  assert.equal(exportedJson.quality_metrics.reviewer_quality_score, 4.2);
  assert.equal(exportedJson.quality_metrics.report_completeness_rate, 100);
  assert.equal(exportedJson.claim_verifications.length, claims.length);
  assert.equal(exportedJson.gap_reviews.length, report.candidate_research_gaps.length);
  assert.equal(exportedJson.completeness_checklist.length, 9);

  const csv = generateValidationCsv(report, record, SAMPLE_OUTPUT_2);
  assert.ok(csv.includes('Section,Item ID,Title / Claim'));
  assert.ok(csv.includes('Evidence Support Rate (%)'));
  assert.ok(csv.includes('Claim Verification'));

  const md = generateValidationMarkdown(report, record, SAMPLE_OUTPUT_2);
  assert.ok(md.includes('# Report Validation & Quality Assessment'));
  assert.ok(md.includes('Novelty Disclosure:'));
  assert.ok(md.includes('Dr. A. Reviewer'));

  // Ensure Output 3 report was never mutated
  assert.equal(JSON.stringify(report), originalSnapshot);
  assert.ok(buildReportValidationKey(report).startsWith(`rs-val::${report.project_id}::`));
});

test('extractReportClaims extracts discrete claims across all 8 Output 3 sections, deduplicates, filters boilerplate, and preserves validation-only edits without mutating Output 3', () => {
  const report = buildSampleReport();
  // Add a speculative opportunity and duplicate boilerplate to test coverage + filtering
  const augmentedReport = {
    ...report,
    executive_summary: `${report.executive_summary} Executive Summary. Not reported. In accordance with strict anti-fabrication rules, all metrics reflect analyzed papers.`,
    candidate_research_gaps: [
      ...report.candidate_research_gaps,
      {
        gap_id: 'gap-spec-001',
        title: 'Speculative Cross-Hospital Calibration Opportunity',
        description: 'Cross-hospital calibration may reduce subgroup drift under future federated deployment scenarios.',
        is_speculative: true,
        gap_category: 'Speculative Opportunity',
        affected_paper_ids: [SAMPLE_OUTPUT_2.analyses[0].paper_id],
        supporting_evidence: [],
        proposed_research_questions: ['How might cross-hospital calibration stabilize minority subgroup recall?'],
        proposed_objectives: ['Design a prospective multi-site calibration protocol for minority clinical cohorts.']
      }
    ]
  };
  const snapshotBefore = JSON.stringify(augmentedReport);

  const claims = extractReportClaims(augmentedReport, SAMPLE_OUTPUT_2);
  const categories = new Set(claims.map(c => c.claim_category));
  assert.ok(categories.has('evidence_supported_gaps'));
  assert.ok(categories.has('speculative_opportunities'));
  assert.ok(categories.has('executive_summary'));
  assert.ok(categories.has('comparative_findings'));
  assert.ok(categories.has('research_questions'));
  assert.ok(categories.has('objectives'));
  assert.ok(categories.has('conclusions'));

  // Boilerplate and headings filtered
  assert.equal(claims.some(c => /^executive summary\.?$/i.test(c.claim_text)), false);
  assert.equal(claims.some(c => /^not reported\.?$/i.test(c.claim_text)), false);
  assert.equal(claims.some(c => c.claim_text.startsWith('In accordance with strict anti-fabrication rules')), false);

  // Provenance classifications preserved
  const specClaim = claims.find(c => c.claim_category === 'speculative_opportunities');
  assert.equal(specClaim?.provenance_classification, 'speculative_extrapolation');
  const execClaim = claims.find(c => c.claim_category === 'executive_summary');
  assert.equal(execClaim?.provenance_classification, 'comparative_synthesis');

  // Reviewer edits & exclusions apply only inside validation context
  const record = createEmptyValidationRecord(augmentedReport, 'Reviewer Two');
  const targetEditId = claims[0].claim_id;
  const targetRemoveId = claims[1].claim_id;
  record.edited_claims[targetEditId] = {
    claim_text: 'Reviewer clarified wording: evidence covers cross-sectional ICU cohorts only.',
    edited_at: '2026-11-24T13:00:00.000Z'
  };
  record.removed_claim_ids.push(targetRemoveId);

  const editedClaims = extractReportClaims(augmentedReport, SAMPLE_OUTPUT_2, record);
  assert.equal(editedClaims.length, claims.length - 1);
  assert.equal(editedClaims.some(c => c.claim_id === targetRemoveId), false);
  const editedClaim = editedClaims.find(c => c.claim_id === targetEditId);
  assert.equal(editedClaim?.is_edited, true);
  assert.equal(editedClaim?.claim_text, 'Reviewer clarified wording: evidence covers cross-sectional ICU cohorts only.');
  assert.equal(JSON.stringify(augmentedReport), snapshotBefore);
});

test('computeOutput3Fingerprint and detectValidationVersionMismatch detect content changes under identical project_id, paper_id, and gap_id', () => {
  const reportV1 = buildSampleReport();
  const fp1 = computeOutput3Fingerprint(reportV1);
  const key1 = buildReportValidationKey(reportV1);

  // Identical content with different timestamps must yield identical fingerprint/key
  const reportV1Retimestamped = {
    ...reportV1,
    report_timestamp: '2027-01-01T00:00:00.000Z'
  };
  assert.equal(computeOutput3Fingerprint(reportV1Retimestamped), fp1);
  assert.equal(buildReportValidationKey(reportV1Retimestamped), key1);

  // Save a completed review for v1
  const v1Record = createEmptyValidationRecord(reportV1, 'Dr. Reviewer', { output3_version: 1 });
  const v1Claims = extractReportClaims(reportV1, SAMPLE_OUTPUT_2);
  v1Record.claim_verifications[v1Claims[0].claim_id] = { status: 'supported', notes: 'Checked v1.' };

  // Modify Output 3 executive summary / conclusion while keeping identical project_id, paper_ids, gap_ids
  const reportV2 = {
    ...reportV1,
    executive_summary: `${reportV1.executive_summary} Substantive revision added to scope boundaries.`,
    overall_conclusion: 'Revised concluding statement requiring fresh human validation.'
  };
  const fp2 = computeOutput3Fingerprint(reportV2);
  const key2 = buildReportValidationKey(reportV2);

  assert.notEqual(fp2, fp1);
  assert.notEqual(key2, key1);

  const mismatch = detectValidationVersionMismatch(reportV2, [v1Record]);
  assert.equal(mismatch.isModifiedReport, true);
  assert.equal(mismatch.hasExactMatch, false);
  assert.equal(mismatch.hasPriorVersionsForDifferentContent, true);
  assert.equal(mismatch.latestStaleRecord.storage_key, key1);
  assert.equal(mismatch.nextVersionNumber, 2);

  // Fresh evaluation for v2 starts unreviewed rather than carrying stale v1 verification status
  const v2Eval = evaluateReportValidation(reportV2, null, SAMPLE_OUTPUT_2);
  assert.equal(v2Eval.metrics.totalReviewedClaims, 0);
  assert.equal(v2Eval.metrics.supportedClaims, 0);
});

// ============================================================================
// Targeted Evidence Traceability Regression Tests (10 tests)
// ============================================================================

function buildControlledEvidenceFixture() {
  const output2 = {
    schema_version: '2.0.0',
    research_topic: 'Clinical Time-Series Forecasting Benchmarks',
    analyses: [
      {
        paper_id: 'paper-A',
        title: 'Temporal Attention on MIMIC-IV ICU Cohorts',
        authors: ['Alice Smith'],
        year: 2024,
        source: 'OpenAlex',
        document_status: 'full_text',
        analysis_status: 'complete',
        objective: 'Predict ICU sepsis onset from hourly vitals.',
        methodology: 'Multi-scale dilated causal convolution paired with sparse self-attention.',
        algorithms: ['Dilated TCN', 'Sparse Attention'],
        dataset: { name: 'MIMIC-IV', size: '40,000 ICU stays', domain: 'Critical Care' },
        metrics: ['AUROC', 'AUPRC'],
        reported_results: ['Achieved 0.89 AUROC on MIMIC-IV external split.'],
        limitations: ['Single-center Boston ICU calibration degrades under rural transfer.'],
        future_work: ['Evaluate federated multi-hospital calibration pipelines.'],
        evidence: [
          {
            paper_id: 'paper-A',
            finding: 'Methodology',
            page: 4,
            section: 'Methods',
            excerpt: 'We combine a multi-scale dilated causal convolution encoder with sparse self-attention across 48-hour windows.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          },
          {
            paper_id: 'paper-A',
            finding: 'Datasets',
            page: 5,
            section: 'Dataset Description',
            excerpt: 'Experiments use the MIMIC-IV cohort comprising 40,000 adult ICU stays with hourly physiological vitals.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          },
          {
            paper_id: 'paper-A',
            finding: 'Experimental Results',
            page: 8,
            section: 'Results',
            excerpt: 'On the held-out MIMIC-IV test split, the model attains 0.89 AUROC and 0.64 AUPRC.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          },
          {
            paper_id: 'paper-A',
            finding: 'Limitations',
            page: 11,
            section: 'Limitations',
            excerpt: 'Single-center Boston ICU calibration degrades noticeably when evaluated on rural community hospitals.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          },
          {
            paper_id: 'paper-A',
            finding: 'Future Work',
            page: 12,
            section: 'Conclusion',
            excerpt: 'Future work will investigate federated multi-hospital calibration pipelines across rural clinics.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          }
        ]
      },
      {
        paper_id: 'paper-B',
        title: 'Recurrent Baselines on Abstract-Only Clinical Streams',
        authors: ['Bob Lee'],
        year: 2023,
        source: 'Crossref',
        document_status: 'abstract_only',
        analysis_status: 'abstract_only',
        objective: 'Benchmark GRU baselines under missing laboratory measurements.',
        methodology: 'Two-layer GRU with forward-fill imputation (abstract-only).',
        algorithms: ['GRU'],
        dataset: { name: 'Not reported', size: 'Not reported', domain: 'Clinical' },
        metrics: ['F1-Score'],
        reported_results: ['GRU baseline reaches 0.78 F1 under 30% missingness.'],
        limitations: ['Evaluated solely on retrospective single-ward admissions without prospective audit.'],
        future_work: ['Conduct prospective multi-ward deployment trials.'],
        evidence: [
          {
            paper_id: 'paper-B',
            finding: 'Limitations',
            page: null,
            section: 'Abstract',
            excerpt: 'Evaluated solely on retrospective single-ward admissions without prospective external validation.',
            evidence_status: 'verbatim_abstract',
            verification_status: 'abstract_only'
          },
          {
            paper_id: 'paper-B',
            finding: 'Experimental Results',
            page: null,
            section: 'Abstract',
            excerpt: 'A compact GRU baseline achieves 0.78 F1-Score under 30% simulated sensor missingness.',
            evidence_status: 'verbatim_abstract',
            verification_status: 'abstract_only'
          }
        ]
      }
    ]
  };

  const report = {
    schema_version: '3.0.0',
    project_id: 'proj-trace-001',
    report_title: 'Clinical Time-Series Forecasting Gap Synthesis',
    research_topic: output2.research_topic,
    report_timestamp: '2026-11-25T00:00:00.000Z',
    papers_analysed: output2.analyses.map(a => ({
      paper_id: a.paper_id,
      title: a.title,
      authors: a.authors,
      year: a.year,
      document_status: a.document_status
    })),
    executive_summary:
      'Two clinical time-series studies were synthesized. Corpus coverage includes one full-text PDF and one abstract-only record.',
    comparative_findings: {
      objectives_comparison: {
        summary: 'paper-A targets sepsis prediction while paper-B benchmarks missingness imputation.',
        per_paper: [
          { paper_id: 'paper-A', title: output2.analyses[0].title, objective: output2.analyses[0].objective },
          { paper_id: 'paper-B', title: output2.analyses[1].title, objective: output2.analyses[1].objective }
        ]
      },
      methodologies_and_algorithms_comparison: {
        summary: 'paper-A uses multi-scale dilated causal convolution with sparse self-attention.',
        unique_algorithms: ['Dilated TCN', 'Sparse Attention'],
        per_paper: [
          { paper_id: 'paper-A', title: output2.analyses[0].title, algorithms: ['Dilated TCN', 'Sparse Attention'], methodology: output2.analyses[0].methodology }
        ]
      },
      datasets_comparison: {
        summary: 'paper-A evaluates on MIMIC-IV (40,000 ICU stays), whereas paper-B does not report a named dataset.',
        datasets_reported: [
          { paper_id: 'paper-A', title: output2.analyses[0].title, name: 'MIMIC-IV', size: '40,000 ICU stays', domain: 'Critical Care' }
        ]
      },
      evaluation_metrics_comparison: {
        summary: 'Metrics span AUROC/AUPRC (paper-A) and F1-Score (paper-B).',
        unique_metrics: ['AUROC', 'AUPRC', 'F1-Score'],
        per_paper: [
          { paper_id: 'paper-A', metrics: ['AUROC', 'AUPRC'] },
          { paper_id: 'paper-B', metrics: ['F1-Score'] }
        ]
      },
      reported_results_comparison: {
        summary: 'paper-A achieves 0.89 AUROC on MIMIC-IV; paper-B reports 0.78 F1 under 30% missingness.',
        per_paper: [
          { paper_id: 'paper-A', title: output2.analyses[0].title, reported_results: output2.analyses[0].reported_results },
          { paper_id: 'paper-B', title: output2.analyses[1].title, reported_results: output2.analyses[1].reported_results }
        ]
      },
      methodological_limitations: [
        { paper_id: 'paper-A', title: output2.analyses[0].title, limitation: output2.analyses[0].limitations[0] },
        { paper_id: 'paper-B', title: output2.analyses[1].title, limitation: output2.analyses[1].limitations[0] }
      ],
      future_research_opportunities: [
        { paper_id: 'paper-A', title: output2.analyses[0].title, opportunity: output2.analyses[0].future_work[0] }
      ],
      contradictory_findings: []
    },
    candidate_research_gaps: [
      {
        gap_id: 'gap-001',
        title: 'Lack of Rural Multi-Hospital Calibration for ICU Sepsis Attention Models',
        description: 'Single-center Boston ICU calibration degrades under rural hospital deployment.',
        is_speculative: false,
        gap_category: 'Evidence-Supported Gap',
        evidence_strength: 'moderate',
        evidence_strength_label: 'Moderate Evidence',
        affected_paper_ids: ['paper-A'],
        supporting_papers: [{ paper_id: 'paper-A', title: output2.analyses[0].title }],
        supporting_evidence: [output2.analyses[0].evidence[3]],
        proposed_research_questions: ['How does federated calibration affect rural ICU sepsis AUROC?'],
        proposed_objectives: ['Benchmark federated calibration across multi-site ICU cohorts.']
      },
      {
        gap_id: 'gap-spec-002',
        title: 'Speculative Cross-Hospital Federated Telemetry Protocol',
        description: 'Zero-shot telemetry sharing across unconnected clinics remains untested.',
        is_speculative: true,
        gap_category: 'Speculative Opportunity',
        evidence_strength: 'speculative',
        evidence_strength_label: 'Speculative opportunity',
        affected_paper_ids: ['paper-A'],
        supporting_papers: [{ paper_id: 'paper-A', title: output2.analyses[0].title }],
        supporting_evidence: [],
        proposed_research_questions: ['Could zero-shot federated adapters generalize across telemetry vendors?'],
        proposed_objectives: ['Design a prototype adapter benchmark for cross-vendor telemetry.']
      }
    ],
    research_questions: [
      'How does federated calibration affect rural ICU sepsis AUROC?',
      'What governance standards apply to international EHR consortium audits?'
    ],
    objectives: [
      'Benchmark federated calibration across multi-site ICU cohorts.',
      'Draft an international EHR consortium governance checklist.'
    ],
    overall_conclusion:
      'Addressing the prioritized research gaps provides the clearest grounded path forward for this corpus.',
    supporting_evidence: [
      output2.analyses[0].evidence[3],
      output2.analyses[1].evidence[0]
    ],
    references: output2.analyses.map((a, i) => ({
      index: i + 1,
      paper_id: a.paper_id,
      citation_text: `${a.authors[0]} (${a.year}). ${a.title}.`,
      document_status: a.document_status,
      verified_evidence_citations: a.evidence.length
    })),
    evidence_sufficiency: {
      sufficiency_level: 'moderate',
      message: 'Moderate corpus coverage with one full-text paper and one abstract-only record.'
    },
    review_limitations: {
      epistemic_boundary: 'Bounded to analyzed corpus.',
      full_text_availability: '1 of 2 papers full-text.'
    }
  };

  return { output2, report };
}

test('Regression 1: Dataset comparison claim never receives unrelated methodology or limitation excerpts', () => {
  // Case A: SAMPLE_OUTPUT_2 has no Datasets excerpt -> must yield empty evidence_excerpts rather than Limitations
  const sampleReport = buildSampleReport();
  const sampleClaims = extractReportClaims(sampleReport, SAMPLE_OUTPUT_2);
  const sampleDatasetClaim = sampleClaims.find(c => c.claim_id === 'claim-cf-datasets_comparison-summary');
  assert.ok(sampleDatasetClaim);
  assert.equal(sampleDatasetClaim.evidence_excerpts.length, 0);

  // Case B: Controlled fixture where paper-A HAS a Datasets excerpt -> receives ONLY Datasets excerpt
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);
  const datasetClaim = claims.find(c => c.claim_id === 'claim-cf-datasets_comparison-summary');
  assert.ok(datasetClaim);
  assert.equal(datasetClaim.evidence_excerpts.length, 1);
  assert.equal(datasetClaim.evidence_excerpts[0].paper_id, 'paper-A');
  assert.equal(datasetClaim.evidence_excerpts[0].finding, 'Datasets');
  assert.equal(datasetClaim.evidence_excerpts.some(e => e.finding === 'Methodology' || e.finding === 'Limitations'), false);
});

test('Regression 2: Methodology comparison claim receives Methodology evidence from the appropriate paper(s)', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);
  const methClaim = claims.find(c => c.claim_id === 'claim-cf-methodologies_and_algorithms_comparison-summary');
  assert.ok(methClaim);
  assert.equal(methClaim.evidence_excerpts.length, 1);
  assert.equal(methClaim.evidence_excerpts[0].paper_id, 'paper-A');
  assert.equal(methClaim.evidence_excerpts[0].finding, 'Methodology');
  assert.equal(methClaim.evidence_excerpts[0].page, 4);
});

test('Regression 3: Per-paper comparative claims never receive evidence from unrelated papers or mismatched categories', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);

  const resPaperA = claims.find(c => c.claim_id === 'claim-cf-res-paper-A');
  const resPaperB = claims.find(c => c.claim_id === 'claim-cf-res-paper-B');
  assert.ok(resPaperA && resPaperB);
  assert.deepEqual(resPaperA.evidence_excerpts.map(e => e.paper_id), ['paper-A']);
  assert.deepEqual(resPaperA.evidence_excerpts.map(e => e.finding), ['Experimental Results']);
  assert.deepEqual(resPaperB.evidence_excerpts.map(e => e.paper_id), ['paper-B']);
  assert.deepEqual(resPaperB.evidence_excerpts.map(e => e.finding), ['Experimental Results']);

  const limPaperA = claims.find(c => c.claim_id === 'claim-cf-methlim-paper-A');
  const limPaperB = claims.find(c => c.claim_id === 'claim-cf-methlim-paper-B');
  assert.ok(limPaperA && limPaperB);
  assert.deepEqual(limPaperA.evidence_excerpts.map(e => e.paper_id), ['paper-A']);
  assert.deepEqual(limPaperA.evidence_excerpts.map(e => e.finding), ['Limitations']);
  assert.deepEqual(limPaperB.evidence_excerpts.map(e => e.paper_id), ['paper-B']);
  assert.deepEqual(limPaperB.evidence_excerpts.map(e => e.finding), ['Limitations']);

  const futurePaperA = claims.find(c => c.claim_id === 'claim-cf-future-paper-A');
  assert.ok(futurePaperA);
  assert.deepEqual(futurePaperA.evidence_excerpts.map(e => e.paper_id), ['paper-A']);
  assert.deepEqual(futurePaperA.evidence_excerpts.map(e => e.finding), ['Future Work']);
});

test('Regression 4: Claims without directly matched evidence remain visible with empty excerpts, preserved references, honest notice, and unreviewed status', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const emptyRec = createEmptyValidationRecord(report);
  const evaluated = evaluateReportValidation(report, emptyRec, output2);

  // Objectives summary claim has no 'Research Objective' excerpt in output2
  const objSummaryClaim = evaluated.claims.find(c => c.claim_id === 'claim-cf-objectives_comparison-summary');
  assert.ok(objSummaryClaim);
  assert.equal(objSummaryClaim.has_direct_evidence, false);
  assert.deepEqual(objSummaryClaim.evidence_excerpts, []);
  assert.deepEqual(objSummaryClaim.page_numbers, []);
  assert.ok(objSummaryClaim.paper_ids.includes('paper-A'));
  assert.ok(objSummaryClaim.supporting_paper_titles.includes(output2.analyses[0].title));
  assert.ok(objSummaryClaim.automated_provenance_check.includes('No directly matched evidence excerpt found'));
  assert.equal(evaluated.metrics.totalReviewedClaims, 0);
  assert.equal(evaluated.metrics.unreviewedClaims, evaluated.claims.length);
});

test('Regression 5: Executive summary, high-level conclusion, and unlinked generic RQs never receive arbitrary first-N global ledger excerpts', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);

  const execClaims = claims.filter(c => c.claim_category === 'executive_summary');
  assert.ok(execClaims.length >= 1);
  execClaims.forEach(c => {
    assert.deepEqual(c.evidence_excerpts, []);
  });

  const conclClaims = claims.filter(c => c.claim_category === 'conclusions');
  assert.equal(conclClaims.length, 1);
  assert.deepEqual(conclClaims[0].evidence_excerpts, []);

  // Unlinked RQ about international EHR governance has zero overlap with ICU/GRU excerpts
  const unlinkedRq = claims.find(c => c.claim_text.includes('international EHR consortium audits'));
  assert.ok(unlinkedRq);
  assert.deepEqual(unlinkedRq.evidence_excerpts, []);
});

test('Regression 6: Full-text page numbers remain accurate and page_numbers excludes null', () => {
  const sampleReport = buildSampleReport();
  const claims = extractReportClaims(sampleReport, SAMPLE_OUTPUT_2);

  const gapClaim = claims.find(c => c.claim_id === 'claim-gap-001');
  assert.ok(gapClaim);
  for (const ev of gapClaim.evidence_excerpts) {
    if (ev.paper_id === 'demo-paper-001') {
      assert.equal(ev.page, 12);
    }
    if (ev.paper_id === 'demo-paper-003') {
      assert.equal(ev.page, null);
    }
  }
  assert.equal(gapClaim.page_numbers.some(p => p === null || p === undefined || typeof p !== 'number'), false);

  const { output2, report } = buildControlledEvidenceFixture();
  const controlledClaims = extractReportClaims(report, output2);
  const resPaperA = controlledClaims.find(c => c.claim_id === 'claim-cf-res-paper-A');
  assert.deepEqual(resPaperA.page_numbers, [8]);
  assert.equal(resPaperA.evidence_excerpts[0].page, 8);
});

test('Regression 7: Abstract-only evidence remains accurately labeled without fabricated page numbers', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);

  const limPaperB = claims.find(c => c.claim_id === 'claim-cf-methlim-paper-B');
  assert.ok(limPaperB);
  assert.equal(limPaperB.evidence_excerpts.length, 1);
  const ev = limPaperB.evidence_excerpts[0];
  assert.equal(ev.paper_id, 'paper-B');
  assert.equal(ev.page, null);
  assert.equal(ev.is_abstract_only, true);
  assert.equal(ev.evidence_status, 'verbatim_abstract');
  assert.equal(ev.verification_status, 'abstract_only');
  assert.deepEqual(limPaperB.page_numbers, []);
  assert.ok(limPaperB.automated_provenance_check.toLowerCase().includes('abstract-only'));
});

test('Regression 8: Speculative opportunities remain distinct from evidence-supported gaps and comparative synthesis', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const claims = extractReportClaims(report, output2);

  const directGap = claims.find(c => c.claim_id === 'claim-gap-001');
  const specGap = claims.find(c => c.claim_id === 'claim-gap-spec-002');
  const compClaim = claims.find(c => c.claim_id === 'claim-cf-methodologies_and_algorithms_comparison-summary');

  assert.equal(directGap.claim_category, 'evidence_supported_gaps');
  assert.equal(directGap.provenance_classification, 'direct_evidence');
  assert.equal(directGap.is_speculative, false);

  assert.equal(specGap.claim_category, 'speculative_opportunities');
  assert.equal(specGap.provenance_classification, 'speculative_extrapolation');
  assert.equal(specGap.is_speculative, true);

  assert.equal(compClaim.claim_category, 'comparative_findings');
  assert.equal(compClaim.provenance_classification, 'comparative_synthesis');
  assert.equal(compClaim.is_speculative, false);
});

test('Regression 9: Existing validation records remain compatible and evaluate/export cleanly', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const initialClaims = extractReportClaims(report, output2);
  const record = createEmptyValidationRecord(report, 'Dr. Compatibility');

  record.claim_verifications[initialClaims[0].claim_id] = {
    status: 'supported',
    notes: 'Confirmed against p. 11.',
    reviewed_at: '2026-11-25T01:00:00.000Z'
  };
  record.gap_reviews['gap-001'] = {
    relevance: 5,
    evidence_support: 4,
    clarity: 5,
    researchability: 4,
    novelty_potential: 4,
    notes: 'Well-grounded.'
  };
  record.rq_alignments['rq-gap-001-1'] = {
    alignment_level: 'strong',
    flagged_weak_or_missing: false,
    notes: 'Clear link.'
  };
  record.edited_claims[initialClaims[1].claim_id] = {
    claim_text: 'Edited validation wording preserved.',
    edited_at: '2026-11-25T01:05:00.000Z'
  };
  record.removed_claim_ids.push(initialClaims[initialClaims.length - 1].claim_id);

  const evaluated = evaluateReportValidation(report, record, output2);
  assert.equal(evaluated.metrics.totalReviewedClaims, 1);
  assert.equal(evaluated.metrics.supportedClaims, 1);
  assert.equal(evaluated.metrics.removedClaimsCount, 1);

  const exported = buildValidationExportJson(report, record, output2);
  assert.equal(exported.schema_version, '1.0.0');
  assert.equal(exported.claim_verifications.length, evaluated.claims.length);
  assert.equal(exported.claim_verifications.every(c => typeof c.has_direct_evidence === 'boolean'), true);

  const csv = generateValidationCsv(report, record, output2);
  const md = generateValidationMarkdown(report, record, output2);
  assert.ok(csv.includes('Confirmed against p. 11.'));
  assert.ok(md.includes('Dr. Compatibility'));
});

test('Regression 10: Output 3 and Output 2 inputs are never mutated during extraction, evaluation, or export', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const reportBefore = JSON.stringify(report);
  const output2Before = JSON.stringify(output2);
  const record = createEmptyValidationRecord(report, 'Immutability Auditor');

  extractReportClaims(report, output2, record);
  evaluateReportValidation(report, record, output2);
  buildValidationExportJson(report, record, output2);
  generateValidationCsv(report, record, output2);
  generateValidationMarkdown(report, record, output2);

  assert.equal(JSON.stringify(report), reportBefore);
  assert.equal(JSON.stringify(output2), output2Before);
});

test('Regression 11: Gap with pre-attached unrelated excerpt filters it out, preserves paper references, emits verification warning, and keeps claim unreviewed', () => {
  const { output2, report } = buildControlledEvidenceFixture();
  const reportWithMismatchedGap = {
    ...report,
    candidate_research_gaps: [
      {
        gap_id: 'gap-mismatch-001',
        title: 'Scarcity of Labeled Clinical Cohorts',
        description: 'Authors report scarcity of labeled clinical cohorts for supervised model training.',
        relevant_limitations: ['paper-A: Scarcity of labeled clinical cohorts limits supervised training.'],
        is_speculative: false,
        gap_category: 'Evidence-Supported Gap',
        evidence_strength: 'weak',
        evidence_strength_label: 'Limited evidence',
        affected_paper_ids: ['paper-A'],
        supporting_papers: [{ paper_id: 'paper-A', title: output2.analyses[0].title }],
        // Unrelated pre-attached excerpt about rural hospital calibration / centralized data
        supporting_evidence: [
          {
            paper_id: 'paper-A',
            finding: 'Experimental Results',
            page: 8,
            section: 'Results',
            excerpt: 'On the held-out MIMIC-IV test split, the model attains 0.89 AUROC and 0.64 AUPRC.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          }
        ],
        proposed_research_questions: ['How can semi-supervised federated learning mitigate labeled cohort scarcity?'],
        proposed_objectives: ['Evaluate semi-supervised federated labeling across ICU cohorts.']
      }
    ]
  };

  const emptyRec = createEmptyValidationRecord(reportWithMismatchedGap);
  const evaluated = evaluateReportValidation(reportWithMismatchedGap, emptyRec, output2);
  const gapClaim = evaluated.claims.find(c => c.claim_id === 'claim-gap-mismatch-001');

  assert.ok(gapClaim);
  assert.deepEqual(gapClaim.evidence_excerpts, []);
  assert.equal(gapClaim.has_direct_evidence, false);
  assert.ok(gapClaim.paper_ids.includes('paper-A'));
  assert.ok(gapClaim.supporting_paper_titles.includes(output2.analyses[0].title));
  assert.ok(gapClaim.automated_provenance_check.includes('No directly matched evidence excerpt found'));
  assert.equal(evaluated.metrics.totalReviewedClaims, 0);
  assert.equal(evaluated.metrics.unreviewedClaims, evaluated.claims.length);
});


