/**
 * ResearchScholar AI – Orchestration Structured Logger & Event Dispatcher
 * Records stage-level audit logs and notifies SSE / UI subscribers in real time.
 */

export function createLogEntry({
  stage,
  action,
  status = 'info',
  details = null,
  errorDetails = null
}) {
  return {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    stage: stage || 'ORCHESTRATOR',
    action: action || '',
    status,
    details,
    errorDetails: errorDetails || null
  };
}

export class OrchestrationEventBus {
  constructor() {
    this.listeners = new Map();
  }

  subscribe(executionId, callback) {
    if (!executionId || typeof callback !== 'function') return () => {};
    if (!this.listeners.has(executionId)) {
      this.listeners.set(executionId, new Set());
    }
    const set = this.listeners.get(executionId);
    set.add(callback);
    return () => {
      set.delete(callback);
      if (set.size === 0) {
        this.listeners.delete(executionId);
      }
    };
  }

  emit(executionId, eventType, payload) {
    const set = this.listeners.get(executionId);
    if (!set || set.size === 0) return;
    const event = {
      type: eventType,
      executionId,
      timestamp: new Date().toISOString(),
      payload
    };
    for (const cb of set) {
      try {
        cb(event);
      } catch (err) {
        // Isolate subscriber errors from orchestration execution
      }
    }
  }
}
