import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconstructOpenAlexAbstract,
  executeAcademicSearch,
  searchOpenAlex,
  searchArxiv,
  searchCrossref,
  searchSemanticScholar
} from './academicApi.js';
import { validateModule2Schema } from '../utils/academicSearchEngine.js';

test('reconstructOpenAlexAbstract accurately reconstructs text from inverted index', () => {
  const invertedIndex = {
    'Transformers': [0],
    'are': [1],
    'highly': [2],
    'effective': [3],
    'for': [4],
    'reasoning': [5]
  };

  const reconstructed = reconstructOpenAlexAbstract(invertedIndex);
  assert.equal(reconstructed, 'Transformers are highly effective for reasoning');
});

test('searchOpenAlex preserves genuine abstracts and sets missing abstracts to null without synthetic descriptions', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      results: [
        {
          id: 'https://openalex.org/W111',
          display_name: 'Paper With Real Abstract',
          publication_year: 2024,
          doi: 'https://doi.org/10.1000/with.abs',
          abstract_inverted_index: { Empirical: [0], study: [1], 'of': [2], transformers: [3] },
          authorships: [{ author: { display_name: 'Alice Researcher' } }],
          open_access: { is_oa: true, oa_status: 'gold' },
          primary_location: { source: { display_name: 'Journal A' } }
        },
        {
          id: 'https://openalex.org/W222',
          display_name: 'OpenAlex Record Without Abstract',
          publication_year: 2023,
          doi: 'https://doi.org/10.1000/no.abs',
          abstract_inverted_index: null,
          authorships: [{ author: { display_name: 'Bob Scholar' } }],
          open_access: { is_oa: false, oa_status: 'closed' },
          primary_location: { source: { display_name: 'Journal B' } }
        }
      ]
    })
  });

  try {
    const res = await searchOpenAlex('transformers');
    assert.equal(res.status, 'success');
    assert.equal(res.papers.length, 2);

    const withAbs = res.papers[0];
    assert.equal(withAbs.abstract, 'Empirical study of transformers');
    assert.equal(withAbs.abstract_available, true);
    assert.equal(withAbs.content_availability_status, 'actual_abstract');

    const withoutAbs = res.papers[1];
    assert.equal(withoutAbs.abstract, null);
    assert.equal(withoutAbs.abstract_available, false);
    assert.equal(withoutAbs.content_availability_status, 'metadata_only');
    assert.equal(withoutAbs.title, 'OpenAlex Record Without Abstract');
    assert.equal(withoutAbs.doi, '10.1000/no.abs');
    assert.deepEqual(withoutAbs.authors, ['Bob Scholar']);
  } finally {
    global.fetch = originalFetch;
  }
});

test('searchCrossref and searchSemanticScholar return null when abstract is absent and never fabricate registry fallback text', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('crossref.org')) {
      return {
        ok: true,
        json: async () => ({
          message: {
            items: [
              {
                title: ['Crossref Metadata Only Paper'],
                published: { 'date-parts': [[2022]] },
                DOI: '10.1000/cr.only',
                author: [{ given: 'Carol', family: 'Author' }],
                'container-title': ['Quarterly Review'],
                URL: 'https://doi.org/10.1000/cr.only'
              }
            ]
          }
        })
      };
    }
    return {
      ok: true,
      json: async () => ({
        data: [
          {
            paperId: 's2abcdef123456',
            title: 'Semantic Scholar Metadata Only Paper',
            abstract: null,
            year: 2024,
            authors: [{ name: 'Dan Scientist' }],
            externalIds: { DOI: '10.1000/s2.only' },
            url: 'https://www.semanticscholar.org/paper/s2abcdef123456'
          }
        ]
      })
    };
  };

  try {
    const cr = await searchCrossref('metadata test');
    assert.equal(cr.papers.length, 1);
    assert.equal(cr.papers[0].abstract, null);
    assert.equal(cr.papers[0].abstract_available, false);
    assert.equal(cr.papers[0].content_availability_status, 'metadata_only');
    assert.equal(cr.papers[0].doi, '10.1000/cr.only');

    const s2 = await searchSemanticScholar('metadata test');
    assert.equal(s2.papers.length, 1);
    assert.equal(s2.papers[0].abstract, null);
    assert.equal(s2.papers[0].abstract_available, false);
    assert.equal(s2.papers[0].content_availability_status, 'metadata_only');
  } finally {
    global.fetch = originalFetch;
  }
});

test('searchArxiv parses genuine Atom summary as actual_abstract', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    text: async () => `
      <feed>
        <entry>
          <id>http://arxiv.org/abs/2401.00001v1</id>
          <title>Sparse Attention Preprint</title>
          <summary>We evaluate sparse attention across long sequence benchmarks with 16k tokens.</summary>
          <published>2024-01-15T00:00:00Z</published>
          <author><name>Eve Preprint</name></author>
          <link title="pdf" href="http://arxiv.org/pdf/2401.00001v1" type="application/pdf" />
        </entry>
      </feed>
    `
  });

  try {
    const arx = await searchArxiv('sparse attention');
    assert.equal(arx.papers.length, 1);
    assert.equal(arx.papers[0].abstract, 'We evaluate sparse attention across long sequence benchmarks with 16k tokens.');
    assert.equal(arx.papers[0].abstract_available, true);
    assert.equal(arx.papers[0].content_availability_status, 'actual_abstract');
  } finally {
    global.fetch = originalFetch;
  }
});

test('executeAcademicSearch executes pipeline, deduplicates, and produces valid Module 2 Output', async () => {
  const result = await executeAcademicSearch({
    topic: 'Attention Mechanisms in Deep Learning',
    question: 'How do self-attention mechanisms scale?',
    domain: 'Computer Science',
    keywords: ['attention', 'transformer'],
    yearRange: [2016, 2026],
    preferredSources: ['arXiv', 'OpenAlex'],
    papersRequired: 5
  });

  assert.ok(result.papers.length > 0);
  assert.ok(result.output1);
  assert.equal(result.output1.schema_version, '1.0.0');
  assert.equal(result.output1.research_topic, 'Attention Mechanisms in Deep Learning');

  // Verify Module 2 schema acceptance
  const validation = validateModule2Schema(result.output1);
  assert.equal(validation.valid, true, `Validation failed with errors: ${validation.errors.join(', ')}`);
  assert.ok(validation.paperCount >= 1);

  // Check each paper format
  const firstPaper = result.papers[0];
  assert.ok(firstPaper.paper_id.startsWith('rs-paper-'));
  assert.ok(firstPaper.title);
  assert.ok(Array.isArray(firstPaper.authors));
  assert.ok(typeof firstPaper.relevance_score === 'number');
  assert.ok(firstPaper.relevance_explanation);
  assert.ok(firstPaper.verified_source_url);
});

test('executeAcademicSearch retrieves genuine biomedical papers without hardcoded deep learning fallbacks', async () => {
  const result = await executeAcademicSearch({
    topic: 'CRISPR Cas9 Gene Editing Mechanisms',
    question: 'What are the molecular repair pathways following Cas9 cleavage?',
    domain: 'Biomedicine & Health Sciences',
    preferredSources: ['OpenAlex', 'arXiv', 'Crossref'],
    papersRequired: 3
  });

  assert.ok(result.papers.length > 0, 'Should retrieve genuine papers for CRISPR');
  assert.equal(result.stats.usedVerifiedFallback, false, 'Must NOT use hardcoded fallback papers');
  
  // Verify genuine paper attributes
  for (const paper of result.papers) {
    assert.ok(paper.title && paper.title.length > 5, 'Title must be non-empty');
    assert.ok(Array.isArray(paper.authors) && paper.authors.length > 0, 'Authors must be an array');
    assert.ok(paper.verified_source_url.startsWith('http'), 'Source URL must be valid HTTP');
    assert.ok(['OpenAlex', 'arXiv', 'Crossref', 'Semantic Scholar'].includes(paper.source), 'Source must be recognized');
    // Ensure it is NOT about attention mechanisms
    const lowerTitle = paper.title.toLowerCase();
    assert.ok(!lowerTitle.includes('attention is all you need'), 'Must not return hardcoded Attention paper for CRISPR query');
  }

  // Check search metadata
  assert.ok(Array.isArray(result.output1.search_metadata.sources_succeeded));
  assert.ok(result.output1.search_metadata.sources_succeeded.length > 0);
  assert.equal(result.output1.search_metadata.retrieval_status, 'success');
});

test('executeAcademicSearch handles obscure/empty queries without inventing fake papers', async () => {
  const result = await executeAcademicSearch({
    topic: 'xyzqzzqkjhg12345nonexistenttopic987654',
    preferredSources: ['OpenAlex', 'arXiv'],
    papersRequired: 5
  });

  assert.equal(result.papers.length, 0, 'Must return 0 papers for nonexistent query');
  assert.equal(result.stats.usedVerifiedFallback, false, 'Must not inject fake papers');
  assert.equal(result.output1.papers.length, 0);
});
