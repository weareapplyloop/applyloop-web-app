import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { normalizeTemplateData } from './applyloopResumeTemplate.js';

const PAGE_WIDTH = 612; // US Letter 8.5in
const PAGE_HEIGHT = 792; // US Letter 11in
const MARGIN_X = 46;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const BLACK = rgb(0.06, 0.08, 0.12);
const MUTED = rgb(0.24, 0.28, 0.34);
const LINK_BLUE = rgb(0.07, 0.33, 0.8);
const RULE_COLOR = rgb(0.12, 0.14, 0.18);

function sanitizeFileSegment(value = '', fallback = 'Resume') {
  return (
    String(value || '')
      .normalize('NFKD')
      .replace(/[^\w\s-]+/g, '')
      .trim()
      .replace(/[\s-]+/g, '_')
      .slice(0, 60) || fallback
  );
}

/**
 * Filename used when the Applicant downloads the resume from the Workshop
 * to submit to a company portal: e.g. `Cassey_Paula_William_Vaughn.pdf`.
 */
export function formatSubmissionPdfFileName(clientName = '', companyName = '') {
  const clientPart = sanitizeFileSegment(clientName, '');
  const companyPart = sanitizeFileSegment(companyName, '');
  const parts = [clientPart, companyPart].filter(Boolean);
  return `${parts.length > 0 ? parts.join('_') : 'Tailored_Resume'}.pdf`;
}

/**
 * Filename used when saving to the Client's Resume Folder and displaying on
 * dashboards and profiles: e.g. `William_Vaughn.pdf`.
 */
export function formatCompanyPdfFileName(companyName = '') {
  return `${sanitizeFileSegment(companyName, 'Resume')}.pdf`;
}

/**
 * Sanitize Unicode characters into clean WinAnsi-safe equivalents so StandardFonts
 * (Helvetica / Helvetica-Bold) render cleanly without encoding errors.
 */
function toWinAnsi(raw = '') {
  return String(raw || '')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212\u2011]/g, '-')
    .replace(/[\u2022\u25CF\u25AA\u25E6\u2219]/g, '\u2022')
    .replace(/[\u00A0\u202F\u2007\u2009]/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF\u2022]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapText(text, font, fontSize, maxWidth) {
  const clean = toWinAnsi(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Handle exceptionally long single tokens (e.g., long URLs)
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a crisp, multi-page ApplyLoop Master Template PDF Buffer.
 */
export async function buildApplyLoopPdfBuffer(rawData = {}) {
  const data = normalizeTemplateData(rawData);
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${toWinAnsi(data.fullName || 'Resume')} - Resume`);
  pdfDoc.setCreator('ApplyLoop');
  pdfDoc.setProducer('ApplyLoop');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN_TOP;

  const ensureSpace = (neededHeight) => {
    if (y - neededHeight < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };

  const drawDivider = (thickness = 1, gapBefore = 6, gapAfter = 10) => {
    y -= gapBefore;
    ensureSpace(gapAfter + 4);
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_WIDTH - MARGIN_X, y },
      thickness,
      color: RULE_COLOR,
    });
    y -= gapAfter;
  };

  const drawSectionHeading = (title) => {
    ensureSpace(26);
    const label = toWinAnsi(title).toUpperCase();
    const size = 10.5;
    page.drawText(label, {
      x: MARGIN_X,
      y,
      size,
      font: fontBold,
      color: BLACK,
    });
    const textWidth = fontBold.widthOfTextAtSize(label, size);
    page.drawLine({
      start: { x: MARGIN_X, y: y - 2 },
      end: { x: MARGIN_X + textWidth, y: y - 2 },
      thickness: 0.75,
      color: BLACK,
    });
    y -= 15;
  };

  // ── HEADER: Centered Name & Contact Info ──
  const fullName = toWinAnsi(data.fullName || 'CANDIDATE NAME').toUpperCase();
  const nameSize = 18;
  const nameWidth = fontBold.widthOfTextAtSize(fullName, nameSize);
  page.drawText(fullName, {
    x: Math.max(MARGIN_X, (PAGE_WIDTH - nameWidth) / 2),
    y,
    size: nameSize,
    font: fontBold,
    color: BLACK,
  });
  y -= 17;

  const contactItems = [
    data.email ? { text: toWinAnsi(data.email), link: true } : null,
    data.phone ? { text: toWinAnsi(data.phone), link: false } : null,
    data.linkedin ? { text: toWinAnsi(data.linkedin), link: true } : null,
  ].filter(Boolean);

  const contactSize = 9.5;
  if (contactItems.length > 0) {
    const sep = '  |  ';
    const sepWidth = fontRegular.widthOfTextAtSize(sep, contactSize);
    const totalWidth =
      contactItems.reduce(
        (sum, item) => sum + fontRegular.widthOfTextAtSize(item.text, contactSize),
        0
      ) +
      sepWidth * Math.max(0, contactItems.length - 1);

    let cx = Math.max(MARGIN_X, (PAGE_WIDTH - totalWidth) / 2);
    contactItems.forEach((item, idx) => {
      if (idx > 0) {
        page.drawText(sep, {
          x: cx,
          y,
          size: contactSize,
          font: fontRegular,
          color: MUTED,
        });
        cx += sepWidth;
      }
      const w = fontRegular.widthOfTextAtSize(item.text, contactSize);
      page.drawText(item.text, {
        x: cx,
        y,
        size: contactSize,
        font: fontRegular,
        color: item.link ? LINK_BLUE : BLACK,
      });
      if (item.link) {
        page.drawLine({
          start: { x: cx, y: y - 1.5 },
          end: { x: cx + w, y: y - 1.5 },
          thickness: 0.5,
          color: LINK_BLUE,
        });
      }
      cx += w;
    });
    y -= 13;
  }

  if (data.location) {
    const loc = toWinAnsi(data.location);
    const locWidth = fontRegular.widthOfTextAtSize(loc, contactSize);
    page.drawText(loc, {
      x: Math.max(MARGIN_X, (PAGE_WIDTH - locWidth) / 2),
      y,
      size: contactSize,
      font: fontRegular,
      color: BLACK,
    });
    y -= 10;
  }

  drawDivider(1.4, 2, 12);

  // ── SUMMARY ──
  if (data.summary) {
    drawSectionHeading('SUMMARY');
    const summarySize = 9.8;
    const summaryLines = wrapText(data.summary, fontRegular, summarySize, CONTENT_WIDTH);
    for (const line of summaryLines) {
      ensureSpace(14);
      page.drawText(line, {
        x: MARGIN_X,
        y,
        size: summarySize,
        font: fontRegular,
        color: BLACK,
      });
      y -= 13.5;
    }
    drawDivider(0.9, 5, 11);
  }

  // ── TECHNICAL SKILLS ──
  if (data.skillGroups.length > 0) {
    drawSectionHeading('TECHNICAL SKILLS');
    const size = 9.6;
    const bulletIndent = 10;
    for (const group of data.skillGroups) {
      const catText = `${toWinAnsi(group.category)}: `;
      const itemsText = toWinAnsi((group.items || []).join(', '));
      const fullLine = `${catText}${itemsText}`;
      const wrapped = wrapText(fullLine, fontRegular, size, CONTENT_WIDTH - bulletIndent);

      wrapped.forEach((line, lineIdx) => {
        ensureSpace(13.5);
        if (lineIdx === 0) {
          page.drawText('\u2022', {
            x: MARGIN_X + 1,
            y,
            size,
            font: fontBold,
            color: BLACK,
          });
          const catPrefix = line.startsWith(catText) ? catText : '';
          if (catPrefix) {
            page.drawText(catPrefix, {
              x: MARGIN_X + bulletIndent,
              y,
              size,
              font: fontBold,
              color: BLACK,
            });
            const catWidth = fontBold.widthOfTextAtSize(catPrefix, size);
            const rest = line.slice(catPrefix.length);
            if (rest) {
              page.drawText(rest, {
                x: MARGIN_X + bulletIndent + catWidth,
                y,
                size,
                font: fontRegular,
                color: BLACK,
              });
            }
          } else {
            page.drawText(line, {
              x: MARGIN_X + bulletIndent,
              y,
              size,
              font: fontRegular,
              color: BLACK,
            });
          }
        } else {
          page.drawText(line, {
            x: MARGIN_X + bulletIndent,
            y,
            size,
            font: fontRegular,
            color: BLACK,
          });
        }
        y -= 13;
      });
      y -= 1.5;
    }
    drawDivider(0.9, 5, 11);
  }

  // ── PROFESSIONAL EXPERIENCE ──
  if (data.experience.length > 0) {
    drawSectionHeading('PROFESSIONAL EXPERIENCE');
    const bodySize = 9.6;

    data.experience.forEach((exp, idx) => {
      if (idx > 0) y -= 6;
      ensureSpace(44);

      const company = toWinAnsi(exp.company || '').toUpperCase();
      const loc = toWinAnsi(exp.location || '');
      page.drawText(company, {
        x: MARGIN_X,
        y,
        size: 10,
        font: fontBold,
        color: BLACK,
      });
      if (loc) {
        const locW = fontBold.widthOfTextAtSize(loc, 9.6);
        page.drawText(loc, {
          x: PAGE_WIDTH - MARGIN_X - locW,
          y,
          size: 9.6,
          font: fontBold,
          color: BLACK,
        });
      }
      y -= 13;

      const roleTitle = toWinAnsi(exp.title || '');
      const dates = toWinAnsi(exp.dates || '');
      if (roleTitle || dates) {
        if (roleTitle) {
          page.drawText(roleTitle, {
            x: MARGIN_X,
            y,
            size: 9.6,
            font: fontRegular,
            color: BLACK,
          });
          const titleW = fontRegular.widthOfTextAtSize(roleTitle, 9.6);
          page.drawLine({
            start: { x: MARGIN_X, y: y - 1.5 },
            end: { x: MARGIN_X + titleW, y: y - 1.5 },
            thickness: 0.5,
            color: BLACK,
          });
        }
        if (dates) {
          const datesW = fontRegular.widthOfTextAtSize(dates, 9.5);
          page.drawText(dates, {
            x: PAGE_WIDTH - MARGIN_X - datesW,
            y,
            size: 9.5,
            font: fontRegular,
            color: MUTED,
          });
        }
        y -= 13.5;
      }

      const bulletIndent = 12;
      for (const bullet of exp.bullets || []) {
        const lines = wrapText(bullet, fontRegular, bodySize, CONTENT_WIDTH - bulletIndent);
        lines.forEach((line, lIdx) => {
          ensureSpace(13);
          if (lIdx === 0) {
            page.drawText('\u2022', {
              x: MARGIN_X + 2,
              y,
              size: bodySize,
              font: fontBold,
              color: BLACK,
            });
          }
          page.drawText(line, {
            x: MARGIN_X + bulletIndent,
            y,
            size: bodySize,
            font: fontRegular,
            color: BLACK,
          });
          y -= 12.8;
        });
        y -= 1.2;
      }
    });
    drawDivider(0.9, 5, 11);
  }

  // ── EDUCATION ──
  if (data.education.length > 0) {
    drawSectionHeading('EDUCATION');
    for (const edu of data.education) {
      ensureSpace(28);
      const school = toWinAnsi(edu.institution || '');
      const loc = toWinAnsi(edu.location || '');
      const degree = toWinAnsi(edu.degree || '');
      const dates = toWinAnsi(edu.dates || '');

      if (school) {
        page.drawText(school, {
          x: MARGIN_X,
          y,
          size: 9.8,
          font: fontBold,
          color: BLACK,
        });
      }
      if (loc) {
        const locW = fontRegular.widthOfTextAtSize(loc, 9.4);
        page.drawText(loc, {
          x: PAGE_WIDTH - MARGIN_X - locW,
          y,
          size: 9.4,
          font: fontRegular,
          color: MUTED,
        });
      }
      y -= 13;

      if (degree || dates) {
        if (degree) {
          page.drawText(degree, {
            x: MARGIN_X,
            y,
            size: 9.5,
            font: fontRegular,
            color: BLACK,
          });
        }
        if (dates) {
          const datesW = fontRegular.widthOfTextAtSize(dates, 9.4);
          page.drawText(dates, {
            x: PAGE_WIDTH - MARGIN_X - datesW,
            y,
            size: 9.4,
            font: fontRegular,
            color: MUTED,
          });
        }
        y -= 14;
      }
    }
    if (data.certifications.length > 0) {
      drawDivider(0.9, 4, 11);
    }
  }

  // ── CERTIFICATIONS ──
  if (data.certifications.length > 0) {
    drawSectionHeading('CERTIFICATIONS');
    const size = 9.5;
    const indent = 12;
    for (const cert of data.certifications) {
      const lines = wrapText(cert, fontRegular, size, CONTENT_WIDTH - indent);
      lines.forEach((line, lIdx) => {
        ensureSpace(13);
        if (lIdx === 0) {
          page.drawText('\u2022', {
            x: MARGIN_X + 2,
            y,
            size,
            font: fontBold,
            color: BLACK,
          });
        }
        page.drawText(line, {
          x: MARGIN_X + indent,
          y,
          size,
          font: fontRegular,
          color: BLACK,
        });
        y -= 12.8;
      });
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
