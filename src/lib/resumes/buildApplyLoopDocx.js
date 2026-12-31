import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import { normalizeTemplateData } from './applyloopResumeTemplate.js';

const FONT = 'Calibri';

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

function makeDividerParagraph() {
  return new Paragraph({
    spacing: { before: 80, after: 100 },
    border: {
      bottom: {
        style: BorderStyle.SINGLE,
        size: 12,
        color: '000000',
        space: 1,
      },
    },
    children: [],
  });
}

function makeSectionHeading(title) {
  return new Paragraph({
    spacing: { before: 80, after: 80 },
    children: [
      new TextRun({
        text: title.toUpperCase(),
        bold: true,
        underline: { type: UnderlineType.SINGLE },
        font: FONT,
        size: 21,
        color: '000000',
      }),
    ],
  });
}

function makeTwoColumnRow({ leftRuns, rightRuns, spaceBefore = 80, spaceAfter = 20 }) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 74, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 80 },
            children: [
              new Paragraph({
                spacing: { before: spaceBefore, after: spaceAfter },
                children: leftRuns,
              }),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 80, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: spaceBefore, after: spaceAfter },
                children: rightRuns,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

/**
 * Generates an authentic `.docx` Buffer matching ApplyLoop's exact Master Resume Template
 * (centered bold ALL CAPS header, pipe-separated blue contact row, thick black section dividers,
 * underlined ALL CAPS section titles, grouped technical skills, right-aligned locations/dates).
 */
export async function buildApplyLoopDocxBuffer(rawData = {}) {
  const data = normalizeTemplateData(rawData);
  const children = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 40 },
      children: [
        new TextRun({
          text: data.fullName.toUpperCase(),
          bold: true,
          font: FONT,
          size: 36,
          color: '000000',
        }),
      ],
    })
  );

  const contactRuns = [];
  const contactItems = [
    data.email ? { text: data.email, linkStyle: true } : null,
    data.phone ? { text: data.phone, linkStyle: false } : null,
    data.linkedin ? { text: data.linkedin, linkStyle: true } : null,
    data.location ? { text: data.location, linkStyle: false } : null,
  ].filter(Boolean);

  contactItems.forEach((item, idx) => {
    if (idx > 0) {
      contactRuns.push(
        new TextRun({
          text: ' | ',
          font: FONT,
          size: 20,
          color: '000000',
        })
      );
    }
    contactRuns.push(
      new TextRun({
        text: item.text,
        font: FONT,
        size: 20,
        color: item.linkStyle ? '1155CC' : '000000',
        underline: item.linkStyle ? { type: UnderlineType.SINGLE } : undefined,
      })
    );
  });

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 60 },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 14,
          color: '000000',
          space: 4,
        },
      },
      children: contactRuns,
    })
  );

  if (data.summary) {
    children.push(makeSectionHeading('SUMMARY'));
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 60, line: 260 },
        children: [
          new TextRun({
            text: data.summary,
            font: FONT,
            size: 20,
            color: '000000',
          }),
        ],
      })
    );
    children.push(makeDividerParagraph());
  }

  if (data.skillGroups.length > 0) {
    children.push(makeSectionHeading('TECHNICAL SKILLS'));
    for (const group of data.skillGroups) {
      children.push(
        new Paragraph({
          spacing: { before: 40, after: 40, line: 250 },
          indent: { left: 180, hanging: 180 },
          children: [
            new TextRun({
              text: `● ${group.category}: `,
              bold: true,
              font: FONT,
              size: 20,
              color: '000000',
            }),
            new TextRun({
              text: group.items.join(', '),
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
        })
      );
    }
    children.push(makeDividerParagraph());
  }

  if (data.experience.length > 0) {
    children.push(makeSectionHeading('PROFESSIONAL EXPERIENCE'));
    data.experience.forEach((exp, idx) => {
      children.push(
        makeTwoColumnRow({
          spaceBefore: idx === 0 ? 40 : 140,
          spaceAfter: 10,
          leftRuns: [
            new TextRun({
              text: (exp.company || '').toUpperCase(),
              bold: true,
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
          rightRuns: [
            new TextRun({
              text: exp.location || '',
              bold: true,
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
        })
      );

      if (exp.title || exp.dates) {
        children.push(
          makeTwoColumnRow({
            spaceBefore: 0,
            spaceAfter: 40,
            leftRuns: [
              new TextRun({
                text: exp.title || '',
                underline: { type: UnderlineType.SINGLE },
                font: FONT,
                size: 20,
                color: '000000',
              }),
            ],
            rightRuns: [
              new TextRun({
                text: exp.dates || '',
                font: FONT,
                size: 20,
                color: '000000',
              }),
            ],
          })
        );
      }

      for (const bullet of exp.bullets) {
        children.push(
          new Paragraph({
            spacing: { before: 20, after: 30, line: 245 },
            indent: { left: 260, hanging: 160 },
            children: [
              new TextRun({
                text: `•  ${bullet}`,
                font: FONT,
                size: 20,
                color: '000000',
              }),
            ],
          })
        );
      }
    });
    children.push(makeDividerParagraph());
  }

  if (data.education.length > 0) {
    children.push(makeSectionHeading('EDUCATION'));
    data.education.forEach((edu, idx) => {
      children.push(
        makeTwoColumnRow({
          spaceBefore: idx === 0 ? 40 : 100,
          spaceAfter: 10,
          leftRuns: [
            new TextRun({
              text: (edu.institution || '').toUpperCase(),
              bold: true,
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
          rightRuns: [
            new TextRun({
              text: edu.location || '',
              bold: true,
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
        })
      );

      if (edu.degree || edu.dates) {
        children.push(
          makeTwoColumnRow({
            spaceBefore: 0,
            spaceAfter: 40,
            leftRuns: [
              new TextRun({
                text: edu.degree || '',
                bold: true,
                font: FONT,
                size: 20,
                color: '000000',
              }),
            ],
            rightRuns: [
              new TextRun({
                text: edu.dates || '',
                font: FONT,
                size: 20,
                color: '000000',
              }),
            ],
          })
        );
      }
    });
    children.push(makeDividerParagraph());
  }

  if (data.certifications.length > 0) {
    children.push(makeSectionHeading('CERTIFICATIONS'));
    for (const cert of data.certifications) {
      children.push(
        new Paragraph({
          spacing: { before: 20, after: 40 },
          children: [
            new TextRun({
              text: cert,
              font: FONT,
              size: 20,
              color: '000000',
            }),
          ],
        })
      );
    }
  }

  if (data.languages.length > 0) {
    children.push(makeDividerParagraph());
    children.push(makeSectionHeading('LANGUAGES'));
    children.push(
      new Paragraph({
        spacing: { before: 20, after: 40 },
        children: [
          new TextRun({
            text: data.languages.join(' | '),
            font: FONT,
            size: 20,
            color: '000000',
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              bottom: 720,
              left: 864,
              right: 864,
            },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
