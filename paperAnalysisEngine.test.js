import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateOutput1Payload,
  validatePdfFile,
  identifySectionHeadings,
  chunkDocumentWithPages,
  retrieveRelevantChunks,
  findActualPageForExcerpt,
  analyzePaperRecord,
  cleanPdfPages,
  isCompleteAcademicSentence,
  generateCrossPaperSynthesis,
  buildModule3Output,
  validateModule3Schema,
  NOT_REPORTED,
  SAMPLE_OUTPUT_1
} from './paperAnalysisEngine.js';

test('validateOutput1Payload validates compliant Output 1 JSON correctly', () => {
  const result = validateOutput1Payload(SAMPLE_OUTPUT_1);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.paperCount, 5);
  assert.equal(result.project_id, 'rs-proj-mwd1ajtz');
  assert.equal(result.research_topic, 'Attention Mechanisms in Deep Learning');
});

test('validateOutput1Payload catches missing required fields', () => {
  const invalidPayload = { schema_version: '1.0.0' };
  const result = validateOutput1Payload(invalidPayload);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes('project_id')));
  assert.ok(result.errors.some(e => e.includes('research_topic')));
  assert.ok(result.errors.some(e => e.includes('papers')));
});

test('validatePdfFile enforces PDF MIME, extension and size limits', () => {
  const validFile = { name: 'paper.pdf', type: 'application/pdf', size: 1024 * 500 };
  assert.equal(validatePdfFile(validFile).valid, true);

  const nonPdfFile = { name: 'paper.docx', type: 'application/msword', size: 1024 * 500 };
  assert.equal(validatePdfFile(nonPdfFile).valid, false);

  const oversizedFile = { name: 'large.pdf', type: 'application/pdf', size: 40 * 1024 * 1024 };
  assert.equal(validatePdfFile(oversizedFile).valid, false);
});

test('identifySectionHeadings preserves real page numbers across multi-page documents', () => {
  const pages = [
    { pageNumber: 1, text: 'Abstract\nWe investigate quantum error correction in superconducting qubits.' },
    { pageNumber: 2, text: '1. Introduction\nDecoherence remains the key challenge in quantum processors.\n3. Methodology\nWe employ surface code stabilizer measurements.' },
    { pageNumber: 3, text: '4. Results\nOur experiments achieve a logical error rate of 0.14% per cycle.\nLimitations\nCryogenic wiring overhead limits qubit scaling.' }
  ];

  const sections = identifySectionHeadings(pages);
  const intro = sections.find(s => s.heading === 'Introduction');
  const methods = sections.find(s => s.heading === 'Methodology & Proposed Architecture');
  const results = sections.find(s => s.heading === 'Results & Findings');
  const limits = sections.find(s => s.heading === 'Limitations');

  assert.equal(intro?.page, 2);
  assert.equal(methods?.page, 2);
  assert.equal(results?.page, 3);
  assert.equal(limits?.page, 3);
});

test('chunkDocumentWithPages and retrieveRelevantChunks select relevant pages from large docs', () => {
  const pages = Array.from({ length: 12 }, (_, idx) => ({
    pageNumber: idx + 1,
    text:
      idx === 4
        ? 'Methodology\nWe train a Surface Code Decoder using a Graph Neural Network on 50,000 syndrome samples.'
        : idx === 8
        ? 'Results\nThe decoder achieves 99.2% logical fidelity and reduces inference latency to 1.4 microseconds.\nLimitations\nPerformance degrades under correlated leakage noise.'
        : `Background filler paragraph on page ${idx + 1} discussing historical literature context.`
  }));

  const chunks = chunkDocumentWithPages(pages, 1000, 100);
  assert.equal(chunks.length, 12);

  const relevant = retrieveRelevantChunks(chunks, 'surface code decoder accuracy limitations', 4);
  assert.equal(relevant.length, 4);
  const selectedPages = relevant.map(c => c.startPage);
  assert.ok(selectedPages.includes(5), 'Must retrieve methodology page 5');
  assert.ok(selectedPages.includes(9), 'Must retrieve results & limitations page 9');
});

test('analyzePaperRecord does NOT invent datasets, accuracy numbers, or page numbers when missing', () => {
  const sparsePaper = {
    paper_id: 'rs-sparse-001',
    title: 'Theoretical Remarks on Ceramic Catalysis',
    authors: ['A. Researcher'],
    year: 2025,
    abstract: 'This conceptual note discusses thermal stability mechanisms in porous ceramic catalysts without reporting experimental benchmarks.',
    open_access_status: 'gold',
    pdf_url: 'https://example.org/unavailable.pdf' // even with pdf_url, no actual fullText/pages parsed!
  };

  const analysis = analyzePaperRecord(sparsePaper);

  // Must honestly mark abstract_only since no PDF pages were extracted
  assert.equal(analysis.document_status, 'abstract_only');
  assert.equal(analysis.analysis_status, 'completed_abstract_only');

  // Must NEVER invent results, datasets, algorithms, or limitations
  assert.equal(analysis.dataset.name, NOT_REPORTED);
  assert.deepEqual(analysis.algorithms, [NOT_REPORTED]);
  assert.deepEqual(analysis.metrics, [NOT_REPORTED]);
  assert.deepEqual(analysis.reported_results, [NOT_REPORTED]);
  assert.equal(analysis.reported_performance, NOT_REPORTED);
  assert.deepEqual(analysis.limitations, [NOT_REPORTED]);

  // Must NEVER fabricate page numbers when abstract-only
  assert.ok(analysis.evidence.length >= 1);
  assert.equal(analysis.evidence[0].page, null);
  assert.equal(analysis.evidence[0].evidence_status, 'verbatim_abstract');
});

test('analyzePaperRecord grounds full-text PDF claims to exact actual page numbers', () => {
  const pages = [
    {
      pageNumber: 1,
      text: 'Abstract\nIn this paper, we propose a Transformer decoder for clinical ECG classification.'
    },
    {
      pageNumber: 2,
      text: 'Methodology\nWe train our model on the MIMIC-IV dataset containing 42,000 samples using binary cross-entropy loss.'
    },
    {
      pageNumber: 3,
      text: 'Results\nOur approach achieves 94.6% accuracy and 0.91 ROC-AUC on held-out patient cohorts.\nLimitations\nThe dataset is restricted to single-center ICU recordings.\nFuture Work\nFuture research will validate across multi-center ambulatory telemetry.'
    }
  ];

  const fullPaper = {
    paper_id: 'rs-full-001',
    title: 'Transformer Decoding for Clinical ECG Classification',
    authors: ['Jane Doe'],
    year: 2025,
    abstract: 'In this paper, we propose a Transformer decoder for clinical ECG classification.',
    pages,
    fullText: pages.map(p => p.text).join('\n\n')
  };

  const analysis = analyzePaperRecord(fullPaper);
  assert.equal(analysis.document_status, 'full_text');
  assert.equal(analysis.analysis_status, 'completed_full_text');
  assert.ok(analysis.algorithms.includes('Transformer'));
  assert.equal(analysis.dataset.name, 'MIMIC-III / MIMIC-IV');
  assert.ok(analysis.metrics.some(m => m.includes('Accuracy')));
  assert.ok(analysis.reported_performance.includes('94.6%'));

  // Verify exact page-level evidence mapping
  const resultEv = analysis.evidence.find(e => e.finding === 'Experimental Results');
  const limitEv = analysis.evidence.find(e => e.finding === 'Limitations');
  assert.equal(resultEv?.page, 3);
  assert.equal(limitEv?.page, 3);
  assert.equal(resultEv?.evidence_status, 'verbatim_full_text');
  assert.equal(findActualPageForExcerpt('achieves 94.6% accuracy', pages), 3);
});

test('buildModule3Output generates compliant Output 2 schema accepted by Module 3', () => {
  const analyses = SAMPLE_OUTPUT_1.papers.map(p => analyzePaperRecord(p));
  const synthesis = generateCrossPaperSynthesis(analyses, SAMPLE_OUTPUT_1.research_topic);
  const output2 = buildModule3Output(SAMPLE_OUTPUT_1, analyses, synthesis);

  assert.equal(output2.schema_version, '2.0.0');
  assert.equal(output2.project_id, SAMPLE_OUTPUT_1.project_id);
  assert.equal(output2.research_topic, SAMPLE_OUTPUT_1.research_topic);
  assert.equal(output2.analyses.length, 5);

  const validation = validateModule3Schema(output2);
  assert.equal(validation.valid, true);
  assert.equal(validation.errors.length, 0);
  assert.equal(validation.analysisCount, 5);
});

test('analyzePaperRecord preserves inline colon section content (Limitations:, Future Work:) and validateOutput1Payload rejects duplicates', () => {
  const pages = [
    { pageNumber: 1, text: '1. Introduction\nIn this paper we study federated medical imaging using FedAvg on CheXpert dataset.' },
    { pageNumber: 2, text: '4. Results\nOur method achieves 89.3% AUROC.\nLimitations: High communication overhead limits edge deployment.\nFuture Work: Future research will investigate gradient compression.' }
  ];
  const a = analyzePaperRecord({
    paper_id: 'rs-colon-1',
    title: 'Federated Study',
    abstract: 'Federated study abstract.',
    pages,
    fullText: pages.map(p => p.text).join('\n')
  });
  assert.ok(a.limitations.some(l => l.includes('High communication overhead')));
  assert.ok(a.future_work.some(f => f.includes('gradient compression')));
  const limEv = a.evidence.find(e => e.finding === 'Limitations');
  assert.equal(limEv?.page, 2);

  const dup = validateOutput1Payload({
    schema_version: '1.0.0',
    project_id: 'p1',
    research_topic: 'Topic',
    papers: [
      { paper_id: 'rs-paper-001', title: 'A' },
      { paper_id: 'rs-paper-001', title: 'B' }
    ]
  });
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.some(e => e.toLowerCase().includes('duplicate')));
});

test('analyzePaperRecord marks metadata-only and synthetic-description records as unavailable/incomplete with zero fabricated evidence', () => {
  const metadataOnly = analyzePaperRecord({
    paper_id: 'rs-meta-only',
    title: 'Clinical Federated Learning on Encrypted Hospital Cohorts',
    authors: ['J. Doe'],
    year: 2024,
    doi: '10.1000/meta.only',
    abstract: null
  });

  assert.equal(metadataOnly.document_status, 'unavailable');
  assert.equal(metadataOnly.analysis_status, 'incomplete');
  assert.equal(metadataOnly.abstract_available, false);
  assert.equal(metadataOnly.content_availability_status, 'metadata_only');
  assert.equal(metadataOnly.objective, NOT_REPORTED);
  assert.equal(metadataOnly.methodology, NOT_REPORTED);
  assert.equal(metadataOnly.dataset.name, NOT_REPORTED);
  assert.equal(metadataOnly.reported_performance, NOT_REPORTED);
  assert.deepEqual(metadataOnly.algorithms, [NOT_REPORTED]);
  assert.deepEqual(metadataOnly.limitations, [NOT_REPORTED]);
  assert.equal(metadataOnly.evidence.length, 0);

  const syntheticFallback = analyzePaperRecord({
    paper_id: 'rs-synth-desc',
    title: 'Transformer Scaling Laws in Oncology',
    authors: ['K. Researcher'],
    year: 2023,
    abstract: 'Indexed publication via Crossref registry.'
  });

  assert.equal(syntheticFallback.document_status, 'unavailable');
  assert.equal(syntheticFallback.analysis_status, 'incomplete');
  assert.equal(syntheticFallback.abstract_available, false);
  assert.equal(syntheticFallback.evidence.length, 0);
  assert.equal(syntheticFallback.objective, NOT_REPORTED);
});

test('analyzePaperRecord supports full-text PDF analysis when abstract is null, and halts cleanly on scanned/failed PDF without abstract', () => {
  const pages = [
    { pageNumber: 1, text: '1. Introduction\nWe propose a Graph Neural Network on MIMIC-IV clinical records to predict sepsis.' },
    { pageNumber: 2, text: '4. Results\nOur GNN attains 91.5% AUROC.\nLimitations\nSingle-center cohort limits external generalizability.' }
  ];

  const fullTextNoAbstract = analyzePaperRecord({
    paper_id: 'rs-full-no-abs',
    title: 'Graph Neural Sepsis Prediction',
    authors: ['M. Clinician'],
    year: 2025,
    abstract: null,
    pages,
    fullText: pages.map(p => p.text).join('\n\n')
  });

  assert.equal(fullTextNoAbstract.document_status, 'full_text');
  assert.equal(fullTextNoAbstract.analysis_status, 'completed_full_text');
  assert.equal(fullTextNoAbstract.abstract_available, false);
  assert.equal(fullTextNoAbstract.content_availability_status, 'full_text');
  assert.ok(fullTextNoAbstract.evidence.length >= 1);
  assert.ok(fullTextNoAbstract.reported_performance.includes('91.5%'));

  const scannedNoAbstract = analyzePaperRecord({
    paper_id: 'rs-scanned-no-abs',
    title: 'Scanned Legacy Paper',
    abstract: null,
    extraction_status: 'scanned_pdf'
  });
  assert.equal(scannedNoAbstract.document_status, 'scanned_pdf');
  assert.equal(scannedNoAbstract.analysis_status, 'incomplete');
  assert.equal(scannedNoAbstract.evidence.length, 0);
  assert.equal(scannedNoAbstract.objective, NOT_REPORTED);
});

test('Regression: Journal headers, repeated running footers, and stitched pagination metadata are stripped without dropping valid dated scientific sentences', () => {
  const dirtyPages = [
    {
      pageNumber: 1,
      text: [
        'Journal of Clinical Federated Systems',
        'Abstract',
        'In this paper, we propose a Federated Learning framework for clinical risk scoring across 2024 hospital cohorts.',
        'Copyright © 2025 Clinical Informatics Press. All rights reserved.',
        'Page 1 of 3'
      ].join('\n')
    },
    {
      pageNumber: 2,
      text: [
        'Journal of Clinical Federated Systems',
        '1. Introduction',
        'In 2024, multicenter cohorts reached 91.2% AUROC when evaluated on MIMIC-IV patient records.',
        'September-October-2025, 12 (5): 279-284 281 thereby protecting sensitive health information.',
        'Page 2 of 3'
      ].join('\n')
    },
    {
      pageNumber: 3,
      text: [
        'Journal of Clinical Federated Systems',
        'Limitations',
        'Communication overhead across rural hospital nodes remains a major bottleneck during federated synchronization.',
        'September-October-2025, 12 (5): 279-284 283',
        'Page 3 of 3'
      ].join('\n')
    }
  ];

  const cleaned = cleanPdfPages(dirtyPages);
  assert.equal(cleaned[0].pageNumber, 1);
  assert.equal(cleaned[2].pageNumber, 3);
  assert.equal(cleaned.some(p => /Journal of Clinical Federated Systems/i.test(p.text)), false);
  assert.equal(cleaned.some(p => /September-October-2025/i.test(p.text)), false);

  const analysis = analyzePaperRecord({
    paper_id: 'rs-clean-001',
    title: 'Federated Clinical Risk Scoring',
    abstract: 'We propose a Federated Learning framework for clinical risk scoring.',
    pages: dirtyPages,
    fullText: dirtyPages.map(p => p.text).join('\n\n')
  });

  // Must NEVER extract journal citation / stitched pagination fragment as a limitation
  assert.equal(analysis.limitations.some(l => /September-October-2025/i.test(l)), false);
  assert.equal(analysis.limitations.some(l => /thereby protecting sensitive health information/i.test(l)), false);
  // Real limitation on page 3 IS preserved with exact page number 3
  assert.ok(analysis.limitations.some(l => l.includes('Communication overhead across rural hospital nodes')));
  const limEv = analysis.evidence.find(e => e.finding === 'Limitations');
  assert.equal(limEv?.page, 3);
  // Valid scientific sentence containing a year and percentage IS preserved
  assert.ok(analysis.reported_results.some(r => r.includes('91.2% AUROC')));
});

test('Regression: Incomplete PDF sentence fragments and reference-list entries are rejected from limitations and future work', () => {
  assert.equal(isCompleteAcademicSentence('thereby protecting sensitive health information.'), false);
  assert.equal(isCompleteAcademicSentence('September-October-2025, 12 (5): 279-284 281 thereby protecting sensitive health information.'), false);
  assert.equal(isCompleteAcademicSentence('[12] Smith J, Doe A. Federated Learning in Healthcare, pp. 12-20, 2024.'), false);
  assert.equal(isCompleteAcademicSentence('Communication overhead restricts cross-hospital synchronization across low-bandwidth clinics.'), true);

  const pages = [
    {
      pageNumber: 1,
      text: 'Abstract\nWe evaluate a federated logistic regression model on clinical EHR notes.'
    },
    {
      pageNumber: 2,
      text: 'Limitations\nthereby protecting sensitive health information.\nScarcity of labeled clinical cohorts across minority clinics restricts supervised calibration.\nFuture Work\nand future extensions will.\nFuture research will investigate semi-supervised label propagation across decentralized sites.'
    },
    {
      pageNumber: 3,
      text: 'References\n[1] Doe J. Limitations of ImageNet and CIFAR-10 benchmarks, 2023.'
    }
  ];

  const analysis = analyzePaperRecord({
    paper_id: 'rs-frag-001',
    title: 'Federated EHR Calibration',
    abstract: 'We evaluate a federated logistic regression model on clinical EHR notes.',
    pages,
    fullText: pages.map(p => p.text).join('\n\n')
  });

  assert.deepEqual(analysis.limitations, [
    'Scarcity of labeled clinical cohorts across minority clinics restricts supervised calibration.'
  ]);
  assert.deepEqual(analysis.future_work, [
    'Future research will investigate semi-supervised label propagation across decentralized sites.'
  ]);
});

test('Regression: Methods, datasets, and metrics discussed only in Related Work or References are not misattributed as paper own implementation', () => {
  const pages = [
    {
      pageNumber: 1,
      text: [
        'Abstract',
        'In this paper, we propose a Federated Learning framework for sepsis prediction on MIMIC-IV.',
        '2. Related Work',
        'Prior work applied Support Vector Machine (SVM) and Vision Transformer (ViT) on CIFAR-10 and ImageNet benchmarks using BLEU and Perplexity [1, 2].'
      ].join('\n')
    },
    {
      pageNumber: 2,
      text: [
        '3. Methodology',
        'Unlike conventional Random Forest baselines, we implement Federated Learning with Differential Privacy for distributed hospital training.',
        '4. Experimental Setup',
        'We train and evaluate on the MIMIC-IV dataset using ROC-AUC and F1-Score.',
        '5. Results',
        'Our model achieves 0.91 ROC-AUC and 84.5% F1-Score on held-out patient cohorts.',
        'References',
        '[1] Prior Author. Diffusion Model on MS COCO with RMSE evaluation, 2022.'
      ].join('\n')
    }
  ];

  const analysis = analyzePaperRecord({
    paper_id: 'rs-attr-001',
    title: 'Federated Sepsis Prediction with Differential Privacy',
    abstract: 'In this paper, we propose a Federated Learning framework for sepsis prediction on MIMIC-IV.',
    pages,
    fullText: pages.map(p => p.text).join('\n\n')
  });

  assert.ok(analysis.algorithms.includes('Federated Learning / FedAvg / FedProx'));
  assert.ok(analysis.algorithms.includes('Differential Privacy / Secure Aggregation'));
  assert.equal(analysis.algorithms.includes('Support Vector Machine (SVM)'), false);
  assert.equal(analysis.algorithms.includes('Vision Transformer (ViT)'), false);
  assert.equal(analysis.algorithms.includes('Random Forest / Decision Tree / XGBoost'), false);
  assert.equal(analysis.algorithms.includes('Diffusion Model'), false);

  assert.equal(analysis.dataset.name, 'MIMIC-III / MIMIC-IV');
  assert.ok(analysis.metrics.some(m => m.includes('ROC-AUC')));
  assert.ok(analysis.metrics.some(m => m.includes('F1-Score')));
  assert.equal(analysis.metrics.some(m => m.includes('BLEU') || m.includes('Perplexity') || m.includes('RMSE')), false);

  // Attribution details transparently preserve background mentions separately
  assert.ok(analysis.attribution_details.related_work_algorithms.includes('Support Vector Machine (SVM)'));
  assert.ok(analysis.attribution_details.background_metrics.some(m => m.includes('BLEU')));
});

test('Regression: Rejects verbless noun fragments, roadmap outlines, figure captions, footnotes, and privacy-guarantee cannot false positives', () => {
  assert.equal(isCompleteAcademicSentence('FL framework for smart healthcare services.'), false);
  assert.equal(isCompleteAcademicSentence('Section 5 explores recent advances, challenges, and pitfalls in federated optimization.'), false);
  assert.equal(isCompleteAcademicSentence('We used LLaMA 3.2-1B in our'), false);
  assert.equal(isCompleteAcademicSentence('These data are often sensitive and cannot be aggregated or accessed.'), true);

  const pages = [
    {
      pageNumber: 1,
      text: [
        'Abstract',
        'We propose FedCARE for cross-silo clinical prediction. ∗Both authors equally contributed to this research.'
      ].join('\n')
    },
    {
      pageNumber: 2,
      text: [
        '3. Methodology',
        'FedCARE follows a two-stage training strategy across edge clinics.',
        'FL framework for smart healthcare services.',
        'In DP-SGD, gradient clipping ensures that the contribution of any single training example cannot be reliably detected.',
        'Secure Aggregation ensures the server cannot inspect individual client contributions.'
      ].join('\n')
    },
    {
      pageNumber: 3,
      text: [
        '6. Limitations and Future Work While Layer-Skipping FL improves throughput, communication latency remains a bottleneck across rural clinics.',
        'Un- fortunately, rare comorbidities cannot be aggregated or accessed across hospital silos.',
        'Future work could explore adaptive layer selection based on task requirements or client capabilities. • Model Capabilities: We used LLaMA 3.2-1B in our',
        'Real World Scenario Simulation Scenario S S S S R R R R Artificial Partition',
        'Figure 5: Simulation scenario VS. real-world distributed scenario.',
        'Section 5 explores recent advances, challenges, and pitfalls.'
      ].join('\n')
    }
  ];

  const analysis = analyzePaperRecord({
    paper_id: 'rs-live-pdf-patterns',
    title: 'FedCARE Clinical Prediction',
    abstract: 'We propose FedCARE for cross-silo clinical prediction.',
    pages,
    fullText: pages.map(p => p.text).join('\n\n')
  });

  // Positive DP/SecAgg privacy explanations and methodology statements must NOT appear as limitations
  assert.equal(analysis.limitations.some(l => /cannot be reliably detected|cannot inspect|two-stage training|smart healthcare/i.test(l)), false);
  // Author footnote, diagram text, and broken hyphen cleaned
  assert.equal(JSON.stringify(analysis.limitations).includes('Both authors equally'), false);
  assert.equal(JSON.stringify(analysis.limitations).includes('Figure 5:'), false);
  assert.ok(analysis.limitations.some(l => l.includes('Unfortunately, rare comorbidities')));
  assert.ok(analysis.limitations.some(l => l.includes('communication latency remains a bottleneck')));
  // Clipped bullet tail and roadmap outline rejected from future_work
  assert.equal(analysis.future_work.some(f => /LLaMA 3\.2-1B|Section 5 explores|S S S S/i.test(f)), false);
  assert.ok(analysis.future_work.some(f => f.includes('adaptive layer selection')));
});


