import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  validateOutput2Payload,
  normalizeObservations,
  clusterObservations,
  detectContradictionsAndTensions,
  formulateCandidateGaps,
  gradeEvidenceStrength,
  collectSupportingEvidenceForPapers,
  extractKeywords,
  buildFinalGapReport,
  buildAcademicReportDocumentModel,
  generateMarkdownReport,
  generateDocxBlob,
  generatePdfBlob,
  assessEvidenceSufficiency,
  SAMPLE_OUTPUT_2
} from './researchGapEngine.js';

const CRISPR_OUTPUT_2 = {
  schema_version: '2.0.0',
  project_id: 'rs-crispr-test',
  research_topic: 'CRISPR-Cas9 Gene Editing Specificity in Primary T Cells',
  research_question: 'What limits on-target efficiency vs off-target cleavage across delivery vectors?',
  analyses: [
    {
      paper_id: 'crispr-001',
      title: 'High-Fidelity Cas9 RNP Delivery in Primary Human T Cells',
      authors: ['A. Patel', 'B. Chen'],
      year: 2023,
      source: 'OpenAlex',
      document_status: 'full_text',
      objective: 'Maximize knockout efficiency while reducing off-target indels in primary T cells.',
      methodology: 'Electroporation of recombinant HiFi-Cas9 ribonucleoprotein complexes with GUIDE-seq profiling.',
      algorithms: ['GUIDE-seq Off-Target Profiling', 'HiFi-Cas9'],
      dataset: { name: 'Primary T-Cell Cohort', size: '24 donors', domain: 'Gene Editing' },
      evaluation_metrics: ['Editing Efficiency (%)', 'Off-Target Indel Frequency'],
      reported_results: ['Achieved 91.4% TRAC knockout with <0.1% off-target indels across 24 donors.'],
      reported_performance: '91.4% on-target efficiency',
      limitations: ['High electroporation cytotoxicity reduces post-editing cell viability below 65% in fragile patient samples.'],
      future_work: ['Evaluate non-viral lipid nanoparticles (LNPs) to preserve post-delivery viability.'],
      evidence: [
        {
          paper_id: 'crispr-001',
          finding: 'Limitations',
          page: 7,
          section: 'Discussion',
          excerpt: 'High electroporation cytotoxicity reduces post-editing cell viability below 65% in fragile patient samples.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    },
    {
      paper_id: 'crispr-002',
      title: 'Lipid Nanoparticle Mediated CRISPR Delivery for Immunotherapy',
      authors: ['C. Rivera'],
      year: 2024,
      source: 'arXiv',
      document_status: 'full_text',
      objective: 'Replace electroporation with ionizable LNP delivery of Cas9 mRNA.',
      methodology: 'Formulated ionizable lipid nanoparticles encapsulating Cas9 mRNA and sgRNA.',
      algorithms: ['LNP mRNA Delivery'],
      dataset: { name: 'Ex Vivo PBMCs', size: '12 donors', domain: 'Gene Editing' },
      evaluation_metrics: ['Cell Viability (%)', 'Knockout Efficiency (%)'],
      reported_results: ['Preserved 88% cell viability but yielded lower knockout efficiency (64%) than RNP electroporation.'],
      reported_performance: '88% cell viability, 64% knockout',
      limitations: ['Prolonged mRNA expression increases off-target cleavage risk compared to transient RNP complexes.'],
      future_work: ['Combine direct RNP encapsulation inside biodegradable LNP shells to improve viability without off-target spikes.'],
      evidence: [
        {
          paper_id: 'crispr-002',
          finding: 'Limitations',
          page: 5,
          section: 'Limitations',
          excerpt: 'Prolonged mRNA expression increases off-target cleavage risk compared to transient RNP complexes.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    }
  ]
};

test('validateOutput2Payload validates compliant Output 2 JSON correctly', () => {
  const result = validateOutput2Payload(SAMPLE_OUTPUT_2);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.coverage.totalPapers, 3);
  assert.equal(result.coverage.fullTextCount, 2);
  assert.equal(result.coverage.abstractOnlyCount, 1);
});

test('validateOutput2Payload detects missing fields or wrong schema_version', () => {
  const invalid = {
    schema_version: '1.0.0',
    project_id: 'test'
  };
  const result = validateOutput2Payload(invalid);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes('Expected "2.0.0"')));
});

test('normalizeObservations strips Not reported placeholders and preserves null pages for abstract-only items', () => {
  const normalized = normalizeObservations(SAMPLE_OUTPUT_2.analyses);
  assert.ok(!normalized.metrics.includes('Not reported'));
  assert.ok(!normalized.reportedResults.some(r => r.text === 'Not reported'));
  const absEvidence = normalized.evidenceBank.find(e => e.paper_id === 'demo-paper-003');
  assert.ok(absEvidence);
  assert.equal(absEvidence.page, null);
});

test('clusterObservations dynamically clusters domain-specific observations without unrelated Attention boilerplate', () => {
  const normalized = normalizeObservations(CRISPR_OUTPUT_2.analyses);
  const clusters = clusterObservations(normalized, CRISPR_OUTPUT_2.analyses);
  assert.ok(clusters.length >= 1);
  // Must NOT inject hardcoded quadratic memory or INT8 quantization boilerplate into a CRISPR corpus
  const combinedText = JSON.stringify(clusters).toLowerCase();
  assert.ok(!combinedText.includes('quadratic memory'));
  assert.ok(!combinedText.includes('int8'));
});

test('formulateCandidateGaps traces directly to real paper IDs, comparative findings, and distinguishes speculative opportunities', () => {
  const normalized = normalizeObservations(CRISPR_OUTPUT_2.analyses);
  const clusters = clusterObservations(normalized, CRISPR_OUTPUT_2.analyses);
  const tensions = detectContradictionsAndTensions(CRISPR_OUTPUT_2.analyses, normalized);
  const gaps = formulateCandidateGaps(clusters, normalized, CRISPR_OUTPUT_2.analyses, CRISPR_OUTPUT_2.research_topic, tensions);

  assert.ok(gaps.length >= 2);
  const validIds = new Set(['crispr-001', 'crispr-002']);

  gaps.forEach(g => {
    assert.ok(g.gap_id);
    assert.ok(g.title);
    assert.ok(g.description);
    assert.ok(g.why_gap_exists);
    assert.ok(g.research_significance);
    assert.ok(g.potential_methodology);
    assert.ok(['Strong evidence', 'Moderate evidence', 'Limited evidence', 'Speculative opportunity'].includes(g.evidence_strength_label));
    assert.ok(g.supporting_papers.length > 0);
    g.supporting_papers.forEach(sp => assert.ok(validIds.has(sp.paper_id)));
    assert.ok(g.supporting_evidence.length > 0);
    g.supporting_evidence.forEach(ev => {
      assert.ok(validIds.has(ev.paper_id));
      assert.equal(typeof ev.page, 'number');
    });
  });

  assert.ok(gaps.some(g => g.is_speculative === false));
  assert.ok(gaps.some(g => g.is_speculative === true && g.evidence_strength_label === 'Speculative opportunity'));
});

test('Insufficient evidence: sparse Not-reported papers do NOT fabricate gaps and flag more papers needed', () => {
  const sparseOutput2 = {
    schema_version: '2.0.0',
    project_id: 'rs-sparse',
    research_topic: 'Novel Ceramic Superconductors',
    analyses: [
      {
        paper_id: 'sparse-1',
        title: 'Brief Abstract Note 1',
        authors: ['X. Doe'],
        year: 2025,
        document_status: 'abstract_only',
        objective: 'Investigate ceramic superconductor synthesis.',
        methodology: 'Not reported',
        algorithms: ['Not reported'],
        dataset: { name: 'Not reported', size: 'Not reported', domain: 'Not reported' },
        evaluation_metrics: ['Not reported'],
        reported_results: ['Not reported'],
        limitations: ['Not reported'],
        future_work: ['Not reported'],
        evidence: []
      },
      {
        paper_id: 'sparse-2',
        title: 'Brief Abstract Note 2',
        authors: ['Y. Roe'],
        year: 2025,
        document_status: 'abstract_only',
        objective: 'Screen candidate oxides.',
        methodology: 'Not reported',
        algorithms: ['Not reported'],
        dataset: { name: 'Not reported', size: 'Not reported', domain: 'Not reported' },
        evaluation_metrics: ['Not reported'],
        reported_results: ['Not reported'],
        limitations: ['Not reported'],
        future_work: ['Not reported'],
        evidence: []
      }
    ]
  };

  const normalized = normalizeObservations(sparseOutput2.analyses);
  const clusters = clusterObservations(normalized, sparseOutput2.analyses);
  const tensions = detectContradictionsAndTensions(sparseOutput2.analyses, normalized);
  const gaps = formulateCandidateGaps(clusters, normalized, sparseOutput2.analyses, sparseOutput2.research_topic, tensions);
  const report = buildFinalGapReport(sparseOutput2, gaps, clusters, tensions, normalized);

  assert.equal(gaps.length, 0);
  assert.equal(report.evidence_sufficiency.is_sufficient, false);
  assert.equal(report.evidence_sufficiency.sufficiency_level, 'insufficient');
  assert.ok(report.evidence_sufficiency.message.toLowerCase().includes('more research papers'));
});

test('buildFinalGapReport compiles all 10 comparative dimensions and Output 3 schema with export support', () => {
  const normalized = normalizeObservations(CRISPR_OUTPUT_2.analyses);
  const clusters = clusterObservations(normalized, CRISPR_OUTPUT_2.analyses);
  const tensions = detectContradictionsAndTensions(CRISPR_OUTPUT_2.analyses, normalized);
  const gaps = formulateCandidateGaps(clusters, normalized, CRISPR_OUTPUT_2.analyses, CRISPR_OUTPUT_2.research_topic, tensions);
  const report = buildFinalGapReport(CRISPR_OUTPUT_2, gaps, clusters, tensions, normalized);

  assert.equal(report.schema_version, '3.0.0');
  assert.equal(report.research_topic, CRISPR_OUTPUT_2.research_topic);
  assert.equal(report.papers_analysed.length, 2);
  assert.ok(report.comparative_findings.objectives_comparison);
  assert.ok(report.comparative_findings.methodologies_and_algorithms_comparison);
  assert.ok(report.comparative_findings.datasets_comparison);
  assert.ok(report.comparative_findings.evaluation_metrics_comparison);
  assert.ok(report.comparative_findings.reported_results_comparison);
  assert.ok(Array.isArray(report.comparative_findings.recurring_limitations));
  assert.ok(Array.isArray(report.comparative_findings.contradictory_findings));
  assert.ok(Array.isArray(report.comparative_findings.underexplored_research_areas));
  assert.ok(Array.isArray(report.comparative_findings.methodological_limitations));
  assert.ok(Array.isArray(report.comparative_findings.future_research_opportunities));
  assert.ok(report.evidence_strength_ratings.length === gaps.length);
  assert.ok(report.overall_conclusion.length > 30);

  const md = generateMarkdownReport(report);
  assert.ok(md.includes('# Evidence-Grounded Research Gap Analysis: CRISPR-Cas9'));
  assert.ok(!md.includes('Page null'));
  assert.ok(!md.includes('quadratic memory'));
});

test('Regression: Labeled-data limitation receives relevant annotation evidence and rejects unrelated privacy or communication-overhead excerpts', () => {
  const analyses = [
    {
      paper_id: 'fl-001',
      title: 'Federated Clinical Labeling Study',
      document_status: 'full_text',
      limitations: ['Scarcity of labeled clinical cohorts across regional hospitals limits supervised training.'],
      evidence: [
        {
          paper_id: 'fl-001',
          finding: 'Limitations',
          page: 6,
          section: 'Limitations',
          excerpt: 'Scarcity of labeled clinical cohorts across regional hospitals limits supervised training.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        },
        {
          paper_id: 'fl-001',
          finding: 'Problem Statement',
          page: 2,
          section: 'Introduction',
          excerpt: 'Centralized patient data repositories expose sensitive electronic health records to privacy leakage.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    },
    {
      paper_id: 'fl-002',
      title: 'Communication-Efficient Federated ECG',
      document_status: 'full_text',
      limitations: ['High communication overhead delays multi-round gradient synchronization.'],
      evidence: [
        {
          paper_id: 'fl-002',
          finding: 'Limitations',
          page: 8,
          section: 'Discussion',
          excerpt: 'High communication overhead delays multi-round gradient synchronization.',
          evidence_status: 'verbatim_full_text',
          verification_status: 'verified'
        }
      ]
    }
  ];

  const matched = collectSupportingEvidenceForPapers(
    ['fl-001', 'fl-002'],
    analyses,
    ['limitation', 'problem'],
    { queryText: 'Scarcity of labeled clinical cohorts across regional hospitals limits supervised training.' }
  );

  assert.equal(matched.length, 1);
  assert.equal(matched[0].paper_id, 'fl-001');
  assert.ok(matched[0].excerpt.includes('labeled clinical cohorts'));
  assert.equal(matched.some(e => e.excerpt.includes('Centralized patient data')), false);
  assert.equal(matched.some(e => e.excerpt.includes('communication overhead')), false);

  // When a labeled-data limitation paper has only an unrelated privacy excerpt, return [] instead of attaching unrelated text
  const unmatchedOnly = collectSupportingEvidenceForPapers(
    ['fl-002'],
    analyses,
    ['limitation'],
    { queryText: 'Scarcity of labeled clinical cohorts limits supervised training.' }
  );
  assert.deepEqual(unmatchedOnly, []);
});

test('Regression: gradeEvidenceStrength never returns Strong from unrelated excerpts or multiple excerpts from a single paper', () => {
  const analyses = [
    { paper_id: 'p1', document_status: 'full_text' },
    { paper_id: 'p2', document_status: 'full_text' },
    { paper_id: 'p3', document_status: 'full_text' }
  ];

  // Case A: 3 papers listed in supportingPaperIds, but 0 relevant evidence excerpts matched -> Limited evidence
  const zeroRelevant = gradeEvidenceStrength({
    supportingPaperIds: ['p1', 'p2', 'p3'],
    supportingEvidence: [],
    analyses,
    isSpeculative: false
  });
  assert.equal(zeroRelevant.code, 'weak');
  assert.equal(zeroRelevant.label, 'Limited evidence');
  assert.notEqual(zeroRelevant.label, 'Strong evidence');

  // Case B: 3 excerpts, but ALL from the same single paper p1 -> Limited evidence (never Strong)
  const singlePaperManyExcerpts = gradeEvidenceStrength({
    supportingPaperIds: ['p1', 'p2', 'p3'],
    supportingEvidence: [
      { paper_id: 'p1', page: 2, excerpt: 'First excerpt on label scarcity.' },
      { paper_id: 'p1', page: 4, excerpt: 'Second excerpt on label scarcity.' },
      { paper_id: 'p1', page: 7, excerpt: 'Third excerpt on label scarcity.' }
    ],
    analyses,
    isSpeculative: false
  });
  assert.equal(singlePaperManyExcerpts.code, 'weak');
  assert.equal(singlePaperManyExcerpts.label, 'Limited evidence');

  // Case C: 3 distinct papers with genuinely relevant excerpts and >= 2 full-text page-grounded -> Strong evidence
  const strongSupport = gradeEvidenceStrength({
    supportingPaperIds: ['p1', 'p2', 'p3'],
    supportingEvidence: [
      { paper_id: 'p1', page: 3, excerpt: 'Relevant full-text excerpt 1.' },
      { paper_id: 'p2', page: 5, excerpt: 'Relevant full-text excerpt 2.' },
      { paper_id: 'p3', page: 6, excerpt: 'Relevant full-text excerpt 3.' }
    ],
    analyses,
    isSpeculative: false
  });
  assert.equal(strongSupport.code, 'strong');
  assert.equal(strongSupport.label, 'Strong evidence');
});

test('Regression: Generic filler words filtered from keywords/methodology, RQs avoid truncated quotes, malformed fragments suppressed, and OOXML .docx blob generated cleanly', async () => {
  const kw = extractKeywords('Fundamental limitation of conventional approaches in isolating non-IID gradient divergence across clinical cohorts.');
  assert.equal(kw.includes('fundamental'), false);
  assert.equal(kw.includes('limitation'), false);
  assert.equal(kw.includes('conventional'), false);
  assert.equal(kw.includes('isolating'), false);
  assert.ok(kw.includes('non-iid') || kw.includes('gradient') || kw.includes('divergence'));

  const corpusWithNoiseAndLongLim = {
    schema_version: '2.0.0',
    project_id: 'rs-qual-check',
    research_topic: 'Federated Learning Clinical Healthcare',
    analyses: [
      {
        paper_id: 'q1',
        title: 'FedProx Clinical Calibration',
        authors: ['A. Smith'],
        year: 2025,
        document_status: 'full_text',
        objective: 'Improve federated clinical prediction under site heterogeneity.',
        methodology: 'Federated optimization with proximal regularization across multi-center EHR cohorts.',
        algorithms: ['Federated Learning / FedAvg / FedProx'],
        dataset: { name: 'MIMIC-IV', size: '30,000 patients', domain: 'Clinical' },
        evaluation_metrics: ['ROC-AUC'],
        reported_results: ['Achieved 0.88 ROC-AUC under non-IID hospital splits.'],
        limitations: [
          'September-October-2025, 12 (5): 279-284 281 thereby protecting sensitive health information.',
          'Fundamental limitation of conventional aggregation under non-IID clinical covariate shift causes calibration degradation across underrepresented rural clinics with heterogeneous lab frequencies.'
        ],
        future_work: ['Explore personalized federated calibration layers for heterogeneous clinical sites.'],
        evidence: [
          {
            paper_id: 'q1',
            finding: 'Limitations',
            page: 9,
            section: 'Limitations',
            excerpt: 'Fundamental limitation of conventional aggregation under non-IID clinical covariate shift causes calibration degradation across underrepresented rural clinics with heterogeneous lab frequencies.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          }
        ]
      },
      {
        paper_id: 'q2',
        title: 'Privacy-Preserving Hospital Networks',
        authors: ['B. Lee'],
        year: 2024,
        document_status: 'abstract_only',
        objective: 'Evaluate differential privacy overhead in clinical networks.',
        methodology: 'Gaussian DP-SGD perturbation across distributed nodes.',
        algorithms: ['Differential Privacy / Secure Aggregation'],
        dataset: { name: 'Not reported', size: 'Not reported', domain: 'Clinical' },
        evaluation_metrics: ['Accuracy'],
        reported_results: ['Maintained 85% accuracy under epsilon=2.0.'],
        limitations: ['Strong privacy budgets degrade minority subgroup recall across small community clinics.'],
        future_work: ['Not reported'],
        evidence: []
      }
    ]
  };

  const norm = normalizeObservations(corpusWithNoiseAndLongLim.analyses);
  assert.equal(norm.limitations.some(l => /September-October-2025/i.test(l.text)), false);

  const clusters = clusterObservations(norm, corpusWithNoiseAndLongLim.analyses);
  const tensions = detectContradictionsAndTensions(corpusWithNoiseAndLongLim.analyses, norm);
  const gaps = formulateCandidateGaps(clusters, norm, corpusWithNoiseAndLongLim.analyses, corpusWithNoiseAndLongLim.research_topic, tensions);

  assert.ok(gaps.length >= 1);
  gaps.forEach(g => {
    assert.equal(/September-October-2025/i.test(g.description), false);
    assert.equal(g.why_gap_exists.includes('have not yet validated a general solution'), false);
    assert.equal(g.potential_methodology.includes('isolating fundamental, limitation, conventional'), false);
    (g.proposed_research_questions || []).forEach(rq => {
      assert.equal(/\("[^"]{115,125}"\)/.test(rq), false);
      assert.ok(rq.endsWith('?'));
    });
  });

  const report = buildFinalGapReport(corpusWithNoiseAndLongLim, gaps, clusters, tensions, norm);
  const docBlob = await generateDocxBlob(report);
  assert.equal(docBlob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.ok(docBlob.size > 3000);
});

test('Regression: Short stopwords, outline sentences, and clipped fragments never leak into technical concepts or Exploratory Future Direction gaps', () => {
  const mixedOutput2 = {
    schema_version: '2.0.0',
    project_id: 'rs-bigram-check',
    research_topic: 'Federated Learning Clinical Healthcare',
    analyses: [
      {
        paper_id: 'b1',
        title: 'Communication-Efficient Clinical FL',
        document_status: 'full_text',
        objective: 'Reduce communication overhead in clinical FL.',
        methodology: 'Gradient compression across distributed clinical nodes.',
        algorithms: ['Federated Learning / FedAvg / FedProx'],
        dataset: { name: 'MIMIC-IV', size: '10,000', domain: 'Clinical' },
        evaluation_metrics: ['Accuracy'],
        reported_results: ['Achieved 87% accuracy.'],
        limitations: [
          'Addressing the communication overhead for smart healthcare services across decentralized rural hospital clinics remains computationally prohibitive under heterogeneous bandwidth constraints.'
        ],
        future_work: [
          'Section 5 explores recent advances, challenges, and pitfalls.',
          'We used LLaMA 3.2-1B in our',
          'Future research should evaluate personalized federated aggregation on multi-hospital EHR cohorts.'
        ],
        evidence: [
          {
            paper_id: 'b1',
            finding: 'Limitations',
            page: 4,
            section: 'Limitations',
            excerpt: 'Addressing the communication overhead for smart healthcare services across decentralized rural hospital clinics remains computationally prohibitive under heterogeneous bandwidth constraints.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          },
          {
            paper_id: 'b1',
            finding: 'Future Work',
            page: 5,
            section: 'Future Work',
            excerpt: 'Future research should evaluate personalized federated aggregation on multi-hospital EHR cohorts.',
            evidence_status: 'verbatim_full_text',
            verification_status: 'verified'
          }
        ]
      }
    ]
  };

  const norm = normalizeObservations(mixedOutput2.analyses);
  assert.equal(norm.futureWork.some(f => /Section 5 explores|LLaMA 3\.2-1B/i.test(f.text)), false);
  assert.equal(norm.futureWork.length, 1);

  const clusters = clusterObservations(norm, mixedOutput2.analyses);
  const gaps = formulateCandidateGaps(clusters, norm, mixedOutput2.analyses, mixedOutput2.research_topic, []);

  gaps.forEach(g => {
    assert.equal(/\b(?:for smart|the communication|section & explores)\b/i.test(g.title), false);
    assert.equal(/\b(?:for smart|the communication)\b/i.test(g.why_gap_exists), false);
    assert.equal(/\b(?:for smart|the communication)\b/i.test(g.potential_methodology), false);
    (g.proposed_research_questions || []).forEach(rq => {
      assert.equal(/\b(?:for smart|the communication)\b/i.test(rq), false);
    });
  });
});

test('Academic Report Presentation: 10-section model, descriptive gap titles, 5-column evidence fallback, IEEE citations, and genuine OOXML DOCX + PDF exports', async () => {
  const norm = normalizeObservations(CRISPR_OUTPUT_2.analyses);
  const clusters = clusterObservations(norm, CRISPR_OUTPUT_2.analyses);
  const tensions = detectContradictionsAndTensions(CRISPR_OUTPUT_2.analyses, norm);
  const gaps = formulateCandidateGaps(clusters, norm, CRISPR_OUTPUT_2.analyses, CRISPR_OUTPUT_2.research_topic, tensions);
  const report = buildFinalGapReport(CRISPR_OUTPUT_2, gaps, clusters, tensions, norm);

  // Inject an ungrounded edge-case gap to verify empty evidence table handling & title normalization
  report.candidate_research_gaps.push({
    gap_id: 'gap-099',
    title: 'Unresolved Corpus-Specific Reported Constraints & Open Problems in CRISPR-Cas9',
    gap_type: 'Domain-Specific Challenges',
    is_speculative: false,
    gap_category: 'Evidence-Supported Gap',
    cluster_ref: 'cluster-corpus-specific',
    description: 'Vector packaging limits co-delivery of multiplexed guide RNAs in resting T cells.',
    why_gap_exists: 'Analyzed studies report constraints involving vector packaging, guide multiplexing without controlled evaluation.',
    supporting_papers: [{ paper_id: 'crispr-001', title: 'High-Fidelity Cas9 RNP Delivery', year: 2023 }],
    affected_paper_ids: ['crispr-001'],
    supporting_evidence: [],
    relevant_limitations: ['crispr-001: Vector packaging limits co-delivery of multiplexed guide RNAs in resting T cells.'],
    evidence_strength: 'weak',
    evidence_strength_label: 'Limited evidence',
    evidence_strength_rationale: 'Limited evidence: 0 directly matched relevant evidence excerpts confirmed.',
    potential_methodology: 'Evaluate dual-vector delivery across primary T cell donors.',
    proposed_research_questions: ['RQ99: How can multiplexed guide RNAs be delivered to resting T cells?'],
    proposed_objectives: ['RO99: Benchmark multiplexed RNP packaging efficiency in resting T cells.']
  });

  const model = buildAcademicReportDocumentModel(report, { output2Data: CRISPR_OUTPUT_2 });
  assert.equal(model.tableOfContents.length, 10);
  assert.equal(model.titlePage.reportTypeTitle, 'Research Gap Analysis Report');
  assert.equal(model.titlePage.systemName, 'ResearchScholar AI');
  assert.ok(model.validationSummary.unreviewedNotice.includes('Unreviewed'));

  // Title normalization: never output "Corpus-Specific Reported Constraints & Open Problems"
  model.identifiedResearchGaps.forEach(g => {
    assert.equal(/Corpus-Specific Reported Constraints & Open Problems/i.test(g.title), false);
  });

  // Gap with empty supporting_evidence preserves "Direct supporting evidence not identified"
  const emptyEvGap = model.identifiedResearchGaps.find(g => g.gapId === 'gap-099');
  assert.ok(emptyEvGap);
  assert.equal(emptyEvGap.hasDirectEvidence, false);
  assert.equal(emptyEvGap.emptyEvidenceMessage, 'Direct supporting evidence not identified');

  // IEEE References formatted cleanly without inventing DOIs
  assert.ok(model.references.length >= 2);
  assert.match(model.references[0].ieeeText, /^\[1\]\s+A\. Patel and B\. Chen,/);
  assert.equal(/10\.1234/.test(model.references[0].ieeeText), false);

  // Markdown preserves legacy H1 + all 10 sections
  const md = generateMarkdownReport(report, { output2Data: CRISPR_OUTPUT_2 });
  assert.ok(md.includes('## 2. Executive Summary'));
  assert.ok(md.includes('## 3. Literature Corpus Overview'));
  assert.ok(md.includes('## 5. Identified Research Gaps'));
  assert.ok(md.includes('Direct supporting evidence not identified'));
  assert.ok(md.includes('## 10. References'));

  // Genuine OOXML .docx verification via JSZip
  const docxBlob = await generateDocxBlob(report, { output2Data: CRISPR_OUTPUT_2 });
  assert.equal(docxBlob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const docxBuf = Buffer.from(await docxBlob.arrayBuffer());
  assert.equal(docxBuf[0], 0x50); // 'P'
  assert.equal(docxBuf[1], 0x4b); // 'K'

  const zip = await JSZip.loadAsync(docxBuf);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('word/document.xml'));
  assert.ok(zip.file('word/styles.xml'));

  const docXml = await zip.file('word/document.xml').async('string');
  assert.equal(/<html/i.test(docXml), false);
  assert.ok(docXml.includes('Research Gap Analysis Report'));
  assert.ok(docXml.includes('2. Executive Summary'));
  assert.ok(docXml.includes('4. Comparative Literature Analysis'));
  assert.ok(docXml.includes('5. Identified Research Gaps'));
  assert.ok(docXml.includes('10. References'));
  assert.ok(docXml.includes('Direct supporting evidence not identified'));
  assert.ok(docXml.includes('w:cantSplit'));
  assert.ok(docXml.includes('w:tblHeader'));
  assert.ok(docXml.includes('w:br w:type="page"'));

  // Genuine Vector PDF export verification
  const pdfBlob = generatePdfBlob(report, { output2Data: CRISPR_OUTPUT_2 });
  assert.equal(pdfBlob.type, 'application/pdf');
  const pdfBuf = Buffer.from(await pdfBlob.arrayBuffer());
  const pdfAscii = pdfBuf.toString('latin1');
  assert.ok(pdfAscii.startsWith('%PDF-'));
  assert.ok(pdfBuf.length > 4000);
  const pageMatches = pdfAscii.match(/\/Type\s*\/Page\b/g) || [];
  assert.ok(pageMatches.length >= 3, `Expected multi-page PDF (>= 3 pages), got ${pageMatches.length}`);
});



