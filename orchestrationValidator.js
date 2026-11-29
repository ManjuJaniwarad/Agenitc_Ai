/**
 * ResearchScholar AI – Orchestration Input & Schema Validators
 * Reuses existing Module 1, Module 2, and Module 3 schema validation rules.
 */

import { validateModule2Schema } from '../utils/academicSearchEngine.js';
import { validateOutput1Payload, validateModule3Schema } from '../utils/paperAnalysisEngine.js';
import { validateOutput2Payload } from '../utils/researchGapEngine.js';

export function validateOrchestrationRequest({ researchTopic, preferences = {} } = {}) {
  const errors = [];
  if (!researchTopic || typeof researchTopic !== 'string' || researchTopic.trim().length < 2) {
    errors.push('researchTopic must be a non-empty string of at least 2 characters.');
  }

  if (preferences && typeof preferences !== 'object') {
    errors.push('preferences must be an object when provided.');
  } else if (preferences) {
    if (
      preferences.papersRequired !== undefined &&
      (typeof preferences.papersRequired !== 'number' || preferences.papersRequired < 1 || preferences.papersRequired > 25)
    ) {
      errors.push('preferences.papersRequired must be a number between 1 and 25.');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export function validateDiscoveryOutput(output1) {
  const schemaCheck = validateModule2Schema(output1);
  const ingestCheck = validateOutput1Payload(output1);

  const errors = Array.from(new Set([...(schemaCheck.errors || []), ...(ingestCheck.errors || [])]));
  return {
    valid: schemaCheck.valid && ingestCheck.valid,
    errors,
    warnings: schemaCheck.warnings || [],
    paperCount: Array.isArray(output1?.papers) ? output1.papers.length : 0
  };
}

export function validateAnalysisOutput(output2) {
  const m3SchemaCheck = validateModule3Schema(output2);
  const gapIngestCheck = validateOutput2Payload(output2);

  const errors = Array.from(new Set([...(m3SchemaCheck.errors || []), ...(gapIngestCheck.errors || [])]));
  return {
    valid: m3SchemaCheck.valid && gapIngestCheck.valid,
    errors,
    analysisCount: Array.isArray(output2?.analyses) ? output2.analyses.length : 0,
    coverage: gapIngestCheck.coverage || null
  };
}

export function validateOutput3Report(report) {
  const errors = [];
  if (!report || typeof report !== 'object') {
    return { valid: false, errors: ['Output 3 finalReport must be a non-null JSON object.'] };
  }
  if (report.schema_version !== '3.0.0') {
    errors.push(`Invalid Output 3 schema_version: expected "3.0.0", got "${report.schema_version || 'undefined'}".`);
  }
  if (!report.project_id) {
    errors.push('Output 3 missing "project_id".');
  }
  if (!report.research_topic) {
    errors.push('Output 3 missing "research_topic".');
  }
  if (!Array.isArray(report.papers_analysed)) {
    errors.push('Output 3 missing "papers_analysed" array.');
  }
  if (!report.comparative_findings || typeof report.comparative_findings !== 'object') {
    errors.push('Output 3 missing "comparative_findings" object.');
  }
  if (!report.evidence_sufficiency || typeof report.evidence_sufficiency !== 'object') {
    errors.push('Output 3 missing "evidence_sufficiency" object.');
  }
  if (!Array.isArray(report.candidate_research_gaps)) {
    errors.push('Output 3 missing "candidate_research_gaps" array.');
  }
  if (!Array.isArray(report.references)) {
    errors.push('Output 3 missing "references" array.');
  }
  if (typeof report.executive_summary !== 'string' || !report.executive_summary.trim()) {
    errors.push('Output 3 missing "executive_summary".');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
