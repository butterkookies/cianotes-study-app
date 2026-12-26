import {
  PAPER_DIMENSIONS_PT,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type PaperTemplate,
} from '@cianotes/shared-types';
import { generateNKeysBetween } from 'fractional-indexing';

export const DEMO_USER_ID = '11111111-1111-4111-8111-111111111111';

const SHA_BIO_PDF = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SHA_MATH_PDF = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const SHA_CHEM_PDF = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

const NOW_ISO = '2026-12-26T06:00:00Z';

export const FOLDER_IDS = {
  fallSemester: '20000000-0000-4000-8000-000000000001',
  bio204: '20000000-0000-4000-8000-000000000002',
  math301: '20000000-0000-4000-8000-000000000003',
  chem210: '20000000-0000-4000-8000-000000000004',
  archive: '20000000-0000-4000-8000-000000000005',
} as const;

export const NOTEBOOK_IDS = {
  bio204: '30000000-0000-4000-8000-000000000001',
  math301: '30000000-0000-4000-8000-000000000002',
  chem210: '30000000-0000-4000-8000-000000000003',
  hist112: '30000000-0000-4000-8000-000000000004',
} as const;

export function createInitialFolders(): Folder[] {
  const keys = generateNKeysBetween(null, null, 5);
  return [
    {
      id: FOLDER_IDS.fallSemester,
      userId: DEMO_USER_ID,
      parentId: null,
      name: 'Fall Semester',
      colorToken: '#524E47',
      sortIndex: keys[0] ?? 'a0',
      deletedAt: null,
      updatedAt: NOW_ISO,
    },
    {
      id: FOLDER_IDS.bio204,
      userId: DEMO_USER_ID,
      parentId: FOLDER_IDS.fallSemester,
      name: 'BIO 204',
      colorToken: '#4A6B53',
      sortIndex: keys[1] ?? 'a1',
      deletedAt: null,
      updatedAt: NOW_ISO,
    },
    {
      id: FOLDER_IDS.math301,
      userId: DEMO_USER_ID,
      parentId: FOLDER_IDS.fallSemester,
      name: 'MATH 301',
      colorToken: '#273445',
      sortIndex: keys[2] ?? 'a2',
      deletedAt: null,
      updatedAt: NOW_ISO,
    },
    {
      id: FOLDER_IDS.chem210,
      userId: DEMO_USER_ID,
      parentId: FOLDER_IDS.fallSemester,
      name: 'CHEM 210',
      colorToken: '#9A5236',
      sortIndex: keys[3] ?? 'a3',
      deletedAt: null,
      updatedAt: NOW_ISO,
    },
    {
      id: FOLDER_IDS.archive,
      userId: DEMO_USER_ID,
      parentId: null,
      name: 'General Seminars',
      colorToken: '#767168',
      sortIndex: keys[4] ?? 'a4',
      deletedAt: null,
      updatedAt: NOW_ISO,
    },
  ];
}

function makePdfPage(
  pageId: string,
  index: string,
  sourceAssetId: string,
  sourcePageIndex: number,
  size: { w: number; h: number },
  bookmarked: boolean,
  hasAnnotations: boolean,
): PageDescriptor {
  return {
    pageId,
    kind: 'pdf',
    index,
    sourceAssetId,
    sourcePageIndex,
    pdfRotationDelta: 0,
    widthPt: size.w,
    heightPt: size.h,
    bookmarked,
    hasAnnotations,
    thumbRev: 1,
  };
}

function makePaperPage(
  pageId: string,
  index: string,
  templateId: PaperTemplate,
  size: { w: number; h: number },
  bookmarked: boolean,
  hasAnnotations: boolean,
): PageDescriptor {
  return {
    pageId,
    kind: 'paper',
    index,
    templateId,
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    widthPt: size.w,
    heightPt: size.h,
    bookmarked,
    hasAnnotations,
    thumbRev: 1,
  };
}

export function createInitialPagesByNotebook(): Record<string, PageDescriptor[]> {
  const bioKeys = generateNKeysBetween(null, null, 8);
  const mathKeys = generateNKeysBetween(null, null, 6);
  const chemKeys = generateNKeysBetween(null, null, 6);
  const histKeys = generateNKeysBetween(null, null, 3);

  return {
    [NOTEBOOK_IDS.bio204]: [
      makePdfPage('41000000-0000-4000-8000-000000000001', bioKeys[0] ?? 'a0', SHA_BIO_PDF, 0, PAPER_DIMENSIONS_PT.A4, false, true),
      makePdfPage('41000000-0000-4000-8000-000000000002', bioKeys[1] ?? 'a1', SHA_BIO_PDF, 1, PAPER_DIMENSIONS_PT.A4, true, true),
      makePaperPage('41000000-0000-4000-8000-000000000003', bioKeys[2] ?? 'a2', 'cornell', PAPER_DIMENSIONS_PT.A4, true, true),
      makePdfPage('41000000-0000-4000-8000-000000000004', bioKeys[3] ?? 'a3', SHA_BIO_PDF, 2, PAPER_DIMENSIONS_PT.A4, false, false),
      makePaperPage('41000000-0000-4000-8000-000000000005', bioKeys[4] ?? 'a4', 'dot', PAPER_DIMENSIONS_PT.A4, false, true),
      makePdfPage('41000000-0000-4000-8000-000000000006', bioKeys[5] ?? 'a5', SHA_BIO_PDF, 3, PAPER_DIMENSIONS_PT.A4, false, false),
      makePdfPage('41000000-0000-4000-8000-000000000007', bioKeys[6] ?? 'a6', SHA_BIO_PDF, 4, PAPER_DIMENSIONS_PT.A4, false, true),
      makePaperPage('41000000-0000-4000-8000-000000000008', bioKeys[7] ?? 'a7', 'ruled', PAPER_DIMENSIONS_PT.A4, false, false),
    ],
    [NOTEBOOK_IDS.math301]: [
      makePdfPage('42000000-0000-4000-8000-000000000001', mathKeys[0] ?? 'a0', SHA_MATH_PDF, 0, PAPER_DIMENSIONS_PT.B5, true, true),
      makePaperPage('42000000-0000-4000-8000-000000000002', mathKeys[1] ?? 'a1', 'grid', PAPER_DIMENSIONS_PT.B5, false, true),
      makePdfPage('42000000-0000-4000-8000-000000000003', mathKeys[2] ?? 'a2', SHA_MATH_PDF, 1, PAPER_DIMENSIONS_PT.B5, false, false),
      makePaperPage('42000000-0000-4000-8000-000000000004', mathKeys[3] ?? 'a3', 'grid', PAPER_DIMENSIONS_PT.B5, true, true),
      makePdfPage('42000000-0000-4000-8000-000000000005', mathKeys[4] ?? 'a4', SHA_MATH_PDF, 2, PAPER_DIMENSIONS_PT.B5, false, false),
      makePaperPage('42000000-0000-4000-8000-000000000006', mathKeys[5] ?? 'a5', 'planner', PAPER_DIMENSIONS_PT.B5, false, false),
    ],
    [NOTEBOOK_IDS.chem210]: [
      makePdfPage('43000000-0000-4000-8000-000000000001', chemKeys[0] ?? 'a0', SHA_CHEM_PDF, 0, PAPER_DIMENSIONS_PT.SLIDE_16_9, false, true),
      makePdfPage('43000000-0000-4000-8000-000000000002', chemKeys[1] ?? 'a1', SHA_CHEM_PDF, 1, PAPER_DIMENSIONS_PT.SLIDE_16_9, false, false),
      makePaperPage('43000000-0000-4000-8000-000000000003', chemKeys[2] ?? 'a2', 'blank', PAPER_DIMENSIONS_PT.SLIDE_16_9, true, true),
      makePdfPage('43000000-0000-4000-8000-000000000004', chemKeys[3] ?? 'a3', SHA_CHEM_PDF, 2, PAPER_DIMENSIONS_PT.SLIDE_16_9, false, true),
      makePdfPage('43000000-0000-4000-8000-000000000005', chemKeys[4] ?? 'a4', SHA_CHEM_PDF, 3, PAPER_DIMENSIONS_PT.SLIDE_16_9, false, false),
      makePaperPage('43000000-0000-4000-8000-000000000006', chemKeys[5] ?? 'a5', 'dot', PAPER_DIMENSIONS_PT.SLIDE_16_9, false, false),
    ],
    [NOTEBOOK_IDS.hist112]: [
      makePaperPage('44000000-0000-4000-8000-000000000001', histKeys[0] ?? 'a0', 'ruled', PAPER_DIMENSIONS_PT.A5, false, true),
      makePaperPage('44000000-0000-4000-8000-000000000002', histKeys[1] ?? 'a1', 'cornell', PAPER_DIMENSIONS_PT.A5, false, false),
      makePaperPage('44000000-0000-4000-8000-000000000003', histKeys[2] ?? 'a2', 'blank', PAPER_DIMENSIONS_PT.A5, false, false),
    ],
  };
}

export function createInitialNotebooks(): NotebookSummary[] {
  return [
    {
      id: NOTEBOOK_IDS.bio204,
      userId: DEMO_USER_ID,
      folderId: FOLDER_IDS.bio204,
      title: 'BIO 204 Cell Biology',
      coverSpec: {
        sizePreset: 'A4',
        binding: 'muji-cloth-tape',
        stock: 'kraft',
        colorToken: '#DFD3BE',
        spineColorToken: '#2D4739',
        label: {
          courseCode: 'BIO 204',
          title: 'Cell Biology',
          term: 'Fall 2026',
          position: 'middle-band',
          style: 'paper-label',
        },
        customArtAssetSha256: null,
        renderedCoverSha256: null,
      },
      defaultPageSpec: {
        sizePreset: 'A4',
        widthPt: PAPER_DIMENSIONS_PT.A4.w,
        heightPt: PAPER_DIMENSIONS_PT.A4.h,
        templateId: 'cornell',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
      },
      lastOpenedPageId: '41000000-0000-4000-8000-000000000003',
      pageCount: 8,
      driveBackupFileId: null,
      isBookmarked: false,
      dueReviewCount: 12,
      deletedAt: null,
      createdAt: '2026-09-04T09:00:00Z',
      updatedAt: '2026-12-26T05:40:00Z',
    },
    {
      id: NOTEBOOK_IDS.math301,
      userId: DEMO_USER_ID,
      folderId: FOLDER_IDS.math301,
      title: 'MATH 301 Linear Algebra',
      coverSpec: {
        sizePreset: 'B5',
        binding: 'double-ring-spiral',
        stock: 'ivory',
        colorToken: '#FAF9F6',
        label: {
          courseCode: 'MATH 301',
          title: 'Linear Algebra',
          term: 'Fall 2026',
          position: 'top-center',
          style: 'minimal-ink',
        },
        customArtAssetSha256: null,
        renderedCoverSha256: null,
      },
      defaultPageSpec: {
        sizePreset: 'B5',
        widthPt: PAPER_DIMENSIONS_PT.B5.w,
        heightPt: PAPER_DIMENSIONS_PT.B5.h,
        templateId: 'grid',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
      },
      lastOpenedPageId: '42000000-0000-4000-8000-000000000004',
      pageCount: 6,
      driveBackupFileId: null,
      isBookmarked: true,
      dueReviewCount: 7,
      deletedAt: null,
      createdAt: '2026-09-06T10:30:00Z',
      updatedAt: '2026-12-25T21:15:00Z',
    },
    {
      id: NOTEBOOK_IDS.chem210,
      userId: DEMO_USER_ID,
      folderId: FOLDER_IDS.chem210,
      title: 'CHEM 210 Organic Chemistry',
      coverSpec: {
        sizePreset: 'SLIDE_16_9',
        binding: 'translucent-frosted-pp',
        stock: 'slate',
        colorToken: '#2D3236',
        label: {
          courseCode: 'CHEM 210',
          title: 'Organic Chemistry',
          term: 'Fall 2026',
          position: 'lower-left',
          style: 'paper-label',
        },
        customArtAssetSha256: null,
        renderedCoverSha256: null,
      },
      defaultPageSpec: {
        sizePreset: 'SLIDE_16_9',
        widthPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.w,
        heightPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.h,
        templateId: 'dot',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
      },
      lastOpenedPageId: '43000000-0000-4000-8000-000000000003',
      pageCount: 6,
      driveBackupFileId: null,
      isBookmarked: false,
      dueReviewCount: 4,
      deletedAt: null,
      createdAt: '2026-09-10T14:00:00Z',
      updatedAt: '2026-12-24T19:00:00Z',
    },
    {
      id: NOTEBOOK_IDS.hist112,
      userId: DEMO_USER_ID,
      folderId: FOLDER_IDS.archive,
      title: 'HIST 112 Seminar Readings',
      coverSpec: {
        sizePreset: 'A5',
        binding: 'hardcover-linen',
        stock: 'linen',
        colorToken: '#273445',
        label: {
          courseCode: 'HIST 112',
          title: 'Seminar Readings',
          term: 'Spring 2026',
          position: 'middle-band',
          style: 'stamped-foil',
        },
        customArtAssetSha256: null,
        renderedCoverSha256: null,
      },
      defaultPageSpec: {
        sizePreset: 'A5',
        widthPt: PAPER_DIMENSIONS_PT.A5.w,
        heightPt: PAPER_DIMENSIONS_PT.A5.h,
        templateId: 'ruled',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
      },
      lastOpenedPageId: '44000000-0000-4000-8000-000000000001',
      pageCount: 3,
      driveBackupFileId: null,
      isBookmarked: false,
      dueReviewCount: 0,
      deletedAt: '2026-12-20T12:00:00Z',
      createdAt: '2026-03-02T08:00:00Z',
      updatedAt: '2026-12-20T12:00:00Z',
    },
  ];
}

export function sortPagesByIndex(pages: readonly PageDescriptor[]): PageDescriptor[] {
  return [...pages].sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
}
