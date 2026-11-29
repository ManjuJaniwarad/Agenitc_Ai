/**
 * ResearchScholar AI – Custom Deterministic Decision Engine
 * Conditional routing, error recoverability classification, and retry/resume rules.
 * Pure JavaScript logic — zero external LLM or workflow framework dependencies.
 */

import { EXECUTION_STATES, STAGE_NAMES, STAGE_STATUSES } from './orchestrationState.js';
import { validateDiscoveryOutput, validateAnalysisOutput, validateOutput3Report } from './orchestrationValidator.js';
import { assessEvidenceSufficiency, normalizeObservations } from '../utils/researchGapEngine.js';

export const DECISION_ACTIONS = Object.freeze({
  PROCEED_TO_ANALYSIS: 'PROCEED_TO_ANALYSIS',
  PROCEED_TO_GAP_ANALYSIS: 'PROCEED_TO_GAP_ANALYSIS',
  COMPLETE: 'COMPLETE',
  HALT_NO_PAPERS: 'HALT_NO_PAPERS',
  FAIL: 'FAIL',
  CANCEL: 'CANCEL'
});

const NON_RECOVERABLE_CODES = new Set([
  'INVALID_INPUT',
  'SCHEMA_VALIDATION_ERROR',
  'EMPTY_PAPERS',
  'CANCELLED',
  'INVALID_STATE_TRANSITION',
  'DUPLICATE_EXECUTION'
]);

const RECOVERABLE_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'RATE_LIMITED',
  'PROVIDER_UNAVAILABLE',
  'TRANSIENT_ERROR',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED'
]);

/**
 * Classifies whether a failure should be eligible for retry.
 * Never retries invalid inputs, schema errors, or empty-paper results indefinitely.
 */
export function classifyErrorRecoverability(error) {
  if (!error) {
    return { recoverable: false, code: 'UNKNOWN_ERROR', message: 'Unknown orchestration error.' };
  }

  const code = error.code || error.name || '';
  const status = error.status || error.statusCode || error.response?.status;
  const message = String(error.message || error);

  if (typeof error.recoverable === 'boolean') {
    return {
      recoverable: error.recoverable,
      code: code || (error.recoverable ? 'TRANSIENT_ERROR' : 'NON_RECOVERABLE_ERROR'),
      message
    };
  }

  if (NON_RECOVERABLE_CODES.has(code) || status === 400 || status === 404 || status === 422) {
    return { recoverable: false, code: code || `HTTP_${status}`, message };
  }

  if (
    RECOVERABLE_CODES.has(code) ||
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /timeout|timed out|rate limit|econnreset|network|temporarily unavailable|503|502|429/i.test(message)
  ) {
    return { recoverable: true, code: code || (status ? `HTTP_${status}` : 'TRANSIENT_ERROR'), message };
  }

  return { recoverable: false, code: code || 'EXECUTION_ERROR', message };
}

/**
 * Decision Rule 1: Route after Module 1 Discovery & Output 1 validation.
 */
export function decideNextActionAfterDiscovery(state, validationResult) {
  if (state.cancellationRequested) {
    return {
      action: DECISION_ACTIONS.CANCEL,
      recoverable: false,
      reason: 'Execution cancelled during or immediately after Discovery.'
    };
  }

  const paperCount = Array.isArray(state.output1?.papers) ? state.output1.papers.length : 0;
  if (paperCount === 0) {
    return {
      action: DECISION_ACTIONS.HALT_NO_PAPERS,
      recoverable: false,
      code: 'EMPTY_PAPERS',
      reason: 'Discovery returned 0 usable academic papers across the queried providers. Broaden the topic, relax filters, or enable additional academic indexes.'
    };
  }

  if (!validationResult || !validationResult.valid) {
    return {
      action: DECISION_ACTIONS.FAIL,
      recoverable: false,
      code: 'SCHEMA_VALIDATION_ERROR',
      reason: `Output 1 failed schema validation: ${(validationResult?.errors || ['Unknown validation failure']).join(' ')}`
    };
  }

  return {
    action: DECISION_ACTIONS.PROCEED_TO_ANALYSIS,
    recoverable: false,
    reason: `Discovery succeeded with ${paperCount} validated paper(s) in Output 1; routing to Module 2 Analysis Agent.`
  };
}

/**
 * Decision Rule 2: Route after Module 2 Analysis & Output 2 validation.
 * Evaluates evidence sufficiency using the existing Module 3 sufficiency gate.
 */
export function decideNextActionAfterAnalysis(state, validationResult) {
  if (state.cancellationRequested) {
    return {
      action: DECISION_ACTIONS.CANCEL,
      recoverable: false,
      reason: 'Execution cancelled during or immediately after Paper Analysis.'
    };
  }

  if (!validationResult || !validationResult.valid) {
    return {
      action: DECISION_ACTIONS.FAIL,
      recoverable: false,
      code: 'SCHEMA_VALIDATION_ERROR',
      reason: `Output 2 failed schema validation: ${(validationResult?.errors || ['Unknown validation failure']).join(' ')}`
    };
  }

  const analyses = state.output2?.analyses || [];
  const normalized = normalizeObservations(analyses);
  const preCheckSufficiency = assessEvidenceSufficiency(analyses, normalized, []);

  if (preCheckSufficiency.sufficiency_level === 'insufficient') {
    return {
      action: DECISION_ACTIONS.PROCEED_TO_GAP_ANALYSIS,
      evidenceSufficiency: preCheckSufficiency,
      reason: `Output 2 is schema-valid (${analyses.length} paper(s)), though corpus evidence is insufficient (${preCheckSufficiency.message}). Routing to Module 3 to apply the anti-fabrication sufficiency gate.`
    };
  }

  return {
    action: DECISION_ACTIONS.PROCEED_TO_GAP_ANALYSIS,
    evidenceSufficiency: preCheckSufficiency,
    reason: `Output 2 is valid (${analyses.length} paper(s) analyzed); routing to Module 3 Research Gap Agent.`
  };
}

/**
 * Decision Rule 3: Route after Module 3 Gap Analysis & Output 3 validation.
 */
export function decideNextActionAfterGapAnalysis(state, output3Validation) {
  if (state.cancellationRequested) {
    return {
      action: DECISION_ACTIONS.CANCEL,
      recoverable: false,
      reason: 'Execution cancelled during or immediately after Gap Analysis.'
    };
  }

  if (!output3Validation || !output3Validation.valid) {
    return {
      action: DECISION_ACTIONS.FAIL,
      recoverable: false,
      code: 'SCHEMA_VALIDATION_ERROR',
      reason: `Output 3 failed schema validation: ${(output3Validation?.errors || ['Unknown validation failure']).join(' ')}`
    };
  }

  const report = state.output3?.finalReport;
  const sufficiency = report?.evidence_sufficiency;
  const gapCount = (report?.candidate_research_gaps || []).length;

  return {
    action: DECISION_ACTIONS.COMPLETE,
    reason: sufficiency && !sufficiency.is_sufficient
      ? `Output 3 validated cleanly under insufficient-evidence policy (0 fabricated gaps; ${sufficiency.message}).`
      : `Output 3 validated with ${gapCount} evidence-graded research gap(s)/opportunity(ies). Pipeline completed.`
  };
}

/**
 * Decision Rule 4: Determine whether a FAILED or INTERRUPTED execution can be retried/resumed and from which stage.
 * Ensures completed stages are NOT rerun unnecessarily and upstream outputs remain valid.
 */
export function decideRetryOrResume(state) {
  if (!state) {
    return { allowed: false, resumeStage: null, reason: 'Execution state not found.' };
  }
  if (state.activeLock) {
    return { allowed: false, resumeStage: null, reason: 'Execution is already running concurrently.' };
  }

  // Case A: Interrupted execution (e.g. server restarted mid-flight)
  if (state.executionStatus === EXECUTION_STATES.INTERRUPTED) {
    const gapCompleted = state.stageResults?.gapAnalysis?.status === STAGE_STATUSES.COMPLETED;
    const analysisCompleted = state.stageResults?.analysis?.status === STAGE_STATUSES.COMPLETED;
    const discoveryCompleted = state.stageResults?.discovery?.status === STAGE_STATUSES.COMPLETED;

    if (gapCompleted && validateOutput3Report(state.output3?.finalReport).valid) {
      return {
        allowed: true,
        isInterruptionResume: true,
        resumeStage: STAGE_NAMES.FINAL_VALIDATION,
        reason: 'Resuming interrupted execution at Final Validation; Discovery, Analysis, and Gap Analysis already completed.'
      };
    }

    if (analysisCompleted && validateAnalysisOutput(state.output2).valid) {
      return {
        allowed: true,
        isInterruptionResume: true,
        resumeStage: STAGE_NAMES.GAP_ANALYSIS,
        reason: 'Resuming interrupted execution at Module 3 Gap Analysis; Discovery and Analysis already completed and preserved.'
      };
    }

    if (discoveryCompleted && validateDiscoveryOutput(state.output1).valid && (state.output1?.papers?.length || 0) > 0) {
      return {
        allowed: true,
        isInterruptionResume: true,
        resumeStage: STAGE_NAMES.ANALYSIS,
        reason: 'Resuming interrupted execution at Module 2 Analysis; Discovery already completed and Output 1 is preserved.'
      };
    }

    return {
      allowed: true,
      isInterruptionResume: true,
      resumeStage: STAGE_NAMES.DISCOVERY,
      reason: 'Resuming interrupted execution from Module 1 Discovery (no downstream stage had safely completed).'
    };
  }

  // Case B: Failed execution (requires recoverable failure & available retry budget)
  if (state.executionStatus !== EXECUTION_STATES.FAILED) {
    return {
      allowed: false,
      resumeStage: null,
      reason: `Only FAILED or INTERRUPTED executions can be resumed (current status: ${state.executionStatus}).`
    };
  }
  if (state.retryCount >= state.maxRetries) {
    return {
      allowed: false,
      resumeStage: null,
      reason: `Maximum retry limit (${state.maxRetries}) has been reached.`
    };
  }
  if (!state.errorDetails?.recoverable) {
    return {
      allowed: false,
      resumeStage: null,
      reason: `Failure at stage ${state.failedStage || 'unknown'} is non-recoverable (${state.errorDetails?.code || 'NON_RECOVERABLE'}): ${state.errorDetails?.message || 'fix input and start a new run'}.`
    };
  }

  const failedStage = state.failedStage || STAGE_NAMES.DISCOVERY;

  if (failedStage === STAGE_NAMES.ANALYSIS) {
    const o1Check = validateDiscoveryOutput(state.output1);
    if (!o1Check.valid) {
      return {
        allowed: false,
        resumeStage: null,
        reason: 'Cannot resume Analysis stage because preserved Output 1 is missing or invalid.'
      };
    }
    return {
      allowed: true,
      isInterruptionResume: false,
      resumeStage: STAGE_NAMES.ANALYSIS,
      reason: `Resuming from failed ANALYSIS stage (retry ${state.retryCount + 1} of ${state.maxRetries}); preserving validated Output 1.`
    };
  }

  if (failedStage === STAGE_NAMES.GAP_ANALYSIS || failedStage === STAGE_NAMES.FINAL_VALIDATION) {
    const o2Check = validateAnalysisOutput(state.output2);
    if (!o2Check.valid) {
      return {
        allowed: false,
        resumeStage: null,
        reason: 'Cannot resume Gap Analysis stage because preserved Output 2 is missing or invalid.'
      };
    }
    return {
      allowed: true,
      isInterruptionResume: false,
      resumeStage: STAGE_NAMES.GAP_ANALYSIS,
      reason: `Resuming from failed GAP_ANALYSIS stage (retry ${state.retryCount + 1} of ${state.maxRetries}); preserving validated Output 1 and Output 2.`
    };
  }

  return {
    allowed: true,
    isInterruptionResume: false,
    resumeStage: STAGE_NAMES.DISCOVERY,
    reason: `Resuming from failed DISCOVERY stage (retry ${state.retryCount + 1} of ${state.maxRetries}).`
  };
}
