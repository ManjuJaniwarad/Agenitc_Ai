/**
 * ResearchScholar AI – Custom Orchestration State Machine & Execution State
 * Pure JavaScript state definitions and strict transition enforcement.
 */

export const EXECUTION_STATES = Object.freeze({
  IDLE: 'IDLE',
  INITIALIZING: 'INITIALIZING',
  DISCOVERY_RUNNING: 'DISCOVERY_RUNNING',
  DISCOVERY_VALIDATION: 'DISCOVERY_VALIDATION',
  ANALYSIS_RUNNING: 'ANALYSIS_RUNNING',
  ANALYSIS_VALIDATION: 'ANALYSIS_VALIDATION',
  GAP_ANALYSIS_RUNNING: 'GAP_ANALYSIS_RUNNING',
  FINAL_VALIDATION: 'FINAL_VALIDATION',
  INTERRUPTED: 'INTERRUPTED',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED'
});

export const STAGE_NAMES = Object.freeze({
  INITIALIZATION: 'INITIALIZATION',
  DISCOVERY: 'DISCOVERY',
  ANALYSIS: 'ANALYSIS',
  GAP_ANALYSIS: 'GAP_ANALYSIS',
  FINAL_VALIDATION: 'FINAL_VALIDATION',
  ORCHESTRATOR: 'ORCHESTRATOR'
});

export const STAGE_STATUSES = Object.freeze({
  WAITING: 'Waiting',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  INTERRUPTED: 'Interrupted',
  SKIPPED: 'Skipped'
});

export const ALLOWED_TRANSITIONS = Object.freeze({
  [EXECUTION_STATES.IDLE]: [
    EXECUTION_STATES.INITIALIZING,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.INITIALIZING]: [
    EXECUTION_STATES.DISCOVERY_RUNNING,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.DISCOVERY_RUNNING]: [
    EXECUTION_STATES.DISCOVERY_VALIDATION,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.DISCOVERY_VALIDATION]: [
    EXECUTION_STATES.ANALYSIS_RUNNING,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.ANALYSIS_RUNNING]: [
    EXECUTION_STATES.ANALYSIS_VALIDATION,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.ANALYSIS_VALIDATION]: [
    EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.GAP_ANALYSIS_RUNNING]: [
    EXECUTION_STATES.FINAL_VALIDATION,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.FINAL_VALIDATION]: [
    EXECUTION_STATES.COMPLETED,
    EXECUTION_STATES.INTERRUPTED,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.INTERRUPTED]: [
    EXECUTION_STATES.INITIALIZING,
    EXECUTION_STATES.DISCOVERY_RUNNING,
    EXECUTION_STATES.ANALYSIS_RUNNING,
    EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
    EXECUTION_STATES.FINAL_VALIDATION,
    EXECUTION_STATES.FAILED,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.FAILED]: [
    EXECUTION_STATES.INITIALIZING,
    EXECUTION_STATES.DISCOVERY_RUNNING,
    EXECUTION_STATES.ANALYSIS_RUNNING,
    EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
    EXECUTION_STATES.FINAL_VALIDATION,
    EXECUTION_STATES.CANCELLED
  ],
  [EXECUTION_STATES.COMPLETED]: [],
  [EXECUTION_STATES.CANCELLED]: []
});

export const ACTIVE_EXECUTION_STATES = new Set([
  EXECUTION_STATES.IDLE,
  EXECUTION_STATES.INITIALIZING,
  EXECUTION_STATES.DISCOVERY_RUNNING,
  EXECUTION_STATES.DISCOVERY_VALIDATION,
  EXECUTION_STATES.ANALYSIS_RUNNING,
  EXECUTION_STATES.ANALYSIS_VALIDATION,
  EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
  EXECUTION_STATES.FINAL_VALIDATION
]);

export class InvalidStateTransitionError extends Error {
  constructor(fromState, toState, executionId = null) {
    super(`Invalid orchestration state transition from "${fromState}" to "${toState}"${executionId ? ` (execution: ${executionId})` : ''}.`);
    this.name = 'InvalidStateTransitionError';
    this.code = 'INVALID_STATE_TRANSITION';
    this.fromState = fromState;
    this.toState = toState;
    this.recoverable = false;
  }
}

export function isValidTransition(fromState, toState) {
  const allowed = ALLOWED_TRANSITIONS[fromState];
  if (!Array.isArray(allowed)) return false;
  return allowed.includes(toState);
}

export function transitionExecutionState(state, toState, updates = {}) {
  if (!state || typeof state !== 'object') {
    throw new Error('Cannot transition null or invalid orchestration state.');
  }
  const fromState = state.executionStatus;
  if (!isValidTransition(fromState, toState)) {
    throw new InvalidStateTransitionError(fromState, toState, state.executionId);
  }
  return {
    ...state,
    ...updates,
    executionStatus: toState
  };
}

export function createInitialOrchestrationState({
  executionId,
  projectId,
  researchTopic = '',
  researchQuestion = '',
  preferences = {},
  maxRetries = 2
} = {}) {
  const resolvedExecutionId = executionId || `exec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const resolvedProjectId = projectId || `rs-proj-${Date.now().toString(36)}`;

  return {
    executionId: resolvedExecutionId,
    projectId: resolvedProjectId,
    researchTopic: String(researchTopic || '').trim(),
    researchQuestion: String(researchQuestion || '').trim(),
    preferences: {
      papersRequired: 5,
      yearRange: [2018, 2026],
      preferredSources: ['OpenAlex', 'arXiv', 'Semantic Scholar', 'Crossref'],
      inclusionTerms: [],
      exclusionTerms: [],
      customInstructions: '',
      ...(preferences || {})
    },
    currentStage: STAGE_NAMES.ORCHESTRATOR,
    executionStatus: EXECUTION_STATES.IDLE,
    stageResults: {
      discovery: {
        status: STAGE_STATUSES.WAITING,
        startedAt: null,
        completedAt: null,
        summary: null,
        paperCount: 0,
        attempts: 0,
        error: null
      },
      analysis: {
        status: STAGE_STATUSES.WAITING,
        startedAt: null,
        completedAt: null,
        summary: null,
        analyzedCount: 0,
        fullTextCount: 0,
        pdfFailures: [],
        attempts: 0,
        error: null
      },
      gapAnalysis: {
        status: STAGE_STATUSES.WAITING,
        startedAt: null,
        completedAt: null,
        summary: null,
        gapCount: 0,
        isSufficient: null,
        sufficiencyLevel: null,
        attempts: 0,
        error: null
      },
      finalValidation: {
        status: STAGE_STATUSES.WAITING,
        startedAt: null,
        completedAt: null,
        summary: null,
        valid: null,
        error: null
      }
    },
    output1: null,
    output2: null,
    output3: null,
    retryCount: 0,
    maxRetries: typeof maxRetries === 'number' && maxRetries >= 0 ? maxRetries : 2,
    failedStage: null,
    interruptedStage: null,
    interruptedAt: null,
    executionLogs: [],
    startedAt: null,
    updatedAt: null,
    completedAt: null,
    errorDetails: null,
    cancellationRequested: false,
    activeLock: false,
    transparency: {
      activeModule: null,
      currentAction: 'Initialized and ready to start.',
      inputBeingProcessed: null,
      previousModuleSucceeded: null,
      nextModuleReason: null,
      stopReason: null
    }
  };
}
