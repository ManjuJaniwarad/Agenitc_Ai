/**
 * ResearchScholar AI - Genuine OOXML (.docx) & Academic Vector (.pdf) Report Export Engine
 *
 * Consumes buildAcademicReportDocumentModel() from academicReportFormatter.js so that
 * on-screen display, Markdown, DOCX, and PDF maintain identical 10-section academic structure,
 * forest-green (#123D32 / #176B50) visual identity, evidence tables, IEEE references,
 * and honest unreviewed-claim disclosure without altering Output 3 schemas.
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  ShadingType,
  PageBreak,
  Header,
  Footer,
  PageNumber,
  TableOfContents,
  VerticalAlign,
  TableLayoutType
} from 'docx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { buildAcademicReportDocumentModel } from './academicReportFormatter.js';

const THEME = {
  forestDark: '123D32',
  emeraldMid: '176B50',
  softMint: 'E8F1EA',
  tintPaper: 'F7FAF8',
  borderGreen: 'D1DFD6',
  borderLight: 'D9E2DD',
  inkPrimary: '1A2822',
  inkMuted: '4A5D54',
  amberBg: 'FEF9E7',
  amberText: '7D5A00',
  white: 'FFFFFF'
};

// US Letter printable width = 8.5in - 2in margins = 6.5in = 9360 twips (DXA)
const PAGE_CONTENT_DXA = 9360;

function safeStr(val, fallback = '') {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

/**
 * Sanitizes characters outside WinAnsi / standard PDF Latin-1 so built-in PDF fonts never garble glyphs.
 */
function sanitizePdfText(str) {
  return safeStr(str)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, ' -- ')
    .replace(/\u2013/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2192|\u2794/g, '->')
    .replace(/\u2713|\u2714/g, '[verified]')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, ' ');
}

function makeDocxBorders(color = THEME.borderGreen) {
  return {
    top: { style: BorderStyle.SINGLE, size: 4, color },
    bottom: { style: BorderStyle.SINGLE, size: 4, color },
    left: { style: BorderStyle.SINGLE, size: 4, color },
    right: { style: BorderStyle.SINGLE, size: 4, color }
  };
}

function makeHeading1(text, { pageBreakBefore = false } = {}) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore,
    keepNext: true,
    spacing: { before: 260, after: 120 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 8, color: THEME.forestDark }
    },
    children: [
      new TextRun({
        text: safeStr(text),
        font: 'Georgia',
        size: 28, // 14pt
        bold: true,
        color: THEME.forestDark
      })
    ]
  });
}

function makeHeading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext: true,
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text: safeStr(text),
        font: 'Georgia',
        size: 23, // 11.5pt
        bold: true,
        color: THEME.emeraldMid
      })
    ]
  });
}

function makeHeading3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    keepNext: true,
    spacing: { before: 160, after: 60 },
    children: [
      new TextRun({
        text: safeStr(text),
        font: 'Calibri',
        size: 22, // 11pt
        bold: true,
        color: THEME.forestDark
      })
    ]
  });
}

function makeBodyParagraph(text, { italic = false, spacingAfter = 100, color = THEME.inkPrimary, size = 21 } = {}) {
  return new Paragraph({
    spacing: { before: 0, after: spacingAfter, line: 276 },
    children: [
      new TextRun({
        text: safeStr(text),
        font: 'Calibri',
        size,
        italics: italic,
        color
      })
    ]
  });
}

function makeLabeledParagraph(label, value, { spacingAfter = 80 } = {}) {
  return new Paragraph({
    spacing: { before: 0, after: spacingAfter, line: 264 },
    children: [
      new TextRun({
        text: `${safeStr(label)}: `,
        font: 'Calibri',
        size: 21,
        bold: true,
        color: THEME.forestDark
      }),
      new TextRun({
        text: safeStr(value, 'Not reported'),
        font: 'Calibri',
        size: 21,
        color: THEME.inkPrimary
      })
    ]
  });
}

function makeCaptionParagraph(captionText) {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 120, after: 60 },
    children: [
      new TextRun({
        text: safeStr(captionText),
        font: 'Georgia',
        size: 19,
        bold: true,
        italics: true,
        color: THEME.forestDark
      })
    ]
  });
}

function buildDocxTable(headers, rows, columnWidths, { emptyFallbackRow = null } = {}) {
  const effectiveRows = rows.length > 0
    ? rows
    : (emptyFallbackRow ? [emptyFallbackRow] : []);

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map((headerText, idx) =>
      new TableCell({
        width: { size: columnWidths[idx], type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        shading: { fill: THEME.forestDark, type: ShadingType.CLEAR, color: 'auto' },
        borders: makeDocxBorders(THEME.forestDark),
        margins: { top: 90, bottom: 90, left: 100, right: 100 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [
              new TextRun({
                text: safeStr(headerText),
                font: 'Calibri',
                size: 18,
                bold: true,
                color: THEME.white
              })
            ]
          })
        ]
      })
    )
  });

  const bodyRows = effectiveRows.map((rowValues, rIdx) => {
    const fill = rIdx % 2 === 1 ? THEME.tintPaper : THEME.white;
    return new TableRow({
      cantSplit: true,
      children: rowValues.map((cellValue, cIdx) => {
        const isUnresolvedMsg = safeStr(cellValue) === 'Direct supporting evidence not identified';
        return new TableCell({
          width: { size: columnWidths[cIdx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          shading: { fill, type: ShadingType.CLEAR, color: 'auto' },
          borders: makeDocxBorders(THEME.borderGreen),
          margins: { top: 80, bottom: 80, left: 95, right: 95 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0, line: 240 },
              children: [
                new TextRun({
                  text: safeStr(cellValue, '—'),
                  font: 'Calibri',
                  size: 18,
                  italics: isUnresolvedMsg,
                  color: isUnresolvedMsg ? THEME.amberText : THEME.inkPrimary
                })
              ]
            })
          ]
        });
      })
    });
  });

  return new Table({
    width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    rows: [headerRow, ...bodyRows]
  });
}

function buildEvidenceDocxTable(gap) {
  // 5 columns summing to 9360 DXA: [1600, 1500, 3400, 960, 1900]
  const colWidths = [1600, 1500, 3400, 960, 1900];
  const headers = [
    'Supporting Paper',
    'Relevant Finding or Limitation',
    'Evidence Excerpt',
    'Page',
    'Relevance'
  ];

  const rows = gap.hasDirectEvidence
    ? gap.evidenceRows.map(ev => [
        ev.supportingPaper,
        ev.findingOrLimitation,
        `"${ev.excerpt}"`,
        ev.page,
        ev.relevance
      ])
    : [];

  return buildDocxTable(headers, rows, colWidths, {
    emptyFallbackRow: [
      gap.supportingPaperIds.join(', ') || 'Analyzed Corpus',
      'Reported Limitation / Theme',
      gap.emptyEvidenceMessage,
      '—',
      'No directly matched excerpt confirmed; human inspection required.'
    ]
  });
}

function buildCalloutBox(title, bodyLines, { bgFill = THEME.softMint, borderColor = THEME.emeraldMid } = {}) {
  return new Table({
    width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [PAGE_CONTENT_DXA],
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
            shading: { fill: bgFill, type: ShadingType.CLEAR, color: 'auto' },
            borders: makeDocxBorders(borderColor),
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 60 },
                children: [
                  new TextRun({
                    text: safeStr(title),
                    font: 'Calibri',
                    size: 20,
                    bold: true,
                    color: THEME.forestDark
                  })
                ]
              }),
              ...bodyLines.map(line =>
                new Paragraph({
                  spacing: { before: 0, after: 40, line: 240 },
                  children: [
                    new TextRun({
                      text: safeStr(line),
                      font: 'Calibri',
                      size: 19,
                      color: THEME.inkPrimary
                    })
                  ]
                })
              )
            ]
          })
        ]
      })
    ]
  });
}

/**
 * Generates a genuine OOXML (.docx) Blob packaged via docx + JSZip.
 */
export async function generateDocxBlob(report, options = {}) {
  const model = buildAcademicReportDocumentModel(report, options);
  const tp = model.titlePage;
  const ex = model.executiveSummary;
  const co = model.corpusOverview;
  const ca = model.comparativeAnalysis;
  const lim = model.limitationsOfAnalysis;
  const vs = model.validationSummary;

  const children = [];

  // =========================================================================
  // 1. TITLE PAGE
  // =========================================================================
  children.push(
    new Paragraph({
      spacing: { before: 400, after: 120 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: THEME.forestDark } },
      children: [
        new TextRun({
          text: tp.systemName.toUpperCase(),
          font: 'Calibri',
          size: 20,
          bold: true,
          color: THEME.emeraldMid
        }),
        new TextRun({
          text: `  |  ${tp.moduleLabel}`,
          font: 'Calibri',
          size: 18,
          color: THEME.inkMuted
        })
      ]
    }),
    new Paragraph({
      spacing: { before: 700, after: 140 },
      children: [
        new TextRun({
          text: tp.reportTypeTitle,
          font: 'Georgia',
          size: 48, // 24pt
          bold: true,
          color: THEME.forestDark
        })
      ]
    }),
    new Paragraph({
      spacing: { before: 60, after: 280 },
      children: [
        new TextRun({
          text: tp.researchTopic,
          font: 'Georgia',
          size: 32, // 16pt
          color: THEME.emeraldMid
        })
      ]
    }),
    buildCalloutBox(
      'Document Metadata & Corpus Scope',
      [
        `Primary Research Inquiry: ${tp.primaryResearchQuestion}`,
        `Report Generation Date: ${tp.generationDate}`,
        `Report Version: ${tp.reportVersion}`,
        `Project Identifier: ${tp.projectId}`,
        `Corpus Analyzed: ${co.totalPapers} paper(s) (${co.fullTextCount} full-text PDFs, ${co.abstractOnlyCount} abstract-only / restricted)`,
        `Verified Evidence Excerpts: ${co.totalEvidenceClaims}`
      ],
      { bgFill: THEME.softMint, borderColor: THEME.forestDark }
    ),
    new Paragraph({ spacing: { before: 180, after: 0 } }),
    buildCalloutBox(
      'Human Academic Review & Epistemic Notice',
      [
        vs.unreviewedNotice,
        `Assigned Reviewer: ${vs.reviewerName} | Validated Scope: Strictly bounded to Module 2 extracted content; export availability is independent of human validation sign-off.`
      ],
      { bgFill: THEME.amberBg, borderColor: 'D4AC0D' }
    ),
    new Paragraph({
      spacing: { before: 500, after: 0 },
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${tp.systemName} — Deterministic Academic Evidence Synthesis`,
          font: 'Calibri',
          size: 18,
          italics: true,
          color: THEME.inkMuted
        })
      ]
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  // =========================================================================
  // TABLE OF CONTENTS
  // =========================================================================
  children.push(
    makeHeading1('Table of Contents'),
    makeBodyParagraph(
      'Update fields in Microsoft Word or LibreOffice Writer to refresh dynamic section page numbers.',
      { italic: true, color: THEME.inkMuted, size: 18, spacingAfter: 120 }
    ),
    new TableOfContents('Table of Contents', {
      hyperlink: true,
      headingStyleRange: '1-3'
    }),
    new Paragraph({ spacing: { before: 180, after: 80 } }),
    makeCaptionParagraph('Report Section Outline'),
    buildDocxTable(
      ['Section', 'Title', 'Scope Summary'],
      model.tableOfContents.map(item => [
        `Section ${item.sectionNumber}`,
        item.title,
        item.sectionNumber === '5'
          ? `${model.identifiedResearchGaps.length} evidence-supported gap(s) with 5-column evidence tables`
          : item.sectionNumber === '10'
            ? `${model.references.length} IEEE-formatted corpus reference(s)`
            : 'Structured synthesis from analyzed corpus'
      ]),
      [1400, 3200, 4760]
    ),
    new Paragraph({ children: [new PageBreak()] })
  );

  // =========================================================================
  // 2. EXECUTIVE SUMMARY
  // =========================================================================
  children.push(
    makeHeading1('2. Executive Summary'),
    makeHeading2('2.1 Research Problem'),
    makeBodyParagraph(ex.researchProblem),
    makeHeading2('2.2 Scope of Literature Reviewed'),
    makeBodyParagraph(ex.scopeOfLiterature),
    makeHeading2('2.3 Main Findings'),
    makeBodyParagraph(ex.mainFindings),
    makeHeading2('2.4 Most Important Identified Research Gaps'),
    makeBodyParagraph(ex.mostImportantGapsSummary)
  );

  // =========================================================================
  // 3. LITERATURE CORPUS OVERVIEW
  // =========================================================================
  children.push(
    makeHeading1('3. Literature Corpus Overview'),
    makeLabeledParagraph('Total Papers Analyzed', String(co.totalPapers)),
    makeLabeledParagraph('Document Availability Breakdown', `${co.fullTextCount} Full-Text PDF(s), ${co.abstractOnlyCount} Abstract-Only / Restricted (Scanned: ${co.statusBreakdown.scannedPdf}, Failed: ${co.statusBreakdown.extractionFailed}, Unavailable: ${co.statusBreakdown.unavailable})`),
    makeLabeledParagraph('Publication Year Span', co.publicationYearSpan),
    makeLabeledParagraph('Domains Represented', co.domainsRepresented.join(', ') || 'Derived from corpus metadata'),
    makeLabeledParagraph('Methodologies & Paradigms Represented', co.methodologiesRepresented.join(', ') || 'Not reported in extracted fields'),
    makeCaptionParagraph(co.tableCaption),
    buildDocxTable(
      ['Publication Year', 'Paper Count', 'Corpus Share (%)'],
      co.yearDistribution.map(y => [y.year, String(y.count), `${y.percentage}%`]),
      [3120, 3120, 3120],
      { emptyFallbackRow: ['Unspecified', '0', '0%'] }
    ),
    makeCaptionParagraph(co.figureCaption),
    buildDocxTable(
      ['Corpus Dimension', 'Proportion Visual', 'Exact Count'],
      [
        [
          'Full-Text PDFs',
          '|'.repeat(Math.max(1, Math.round((co.fullTextCount / Math.max(1, co.totalPapers)) * 24))),
          `${co.fullTextCount} / ${co.totalPapers}`
        ],
        [
          'Abstract-Only / Restricted',
          '|'.repeat(Math.max(0, Math.round((co.abstractOnlyCount / Math.max(1, co.totalPapers)) * 24))) || '—',
          `${co.abstractOnlyCount} / ${co.totalPapers}`
        ],
        ...co.yearDistribution.slice(0, 6).map(y => [
          `Year ${y.year}`,
          '|'.repeat(Math.max(1, Math.round((y.count / Math.max(1, co.totalPapers)) * 24))),
          `${y.count} paper(s) (${y.percentage}%)`
        ])
      ],
      [2800, 4160, 2400]
    )
  );

  // =========================================================================
  // 4. COMPARATIVE LITERATURE ANALYSIS
  // =========================================================================
  children.push(
    makeHeading1('4. Comparative Literature Analysis', { pageBreakBefore: true }),
    makeCaptionParagraph(ca.tableCaption),
    buildDocxTable(
      ['Paper', 'Objectives', 'Methodologies', 'Datasets', 'Metrics', 'Key Findings & Limitations'],
      ca.paperRows.map(r => [
        `${r.paperId} (${r.year})\n${r.title}`,
        r.objective,
        `${r.methodology}${r.algorithms !== 'Not reported' ? `\nAlgorithms: ${r.algorithms}` : ''}`,
        r.dataset,
        r.metrics,
        `Findings: ${r.keyFindings}\nLimitations: ${r.limitations}`
      ]),
      [1560, 1500, 1600, 1100, 1100, 2500],
      { emptyFallbackRow: ['None', 'Not reported', 'Not reported', 'Not reported', 'Not reported', 'No analyzed papers'] }
    ),
    makeHeading2('4.1 Thematic Comparative Synthesis'),
    makeLabeledParagraph('Research Objectives', ca.objectivesSummary),
    makeLabeledParagraph('Methodologies & Algorithms', ca.methodologiesSummary),
    makeLabeledParagraph('Datasets Utilized', ca.datasetsSummary),
    makeLabeledParagraph('Evaluation Metrics', ca.metricsSummary),
    makeLabeledParagraph('Reported Results', ca.resultsSummary),
    makeLabeledParagraph('Reported Limitations', ca.limitationsSummary)
  );

  // =========================================================================
  // 5. IDENTIFIED RESEARCH GAPS
  // =========================================================================
  children.push(makeHeading1('5. Identified Research Gaps', { pageBreakBefore: true }));

  if (model.identifiedResearchGaps.length === 0) {
    children.push(
      buildCalloutBox(
        'Insufficient Evidence Notice',
        [report.evidence_sufficiency?.message || 'No empirically validated cross-paper research gaps could be established from the current corpus.'],
        { bgFill: THEME.amberBg, borderColor: 'D4AC0D' }
      )
    );
  } else {
    model.identifiedResearchGaps.forEach(gap => {
      children.push(
        makeHeading2(`5.${gap.order} [${gap.gapId.toUpperCase()}] ${gap.title}`),
        makeLabeledParagraph('Classification & Domain', `${gap.gapCategory} — ${gap.gapType}`),
        makeLabeledParagraph('Unresolved Problem', gap.unresolvedProblem),
        makeLabeledParagraph('What Literature Addressed', gap.addressedInLiterature),
        makeLabeledParagraph('What Remains Unresolved', gap.whatRemainsUnresolved),
        makeLabeledParagraph(
          'Supporting Papers',
          gap.supportingPapers.map(p => `${p.paperId}: ${p.title}${p.year ? ` (${p.year})` : ''}`).join('; ') || 'None'
        ),
        makeLabeledParagraph('Evidence Strength & Justification', `${gap.evidenceStrengthLabel} — ${gap.evidenceJustification}`),
        makeLabeledParagraph('Human Validation Status', gap.humanReviewStatus),
        makeCaptionParagraph(`Evidence Table (${gap.gapId.toUpperCase()}): Direct Supporting Excerpts & Traceability`),
        buildEvidenceDocxTable(gap),
        new Paragraph({ spacing: { before: 80, after: 80 } })
      );
    });
  }

  // =========================================================================
  // 6. CROSS-PAPER ANALYSIS
  // =========================================================================
  children.push(
    makeHeading1('6. Cross-Paper Analysis'),
    makeHeading2('6.1 Common Research Limitations'),
    ...(model.crossPaperAnalysis.commonLimitations.length === 0
      ? [makeBodyParagraph('No recurring limitation themes were extracted across the analyzed papers.')]
      : model.crossPaperAnalysis.commonLimitations.map(cl =>
          makeLabeledParagraph(
            `${cl.theme} (${cl.paperCount} paper(s))`,
            `${cl.affectedPaperIds.join(', ')}${cl.statements[0]?.text ? ` — e.g., "${cl.statements[0].text}"` : ''}`
          )
        )),
    makeHeading2('6.2 Recurring Corpus Patterns'),
    ...(model.crossPaperAnalysis.recurringPatterns.length === 0
      ? [makeBodyParagraph('No cross-paper thematic clusters were formed.')]
      : model.crossPaperAnalysis.recurringPatterns.map(pat =>
          makeLabeledParagraph(
            pat.name,
            `${pat.description} (${pat.limitationCount} limitation(s), ${pat.futureWorkCount} future-work note(s) across ${pat.affectedPaperIds.join(', ') || 'corpus'})`
          )
        )),
    makeHeading2('6.3 Methodological Differences & Genuine Contradictions'),
    ...(model.crossPaperAnalysis.allTensions.length === 0
      ? [makeBodyParagraph('No direct empirical contradictions or methodological conflicts were detected in the inspected corpus.')]
      : model.crossPaperAnalysis.allTensions.map(t =>
          makeLabeledParagraph(
            `${t.conflictType || 'Cross-Paper Tension'}: ${t.topic}`,
            `${t.observationA} ${t.observationB} Implication: ${t.implication}`
          )
        ))
  );

  // =========================================================================
  // 7. POTENTIAL FUTURE RESEARCH DIRECTIONS
  // =========================================================================
  children.push(
    makeHeading1('7. Potential Future Research Directions'),
    makeHeading2('7.1 Evidence-Grounded Research Directions'),
    ...(model.futureResearchDirections.groundedDirections.length === 0
      ? [makeBodyParagraph('No evidence-grounded research directions are formulated because no evidence-supported gaps were established.')]
      : model.futureResearchDirections.groundedDirections.map(d =>
          makeLabeledParagraph(`[${d.gapId.toUpperCase()}] ${d.gapTitle}`, d.direction)
        )),
    makeHeading2('7.2 Speculative Opportunities (Author-Deferred Future Work)'),
    makeBodyParagraph(
      'Distinction Notice: Items in this subsection originate from future-work suggestions or exploratory problem framing deferred by study authors. They have not been empirically validated in the analyzed corpus.',
      { italic: true, color: THEME.amberText }
    ),
    ...(model.futureResearchDirections.speculativeOpportunities.length === 0
      ? [makeBodyParagraph('No speculative future-work opportunities were reported in the analyzed corpus.')]
      : model.futureResearchDirections.speculativeOpportunities.flatMap(sp => [
          makeHeading3(`[${sp.gapId.toUpperCase()}] ${sp.title} (Speculative Opportunity)`),
          makeBodyParagraph(sp.rationale),
          makeLabeledParagraph('Evidence Basis', `${sp.evidenceStrengthLabel} — ${sp.evidenceJustification}`),
          makeLabeledParagraph('Proposed Exploratory Methodology', sp.potentialMethodology),
          buildEvidenceDocxTable(sp),
          new Paragraph({ spacing: { before: 80, after: 80 } })
        ]))
  );

  // =========================================================================
  // 8. RESEARCH QUESTIONS AND OBJECTIVES
  // =========================================================================
  children.push(
    makeHeading1('8. Research Questions and Objectives'),
    ...(model.researchQuestionsAndObjectives.links.length === 0
      ? [makeBodyParagraph('No research questions or objectives were formulated because corpus evidence was insufficient.')]
      : [
          makeCaptionParagraph(model.researchQuestionsAndObjectives.tableCaption),
          buildDocxTable(
            ['RQ / Gap', 'Research Question', 'Research Objective', 'Rationale & Review Status'],
            model.researchQuestionsAndObjectives.links.map(l => [
              `${l.rqLabel}\n${l.gapId.toUpperCase()}\n(${l.gapCategory})`,
              l.question,
              l.objective,
              `${l.rationale}\nReview: ${l.humanReviewStatus}`
            ]),
            [1300, 2900, 2760, 2400]
          )
        ])
  );

  // =========================================================================
  // 9. LIMITATIONS OF THIS ANALYSIS
  // =========================================================================
  children.push(
    makeHeading1('9. Limitations of This Analysis'),
    makeLabeledParagraph('9.1 Abstract-Only & Full-Text Constraints', lim.abstractOnlyImpact),
    makeLabeledParagraph('9.2 Incomplete Source Reporting', lim.incompleteSourceReporting),
    makeLabeledParagraph('9.3 Automated Extraction Boundaries', lim.automatedExtractionLimits),
    makeLabeledParagraph('9.4 Corpus Epistemic Scope', lim.corpusEpistemicBoundary),
    makeLabeledParagraph('9.5 Human Verification Notice', lim.humanVerificationRequirement)
  );

  // =========================================================================
  // 10. REFERENCES (IEEE FORMAT)
  // =========================================================================
  children.push(
    makeHeading1('10. References', { pageBreakBefore: true }),
    ...(model.references.length === 0
      ? [makeBodyParagraph('No corpus references recorded.')]
      : model.references.map(ref =>
          new Paragraph({
            spacing: { before: 0, after: 90, line: 250 },
            indent: { left: 360, hanging: 360 },
            children: [
              new TextRun({
                text: ref.ieeeText,
                font: 'Calibri',
                size: 20,
                color: THEME.inkPrimary
              }),
              new TextRun({
                text: ` [${ref.scopeLabel}; ${ref.verifiedEvidenceCount} verified excerpt(s)]`,
                font: 'Calibri',
                size: 18,
                color: THEME.emeraldMid
              })
            ]
          })
        ))
  );

  const doc = new Document({
    title: `${tp.reportTypeTitle}: ${tp.researchTopic}`,
    creator: tp.systemName,
    description: tp.legacyReportTitle,
    features: {
      updateFields: true
    },
    styles: {
      default: {
        document: {
          run: {
            font: 'Calibri',
            size: 21,
            color: THEME.inkPrimary
          }
        }
      },
      paragraphStyles: [
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Georgia', size: 28, bold: true, color: THEME.forestDark },
          paragraph: { spacing: { before: 260, after: 120 }, keepNext: true }
        },
        {
          id: 'Heading2',
          name: 'Heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Georgia', size: 23, bold: true, color: THEME.emeraldMid },
          paragraph: { spacing: { before: 200, after: 80 }, keepNext: true }
        },
        {
          id: 'Heading3',
          name: 'Heading 3',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Calibri', size: 22, bold: true, color: THEME.forestDark },
          paragraph: { spacing: { before: 160, after: 60 }, keepNext: true }
        }
      ]
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: 12240, height: 15840 }, // US Letter 8.5 x 11in
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } // 1in
          }
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: THEME.borderGreen } },
                children: [
                  new TextRun({
                    text: `${tp.systemName}  •  ${tp.reportTypeTitle}: ${tp.researchTopic}`,
                    font: 'Calibri',
                    size: 16,
                    color: THEME.inkMuted
                  })
                ]
              })
            ]
          })
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: THEME.borderGreen } },
                children: [
                  new TextRun({
                    text: `${tp.projectId}  |  Page `,
                    font: 'Calibri',
                    size: 16,
                    color: THEME.inkMuted
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: 'Calibri',
                    size: 16,
                    color: THEME.forestDark,
                    bold: true
                  }),
                  new TextRun({
                    text: ' of ',
                    font: 'Calibri',
                    size: 16,
                    color: THEME.inkMuted
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: 'Calibri',
                    size: 16,
                    color: THEME.forestDark,
                    bold: true
                  })
                ]
              })
            ]
          })
        },
        children
      }
    ]
  });

  const arrayBuffer = await Packer.toArrayBuffer(doc);
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}

/**
 * Generates a formatted, multi-page academic PDF (.pdf, application/pdf) matching
 * the same 10-section structure, forest-green visual hierarchy, tables, Figure 1 chart, and IEEE references.
 */
export function generatePdfBlob(report, options = {}) {
  const model = buildAcademicReportDocumentModel(report, options);
  const tp = model.titlePage;
  const ex = model.executiveSummary;
  const co = model.corpusOverview;
  const ca = model.comparativeAnalysis;
  const lim = model.limitationsOfAnalysis;
  const vs = model.validationSummary;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 612pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792pt
  const margin = 48;
  const contentWidth = pageWidth - margin * 2; // 516pt
  const bottomLimit = pageHeight - 54;

  const RGB = {
    forest: [18, 61, 50],
    emerald: [23, 107, 80],
    mintBg: [232, 241, 234],
    tintPaper: [247, 250, 248],
    border: [209, 223, 214],
    ink: [26, 40, 34],
    muted: [74, 93, 84],
    amberBg: [254, 249, 231],
    amberText: [125, 90, 0]
  };

  let cursorY = margin;
  const tocEntries = [{ sectionNumber: '1', title: 'Title Page', page: 1 }];

  const ensureSpace = (neededPt) => {
    if (cursorY + neededPt > bottomLimit) {
      doc.addPage();
      cursorY = margin + 10;
    }
  };

  const startNewPage = () => {
    doc.addPage();
    cursorY = margin + 10;
  };

  const writeSectionHeader = (sectionNum, titleText, { newPage = false } = {}) => {
    if (newPage) {
      startNewPage();
    } else {
      ensureSpace(64);
    }
    const pageNum = doc.getNumberOfPages();
    tocEntries.push({ sectionNumber: String(sectionNum), title: titleText, page: pageNum });

    doc.setFont('times', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...RGB.forest);
    doc.text(sanitizePdfText(`${sectionNum}. ${titleText}`), margin, cursorY);
    cursorY += 5;
    doc.setDrawColor(...RGB.forest);
    doc.setLineWidth(1.2);
    doc.line(margin, cursorY, pageWidth - margin, cursorY);
    cursorY += 16;
  };

  const writeSubHeader = (text) => {
    ensureSpace(34);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...RGB.emerald);
    const wrapped = doc.splitTextToSize(sanitizePdfText(text), contentWidth);
    doc.text(wrapped, margin, cursorY);
    cursorY += wrapped.length * 14 + 4;
  };

  const writeParagraph = (text, { bold = false, italic = false, fontSize = 9.5, color = RGB.ink, spaceAfter = 8 } = {}) => {
    const clean = sanitizePdfText(text);
    doc.setFont('helvetica', bold ? (italic ? 'bolditalic' : 'bold') : (italic ? 'italic' : 'normal'));
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean, contentWidth);
    const lineHeight = fontSize * 1.38;

    for (let i = 0; i < lines.length; i++) {
      ensureSpace(lineHeight + 4);
      doc.text(lines[i], margin, cursorY);
      cursorY += lineHeight;
    }
    cursorY += spaceAfter;
  };

  const writeLabeledParagraph = (label, value) => {
    const labelStr = sanitizePdfText(`${label}: `);
    const valueStr = sanitizePdfText(value || 'Not reported');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const combined = `${labelStr}${valueStr}`;
    const lines = doc.splitTextToSize(combined, contentWidth);
    const lineHeight = 13.2;

    ensureSpace(Math.min(lines.length, 3) * lineHeight + 6);
    lines.forEach((line, idx) => {
      ensureSpace(lineHeight + 2);
      if (idx === 0 && line.startsWith(labelStr)) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...RGB.forest);
        doc.text(labelStr, margin, cursorY);
        const w = doc.getTextWidth(labelStr);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...RGB.ink);
        doc.text(line.slice(labelStr.length), margin + w, cursorY);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...RGB.ink);
        doc.text(line, margin, cursorY);
      }
      cursorY += lineHeight;
    });
    cursorY += 5;
  };

  const writeCaption = (captionText) => {
    ensureSpace(24);
    doc.setFont('times', 'bolditalic');
    doc.setFontSize(9.5);
    doc.setTextColor(...RGB.forest);
    const lines = doc.splitTextToSize(sanitizePdfText(captionText), contentWidth);
    doc.text(lines, margin, cursorY);
    cursorY += lines.length * 12 + 4;
  };

  const runTable = (head, body, columnStyles = {}) => {
    ensureSpace(58);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin, top: margin + 8, bottom: 52 },
      head: [head.map(h => sanitizePdfText(h))],
      body: body.map(row => row.map(cell => sanitizePdfText(cell))),
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 4.5,
        textColor: RGB.ink,
        lineColor: RGB.border,
        lineWidth: 0.5,
        overflow: 'linebreak',
        valign: 'top'
      },
      headStyles: {
        fillColor: RGB.forest,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8
      },
      alternateRowStyles: {
        fillColor: RGB.tintPaper
      },
      columnStyles
    });
    cursorY = (doc.lastAutoTable?.finalY || cursorY) + 12;
  };

  // =========================================================================
  // PAGE 1: TITLE PAGE
  // =========================================================================
  doc.setFillColor(...RGB.forest);
  doc.rect(0, 0, pageWidth, 86, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText(tp.systemName.toUpperCase()), margin, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(210, 235, 224);
  doc.text(sanitizePdfText(tp.moduleLabel), margin, 56);

  cursorY = 155;
  doc.setFont('times', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(...RGB.forest);
  doc.text(sanitizePdfText(tp.reportTypeTitle), margin, cursorY);
  cursorY += 28;

  doc.setFont('times', 'normal');
  doc.setFontSize(16);
  doc.setTextColor(...RGB.emerald);
  const topicLines = doc.splitTextToSize(sanitizePdfText(tp.researchTopic), contentWidth);
  doc.text(topicLines, margin, cursorY);
  cursorY += topicLines.length * 20 + 24;

  // Metadata Box
  doc.setFillColor(...RGB.mintBg);
  doc.setDrawColor(...RGB.forest);
  doc.setLineWidth(0.8);
  const metaLines = [
    `Primary Research Inquiry: ${tp.primaryResearchQuestion}`,
    `Report Generation Date: ${tp.generationDate}`,
    `Report Version: ${tp.reportVersion}`,
    `Project Identifier: ${tp.projectId}`,
    `Corpus Coverage: ${co.totalPapers} paper(s) (${co.fullTextCount} full-text PDF, ${co.abstractOnlyCount} abstract-only/restricted)`,
    `Verified Evidence Claims: ${co.totalEvidenceClaims}`
  ];
  const wrappedMeta = metaLines.flatMap(l => doc.splitTextToSize(sanitizePdfText(l), contentWidth - 28));
  const boxHeight = wrappedMeta.length * 14 + 28;
  doc.roundedRect(margin, cursorY, contentWidth, boxHeight, 4, 4, 'FD');
  let mY = cursorY + 20;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...RGB.ink);
  wrappedMeta.forEach(line => {
    doc.text(line, margin + 14, mY);
    mY += 14;
  });
  cursorY += boxHeight + 22;

  // Human Verification Notice Box
  const noticeText = doc.splitTextToSize(
    sanitizePdfText(`Human Review Notice: ${vs.unreviewedNotice} Export remains independent of human validation status.`),
    contentWidth - 28
  );
  const noticeHeight = noticeText.length * 13.5 + 24;
  doc.setFillColor(...RGB.amberBg);
  doc.setDrawColor(212, 172, 13);
  doc.roundedRect(margin, cursorY, contentWidth, noticeHeight, 4, 4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...RGB.amberText);
  let nY = cursorY + 18;
  noticeText.forEach(line => {
    doc.text(line, margin + 14, nY);
    nY += 13.5;
  });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(...RGB.muted);
  doc.text(sanitizePdfText(`${tp.systemName} - Evidence-Grounded Academic Gap Synthesis`), margin, pageHeight - 44);

  // =========================================================================
  // PAGE 2: TABLE OF CONTENTS PLACEHOLDER (Populated after sections paginate)
  // =========================================================================
  startNewPage();
  const tocPageNumber = doc.getNumberOfPages();

  // =========================================================================
  // SECTIONS 2 TO 10
  // =========================================================================
  startNewPage();
  writeSectionHeader(2, 'Executive Summary');
  writeSubHeader('2.1 Research Problem');
  writeParagraph(ex.researchProblem);
  writeSubHeader('2.2 Scope of Literature Reviewed');
  writeParagraph(ex.scopeOfLiterature);
  writeSubHeader('2.3 Main Findings');
  writeParagraph(ex.mainFindings);
  writeSubHeader('2.4 Most Important Identified Research Gaps');
  writeParagraph(ex.mostImportantGapsSummary);

  writeSectionHeader(3, 'Literature Corpus Overview');
  writeLabeledParagraph('Total Papers Analyzed', String(co.totalPapers));
  writeLabeledParagraph('Full-Text vs. Abstract-Only', `${co.fullTextCount} Full-Text PDF(s), ${co.abstractOnlyCount} Abstract-Only / Restricted`);
  writeLabeledParagraph('Publication Year Span', co.publicationYearSpan);
  writeLabeledParagraph('Domains Represented', co.domainsRepresented.join(', ') || 'Derived from corpus metadata');
  writeLabeledParagraph('Methodologies Represented', co.methodologiesRepresented.join(', ') || 'Not reported');

  writeCaption(co.tableCaption);
  runTable(
    ['Publication Year', 'Paper Count', 'Share of Corpus'],
    co.yearDistribution.length > 0
      ? co.yearDistribution.map(y => [y.year, String(y.count), `${y.percentage}%`])
      : [['Unspecified', '0', '0%']],
    { 0: { cellWidth: 180 }, 1: { cellWidth: 168 }, 2: { cellWidth: 168 } }
  );

  // Figure 1 vector bar chart
  const chartBars = [
    { label: 'Full-Text PDFs', count: co.fullTextCount, color: RGB.forest },
    { label: 'Abstract-Only / Restricted', count: co.abstractOnlyCount, color: RGB.emerald },
    ...co.yearDistribution.slice(0, 5).map(y => ({ label: `Year ${y.year}`, count: y.count, color: [90, 145, 120] }))
  ];
  const chartHeight = chartBars.length * 19 + 34;
  ensureSpace(chartHeight + 28);
  writeCaption(co.figureCaption);
  doc.setFillColor(...RGB.tintPaper);
  doc.setDrawColor(...RGB.border);
  doc.roundedRect(margin, cursorY, contentWidth, chartHeight, 3, 3, 'FD');
  let barY = cursorY + 18;
  const maxBarCount = Math.max(1, co.totalPapers, ...chartBars.map(b => b.count));
  const barTrackMax = 240;
  chartBars.forEach(bar => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...RGB.ink);
    doc.text(sanitizePdfText(bar.label), margin + 12, barY + 8);
    const barW = Math.max(bar.count > 0 ? 6 : 0, Math.round((bar.count / maxBarCount) * barTrackMax));
    doc.setFillColor(...RGB.border);
    doc.rect(margin + 175, barY, barTrackMax, 10, 'F');
    if (barW > 0) {
      doc.setFillColor(...bar.color);
      doc.rect(margin + 175, barY, barW, 10, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.text(String(bar.count), margin + 425, barY + 8);
    barY += 19;
  });
  cursorY += chartHeight + 14;

  // Section 4
  writeSectionHeader(4, 'Comparative Literature Analysis', { newPage: true });
  writeCaption(ca.tableCaption);
  runTable(
    ['Paper', 'Objective', 'Methodology', 'Dataset & Metrics', 'Findings & Limitations'],
    ca.paperRows.length > 0
      ? ca.paperRows.map(r => [
          `${r.paperId} (${r.year})\n${r.title}`,
          r.objective,
          `${r.methodology}${r.algorithms !== 'Not reported' ? `\nAlgs: ${r.algorithms}` : ''}`,
          `Dataset: ${r.dataset}\nMetrics: ${r.metrics}`,
          `Findings: ${r.keyFindings}\nLimitations: ${r.limitations}`
        ])
      : [['None', 'Not reported', 'Not reported', 'Not reported', 'No analyzed papers']],
    {
      0: { cellWidth: 96 },
      1: { cellWidth: 95 },
      2: { cellWidth: 105 },
      3: { cellWidth: 95 },
      4: { cellWidth: 125 }
    }
  );
  writeSubHeader('4.1 Thematic Comparative Synthesis');
  writeLabeledParagraph('Objectives', ca.objectivesSummary);
  writeLabeledParagraph('Methodologies & Algorithms', ca.methodologiesSummary);
  writeLabeledParagraph('Datasets', ca.datasetsSummary);
  writeLabeledParagraph('Evaluation Metrics', ca.metricsSummary);
  writeLabeledParagraph('Reported Results', ca.resultsSummary);
  writeLabeledParagraph('Reported Limitations', ca.limitationsSummary);

  // Section 5
  writeSectionHeader(5, 'Identified Research Gaps', { newPage: true });
  if (model.identifiedResearchGaps.length === 0) {
    writeParagraph(
      report.evidence_sufficiency?.message || 'No empirically validated research gaps were established from the corpus.',
      { italic: true, color: RGB.amberText }
    );
  } else {
    model.identifiedResearchGaps.forEach(gap => {
      writeSubHeader(`5.${gap.order} [${gap.gapId.toUpperCase()}] ${gap.title}`);
      writeLabeledParagraph('Classification', `${gap.gapCategory} (${gap.gapType})`);
      writeLabeledParagraph('Unresolved Problem', gap.unresolvedProblem);
      writeLabeledParagraph('What Literature Addressed', gap.addressedInLiterature);
      writeLabeledParagraph('What Remains Unresolved', gap.whatRemainsUnresolved);
      writeLabeledParagraph(
        'Supporting Papers',
        gap.supportingPapers.map(p => `${p.paperId}: ${p.title}${p.year ? ` (${p.year})` : ''}`).join('; ') || 'None'
      );
      writeLabeledParagraph('Evidence Strength', `${gap.evidenceStrengthLabel} -- ${gap.evidenceJustification}`);
      writeLabeledParagraph('Human Review Status', gap.humanReviewStatus);

      writeCaption(`Evidence Table (${gap.gapId.toUpperCase()}): Direct Supporting Evidence`);
      runTable(
        ['Supporting Paper', 'Finding / Limitation', 'Evidence Excerpt', 'Page', 'Relevance'],
        gap.hasDirectEvidence
          ? gap.evidenceRows.map(ev => [
              ev.supportingPaper,
              ev.findingOrLimitation,
              `"${ev.excerpt}"`,
              ev.page,
              ev.relevance
            ])
          : [[
              gap.supportingPaperIds.join(', ') || 'Corpus',
              'Reported Theme',
              gap.emptyEvidenceMessage,
              '--',
              'No directly matched excerpt confirmed.'
            ]],
        {
          0: { cellWidth: 92 },
          1: { cellWidth: 86 },
          2: { cellWidth: 186 },
          3: { cellWidth: 58 },
          4: { cellWidth: 94 }
        }
      );
    });
  }

  // Section 6
  writeSectionHeader(6, 'Cross-Paper Analysis');
  writeSubHeader('6.1 Common Research Limitations');
  if (model.crossPaperAnalysis.commonLimitations.length === 0) {
    writeParagraph('No recurring limitation themes were extracted across the analyzed papers.');
  } else {
    model.crossPaperAnalysis.commonLimitations.forEach(cl => {
      writeLabeledParagraph(
        `${cl.theme} (${cl.paperCount} paper(s))`,
        `${cl.affectedPaperIds.join(', ')}${cl.statements[0]?.text ? ` -- "${cl.statements[0].text}"` : ''}`
      );
    });
  }

  writeSubHeader('6.2 Recurring Patterns & Cross-Paper Tensions');
  if (model.crossPaperAnalysis.allTensions.length === 0) {
    writeParagraph('No direct cross-paper empirical contradictions or methodological conflicts were detected.');
  } else {
    model.crossPaperAnalysis.allTensions.forEach(t => {
      writeLabeledParagraph(`${t.conflictType}: ${t.topic}`, `${t.observationA} ${t.observationB} Implication: ${t.implication}`);
    });
  }

  // Section 7
  writeSectionHeader(7, 'Potential Future Research Directions');
  writeSubHeader('7.1 Evidence-Grounded Directions');
  if (model.futureResearchDirections.groundedDirections.length === 0) {
    writeParagraph('No evidence-grounded directions formulated due to lack of confirmed empirical gaps.');
  } else {
    model.futureResearchDirections.groundedDirections.forEach(d => {
      writeLabeledParagraph(`[${d.gapId.toUpperCase()}] ${d.gapTitle}`, d.direction);
    });
  }

  writeSubHeader('7.2 Speculative Opportunities (Author-Deferred Future Work)');
  writeParagraph(
    'Note: Items below are derived from author-deferred future directions and remain unvalidated hypotheses.',
    { italic: true, color: RGB.amberText }
  );
  if (model.futureResearchDirections.speculativeOpportunities.length === 0) {
    writeParagraph('No speculative future-work opportunities were reported.');
  } else {
    model.futureResearchDirections.speculativeOpportunities.forEach(sp => {
      writeLabeledParagraph(`[${sp.gapId.toUpperCase()}] ${sp.title}`, sp.rationale);
      runTable(
        ['Supporting Paper', 'Finding / Note', 'Evidence Excerpt', 'Page', 'Relevance'],
        sp.hasDirectEvidence
          ? sp.evidenceRows.map(ev => [
              ev.supportingPaper,
              ev.findingOrLimitation,
              `"${ev.excerpt}"`,
              ev.page,
              ev.relevance
            ])
          : [[
              sp.supportingPaperIds.join(', ') || 'Corpus',
              'Future Work Note',
              sp.emptyEvidenceMessage,
              '--',
              'Author-deferred speculative opportunity.'
            ]],
        {
          0: { cellWidth: 92 },
          1: { cellWidth: 86 },
          2: { cellWidth: 186 },
          3: { cellWidth: 58 },
          4: { cellWidth: 94 }
        }
      );
    });
  }

  // Section 8
  writeSectionHeader(8, 'Research Questions and Objectives');
  if (model.researchQuestionsAndObjectives.links.length === 0) {
    writeParagraph('No research questions or objectives formulated because corpus evidence was insufficient.');
  } else {
    writeCaption(model.researchQuestionsAndObjectives.tableCaption);
    runTable(
      ['RQ / Gap', 'Research Question', 'Research Objective', 'Rationale & Review'],
      model.researchQuestionsAndObjectives.links.map(l => [
        `${l.rqLabel}\n${l.gapId.toUpperCase()}\n(${l.gapCategory})`,
        l.question,
        l.objective,
        `${l.rationale}\nStatus: ${l.humanReviewStatus}`
      ]),
      {
        0: { cellWidth: 78 },
        1: { cellWidth: 162 },
        2: { cellWidth: 152 },
        3: { cellWidth: 124 }
      }
    );
  }

  // Section 9
  writeSectionHeader(9, 'Limitations of This Analysis');
  writeLabeledParagraph('9.1 Abstract-Only & Full-Text Impact', lim.abstractOnlyImpact);
  writeLabeledParagraph('9.2 Incomplete Source Reporting', lim.incompleteSourceReporting);
  writeLabeledParagraph('9.3 Automated Extraction Boundaries', lim.automatedExtractionLimits);
  writeLabeledParagraph('9.4 Corpus Epistemic Boundary', lim.corpusEpistemicBoundary);
  writeLabeledParagraph('9.5 Human Verification Notice', lim.humanVerificationRequirement);

  // Section 10
  writeSectionHeader(10, 'References', { newPage: true });
  if (model.references.length === 0) {
    writeParagraph('No references available.');
  } else {
    model.references.forEach(ref => {
      writeParagraph(`${ref.ieeeText} [${ref.scopeLabel}; ${ref.verifiedEvidenceCount} verified excerpt(s)]`, {
        fontSize: 9,
        spaceAfter: 6
      });
    });
  }

  // =========================================================================
  // PASS 2: Populate TOC Page Numbers & Running Headers / Footers
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  doc.setPage(tocPageNumber);
  let tocY = margin + 10;
  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...RGB.forest);
  doc.text('Table of Contents', margin, tocY);
  tocY += 6;
  doc.setDrawColor(...RGB.forest);
  doc.setLineWidth(1.2);
  doc.line(margin, tocY, pageWidth - margin, tocY);
  tocY += 24;

  tocEntries.forEach(entry => {
    const leftText = sanitizePdfText(`${entry.sectionNumber}. ${entry.title}`);
    const rightText = String(entry.page);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...RGB.ink);
    doc.text(leftText, margin, tocY);

    const leftW = doc.getTextWidth(leftText);
    const rightW = doc.getTextWidth(rightText);
    doc.setTextColor(...RGB.forest);
    doc.text(rightText, pageWidth - margin - rightW, tocY);

    // Dotted leader
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...RGB.muted);
    const dotStart = margin + leftW + 8;
    const dotEnd = pageWidth - margin - rightW - 8;
    if (dotEnd > dotStart + 12) {
      let dx = dotStart;
      while (dx < dotEnd) {
        doc.text('.', dx, tocY);
        dx += 5;
      }
    }
    tocY += 22;
  });

  // Running headers & page numbers on all pages after the Title Page (pages 2..totalPages)
  for (let p = 2; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...RGB.border);
    doc.setLineWidth(0.5);
    doc.line(margin, 32, pageWidth - margin, 32);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...RGB.muted);
    doc.text(sanitizePdfText(`${tp.systemName} | ${tp.reportTypeTitle}: ${tp.researchTopic}`), margin, 26);

    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.text(sanitizePdfText(`Project: ${tp.projectId} | ${tp.generationDate}`), margin, pageHeight - 24);
    const pageLabel = `Page ${p} of ${totalPages}`;
    const pw = doc.getTextWidth(pageLabel);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...RGB.forest);
    doc.text(pageLabel, pageWidth - margin - pw, pageHeight - 24);
  }

  return doc.output('blob');
}
