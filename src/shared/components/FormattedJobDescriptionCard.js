import { useState } from 'react';
import { FiCheck, FiCopy, FiFileText } from 'react-icons/fi';

const HEADING_PATTERNS = [
  /^(?:about\s+the\s+(?:job|role|position|company|team)|overview|job\s+(?:summary|description|overview)|position\s+summary|role\s+overview|the\s+opportunity)\s*:?$/i,
  /^(?:key\s+|core\s+|primary\s+|essential\s+)?(?:responsibilities|duties|what\s+you['’]ll\s+do|day\s+to\s+day|in\s+this\s+role)\s*:?$/i,
  /^(?:required\s+|minimum\s+|basic\s+|preferred\s+|desired\s+|bonus\s+)?(?:qualifications|requirements|skills|experience|what\s+you\s+bring|who\s+you\s+are|education)\s*:?$/i,
  /^(?:benefits|perks|compensation|salary|why\s+join\s+us|what\s+we\s+offer|equal\s+opportunity)\s*:?$/i,
];

function isSubheading(line = '') {
  const s = String(line || '').trim();
  if (!s || s.length > 72) return false;
  if (HEADING_PATTERNS.some((re) => re.test(s))) return true;
  // Short title-like line ending in ":" (e.g. "Strategic Finance Manager Responsibilities:")
  if (s.endsWith(':') && s.split(/\s+/).length <= 8 && !/[.!?]\s/.test(s)) return true;
  return false;
}

function parseJobDescriptionBlocks(rawItems = []) {
  const rawText = (Array.isArray(rawItems) ? rawItems : [rawItems])
    .filter(Boolean)
    .join('\n\n')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!rawText) return { blocks: [], rawText: '' };

  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
  const blocks = [];
  let inListSection = false;

  for (const line of lines) {
    if (isSubheading(line)) {
      const cleanHeading = line.replace(/:$/, '').trim();
      blocks.push({ type: 'heading', text: cleanHeading });
      inListSection = /responsibilities|duties|qualifications|requirements|skills|what you|benefits|perks|offer|experience|bring/i.test(
        cleanHeading
      );
      continue;
    }

    const explicitBullet = /^[•●▪■◦*-]\s+/.test(line);
    const cleaned = line.replace(/^[•●▪■◦*-]\s+/, '').trim();

    if (explicitBullet || (inListSection && cleaned.length <= 240)) {
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'list') {
        last.items.push(cleaned);
      } else {
        blocks.push({ type: 'list', items: [cleaned] });
      }
    } else {
      blocks.push({ type: 'paragraph', text: cleaned });
    }
  }

  return { blocks, rawText };
}

/**
 * Clean, single-surface Job Description card with structured subheadings,
 * comfortable 14.5px typography, bullet styling, and 1-click Copy JD button.
 */
export default function FormattedJobDescriptionCard({
  jobDetails = [],
  title = 'Job Description',
}) {
  const [copied, setCopied] = useState(false);
  const { blocks, rawText } = parseJobDescriptionBlocks(jobDetails);

  const handleCopy = async () => {
    if (!rawText) return;
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <section
      style={{
        marginTop: 22,
        borderRadius: 14,
        border: '1px solid #e2e8f0',
        background: '#fff',
        boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
        overflow: 'hidden',
      }}
    >
      {/* Card Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '15px 22px',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: '#eff6ff',
              color: '#1E50C3',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 15,
            }}
          >
            <FiFileText />
          </span>
          <h3
            style={{
              margin: 0,
              fontSize: 15,
              fontWeight: 700,
              color: '#0f172a',
              letterSpacing: '-0.01em',
            }}
          >
            {title}
          </h3>
        </div>

        {rawText && (
          <button
            type="button"
            onClick={handleCopy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copied ? <FiCheck color="#059669" /> : <FiCopy />}
            {copied ? 'Copied' : 'Copy JD'}
          </button>
        )}
      </div>

      {/* Structured Content */}
      <div style={{ padding: '22px 26px', maxWidth: 820 }}>
        {blocks.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: '#64748b' }}>
            No job description recorded for this application.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {blocks.map((block, idx) => {
              if (block.type === 'heading') {
                return (
                  <h4
                    key={idx}
                    style={{
                      margin: idx === 0 ? '0 0 2px' : '10px 0 2px',
                      fontSize: 15,
                      fontWeight: 700,
                      color: '#0f172a',
                      letterSpacing: '-0.01em',
                      paddingBottom: 6,
                      borderBottom: '1px solid #f1f5f9',
                    }}
                  >
                    {block.text}
                  </h4>
                );
              }

              if (block.type === 'list') {
                return (
                  <ul
                    key={idx}
                    style={{
                      margin: 0,
                      padding: 0,
                      listStyle: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 9,
                    }}
                  >
                    {block.items.map((item, bIdx) => (
                      <li
                        key={bIdx}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 10,
                          fontSize: 14.5,
                          lineHeight: 1.65,
                          color: '#334155',
                        }}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: '#2563eb',
                            marginTop: 9,
                            flexShrink: 0,
                          }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                );
              }

              return (
                <p
                  key={idx}
                  style={{
                    margin: 0,
                    fontSize: 14.5,
                    lineHeight: 1.72,
                    color: '#334155',
                  }}
                >
                  {block.text}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
