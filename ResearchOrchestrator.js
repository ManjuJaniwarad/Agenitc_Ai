/**
 * ResearchScholar AI – Custom In-House Orchestration Engine
 *
 * Coordinates Module 1 (Discovery), Module 2 (Analysis), and Module 3 (Research Gap)
 * using explicit state transitions, deterministic conditional routing, validation gates,
 * per-paper PDF fault tolerance, structured audit logging, cancellation, and stage-level resume.
 *
 * Zero external LLM, LangGraph, LangChain, or third-party workflow framework dependencies.
 */

import {
  EXECUTION_STATES,
  STAGE_NAMES,
  STAGE_STATUSES,
  ACTIVE_EXECUTION_STATES,
  createInitialOrchestrationState,
  transitionExecutionState
} from './orchestrationState.js';
import { createLogEntry, OrchestrationEventBus } from './orchestrationLogger.js';
import { OrchestrationFileStore } from './orchestrationStore.js';
import {
  validateOrchestrationRequest,
  validateDiscoveryOutput,
  validateAnalysisOutput,
  validateOutput3Report
} from './orchestrationValidator.js';
import {
  DECISION_ACTIONS,
  classifyErrorRecoverability,
  decideNextActionAfterDiscovery,
  decideNextActionAfterAnalysis,
  decideNextActionAfterGapAnalysis,
  decideRetryOrResume
} from './orchestrationRules.js';
import { executeAcademicSearch } from '../services/academicApi.js';
import {
  analyzePaperRecord,
  generateCrossPaperSynthesis,
  buildModule3Output
} from '../utils/paperAnalysisEngine.js';
import {
  normalizeObservations,
  clusterObservations,
  detectContradictionsAndTensions,
  formulateCandidateGaps,
  buildFinalGapReport
} from '../utils/researchGapEngine.js';

export class DuplicateExecutionError extends Error {
  constructor(executionId) {
    super(`Execution "${executionId}" is already running concurrently.`);
    this.name = 'DuplicateExecutionError';
    this.code = 'DUPLICATE_EXECUTION';
    this.recoverable = false;
  }
}

export class OrchestrationExecutionNotFoundError extends Error {
  constructor(executionId) {
    super(`Execution "${executionId}" was not found.`);
    this.name = 'OrchestrationExecutionNotFoundError';
    this.code = 'NOT_FOUND';
    this.recoverable = false;
  }
}

function defaultGapAnalysisAdapter(output2, preferences = {}) {
  const analyses = output2.analyses || [];
  const topic = output2.research_topic || 'Academic Research Corpus';
  const normalized = normalizeObservations(analyses);
  const clusters = clusterObservations(normalized, analyses);
  const tensions = detectContradictionsAndTensions(analyses, normalized);
  const candidateGaps = formulateCandidateGaps(clusters, normalized, analyses, topic, tensions);
  const finalReport = buildFinalGapReport(output2, candidateGaps, clusters, tensions, normalized, preferences);
  finalReport.analysis_engine = 'In-House Grounded Research-Gap Engine (TF-IDF + Evidence Comparator)';

  return {
    clusters,
    tensions,
    candidateGaps,
    finalReport,
    analysisEngine: finalReport.analysis_engine,
    evidenceSufficiency: finalReport.evidence_sufficiency
  };
}

export class ResearchOrchestrator {
  constructor(options = {}) {
    const adapters = options || {};
    this.executions = new Map();
    this.runningPromises = new Map();
    this.eventBus = new OrchestrationEventBus();
    this.store = adapters.store
      ? adapters.store
      : adapters.storeDir || adapters.persist
      ? new OrchestrationFileStore(adapters.storeDir)
      : null;
    this.adapters = {
      searchPapers: adapters.searchPapers || executeAcademicSearch,
      retrievePdf: adapters.retrievePdf || (async () => ({ retrieved: false, reason: 'No remote PDF retriever configured.' })),
      analyzePaper: adapters.analyzePaper || analyzePaperRecord,
      synthesizeCrossPaper: adapters.synthesizeCrossPaper || generateCrossPaperSynthesis,
      buildOutput2: adapters.buildOutput2 || buildModule3Output,
      runGapAnalysis: adapters.runGapAnalysis || defaultGapAnalysisAdapter
    };

    if (this.store) {
      this._hydrateFromStore();
    }
  }

  _hydrateFromStore() {
    let persisted = [];
    try {
      persisted = this.store.loadAllSync();
    } catch (err) {
      console.warn(`[ResearchOrchestrator] Failed to load persisted executions: ${err.message}`);
      return;
    }

    const now = new Date().toISOString();
    for (const rawRecord of persisted) {
      if (!rawRecord?.executionId) continue;
      const wasActive = ACTIVE_EXECUTION_STATES.has(rawRecord.executionStatus) || rawRecord.activeLock === true;
      if (wasActive && rawRecord.executionStatus !== EXECUTION_STATES.COMPLETED && rawRecord.executionStatus !== EXECUTION_STATES.CANCELLED && rawRecord.executionStatus !== EXECUTION_STATES.FAILED) {
        const nextStageResults = { ...(rawRecord.stageResults || {}) };
        for (const key of ['discovery', 'analysis', 'gapAnalysis', 'finalValidation']) {
          if (nextStageResults[key]?.status === STAGE_STATUSES.RUNNING) {
            nextStageResults[key] = {
              ...nextStageResults[key],
              status: STAGE_STATUSES.INTERRUPTED,
              error: 'Execution interrupted before stage completion (e.g. server restart).'
            };
          }
        }
        const interruptedState = {
          ...rawRecord,
          executionStatus: EXECUTION_STATES.INTERRUPTED,
          activeLock: false,
          interruptedAt: now,
          interruptedStage: rawRecord.currentStage || STAGE_NAMES.ORCHESTRATOR,
          updatedAt: now,
          stageResults: nextStageResults,
          transparency: {
            ...(rawRecord.transparency || {}),
            activeModule: rawRecord.currentStage || STAGE_NAMES.ORCHESTRATOR,
            currentAction: 'Interrupted due to process restart — ready to resume from last safely completed stage.',
            stopReason: 'Server restarted while execution was active. Upstream validated outputs remain preserved.'
          },
          executionLogs: [
            ...(Array.isArray(rawRecord.executionLogs) ? rawRecord.executionLogs : []),
            createLogEntry({
              stage: rawRecord.currentStage || STAGE_NAMES.ORCHESTRATOR,
              action: 'Execution marked INTERRUPTED after restart',
              status: 'warning',
              details: 'Preserved completed stage outputs; awaiting manual resume from last checkpoint.'
            })
          ]
        };
        this.executions.set(interruptedState.executionId, interruptedState);
        try {
          this.store.saveSync(interruptedState);
        } catch (saveErr) {
          console.warn(`[ResearchOrchestrator] Could not persist interrupted state for "${interruptedState.executionId}": ${saveErr.message}`);
        }
      } else {
        this.executions.set(rawRecord.executionId, {
          ...rawRecord,
          activeLock: false
        });
      }
    }
  }

  subscribe(executionId, listener) {
    return this.eventBus.subscribe(executionId, listener);
  }

  getState(executionId) {
    return this.executions.get(executionId) || null;
  }

  getLogs(executionId) {
    const state = this.getState(executionId);
    if (!state) return null;
    return state.executionLogs;
  }

  getResult(executionId) {
    const state = this.getState(executionId);
    if (!state) return null;
    return {
      executionId: state.executionId,
      projectId: state.projectId,
      researchTopic: state.researchTopic,
      researchQuestion: state.researchQuestion,
      executionStatus: state.executionStatus,
      currentStage: state.currentStage,
      stageResults: state.stageResults,
      output1: state.output1,
      output2: state.output2,
      output3: state.output3,
      retryCount: state.retryCount,
      maxRetries: state.maxRetries,
      errorDetails: state.errorDetails,
      startedAt: state.startedAt,
      completedAt: state.completedAt
    };
  }

  getPublicSnapshot(executionId) {
    const s = this.getState(executionId);
    if (!s) return null;
    return {
      executionId: s.executionId,
      projectId: s.projectId,
      researchTopic: s.researchTopic,
      researchQuestion: s.researchQuestion,
      preferences: s.preferences,
      currentStage: s.currentStage,
      executionStatus: s.executionStatus,
      stageResults: s.stageResults,
      retryCount: s.retryCount,
      maxRetries: s.maxRetries,
      failedStage: s.failedStage,
      interruptedStage: s.interruptedStage || null,
      interruptedAt: s.interruptedAt || null,
      startedAt: s.startedAt,
      updatedAt: s.updatedAt || null,
      completedAt: s.completedAt,
      errorDetails: s.errorDetails,
      cancellationRequested: s.cancellationRequested,
      hasOutput1: Boolean(s.output1),
      hasOutput2: Boolean(s.output2),
      hasOutput3: Boolean(s.output3?.finalReport),
      transparency: s.transparency,
      logCount: Array.isArray(s.executionLogs) ? s.executionLogs.length : 0
    };
  }

  listExecutions({ projectId = null, limit = 25 } = {}) {
    const snapshots = Array.from(this.executions.values())
      .filter((item) => (!projectId ? true : item.projectId === projectId))
      .map((item) => this.getPublicSnapshot(item.executionId))
      .filter(Boolean)
      .sort((a, b) => {
        const timeA = Date.parse(a.updatedAt || a.completedAt || a.startedAt || 0) || 0;
        const timeB = Date.parse(b.updatedAt || b.completedAt || b.startedAt || 0) || 0;
        return timeB - timeA;
      });
    return snapshots.slice(0, Math.max(1, limit));
  }

  getHealth() {
    const all = Array.from(this.executions.values());
    return {
      status: 'online',
      engine: 'ResearchScholar AI Custom In-House Orchestrator',
      external_llm_dependencies: 'none',
      external_framework_dependencies: 'none',
      persistenceEnabled: Boolean(this.store),
      totalExecutions: all.length,
      activeExecutions: all.filter(e => e.activeLock).length,
      interruptedExecutions: all.filter(e => e.executionStatus === EXECUTION_STATES.INTERRUPTED).length,
      completedExecutions: all.filter(e => e.executionStatus === EXECUTION_STATES.COMPLETED).length,
      failedExecutions: all.filter(e => e.executionStatus === EXECUTION_STATES.FAILED).length
    };
  }

  _saveAndEmit(state, logEntry = null) {
    const now = new Date().toISOString();
    let nextState = {
      ...state,
      updatedAt: now
    };
    if (logEntry) {
      nextState = {
        ...nextState,
        executionLogs: [...(nextState.executionLogs || []), logEntry]
      };
    }
    this.executions.set(nextState.executionId, nextState);
    if (this.store) {
      try {
        this.store.saveSync(nextState);
      } catch (err) {
        console.warn(`[ResearchOrchestrator] Failed to persist execution "${nextState.executionId}": ${err.message}`);
      }
    }
    this.eventBus.emit(nextState.executionId, logEntry ? 'log' : 'state', {
      snapshot: this.getPublicSnapshot(nextState.executionId),
      latestLog: logEntry || null
    });
    return nextState;
  }

  _transition(executionId, toState, updates = {}, logEntry = null) {
    const current = this.getState(executionId);
    if (!current) {
      throw new OrchestrationExecutionNotFoundError(executionId);
    }
    const next = transitionExecutionState(current, toState, updates);
    return this._saveAndEmit(next, logEntry);
  }

  transitionState(executionId, toState, updates = {}) {
    return this._transition(executionId, toState, updates);
  }

  _markRemainingStagesSkipped(stageResults) {
    const next = { ...stageResults };
    for (const key of ['discovery', 'analysis', 'gapAnalysis', 'finalValidation']) {
      if (next[key] && next[key].status === STAGE_STATUSES.WAITING) {
        next[key] = { ...next[key], status: STAGE_STATUSES.SKIPPED };
      }
    }
    return next;
  }

  _finalizeCancelled(executionId, stageName, reason = 'Execution cancelled by user.') {
    const current = this.getState(executionId);
    if (!current) return null;
    if (current.executionStatus === EXECUTION_STATES.CANCELLED) return current;

    const nextStageResults = { ...current.stageResults };
    const stageKey = this._stageToResultKey(stageName);
    if (stageKey && nextStageResults[stageKey]?.status === STAGE_STATUSES.RUNNING) {
      nextStageResults[stageKey] = {
        ...nextStageResults[stageKey],
        status: STAGE_STATUSES.SKIPPED,
        completedAt: new Date().toISOString(),
        error: reason
      };
    }

    const finalState = this._transition(
      executionId,
      EXECUTION_STATES.CANCELLED,
      {
        activeLock: false,
        completedAt: new Date().toISOString(),
        stageResults: this._markRemainingStagesSkipped(nextStageResults),
        transparency: {
          ...current.transparency,
          activeModule: null,
          currentAction: 'Cancelled',
          stopReason: reason
        }
      },
      createLogEntry({
        stage: stageName || STAGE_NAMES.ORCHESTRATOR,
        action: 'Pipeline execution cancelled',
        status: 'cancelled',
        details: reason
      })
    );
    this.eventBus.emit(executionId, 'done', { executionStatus: EXECUTION_STATES.CANCELLED });
    return finalState;
  }

  _stageToResultKey(stageName) {
    if (stageName === STAGE_NAMES.DISCOVERY) return 'discovery';
    if (stageName === STAGE_NAMES.ANALYSIS) return 'analysis';
    if (stageName === STAGE_NAMES.GAP_ANALYSIS) return 'gapAnalysis';
    if (stageName === STAGE_NAMES.FINAL_VALIDATION) return 'finalValidation';
    return null;
  }

  _handleStageFailure(executionId, stageName, error) {
    const current = this.getState(executionId);
    if (!current) return null;
    const classified = classifyErrorRecoverability(error);
    const timestamp = new Date().toISOString();
    const errorDetails = {
      stage: stageName,
      code: classified.code,
      message: classified.message,
      recoverable: classified.recoverable,
      timestamp
    };

    const nextStageResults = { ...current.stageResults };
    const key = this._stageToResultKey(stageName);
    if (key && nextStageResults[key]) {
      nextStageResults[key] = {
        ...nextStageResults[key],
        status: STAGE_STATUSES.FAILED,
        completedAt: timestamp,
        error: classified.message
      };
    }

    const failedState = this._transition(
      executionId,
      EXECUTION_STATES.FAILED,
      {
        activeLock: false,
        failedStage: stageName,
        errorDetails,
        completedAt: timestamp,
        stageResults: nextStageResults,
        transparency: {
          ...current.transparency,
          activeModule: stageName,
          currentAction: `Stopped at ${stageName} due to failure`,
          stopReason: classified.message
        }
      },
      createLogEntry({
        stage: stageName,
        action: `Stage ${stageName} failed`,
        status: 'failed',
        details: classified.recoverable ? 'Recoverable failure — eligible for stage retry.' : 'Non-recoverable failure.',
        errorDetails
      })
    );

    this.eventBus.emit(executionId, 'done', { executionStatus: EXECUTION_STATES.FAILED });
    return failedState;
  }

  /**
   * Starts a new orchestration execution.
   * Returns immediately after starting background execution if async=true, or awaits completion when run() is awaited.
   */
  startExecution({
    executionId,
    projectId,
    researchTopic,
    researchQuestion = '',
    preferences = {},
    maxRetries = 2,
    autoRetry = false
  } = {}) {
    const resolvedId = executionId || `exec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const existing = this.getState(resolvedId);
    if (existing && existing.activeLock) {
      throw new DuplicateExecutionError(resolvedId);
    }

    const initialState = createInitialOrchestrationState({
      executionId: resolvedId,
      projectId,
      researchTopic,
      researchQuestion,
      preferences,
      maxRetries
    });

    this.executions.set(resolvedId, initialState);

    // Synchronous lock before any async yield to prevent duplicate concurrent runs
    const lockedState = this._transition(
      resolvedId,
      EXECUTION_STATES.INITIALIZING,
      {
        activeLock: true,
        startedAt: new Date().toISOString(),
        currentStage: STAGE_NAMES.INITIALIZATION,
        transparency: {
          activeModule: 'Orchestrator Initialization',
          currentAction: 'Validating research topic and initializing execution state.',
          inputBeingProcessed: researchTopic || '(empty topic)',
          previousModuleSucceeded: null,
          nextModuleReason: 'Validating input parameters before launching Module 1 Discovery Agent.',
          stopReason: null
        }
      },
      createLogEntry({
        stage: STAGE_NAMES.INITIALIZATION,
        action: 'Orchestration execution initialized',
        status: 'started',
        details: `Topic: "${String(researchTopic || '').trim()}"`
      })
    );

    // Validate request synchronously
    const reqValidation = validateOrchestrationRequest({ researchTopic, preferences });
    if (!reqValidation.valid) {
      const err = new Error(reqValidation.errors.join(' '));
      err.code = 'INVALID_INPUT';
      err.recoverable = false;
      this._handleStageFailure(resolvedId, STAGE_NAMES.INITIALIZATION, err);
      const donePromise = Promise.resolve(this.getState(resolvedId));
      return { executionId: resolvedId, state: this.getState(resolvedId), completion: donePromise };
    }

    const runPromise = this._runPipelineFromStage(resolvedId, STAGE_NAMES.DISCOVERY, { autoRetry })
      .finally(() => {
        this.runningPromises.delete(resolvedId);
      });

    this.runningPromises.set(resolvedId, runPromise);

    return {
      executionId: resolvedId,
      state: lockedState,
      completion: runPromise
    };
  }

  async startExecutionAndWait(params) {
    const { completion } = this.startExecution(params);
    return completion;
  }

  /**
   * Cancels an execution cleanly.
   */
  cancelExecution(executionId) {
    const state = this.getState(executionId);
    if (!state) {
      throw new OrchestrationExecutionNotFoundError(executionId);
    }

    if (state.executionStatus === EXECUTION_STATES.COMPLETED || state.executionStatus === EXECUTION_STATES.CANCELLED) {
      return state;
    }

    if (!state.activeLock) {
      return this._finalizeCancelled(executionId, state.currentStage, 'Cancelled before stage completion.');
    }

    const updated = this._saveAndEmit(
      {
        ...state,
        cancellationRequested: true,
        transparency: {
          ...state.transparency,
          currentAction: 'Cancellation requested — halting at safe boundary...'
        }
      },
      createLogEntry({
        stage: state.currentStage,
        action: 'Cancellation requested',
        status: 'warning',
        details: 'Waiting for current operation boundary to halt downstream stages.'
      })
    );

    return updated;
  }

  /**
   * Retries/resumes a FAILED or INTERRUPTED execution from its safe checkpoint without rerunning completed upstream stages.
   */
  retryExecution(executionId, { autoRetry = false } = {}) {
    return this.resumeExecution(executionId, { autoRetry });
  }

  resumeExecution(executionId, { autoRetry = false } = {}) {
    const state = this.getState(executionId);
    if (!state) {
      throw new OrchestrationExecutionNotFoundError(executionId);
    }
    if (state.activeLock) {
      throw new DuplicateExecutionError(executionId);
    }

    const decision = decideRetryOrResume(state);
    if (!decision.allowed) {
      const err = new Error(decision.reason);
      err.code = state.executionStatus === EXECUTION_STATES.FAILED && state.retryCount >= state.maxRetries
        ? 'MAX_RETRIES_EXCEEDED'
        : 'RETRY_NOT_ALLOWED';
      err.recoverable = false;
      throw err;
    }

    const resumeStage = decision.resumeStage;
    const isInterruptionResume = Boolean(decision.isInterruptionResume);
    const nextRetryCount = isInterruptionResume ? state.retryCount : state.retryCount + 1;

    // Acquire lock synchronously
    const prepped = this._saveAndEmit(
      {
        ...state,
        activeLock: true,
        retryCount: nextRetryCount,
        completedAt: null,
        errorDetails: null,
        cancellationRequested: false
      },
      createLogEntry({
        stage: resumeStage,
        action: isInterruptionResume
          ? `Resuming interrupted pipeline from checkpoint (${resumeStage})`
          : `Resuming pipeline from failed stage (${resumeStage})`,
        status: 'started',
        details: decision.reason
      })
    );

    const runPromise = this._runPipelineFromStage(prepped.executionId, resumeStage, { autoRetry })
      .finally(() => {
        this.runningPromises.delete(prepped.executionId);
      });

    this.runningPromises.set(prepped.executionId, runPromise);
    return {
      executionId: prepped.executionId,
      state: this.getState(prepped.executionId),
      completion: runPromise
    };
  }

  async retryExecutionAndWait(executionId, options = {}) {
    const { completion } = this.retryExecution(executionId, options);
    return completion;
  }

  async resumeExecutionAndWait(executionId, options = {}) {
    const { completion } = this.resumeExecution(executionId, options);
    return completion;
  }

  /**
   * Core deterministic execution loop starting at the specified stage.
   */
  async _runPipelineFromStage(executionId, startStage, { autoRetry = false } = {}) {
    let stageToRun = startStage;

    while (stageToRun) {
      const state = this.getState(executionId);
      if (!state) return null;

      if (state.cancellationRequested) {
        return this._finalizeCancelled(executionId, stageToRun);
      }

      if (stageToRun === STAGE_NAMES.DISCOVERY) {
        const outcome = await this._executeDiscoveryStage(executionId);
        if (outcome.halted) {
          if (outcome.retryable && autoRetry && this.getState(executionId).retryCount < this.getState(executionId).maxRetries) {
            const cur = this.getState(executionId);
            this._saveAndEmit(
              { ...cur, retryCount: cur.retryCount + 1, errorDetails: null },
              createLogEntry({
                stage: STAGE_NAMES.DISCOVERY,
                action: `Auto-retrying Discovery (attempt ${cur.retryCount + 1}/${cur.maxRetries})`,
                status: 'warning',
                details: outcome.reason
              })
            );
            stageToRun = STAGE_NAMES.DISCOVERY;
            continue;
          }
          return this.getState(executionId);
        }
        stageToRun = outcome.nextStage;
      } else if (stageToRun === STAGE_NAMES.ANALYSIS) {
        const outcome = await this._executeAnalysisStage(executionId);
        if (outcome.halted) {
          if (outcome.retryable && autoRetry && this.getState(executionId).retryCount < this.getState(executionId).maxRetries) {
            const cur = this.getState(executionId);
            this._saveAndEmit(
              { ...cur, retryCount: cur.retryCount + 1, errorDetails: null },
              createLogEntry({
                stage: STAGE_NAMES.ANALYSIS,
                action: `Auto-retrying Analysis (attempt ${cur.retryCount + 1}/${cur.maxRetries})`,
                status: 'warning',
                details: outcome.reason
              })
            );
            stageToRun = STAGE_NAMES.ANALYSIS;
            continue;
          }
          return this.getState(executionId);
        }
        stageToRun = outcome.nextStage;
      } else if (stageToRun === STAGE_NAMES.GAP_ANALYSIS) {
        const outcome = await this._executeGapAnalysisStage(executionId);
        if (outcome.halted) {
          if (outcome.retryable && autoRetry && this.getState(executionId).retryCount < this.getState(executionId).maxRetries) {
            const cur = this.getState(executionId);
            this._saveAndEmit(
              { ...cur, retryCount: cur.retryCount + 1, errorDetails: null },
              createLogEntry({
                stage: STAGE_NAMES.GAP_ANALYSIS,
                action: `Auto-retrying Gap Analysis (attempt ${cur.retryCount + 1}/${cur.maxRetries})`,
                status: 'warning',
                details: outcome.reason
              })
            );
            stageToRun = STAGE_NAMES.GAP_ANALYSIS;
            continue;
          }
          return this.getState(executionId);
        }
        stageToRun = outcome.nextStage || null;
      } else if (stageToRun === STAGE_NAMES.FINAL_VALIDATION) {
        await this._executeFinalValidationStage(executionId);
        stageToRun = null;
      } else {
        stageToRun = null;
      }
    }

    return this.getState(executionId);
  }

  /**
   * NODE 1: DISCOVERY AGENT
   */
  async _executeDiscoveryStage(executionId) {
    let state = this.getState(executionId);
    const startedAt = new Date().toISOString();
    const attempts = (state.stageResults.discovery.attempts || 0) + 1;

    state = this._transition(
      executionId,
      EXECUTION_STATES.DISCOVERY_RUNNING,
      {
        currentStage: STAGE_NAMES.DISCOVERY,
        failedStage: null,
        stageResults: {
          ...state.stageResults,
          discovery: {
            ...state.stageResults.discovery,
            status: STAGE_STATUSES.RUNNING,
            startedAt,
            attempts,
            error: null
          }
        },
        transparency: {
          activeModule: 'Module 1: Discovery Agent',
          currentAction: 'Expanding search query, querying academic providers, deduplicating, and ranking papers.',
          inputBeingProcessed: `Topic: "${state.researchTopic}"${state.researchQuestion ? ` | Question: "${state.researchQuestion}"` : ''}`,
          previousModuleSucceeded: true,
          nextModuleReason: 'Discovery will produce Output 1 for Module 2 Paper Analysis.',
          stopReason: null
        }
      },
      createLogEntry({
        stage: STAGE_NAMES.DISCOVERY,
        action: 'Started federated academic paper discovery',
        status: 'running',
        details: `Attempt #${attempts} across ${(state.preferences.preferredSources || []).join(', ')}`
      })
    );

    try {
      const searchResult = await this.adapters.searchPapers({
        topic: state.researchTopic,
        question: state.researchQuestion,
        ...state.preferences
      });

      if (this.getState(executionId)?.cancellationRequested) {
        this._finalizeCancelled(executionId, STAGE_NAMES.DISCOVERY);
        return { halted: true, retryable: false, reason: 'Cancelled' };
      }

      const output1 = searchResult?.output1 || null;
      if (output1 && state.projectId && !output1.project_id) {
        output1.project_id = state.projectId;
      }

      state = this._transition(
        executionId,
        EXECUTION_STATES.DISCOVERY_VALIDATION,
        {
          output1,
          projectId: output1?.project_id || state.projectId,
          transparency: {
            ...this.getState(executionId).transparency,
            currentAction: 'Validating Output 1 JSON schema and paper count.'
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.DISCOVERY,
          action: 'Validating Output 1 JSON',
          status: 'info',
          details: `Retrieved ${output1?.papers?.length || 0} candidate paper(s).`
        })
      );

      const validation = validateDiscoveryOutput(output1);
      const decision = decideNextActionAfterDiscovery(this.getState(executionId), validation);

      if (decision.action === DECISION_ACTIONS.CANCEL) {
        this._finalizeCancelled(executionId, STAGE_NAMES.DISCOVERY);
        return { halted: true, retryable: false, reason: decision.reason };
      }

      if (decision.action === DECISION_ACTIONS.HALT_NO_PAPERS || decision.action === DECISION_ACTIONS.FAIL) {
        const err = new Error(decision.reason);
        err.code = decision.code || 'DISCOVERY_FAILED';
        err.recoverable = false;
        this._handleStageFailure(executionId, STAGE_NAMES.DISCOVERY, err);
        return { halted: true, retryable: false, reason: decision.reason };
      }

      const completedAt = new Date().toISOString();
      const cur = this.getState(executionId);
      this._saveAndEmit(
        {
          ...cur,
          stageResults: {
            ...cur.stageResults,
            discovery: {
              ...cur.stageResults.discovery,
              status: STAGE_STATUSES.COMPLETED,
              completedAt,
              paperCount: validation.paperCount,
              summary: `Discovered, deduplicated, and ranked ${validation.paperCount} paper(s).`
            }
          },
          transparency: {
            ...cur.transparency,
            previousModuleSucceeded: true,
            nextModuleReason: decision.reason
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.DISCOVERY,
          action: 'Output 1 validated',
          status: 'completed',
          details: decision.reason
        })
      );

      return { halted: false, nextStage: STAGE_NAMES.ANALYSIS };
    } catch (err) {
      this._handleStageFailure(executionId, STAGE_NAMES.DISCOVERY, err);
      const latest = this.getState(executionId);
      return {
        halted: true,
        retryable: Boolean(latest?.errorDetails?.recoverable),
        reason: err.message
      };
    }
  }

  /**
   * NODE 2: ANALYSIS AGENT
   */
  async _executeAnalysisStage(executionId) {
    let state = this.getState(executionId);
    const startedAt = new Date().toISOString();
    const attempts = (state.stageResults.analysis.attempts || 0) + 1;

    // Verify preserved Output 1 before running
    const inputCheck = validateDiscoveryOutput(state.output1);
    if (!inputCheck.valid || (state.output1?.papers?.length || 0) === 0) {
      const err = new Error(`Invalid or empty Output 1 input for Analysis: ${inputCheck.errors.join(' ')}`);
      err.code = 'SCHEMA_VALIDATION_ERROR';
      err.recoverable = false;
      this._handleStageFailure(executionId, STAGE_NAMES.ANALYSIS, err);
      return { halted: true, retryable: false, reason: err.message };
    }

    state = this._transition(
      executionId,
      EXECUTION_STATES.ANALYSIS_RUNNING,
      {
        currentStage: STAGE_NAMES.ANALYSIS,
        failedStage: null,
        stageResults: {
          ...state.stageResults,
          analysis: {
            ...state.stageResults.analysis,
            status: STAGE_STATUSES.RUNNING,
            startedAt,
            attempts,
            error: null
          }
        },
        transparency: {
          activeModule: 'Module 2: Analysis Agent',
          currentAction: `Retrieving open-access PDFs and extracting grounded findings across ${state.output1.papers.length} paper(s).`,
          inputBeingProcessed: `Output 1 (${state.output1.papers.length} papers, project ${state.output1.project_id})`,
          previousModuleSucceeded: true,
          nextModuleReason: 'Analysis will produce validated Output 2 for Module 3 Research Gap Identification.',
          stopReason: null
        }
      },
      createLogEntry({
        stage: STAGE_NAMES.ANALYSIS,
        action: 'Started paper analysis & PDF grounding',
        status: 'running',
        details: `Processing ${state.output1.papers.length} paper(s) from Output 1.`
      })
    );

    try {
      const papers = state.output1.papers;
      const customInstructions = state.preferences?.customInstructions || '';
      const analyses = [];
      const pdfFailures = [];

      for (const rawPaper of papers) {
        if (this.getState(executionId)?.cancellationRequested) {
          this._finalizeCancelled(executionId, STAGE_NAMES.ANALYSIS);
          return { halted: true, retryable: false, reason: 'Cancelled' };
        }

        const paper = { ...rawPaper };
        try {
          const pdfRes = await this.adapters.retrievePdf(paper);
          if (pdfRes && pdfRes.retrieved) {
            paper.pages = pdfRes.pages;
            paper.fullText = pdfRes.fullText;
            paper.document_status = 'full_text';
          } else if (pdfRes && (pdfRes.extractionStatus === 'extraction_failed' || pdfRes.extractionStatus === 'scanned_pdf')) {
            paper.extraction_status = pdfRes.extractionStatus;
            paper.extraction_error = pdfRes.reason || pdfRes.error || 'PDF extraction failed.';
            paper.retrieval_note = paper.extraction_error;
            pdfFailures.push({
              paper_id: paper.paper_id,
              title: paper.title,
              status: pdfRes.extractionStatus,
              reason: paper.extraction_error
            });
          } else if (pdfRes && pdfRes.reason) {
            paper.retrieval_note = pdfRes.reason;
          }
        } catch (pdfErr) {
          // Record individual PDF failure and continue using abstract fallback if permitted
          paper.extraction_status = 'extraction_failed';
          paper.extraction_error = pdfErr.message || 'PDF retrieval/parsing failed.';
          paper.retrieval_note = paper.extraction_error;
          pdfFailures.push({
            paper_id: paper.paper_id,
            title: paper.title,
            status: 'extraction_failed',
            reason: paper.extraction_error
          });
        }

        const analyzed = this.adapters.analyzePaper(paper, customInstructions);
        analyses.push(analyzed);
      }

      if (pdfFailures.length > 0) {
        this._saveAndEmit(
          this.getState(executionId),
          createLogEntry({
            stage: STAGE_NAMES.ANALYSIS,
            action: `Recorded ${pdfFailures.length} individual PDF extraction failure(s)`,
            status: 'warning',
            details: `Continued with abstract fallback where metadata permitted (${pdfFailures.map(f => f.paper_id).join(', ')}).`
          })
        );
      }

      if (this.getState(executionId)?.cancellationRequested) {
        this._finalizeCancelled(executionId, STAGE_NAMES.ANALYSIS);
        return { halted: true, retryable: false, reason: 'Cancelled' };
      }

      const synthesis = this.adapters.synthesizeCrossPaper(analyses, state.output1.research_topic);
      const output2 = this.adapters.buildOutput2(state.output1, analyses, synthesis);

      state = this._transition(
        executionId,
        EXECUTION_STATES.ANALYSIS_VALIDATION,
        {
          output2,
          transparency: {
            ...this.getState(executionId).transparency,
            currentAction: 'Validating Output 2 JSON schema and checking corpus evidence sufficiency.'
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.ANALYSIS,
          action: 'Validating Output 2 JSON',
          status: 'info',
          details: `Compiled ${analyses.length} paper analyses (${output2?.analysis_metadata?.full_text_count || 0} full-text).`
        })
      );

      const validation = validateAnalysisOutput(output2);
      const decision = decideNextActionAfterAnalysis(this.getState(executionId), validation);

      if (decision.action === DECISION_ACTIONS.CANCEL) {
        this._finalizeCancelled(executionId, STAGE_NAMES.ANALYSIS);
        return { halted: true, retryable: false, reason: decision.reason };
      }

      if (decision.action === DECISION_ACTIONS.FAIL) {
        const err = new Error(decision.reason);
        err.code = decision.code || 'ANALYSIS_FAILED';
        err.recoverable = false;
        this._handleStageFailure(executionId, STAGE_NAMES.ANALYSIS, err);
        return { halted: true, retryable: false, reason: decision.reason };
      }

      const completedAt = new Date().toISOString();
      const cur = this.getState(executionId);
      const fullTextCount = analyses.filter(a => a.document_status === 'full_text').length;

      this._saveAndEmit(
        {
          ...cur,
          stageResults: {
            ...cur.stageResults,
            analysis: {
              ...cur.stageResults.analysis,
              status: STAGE_STATUSES.COMPLETED,
              completedAt,
              analyzedCount: analyses.length,
              fullTextCount,
              pdfFailures,
              summary: `Analyzed ${analyses.length} paper(s) (${fullTextCount} full-text, ${pdfFailures.length} PDF extraction fallback(s)).`
            }
          },
          transparency: {
            ...cur.transparency,
            previousModuleSucceeded: true,
            nextModuleReason: decision.reason
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.ANALYSIS,
          action: 'Output 2 validated',
          status: 'completed',
          details: decision.reason
        })
      );

      return { halted: false, nextStage: STAGE_NAMES.GAP_ANALYSIS };
    } catch (err) {
      this._handleStageFailure(executionId, STAGE_NAMES.ANALYSIS, err);
      const latest = this.getState(executionId);
      return {
        halted: true,
        retryable: Boolean(latest?.errorDetails?.recoverable),
        reason: err.message
      };
    }
  }

  /**
   * NODE 3: RESEARCH GAP AGENT + FINAL VALIDATION
   */
  async _executeGapAnalysisStage(executionId) {
    let state = this.getState(executionId);
    const startedAt = new Date().toISOString();
    const attempts = (state.stageResults.gapAnalysis.attempts || 0) + 1;

    const inputCheck = validateAnalysisOutput(state.output2);
    if (!inputCheck.valid) {
      const err = new Error(`Invalid Output 2 input for Gap Analysis: ${inputCheck.errors.join(' ')}`);
      err.code = 'SCHEMA_VALIDATION_ERROR';
      err.recoverable = false;
      this._handleStageFailure(executionId, STAGE_NAMES.GAP_ANALYSIS, err);
      return { halted: true, retryable: false, reason: err.message };
    }

    state = this._transition(
      executionId,
      EXECUTION_STATES.GAP_ANALYSIS_RUNNING,
      {
        currentStage: STAGE_NAMES.GAP_ANALYSIS,
        failedStage: null,
        stageResults: {
          ...state.stageResults,
          gapAnalysis: {
            ...state.stageResults.gapAnalysis,
            status: STAGE_STATUSES.RUNNING,
            startedAt,
            attempts,
            error: null
          }
        },
        transparency: {
          activeModule: 'Module 3: Research Gap Agent',
          currentAction: 'Running evidence sufficiency check, TF-IDF cosine clustering, tension detection, and Output 3 report synthesis.',
          inputBeingProcessed: `Output 2 (${state.output2.analyses.length} analyzed papers)`,
          previousModuleSucceeded: true,
          nextModuleReason: 'Final validation will verify Output 3 schema and completeness before marking completed.',
          stopReason: null
        }
      },
      createLogEntry({
        stage: STAGE_NAMES.GAP_ANALYSIS,
        action: 'Started evidence-grounded research gap synthesis',
        status: 'running',
        details: `Processing ${state.output2.analyses.length} paper analyses.`
      })
    );

    try {
      const output3 = await this.adapters.runGapAnalysis(state.output2, state.preferences);

      if (this.getState(executionId)?.cancellationRequested) {
        this._finalizeCancelled(executionId, STAGE_NAMES.GAP_ANALYSIS);
        return { halted: true, retryable: false, reason: 'Cancelled' };
      }

      const gapCompletedAt = new Date().toISOString();
      const gapCount = output3?.candidateGaps?.length ?? output3?.finalReport?.candidate_research_gaps?.length ?? 0;
      const sufficiency = output3?.evidenceSufficiency || output3?.finalReport?.evidence_sufficiency || null;

      state = this._transition(
        executionId,
        EXECUTION_STATES.FINAL_VALIDATION,
        {
          currentStage: STAGE_NAMES.FINAL_VALIDATION,
          output3,
          stageResults: {
            ...this.getState(executionId).stageResults,
            gapAnalysis: {
              ...this.getState(executionId).stageResults.gapAnalysis,
              status: STAGE_STATUSES.COMPLETED,
              completedAt: gapCompletedAt,
              gapCount,
              isSufficient: sufficiency ? Boolean(sufficiency.is_sufficient) : null,
              sufficiencyLevel: sufficiency?.sufficiency_level || null,
              summary: sufficiency && !sufficiency.is_sufficient
                ? `Sufficiency gate halted gap fabrication (${sufficiency.sufficiency_level}): 0 gaps fabricated.`
                : `Formulated ${gapCount} evidence-graded research gap(s)/opportunity(ies).`
            },
            finalValidation: {
              ...this.getState(executionId).stageResults.finalValidation,
              status: STAGE_STATUSES.RUNNING,
              startedAt: gapCompletedAt
            }
          },
          transparency: {
            ...this.getState(executionId).transparency,
            activeModule: 'Final Output 3 Validation Gate',
            currentAction: 'Validating Output 3 report schema and empirical traceability.'
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.GAP_ANALYSIS,
          action: 'Gap synthesis produced Output 3',
          status: 'completed',
          details: sufficiency && !sufficiency.is_sufficient
            ? `Insufficient evidence (${sufficiency.sufficiency_level}): produced honest empty-gap Output 3 report.`
            : `Synthesized ${gapCount} gap(s)/opportunity(ies).`
        })
      );

      await this._executeFinalValidationStage(executionId);
      return { halted: false, nextStage: null };
    } catch (err) {
      this._handleStageFailure(executionId, STAGE_NAMES.GAP_ANALYSIS, err);
      const latest = this.getState(executionId);
      return {
        halted: true,
        retryable: Boolean(latest?.errorDetails?.recoverable),
        reason: err.message
      };
    }
  }

  async _executeFinalValidationStage(executionId) {
    let curState = this.getState(executionId);
    if (!curState) return null;

    // If resumed directly into FINAL_VALIDATION from INTERRUPTED, transition cleanly first
    if (curState.executionStatus === EXECUTION_STATES.INTERRUPTED || curState.executionStatus === EXECUTION_STATES.FAILED) {
      curState = this._transition(
        executionId,
        EXECUTION_STATES.FINAL_VALIDATION,
        {
          currentStage: STAGE_NAMES.FINAL_VALIDATION,
          failedStage: null,
          stageResults: {
            ...curState.stageResults,
            finalValidation: {
              ...(curState.stageResults?.finalValidation || {}),
              status: STAGE_STATUSES.RUNNING,
              startedAt: curState.stageResults?.finalValidation?.startedAt || new Date().toISOString(),
              error: null
            }
          },
          transparency: {
            ...curState.transparency,
            activeModule: 'Final Output 3 Validation Gate',
            currentAction: 'Resuming validation of preserved Output 3 report schema and empirical traceability.'
          }
        },
        createLogEntry({
          stage: STAGE_NAMES.FINAL_VALIDATION,
          action: 'Validating Output 3 report',
          status: 'running',
          details: 'Checking schema_version 3.0.0 and structural completeness.'
        })
      );
    }

    const o3Check = validateOutput3Report(curState.output3?.finalReport);
    const decision = decideNextActionAfterGapAnalysis(this.getState(executionId), o3Check);

    if (decision.action === DECISION_ACTIONS.CANCEL) {
      this._finalizeCancelled(executionId, STAGE_NAMES.FINAL_VALIDATION);
      return { halted: true, retryable: false, reason: decision.reason };
    }

    if (decision.action === DECISION_ACTIONS.FAIL) {
      const err = new Error(decision.reason);
      err.code = decision.code || 'OUTPUT3_VALIDATION_FAILED';
      err.recoverable = false;
      this._handleStageFailure(executionId, STAGE_NAMES.FINAL_VALIDATION, err);
      return { halted: true, retryable: false, reason: decision.reason };
    }

    const completedAt = new Date().toISOString();
    const cur = this.getState(executionId);

    this._transition(
      executionId,
      EXECUTION_STATES.COMPLETED,
      {
        activeLock: false,
        currentStage: STAGE_NAMES.ORCHESTRATOR,
        completedAt,
        stageResults: {
          ...cur.stageResults,
          finalValidation: {
            status: STAGE_STATUSES.COMPLETED,
            startedAt: cur.stageResults.finalValidation.startedAt,
            completedAt,
            valid: true,
            summary: decision.reason
          }
        },
        transparency: {
          activeModule: null,
          currentAction: 'Pipeline completed successfully.',
          inputBeingProcessed: null,
          previousModuleSucceeded: true,
          nextModuleReason: decision.reason,
          stopReason: null
        }
      },
      createLogEntry({
        stage: STAGE_NAMES.FINAL_VALIDATION,
        action: 'Output 3 validated — pipeline completed',
        status: 'completed',
        details: decision.reason
      })
    );

    this.eventBus.emit(executionId, 'done', { executionStatus: EXECUTION_STATES.COMPLETED });
    return { halted: false, nextStage: null };
  }
}

export default ResearchOrchestrator;
