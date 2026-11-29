import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  EXECUTION_STATES,
  STAGE_NAMES,
  STAGE_STATUSES,
  InvalidStateTransitionError,
  createInitialOrchestrationState,
  transitionExecutionState
} from './orchestrationState.js';
import {
  ResearchOrchestrator,
  DuplicateExecutionError,
  OrchestrationExecutionNotFoundError
} from './ResearchOrchestrator.js';
import { OrchestrationFileStore } from './orchestrationStore.js';
import { buildModule2Output } from '../utils/academicSearchEngine.js';

function makeRealisticPaper(idx, { withFullText = true, overrideAbstract = null } = {}) {
  const id = `rs-paper-${String(idx).padStart(3, '0')}`;
  const titles = [
    'Federated Learning Under Non-IID Clinical Data Distributions: Convergence and Differential Privacy Trade-Offs',
    'Adaptive Client Selection and Gradient Compression in Cross-Silo Healthcare Federated Learning',
    'Byzantine-Robust Federated Optimization with Heterogeneous Hospital EHR Cohorts'
  ];
  const fullTextPages = [
    [
      { pageNumber: 1, text: 'Abstract\nFederated learning enables multi-hospital training without centralizing patient records, yet non-IID cohorts degrade convergence under tight differential privacy budgets.\n\n1. Introduction\nCross-silo clinical deployments face severe heterogeneity across hospital scanners and privacy constraints.' },
      { pageNumber: 2, text: '3. Methodology\nWe conducted a randomized multi-center benchmark across 12 hospital silos using FedProx with Gaussian differential privacy (epsilon=1.5 to 8.0) on chest radiograph classification (n=42,500 scans).\n\n4. Results\nModel AUROC dropped by 7.4% at epsilon=1.5 compared to centralized baselines (0.912 vs 0.838, p < 0.01), while FedProx reduced client drift variance by 31%.' },
      { pageNumber: 3, text: 'Limitations\nOur evaluation lacked longitudinal clinical validation, excluded resource-constrained hospital edge devices, and experienced accuracy degradation under severe non-IID skew and privacy noise.\n\nFuture Work\nFuture studies must benchmark longitudinal EHR cohorts under formal differential privacy accounting and non-IID skew.' }
    ],
    [
      { pageNumber: 1, text: 'Abstract\nCommunication bottlenecks and heterogeneous hospital hardware stall cross-silo federated optimization across regional clinics.\n\n1. Introduction\nHospital imaging pipelines suffer bandwidth contention and non-IID data drift during federated training.' },
      { pageNumber: 2, text: '3. Methodology\nWe evaluated adaptive top-k gradient sparsification with tier-aware asynchronous aggregation across 8 medical imaging centers (n=18,400 MRI volumes) using AUROC and F1 metrics.\n\n4. Results\nAdaptive sparsification lowered bandwidth usage by 64% while preserving 0.884 F1 score, though minority classes suffered an 11.2% recall drop under high compression.' },
      { pageNumber: 3, text: 'Limitations\nExperiments lacked longitudinal multi-center clinical validation, omitted formal differential privacy noise accounting, and failed to evaluate low-resource hospital edge devices.\n\nFuture Work\nJoint privacy-budgeted compression benchmarks across longitudinal hospital workflows are needed.' }
    ],
    [
      { pageNumber: 1, text: 'Abstract\nAdversarial updates and label noise threaten federated clinical deployments across unvetted institutional participants.\n\n1. Introduction\nRobustness against corrupted hospital updates remains limited under strong non-IID clinical distributions.' },
      { pageNumber: 2, text: '3. Methodology\nWe compared coordinate-wise trimmed mean and Krum aggregators across 10 clinical sites with 20% label-flipping corruption on ICU sepsis prediction (n=31,000 admissions).\n\n4. Results\nCoordinate-wise trimmed mean maintained 0.861 AUROC under 20% Byzantine corruption, outperforming FedAvg (0.714 AUROC), but raised false-positive rates in older cohorts by 5.8%.' },
      { pageNumber: 3, text: 'Limitations\nRobustness degraded sharply under severe non-IID skew (Dirichlet alpha=0.1) and the study lacked external prospective longitudinal hospital validation.\n\nFuture Work\nFairness-preserving privacy and Byzantine defenses require external prospective clinical validation.' }
    ]
  ];

  const baseTitle = titles[(idx - 1) % titles.length];
  const pages = fullTextPages[(idx - 1) % fullTextPages.length];
  const baseBody = pages.map(p => p.text).join('\n\n');
  const abstract = overrideAbstract !== null
    ? overrideAbstract
    : pages[0].text.split('\n\n')[0].replace(/^Abstract\n/, '');

  const basePaper = {
    paper_id: id,
    title: idx > 3 ? `${baseTitle} (Replication Study ${idx})` : baseTitle,
    authors: [`Author ${idx}A`, `Author ${idx}B`],
    year: 2023 + (idx % 3),
    doi: `10.1000/rs.${100 + idx}`,
    abstract,
    source: 'OpenAlex',
    source_database: 'OpenAlex',
    verified_source_url: `https://openalex.org/W100${idx}`,
    open_access_status: 'gold',
    full_text_status: withFullText ? 'available' : 'restricted',
    pdf_url: withFullText ? `https://example.org/papers/${id}.pdf` : null,
    citation_count: 25 + idx * 7,
    venue: 'Journal of Medical Machine Learning',
    relevance_score: 0.94 - idx * 0.03,
    relevance_explanation: 'Strong topical overlap with federated learning privacy and clinical cohorts.'
  };

  if (withFullText) {
    basePaper._fixtureFullText = baseBody;
    basePaper._fixturePages = pages;
  }

  return basePaper;
}

function makeOutput1FromPapers(topic, papers) {
  return buildModule2Output({
    topic,
    question: 'How do privacy budgets, non-IID skew, and robustness interact in clinical federated learning?',
    domain: 'Healthcare AI',
    papers,
    queryExpansion: {
      classifiedDomain: 'Healthcare AI',
      generatedKeywords: ['federated learning', 'differential privacy', 'non-IID', 'clinical']
    },
    sourcesQueried: ['OpenAlex', 'arXiv'],
    filtersApplied: { papers_requested: papers.length }
  });
}

test('1. Valid full pipeline produces Output 1, Output 2, Output 3 and reaches COMPLETED', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2), makeRealisticPaper(3)];
  const topic = 'Federated Learning Privacy in Clinical Diagnostics';

  const fixtureById1 = new Map(papers.map(p => [p.paper_id, p]));
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, papers),
      papers
    }),
    retrievePdf: async (paper) => {
      const fixture = fixtureById1.get(paper.paper_id);
      return {
        retrieved: true,
        pages: fixture._fixturePages,
        fullText: fixture._fixtureFullText
      };
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    researchTopic: topic,
    researchQuestion: 'What evidence gaps exist under strict DP budgets?',
    preferences: { papersRequired: 3 }
  });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(finalState.stageResults.discovery.status, STAGE_STATUSES.COMPLETED);
  assert.equal(finalState.stageResults.analysis.status, STAGE_STATUSES.COMPLETED);
  assert.equal(finalState.stageResults.gapAnalysis.status, STAGE_STATUSES.COMPLETED);
  assert.equal(finalState.stageResults.finalValidation.status, STAGE_STATUSES.COMPLETED);

  assert.equal(finalState.output1.schema_version, '1.0.0');
  assert.equal(finalState.output1.papers.length, 3);
  assert.equal(finalState.output2.schema_version, '2.0.0');
  assert.equal(finalState.output2.analyses.length, 3);
  assert.equal(finalState.output3.finalReport.schema_version, '3.0.0');
  assert.ok(finalState.output3.finalReport.candidate_research_gaps.length >= 1);
  assert.ok(finalState.completedAt);
});

test('2. No papers found halts cleanly at Discovery without running Analysis or Gap Analysis', async () => {
  let analysisSpyCalled = false;
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers('Nonexistent Hyper-Niche Topic XYZ', []),
      papers: []
    }),
    analyzePaper: () => {
      analysisSpyCalled = true;
      return {};
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    researchTopic: 'Nonexistent Hyper-Niche Topic XYZ'
  });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.FAILED);
  assert.equal(finalState.failedStage, STAGE_NAMES.DISCOVERY);
  assert.equal(finalState.errorDetails.code, 'EMPTY_PAPERS');
  assert.equal(finalState.errorDetails.recoverable, false);
  assert.equal(analysisSpyCalled, false);
  assert.equal(finalState.stageResults.analysis.status, STAGE_STATUSES.WAITING);
  assert.equal(finalState.output2, null);
  assert.equal(finalState.output3, null);
});

test('3. Invalid Output 1 fails schema validation as non-recoverable and stops before Analysis', async () => {
  let analysisSpyCalled = false;
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: {
        schema_version: '0.9.0',
        research_topic: 'Broken Schema Topic',
        papers: [{ title: 'Paper missing paper_id and required fields' }]
      }
    }),
    analyzePaper: () => {
      analysisSpyCalled = true;
      return {};
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    researchTopic: 'Broken Schema Topic'
  });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.FAILED);
  assert.equal(finalState.errorDetails.code, 'SCHEMA_VALIDATION_ERROR');
  assert.equal(finalState.errorDetails.recoverable, false);
  assert.equal(analysisSpyCalled, false);
  assert.equal(finalState.output2, null);
});

test('4. Individual PDF extraction failure is recorded and pipeline continues without fabricating evidence', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2), makeRealisticPaper(3)];
  const topic = 'Federated Learning Privacy in Clinical Diagnostics';

  const fixtureById4 = new Map(papers.map(p => [p.paper_id, p]));
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, papers),
      papers
    }),
    retrievePdf: async (paper) => {
      if (paper.paper_id === 'rs-paper-002') {
        throw new Error('Corrupted PDF stream on rs-paper-002');
      }
      const fixture = fixtureById4.get(paper.paper_id);
      return {
        retrieved: true,
        pages: fixture._fixturePages,
        fullText: fixture._fixtureFullText
      };
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    researchTopic: topic
  });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(finalState.stageResults.analysis.pdfFailures.length, 1);
  assert.equal(finalState.stageResults.analysis.pdfFailures[0].paper_id, 'rs-paper-002');
  assert.equal(finalState.stageResults.analysis.pdfFailures[0].status, 'extraction_failed');

  const failedPaperAnalysis = finalState.output2.analyses.find(a => a.paper_id === 'rs-paper-002');
  assert.ok(failedPaperAnalysis);
  assert.equal(failedPaperAnalysis.document_status, 'extraction_failed');
  assert.equal(finalState.stageResults.analysis.fullTextCount, 2);
});

test('5. Valid Output 2 passes schema & coverage validation before Gap Analysis', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
  const topic = 'Clinical Federated Learning';
  const fixtureById5 = new Map(papers.map(p => [p.paper_id, p]));

  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, papers),
      papers
    }),
    retrievePdf: async (paper) => {
      const fixture = fixtureById5.get(paper.paper_id);
      return {
        retrieved: true,
        pages: fixture._fixturePages,
        fullText: fixture._fixtureFullText
      };
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({ researchTopic: topic });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(finalState.output2.schema_version, '2.0.0');
  assert.equal(finalState.output2.analysis_metadata.total_papers_analyzed, 2);
  assert.equal(finalState.output2.analysis_metadata.full_text_count, 2);
  assert.ok(finalState.output2.cross_paper_synthesis);
});

test('6. Insufficient evidence yields honest Output 3 sufficiency gate without fabricating gaps', async () => {
  const sparsePapers = [
    makeRealisticPaper(1, { withFullText: false, overrideAbstract: 'Short metadata note.' }),
    makeRealisticPaper(2, { withFullText: false, overrideAbstract: 'Indexed title entry only.' })
  ];
  const topic = 'Sparse Evidence Topic';

  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, sparsePapers),
      papers: sparsePapers
    }),
    retrievePdf: async () => ({
      retrieved: false,
      reason: 'Paywalled abstract-only source'
    })
  });

  const finalState = await orchestrator.startExecutionAndWait({ researchTopic: topic });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(finalState.output3.finalReport.evidence_sufficiency.is_sufficient, false);
  assert.equal(finalState.output3.finalReport.candidate_research_gaps.length, 0);
});

test('7. Invalid Output 3 fails FINAL_VALIDATION cleanly', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
  const topic = 'Invalid Output 3 Test';

  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, papers),
      papers
    }),
    retrievePdf: async (paper) => ({
      retrieved: true,
      pages: [{ pageNumber: 1, text: paper._fixtureFullText }],
      fullText: paper._fixtureFullText
    }),
    runGapAnalysis: async () => ({
      finalReport: { schema_version: '0.1.0', broken: true }
    })
  });

  const finalState = await orchestrator.startExecutionAndWait({ researchTopic: topic });

  assert.equal(finalState.executionStatus, EXECUTION_STATES.FAILED);
  assert.equal(finalState.failedStage, STAGE_NAMES.FINAL_VALIDATION);
  assert.equal(finalState.errorDetails.code, 'SCHEMA_VALIDATION_ERROR');
  assert.equal(finalState.stageResults.finalValidation.status, STAGE_STATUSES.FAILED);
});

test('8. Recoverable API failure triggers autoRetry and completes on subsequent attempt', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
  const topic = 'Retryable Discovery Test';
  let searchAttempts = 0;

  const fixtureById8 = new Map(papers.map(p => [p.paper_id, p]));
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => {
      searchAttempts += 1;
      if (searchAttempts === 1) {
        const err = new Error('Provider rate limited (HTTP 429)');
        err.code = 'RATE_LIMITED';
        throw err;
      }
      return { output1: makeOutput1FromPapers(topic, papers), papers };
    },
    retrievePdf: async (paper) => {
      const fixture = fixtureById8.get(paper.paper_id);
      return {
        retrieved: true,
        pages: fixture._fixturePages,
        fullText: fixture._fixtureFullText
      };
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    researchTopic: topic,
    maxRetries: 2,
    autoRetry: true
  });

  assert.equal(searchAttempts, 2);
  assert.equal(finalState.retryCount, 1);
  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
});

test('9. Maximum retry limit is strictly enforced and rejects retries after exhaustion', async () => {
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => {
      const err = new Error('Network timeout (ETIMEDOUT)');
      err.code = 'ETIMEDOUT';
      throw err;
    }
  });

  const failedInitial = await orchestrator.startExecutionAndWait({
    researchTopic: 'Max Retry Exhaustion Test',
    maxRetries: 2,
    autoRetry: false
  });
  assert.equal(failedInitial.executionStatus, EXECUTION_STATES.FAILED);
  assert.equal(failedInitial.retryCount, 0);

  const retry1 = await orchestrator.retryExecutionAndWait(failedInitial.executionId);
  assert.equal(retry1.retryCount, 1);
  assert.equal(retry1.executionStatus, EXECUTION_STATES.FAILED);

  const retry2 = await orchestrator.retryExecutionAndWait(failedInitial.executionId);
  assert.equal(retry2.retryCount, 2);
  assert.equal(retry2.executionStatus, EXECUTION_STATES.FAILED);

  assert.throws(
    () => orchestrator.retryExecution(failedInitial.executionId),
    (err) => err.code === 'MAX_RETRIES_EXCEEDED'
  );
});

test('10. Cancellation cleanly halts execution and skips downstream stages', async () => {
  let analysisCalled = false;
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
  const topic = 'Cancellation Mid-Run Test';

  let releaseSearch;
  const searchGate = new Promise((resolve) => {
    releaseSearch = resolve;
  });

  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => {
      await searchGate;
      return { output1: makeOutput1FromPapers(topic, papers), papers };
    },
    analyzePaper: () => {
      analysisCalled = true;
      return {};
    }
  });

  const started = orchestrator.startExecution({ researchTopic: topic });
  orchestrator.cancelExecution(started.executionId);
  releaseSearch();

  const finalState = await started.completion;
  assert.equal(finalState.executionStatus, EXECUTION_STATES.CANCELLED);
  assert.equal(analysisCalled, false);
  assert.equal(finalState.stageResults.analysis.status, STAGE_STATUSES.SKIPPED);
  assert.equal(finalState.stageResults.gapAnalysis.status, STAGE_STATUSES.SKIPPED);
  assert.equal(finalState.stageResults.finalValidation.status, STAGE_STATUSES.SKIPPED);
});

test('11. Resume after failed Gap Analysis stage preserves Output 1 & Output 2 and skips upstream stages', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
  const topic = 'Stage Resume Preservation Test';
  let discoveryCalls = 0;
  let analysisPaperCalls = 0;
  let gapCalls = 0;

  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => {
      discoveryCalls += 1;
      return { output1: makeOutput1FromPapers(topic, papers), papers };
    },
    retrievePdf: async (paper) => ({
      retrieved: true,
      pages: [{ pageNumber: 1, text: paper._fixtureFullText }],
      fullText: paper._fixtureFullText
    }),
    analyzePaper: (paper) => {
      analysisPaperCalls += 1;
      return {
        paper_id: paper.paper_id,
        title: paper.title,
        authors: paper.authors,
        year: paper.year,
        doi: paper.doi,
        source: paper.source,
        document_status: 'full_text',
        analysis_scope_label: 'Full-text paper analyzed',
        research_problem: 'Non-IID clinical convergence degradation under DP.',
        objective: 'Quantify privacy-utility curve across hospitals.',
        methodology: 'Multi-center FedProx with Gaussian DP across 42,500 chest radiographs.',
        dataset_or_domain: '42,500 hospital chest radiographs',
        key_findings: ['AUROC dropped 7.4% at epsilon=1.5 compared to centralized training.'],
        limitations: ['Only cross-sectional imaging was benchmarked; longitudinal EHR excluded.'],
        future_work: ['Longitudinal multi-modal federated benchmarks remain open.'],
        evidence: [
          {
            finding: 'Reported Results',
            claim: 'AUROC dropped 7.4% at epsilon=1.5 compared to centralized training.',
            section: 'Results',
            page: 2,
            excerpt: 'Model AUROC dropped by 7.4% at epsilon=1.5 compared to centralized baselines.'
          }
        ],
        extracted_evidence_count: 1
      };
    },
    runGapAnalysis: async () => {
      gapCalls += 1;
      if (gapCalls === 1) {
        const err = new Error('Temporary comparator timeout');
        err.code = 'TIMEOUT';
        throw err;
      }
      const eng = await import('../utils/researchGapEngine.js');
      const state = orchestrator.getState(execId);
      const norm = eng.normalizeObservations(state.output2.analyses);
      const cls = eng.clusterObservations(norm, state.output2.analyses);
      const tns = eng.detectContradictionsAndTensions(state.output2.analyses, norm);
      const gps = eng.formulateCandidateGaps(cls, norm, state.output2.analyses, topic, tns);
      const rpt = eng.buildFinalGapReport(state.output2, gps, cls, tns, norm);
      return {
        clusters: cls,
        tensions: tns,
        candidateGaps: gps,
        finalReport: rpt,
        evidenceSufficiency: rpt.evidence_sufficiency
      };
    }
  });

  const execId = 'resume-stage-test';
  const failedState = await orchestrator.startExecutionAndWait({
    executionId: execId,
    researchTopic: topic,
    maxRetries: 2
  });

  assert.equal(failedState.executionStatus, EXECUTION_STATES.FAILED);
  assert.equal(failedState.failedStage, STAGE_NAMES.GAP_ANALYSIS);
  assert.ok(failedState.output1);
  assert.ok(failedState.output2);
  assert.equal(discoveryCalls, 1);
  assert.equal(analysisPaperCalls, 2);

  const resumedState = await orchestrator.retryExecutionAndWait(execId);
  assert.equal(resumedState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(resumedState.retryCount, 1);
  // Discovery and Analysis were NOT rerun
  assert.equal(discoveryCalls, 1);
  assert.equal(analysisPaperCalls, 2);
  assert.equal(gapCalls, 2);
});

test('12. Duplicate concurrent execution with same executionId is rejected', async () => {
  let releaseSearch;
  const gate = new Promise((resolve) => {
    releaseSearch = resolve;
  });

  const papers = [makeRealisticPaper(1)];
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => {
      await gate;
      return { output1: makeOutput1FromPapers('Concurrency Lock Topic', papers), papers };
    }
  });

  const first = orchestrator.startExecution({
    executionId: 'dup-exec-001',
    researchTopic: 'Concurrency Lock Topic'
  });

  assert.throws(
    () =>
      orchestrator.startExecution({
        executionId: 'dup-exec-001',
        researchTopic: 'Concurrency Lock Topic'
      }),
    DuplicateExecutionError
  );

  orchestrator.cancelExecution('dup-exec-001');
  releaseSearch();
  await first.completion;
});

test('13. Invalid state transition throws InvalidStateTransitionError', () => {
  const initial = createInitialOrchestrationState({
    executionId: 'state-check-01',
    researchTopic: 'State Machine Integrity'
  });

  assert.throws(
    () => transitionExecutionState(initial, EXECUTION_STATES.COMPLETED),
    InvalidStateTransitionError
  );

  const initializing = transitionExecutionState(initial, EXECUTION_STATES.INITIALIZING);
  assert.throws(
    () => transitionExecutionState(initializing, EXECUTION_STATES.GAP_ANALYSIS_RUNNING),
    InvalidStateTransitionError
  );
});

test('14. Final completion exposes full snapshots, chronological logs, health summary, and missing-ID lookup error', async () => {
  const papers = [makeRealisticPaper(1), makeRealisticPaper(2), makeRealisticPaper(3)];
  const topic = 'Real End-to-End Orchestrator Integration';

  const fixtureById14 = new Map(papers.map(p => [p.paper_id, p]));
  const orchestrator = new ResearchOrchestrator({
    searchPapers: async () => ({
      output1: makeOutput1FromPapers(topic, papers),
      papers
    }),
    retrievePdf: async (paper) => {
      const fixture = fixtureById14.get(paper.paper_id);
      return {
        retrieved: true,
        pages: fixture._fixturePages,
        fullText: fixture._fixtureFullText
      };
    }
  });

  const finalState = await orchestrator.startExecutionAndWait({
    executionId: 'final-integration-01',
    researchTopic: topic
  });

  const snapshot = orchestrator.getPublicSnapshot('final-integration-01');
  const logs = orchestrator.getLogs('final-integration-01');
  const result = orchestrator.getResult('final-integration-01');
  const health = orchestrator.getHealth();

  assert.equal(finalState.executionStatus, EXECUTION_STATES.COMPLETED);
  assert.equal(snapshot.hasOutput1, true);
  assert.equal(snapshot.hasOutput2, true);
  assert.equal(snapshot.hasOutput3, true);
  assert.ok(logs.length >= 6);
  assert.equal(result.output3.finalReport.research_topic, topic);
  assert.equal(health.external_llm_dependencies, 'none');
  assert.equal(health.external_framework_dependencies, 'none');
  assert.equal(health.completedExecutions, 1);

  assert.throws(
    () => orchestrator.cancelExecution('unknown-exec-id'),
    OrchestrationExecutionNotFoundError
  );
});

test('15. OrchestrationFileStore enforces path confinement, handles corrupt JSON, and recovers interrupted mid-flight runs across restarts without rerunning completed stages', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-orch-test-'));
  try {
    const store = new OrchestrationFileStore(tempDir);
    assert.throws(() => store.resolveRecordPath('../etc/passwd'));
    assert.throws(() => store.resolveRecordPath('bad/id'));

    // Write a corrupt JSON file to ensure loadAllSync ignores it safely
    fs.writeFileSync(path.join(tempDir, 'corrupt-exec.json'), '{broken json', 'utf8');

    const papers = [makeRealisticPaper(1), makeRealisticPaper(2)];
    const topic = 'Persistent Restart Recovery Topic';
    const output1 = makeOutput1FromPapers(topic, papers);

    // Simulate a persisted run that crashed mid-ANALYSIS_RUNNING after Discovery completed
    const midAnalysisState = {
      ...createInitialOrchestrationState({
        executionId: 'exec-crash-analysis',
        projectId: output1.project_id,
        researchTopic: topic
      }),
      executionStatus: EXECUTION_STATES.ANALYSIS_RUNNING,
      currentStage: STAGE_NAMES.ANALYSIS,
      activeLock: true,
      output1,
      stageResults: {
        discovery: { status: STAGE_STATUSES.COMPLETED, startedAt: '2026-11-24T00:00:00.000Z', completedAt: '2026-11-24T00:00:02.000Z', attempts: 1, error: null },
        analysis: { status: STAGE_STATUSES.RUNNING, startedAt: '2026-11-24T00:00:02.000Z', completedAt: null, attempts: 1, error: null, fullTextCount: 0, abstractOnlyCount: 0, pdfFailures: [] },
        gapAnalysis: { status: STAGE_STATUSES.WAITING, startedAt: null, completedAt: null, attempts: 0, error: null },
        finalValidation: { status: STAGE_STATUSES.WAITING, startedAt: null, completedAt: null, attempts: 0, error: null }
      }
    };
    store.saveSync(midAnalysisState);

    let discoveryCalls = 0;
    let analysisCalls = 0;
    const fixtureById = new Map(papers.map(p => [p.paper_id, p]));

    const restartedOrchestrator = new ResearchOrchestrator({
      storeDir: tempDir,
      searchPapers: async () => {
        discoveryCalls += 1;
        return { output1, papers };
      },
      retrievePdf: async (paper) => {
        analysisCalls += 1;
        const fx = fixtureById.get(paper.paper_id);
        return { retrieved: true, pages: fx._fixturePages, fullText: fx._fixtureFullText };
      }
    });

    const hydrated = restartedOrchestrator.getState('exec-crash-analysis');
    assert.equal(hydrated.executionStatus, EXECUTION_STATES.INTERRUPTED);
    assert.equal(hydrated.stageResults.discovery.status, STAGE_STATUSES.COMPLETED);
    assert.equal(hydrated.stageResults.analysis.status, STAGE_STATUSES.INTERRUPTED);
    assert.ok(hydrated.output1);
    assert.equal(restartedOrchestrator.getHealth().persistenceEnabled, true);
    assert.equal(restartedOrchestrator.getHealth().interruptedExecutions, 1);

    const resumed = await restartedOrchestrator.resumeExecutionAndWait('exec-crash-analysis');
    assert.equal(resumed.executionStatus, EXECUTION_STATES.COMPLETED);
    assert.equal(discoveryCalls, 0, 'Must NOT rerun already completed Discovery stage after interruption');
    assert.equal(analysisCalls, 2);
    assert.ok(resumed.output2);
    assert.ok(resumed.output3?.finalReport);

    // Now simulate crash mid-GAP_ANALYSIS_RUNNING with Output 1 & Output 2 preserved
    let discoveryCalls2 = 0;
    let analysisCalls2 = 0;
    const midGapState = {
      ...resumed,
      executionId: 'exec-crash-gap',
      executionStatus: EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
      currentStage: STAGE_NAMES.GAP_ANALYSIS,
      activeLock: true,
      output3: null,
      completedAt: null,
      stageResults: {
        ...resumed.stageResults,
        gapAnalysis: { status: STAGE_STATUSES.RUNNING, startedAt: '2026-11-24T00:01:00.000Z', completedAt: null, attempts: 1, error: null },
        finalValidation: { status: STAGE_STATUSES.WAITING, startedAt: null, completedAt: null, attempts: 0, error: null }
      }
    };
    store.saveSync(midGapState);

    const thirdOrchestrator = new ResearchOrchestrator({
      storeDir: tempDir,
      searchPapers: async () => {
        discoveryCalls2 += 1;
        return { output1, papers };
      },
      retrievePdf: async () => {
        analysisCalls2 += 1;
        return { retrieved: false };
      }
    });

    assert.equal(thirdOrchestrator.getState('exec-crash-gap').executionStatus, EXECUTION_STATES.INTERRUPTED);
    const listed = thirdOrchestrator.listExecutions();
    assert.equal(listed.length, 2);

    const resumedGap = await thirdOrchestrator.resumeExecutionAndWait('exec-crash-gap');
    assert.equal(resumedGap.executionStatus, EXECUTION_STATES.COMPLETED);
    assert.equal(discoveryCalls2, 0);
    assert.equal(analysisCalls2, 0, 'Must NOT rerun Discovery or Analysis when Output 2 already completed');
    assert.ok(resumedGap.output3?.finalReport);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
