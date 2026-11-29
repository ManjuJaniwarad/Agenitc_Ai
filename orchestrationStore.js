/**
 * ResearchScholar AI – File-Backed Atomic Orchestration Store
 *
 * Persists orchestration execution state, stage outputs (Output 1/2/3), and structured logs
 * to disk using atomic temporary-file writes and strict path-confinement validation.
 * Zero external database or third-party framework dependencies.
 */

import fs from 'fs';
import path from 'path';

export const DEFAULT_ORCHESTRATION_STORE_DIR = path.resolve(process.cwd(), '.data', 'orchestrations');

export function sanitizePersistedExecutionId(rawId) {
  if (!rawId || typeof rawId !== 'string') return null;
  const cleaned = rawId.trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleaned)) return null;
  return cleaned;
}

export class OrchestrationFileStore {
  constructor(baseDir = DEFAULT_ORCHESTRATION_STORE_DIR) {
    this.baseDir = path.resolve(baseDir || DEFAULT_ORCHESTRATION_STORE_DIR);
  }

  ensureDirSync() {
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  resolveRecordPath(executionId) {
    const cleanId = sanitizePersistedExecutionId(executionId);
    if (!cleanId) {
      throw new Error(`Invalid orchestration executionId for storage: "${executionId}"`);
    }
    const resolvedPath = path.resolve(this.baseDir, `${cleanId}.json`);
    if (!resolvedPath.startsWith(this.baseDir + path.sep)) {
      throw new Error('Path traversal rejected for orchestration store.');
    }
    return resolvedPath;
  }

  _serializeState(state) {
    if (!state || typeof state !== 'object') {
      throw new Error('Cannot persist empty orchestration state.');
    }
    // Strip any transient non-JSON values if present
    return JSON.stringify(state, null, 2);
  }

  saveSync(state) {
    const targetPath = this.resolveRecordPath(state?.executionId);
    this.ensureDirSync();
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = this._serializeState(state);
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
    return targetPath;
  }

  loadSync(executionId) {
    const targetPath = this.resolveRecordPath(executionId);
    if (!fs.existsSync(targetPath)) return null;
    const raw = fs.readFileSync(targetPath, 'utf8');
    return JSON.parse(raw);
  }

  loadAllSync() {
    if (!fs.existsSync(this.baseDir)) return [];
    const entries = fs.readdirSync(this.baseDir, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const execId = entry.name.slice(0, -5);
      if (!sanitizePersistedExecutionId(execId)) continue;
      try {
        const recordPath = this.resolveRecordPath(execId);
        const raw = fs.readFileSync(recordPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.executionId) {
          records.push(parsed);
        }
      } catch (err) {
        console.warn(`[OrchestrationStore] Skipping unreadable execution record "${entry.name}": ${err.message}`);
      }
    }
    records.sort((a, b) => {
      const timeA = Date.parse(a.updatedAt || a.completedAt || a.startedAt || 0) || 0;
      const timeB = Date.parse(b.updatedAt || b.completedAt || b.startedAt || 0) || 0;
      return timeB - timeA;
    });
    return records;
  }

  deleteSync(executionId) {
    const targetPath = this.resolveRecordPath(executionId);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      return true;
    }
    return false;
  }
}

export default OrchestrationFileStore;
