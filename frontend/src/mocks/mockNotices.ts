import {
  Notice,
  NoticeDetail,
  SearchResponse,
  SearchResultItem,
  AskResponse,
  AskRequest,
  SearchParams,
} from '../types/notice';

/**
 * 6 Realistic mock notices for Kirori Mal College (CAI Campus Intelligence)
 * Covering Admissions, Exams, General, Scholarships, and urgent deadlines.
 */
export const mockNotices: Notice[] = [
  {
    id: 'notif-adm-2026-001',
    title: 'Postgraduate Admissions 2026-27: Round 2 Seat Allocation & Physical Document Verification',
    reference_number: 'KMC/ADM/2026/PG-02',
    category: 'Admissions',
    summary:
      'Shortlisted candidates for PG courses must report to Room 102 with original mark sheets and fee receipts before the closing hour. Failure to verify will forfeit the provisional seat.',
    audiences: ['student'],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Final Document Verification & Fee Confirmation Deadline',
        starts_on: '2026-11-20',
      },
    ],
    relationship_status: 'current',
    published_at: '2026-11-10',
    source_page_count: 2,
  },
  {
    id: 'notif-exam-2026-002',
    title: 'Urgent: Submission of Examination Fees & Portal Clearance for Semesters III and V',
    reference_number: 'KMC/EXAM/2026/ODD-FEE-14',
    category: 'Exams',
    summary:
      'All regular students appearing for odd semester examinations must clear outstanding fee dues via the college online payment gateway to generate their hall tickets.',
    audiences: ['student'],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Online Fee Submission Portal Closes',
        starts_on: '2026-11-18',
      },
    ],
    relationship_status: 'amended',
    published_at: '2026-11-05',
    source_page_count: 2,
  },
  {
    id: 'notif-gen-2026-003',
    title: 'Annual Inter-College Sports & Athletics Meet 2026: Team Trials and Registration',
    reference_number: 'KMC/SPT/2026/TRIALS-01',
    category: 'General',
    summary:
      'The Department of Physical Education invites interested students to participate in selection trials for athletics, football, and badminton at the college sports ground.',
    audiences: ['all'],
    important_dates: [],
    relationship_status: 'current',
    published_at: '2026-11-08',
    source_page_count: 1,
  },
  {
    id: 'notif-sch-2026-004',
    title: 'Merit-Cum-Means Scholarship 2026: Application Guidelines & Family Income Certificate Verification',
    reference_number: 'KMC/SCH/2026/MCM-04',
    category: 'Scholarships',
    summary:
      'Eligible undergraduate students with annual family income below INR 2.5 Lakhs can submit the prescribed application form along with self-attested supporting documents at Counter 4.',
    audiences: ['student'],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Last Date for Submission of Hard Copies',
        starts_on: '2026-11-25',
      },
    ],
    relationship_status: 'current',
    published_at: '2026-11-01',
    source_page_count: 3,
  },
  {
    id: 'notif-fac-2026-005',
    title: 'One-Week Faculty Development Programme (FDP) on Artificial Intelligence and Digital Pedagogy',
    reference_number: 'CAI/KMC/2026/FDP-AI-01',
    category: 'General',
    summary:
      'Organised by the Centre for Artificial Intelligence, this workshop equips faculty members with generative AI research workflows and modern syllabus design methods.',
    audiences: ['faculty'],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Faculty Online Nomination Deadline',
        starts_on: '2026-11-30',
      },
    ],
    relationship_status: 'current',
    published_at: '2026-11-12',
    source_page_count: 1,
  },
  {
    id: 'notif-stf-2026-006',
    title: 'Campus Electrical Substation Maintenance and Scheduled Power Interruption Circular',
    reference_number: null,
    category: 'General',
    summary:
      'Essential electrical servicing will take place on Saturday between 10:00 AM and 2:00 PM affecting the administrative block and laboratory wings. Backup generators will support core servers.',
    audiences: ['staff'],
    important_dates: [],
    relationship_status: 'current',
    published_at: '2026-11-14',
    source_page_count: 1,
  },
];

/**
 * Detailed Notice records matching docs/API_CONTRACTS.md §5.4
 * Used for offline mock mode in NoticeDetailPage.
 */
export const mockNoticeDetails: Record<string, NoticeDetail> = {
  'notif-adm-2026-001': {
    id: 'notif-adm-2026-001',
    title: 'Postgraduate Admissions 2026-27: Round 2 Seat Allocation & Physical Document Verification',
    reference_number: 'KMC/ADM/2026/PG-02',
    category: 'Admissions',
    summary:
      'The Central Admission Committee announces the publication of the Round 2 provisional seat allotment list for all Postgraduate (MA, M.Sc, M.Com) courses for the academic session 2026-27. All candidates offered admission in this round are required to attend physical document verification in Room 102 (Administrative Wing) between 10:00 AM and 4:00 PM on working days. Please present original certificates, migration certificates, CUET-PG scorecard, and paid fee receipts. Failure to appear for physical verification or submit complete documents within the stipulated timeline will lead to automatic cancellation of provisional admission without further notice.',
    issuing_authority: 'Office of the Dean, Admissions — Kirori Mal College',
    issue_date: '2026-11-10',
    audiences: ['student'],
    audience_targets: [
      {
        role: 'student',
        department: 'Postgraduate Studies',
        year: '1st Year (2026-27)',
        detail: 'Candidates provisionally shortlisted in PG Round 2 allotment',
      },
    ],
    important_dates: [
      {
        kind: 'event',
        label: 'Verification Desk Opens',
        starts_on: '2026-11-12',
        starts_time: '10:00 AM',
        source_page: 1,
      },
      {
        kind: 'deadline',
        label: 'Final Document Verification & Fee Confirmation Deadline',
        starts_on: '2026-11-20',
        starts_time: '4:00 PM',
        source_page: 2,
      },
    ],
    action_items: [
      'Download and print provisional admission slip from admission portal.',
      'Produce original Class 10th, 12th, and Undergraduate degree mark sheets along with two self-attested photocopies.',
      'Report in person to Room 102, Administrative Block before November 20, 2026, 4:00 PM.',
      'Collect official stamped acknowledgement from the admission convenor desk.',
    ],
    relationship_status: 'current',
    related_notices: [],
    field_labels: {
      title: 'human_corrected',
      summary: 'ai_extracted',
      important_dates: 'human_corrected',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/PG_Round2_Verification.pdf',
      filename: 'PG_Round2_Verification_Schedule.pdf',
      page_count: 2,
    },
    published_at: '2026-11-10T09:30:00Z',
    updated_at: '2026-11-10T11:15:00Z',
  },

  'notif-exam-2026-002': {
    id: 'notif-exam-2026-002',
    title: 'Urgent: Submission of Examination Fees & Portal Clearance for Semesters III and V',
    reference_number: 'KMC/EXAM/2026/ODD-FEE-14',
    category: 'Exams',
    summary:
      'Notice is hereby issued to all regular, ex-students, and essential repeaters of Semester III and Semester V regarding mandatory clearance of examination fees for November-December 2026 university examinations. Students must complete payment exclusively through the college ERP student portal. Offline or cash payments will not be entertained. Admit cards and roll numbers will be withheld for students whose fees remain unconfirmed on the DU examination portal past the cut-off date. This schedule has been amended to provide an extended grace window per university circular.',
    issuing_authority: 'Convenor, College Examination Branch',
    issue_date: '2026-11-05',
    audiences: ['student'],
    audience_targets: [
      {
        role: 'student',
        department: 'All Undergraduate Departments',
        year: 'Semesters III and V',
        detail: 'Regular and ex-students eligible for Odd Semester Exams',
      },
    ],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Online Fee Submission Portal Closes',
        starts_on: '2026-11-18',
        starts_time: '11:59 PM',
        source_page: 1,
      },
      {
        kind: 'event',
        label: 'Issuance of Digital Hall Tickets',
        starts_on: '2026-11-22',
        source_page: 2,
      },
    ],
    action_items: [
      'Log into the college ERP student dashboard with registered institutional credentials.',
      'Review pre-filled course examination codes against opted semester papers.',
      'Complete online transaction and save transaction receipt PDF for hall ticket verification.',
    ],
    relationship_status: 'amended',
    related_notices: [
      {
        notice_id: 'notif-adm-2026-001',
        relation: 'amends',
        direction: 'earlier',
        title: 'Postgraduate Admissions 2026-27: Round 2 Seat Allocation',
      },
    ],
    field_labels: {
      title: 'human_corrected',
      summary: 'ai_extracted',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/Exam_Fee_Sem3_5.pdf',
      filename: 'Exam_Fee_Circular_Sem3_5.pdf',
      page_count: 2,
    },
    published_at: '2026-11-05T08:00:00Z',
    updated_at: '2026-11-07T14:20:00Z',
  },

  'notif-gen-2026-003': {
    id: 'notif-gen-2026-003',
    title: 'Annual Inter-College Sports & Athletics Meet 2026: Team Trials and Registration',
    reference_number: 'KMC/SPT/2026/TRIALS-01',
    category: 'General',
    summary:
      'The Department of Physical Education and Sports invites student athletes across all faculties to take part in selection trials for the upcoming University of Delhi Inter-College Tournaments. Selection trials will be conducted for Football (Men), Athletics (Men & Women), Badminton, Basketball, and Table Tennis at the college grounds and sports complex. Candidates must appear in proper sports kit with valid college identity cards. Medical fitness certificates signed by a registered practitioner are mandatory for track and contact sports.',
    issuing_authority: 'Director of Physical Education, Kirori Mal College',
    issue_date: '2026-11-08',
    audiences: ['all'],
    audience_targets: [
      {
        role: 'all',
        department: 'All Courses',
        year: null,
        detail: 'Undergraduate and Postgraduate bonafide students',
      },
    ],
    important_dates: [
      {
        kind: 'event',
        label: 'Athletics & Track Trials',
        starts_on: '2026-11-19',
        starts_time: '08:30 AM',
        source_page: 1,
      },
      {
        kind: 'event',
        label: 'Team Sports Trials (Football & Basketball)',
        starts_on: '2026-11-21',
        starts_time: '09:00 AM',
        source_page: 1,
      },
    ],
    action_items: [
      'Register name and sporting discipline at the Physical Education Office (Gymnasium wing).',
      'Submit self-attested copy of college ID card and medical fitness certificate.',
      'Assemble at Main Ground 15 minutes prior to scheduled trial timings.',
    ],
    relationship_status: 'current',
    related_notices: [],
    field_labels: {
      title: 'ai_extracted',
      summary: 'ai_extracted',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/Sports_Trials_Notice.pdf',
      filename: 'Sports_Trials_Notice_2026.pdf',
      page_count: 1,
    },
    published_at: '2026-11-08T11:00:00Z',
  },

  'notif-sch-2026-004': {
    id: 'notif-sch-2026-004',
    title: 'Merit-Cum-Means Scholarship 2026: Application Guidelines & Family Income Certificate Verification',
    reference_number: 'KMC/SCH/2026/MCM-04',
    category: 'Scholarships',
    summary:
      'Applications in the prescribed proforma are invited from meritorious and economically deserving undergraduate students for the Kirori Mal College Merit-Cum-Means Scholarship for the current academic year. Eligible applicants must have secured at least 65% aggregate marks (or equivalent CGPA) in the previous academic examination and family gross income must not exceed INR 2,50,000 per annum. Shortlisted applicants will be invited for an interaction with the Staff Council Scholarship Advisory Committee. Incomplete applications or certificates issued by non-competent revenue authorities will be rejected summarily.',
    issuing_authority: 'Scholarship Advisory Committee, Staff Council',
    issue_date: '2026-11-01',
    audiences: ['student'],
    audience_targets: [
      {
        role: 'student',
        department: 'Arts, Science, Commerce',
        year: 'All UG Years',
        detail: 'Students with annual family income under 2.5 Lakhs and >65% marks',
      },
    ],
    important_dates: [
      {
        kind: 'event',
        label: 'Application Forms Available at Counter 4',
        starts_on: '2026-11-03',
        source_page: 1,
      },
      {
        kind: 'deadline',
        label: 'Last Date for Submission of Hard Copies',
        starts_on: '2026-11-25',
        starts_time: '03:00 PM',
        source_page: 2,
      },
    ],
    action_items: [
      'Collect Form MCM-A from Accounts Section Counter 4 or download official annexure.',
      'Obtain Revenue Authority (Tehsildar / Sub-Divisional Magistrate) Income Certificate valid for FY 2025-26.',
      'Attach bank passbook front page photocopy displaying active account number and IFSC code.',
      'Submit completed dossier with tutor recommendation to Counter 4 before November 25, 2026.',
    ],
    relationship_status: 'current',
    related_notices: [],
    field_labels: {
      title: 'human_corrected',
      summary: 'human_corrected',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/MCM_Scholarship_Notice.pdf',
      filename: 'MCM_Scholarship_Guidelines_2026.pdf',
      page_count: 3,
    },
    published_at: '2026-11-01T10:00:00Z',
  },

  'notif-fac-2026-005': {
    id: 'notif-fac-2026-005',
    title: 'One-Week Faculty Development Programme (FDP) on Artificial Intelligence and Digital Pedagogy',
    reference_number: 'CAI/KMC/2026/FDP-AI-01',
    category: 'General',
    summary:
      'The Centre for Artificial Intelligence (CAI) at Kirori Mal College, in collaboration with UGC-HRDC, cordially invites faculty members across all teaching departments to enroll in a one-week national Faculty Development Programme titled "Artificial Intelligence and Digital Pedagogy in Higher Education". Topics include hands-on training on large language models, citation provenance checking, responsible AI governance in curriculum design, and automated laboratory evaluation. Participation certificates will be awarded upon meeting minimum 90% attendance and successful capstone project presentation.',
    issuing_authority: 'Centre for Artificial Intelligence, Kirori Mal College',
    issue_date: '2026-11-12',
    audiences: ['faculty'],
    audience_targets: [
      {
        role: 'faculty',
        department: 'All Academic Faculties',
        year: null,
        detail: 'Permanent, Ad-hoc, and Guest Faculty members',
      },
    ],
    important_dates: [
      {
        kind: 'deadline',
        label: 'Faculty Online Nomination Deadline',
        starts_on: '2026-11-30',
        starts_time: '05:00 PM',
        source_page: 1,
      },
      {
        kind: 'event',
        label: 'Inaugural Session & Keynote Address',
        starts_on: '2026-12-05',
        starts_time: '10:00 AM',
        source_page: 1,
      },
    ],
    action_items: [
      'Fill Google registration form circulated via official departmental faculty email.',
      'Obtain Head of Department approval / endorsement signature.',
      'Submit nomination slip to CAI secretariat, Room 204.',
    ],
    relationship_status: 'current',
    related_notices: [],
    field_labels: {
      title: 'human_corrected',
      summary: 'ai_extracted',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/CAI_FDP_Flyer.pdf',
      filename: 'CAI_Faculty_Development_Programme_2026.pdf',
      page_count: 1,
    },
    published_at: '2026-11-12T14:30:00Z',
  },

  'notif-stf-2026-006': {
    id: 'notif-stf-2026-006',
    title: 'Campus Electrical Substation Maintenance and Scheduled Power Interruption Circular',
    reference_number: 'KMC/EST/2026/ELEC-88',
    category: 'General',
    summary:
      'Notice is hereby given that the Engineering & Estate Maintenance Division will undertake essential preventive maintenance and transformer servicing at Substation No. 2. A scheduled shutdown will occur on Saturday from 10:00 AM to 02:00 PM. Power supply to Administrative Block, Science Block Labs, and Main Library will remain temporarily suspended during this window. Emergency backup diesel generators will power essential IT servers, network rack rooms, and refrigeration facilities. All staff members are requested to properly shut down desktop computers and sensitive equipment by Friday evening.',
    issuing_authority: 'Estate Officer & Caretaker, Kirori Mal College',
    issue_date: '2026-11-14',
    audiences: ['staff'],
    audience_targets: [
      {
        role: 'staff',
        department: 'Administration, Library, Laboratory Staff',
        year: null,
        detail: 'Administrative and Technical staff operating on campus',
      },
    ],
    important_dates: [
      {
        kind: 'event',
        label: 'Scheduled Power Outage Maintenance Window',
        starts_on: '2026-11-21',
        starts_time: '10:00 AM to 02:00 PM',
        source_page: 1,
      },
    ],
    action_items: [
      'Back up work and shut down all lab workstations prior to Friday closing.',
      'Notify estate maintenance supervisor in case of high-priority uninterrupted experiment requirements.',
    ],
    relationship_status: 'current',
    related_notices: [],
    field_labels: {
      title: 'ai_extracted',
      summary: 'ai_extracted',
    },
    source_file: {
      available: true,
      download_url: 'https://example.kmc.du.ac.in/downloads/notices/2026/Estate_Maintenance_Circular.pdf',
      filename: 'Substation_Power_Maintenance_Schedule.pdf',
      page_count: 1,
    },
    published_at: '2026-11-14T16:00:00Z',
  },
};

/**
 * Helper to retrieve mock detail by notice ID or synthesize from mock list item
 */
export function getMockNoticeDetail(id: string): NoticeDetail | undefined {
  if (mockNoticeDetails[id]) {
    return mockNoticeDetails[id];
  }
  // If not explicitly defined, synthesize from base list item if available
  const base = mockNotices.find((n) => n.id === id);
  if (!base) return undefined;

  const primaryAudience = (base.audiences[0] || 'unspecified') as NoticeDetail['audiences'][number];

  return {
    id: base.id,
    title: base.title || 'Untitled Notice',
    reference_number: base.reference_number ?? `KMC/NOT/${base.id.toUpperCase()}`,
    category: base.category || 'General',
    summary: `${base.summary || ''} (Full official text extracted from university records).`,
    issuing_authority: 'Kirori Mal College Administration',
    issue_date: base.published_at,
    audiences: [primaryAudience],
    audience_targets: [
      {
        role: primaryAudience,
        department: null,
        year: null,
        detail: `Targeted to ${primaryAudience}`,
      },
    ],
    important_dates: base.important_dates,
    action_items: ['Refer to the official signed notice document for full compliance instructions.'],
    relationship_status: (base.relationship_status as NoticeDetail['relationship_status']) || 'current',
    related_notices: [],
    field_labels: {
      title: 'ai_extracted',
      summary: 'ai_extracted',
    },
    source_file: {
      available: true,
      download_url: `https://example.kmc.du.ac.in/downloads/${base.id}.pdf`,
      filename: `${base.id}.pdf`,
      page_count: base.source_page_count,
    },
    published_at: base.published_at ? `${base.published_at}T10:00:00Z` : '',
  };
}

/**
 * Mock search handler adhering to docs/API_CONTRACTS.md §7.6
 */
export function searchMockNotices(params: SearchParams): SearchResponse {
  const query = (params.q || '').trim().toLowerCase();
  const audienceFilter = params.audience && params.audience !== 'all' ? params.audience : undefined;
  const categoryFilter = params.category && params.category !== 'all' ? params.category : undefined;

  const queryTerms = query.split(/\s+/).filter((t) => t.length > 0);

  if (queryTerms.length === 0) {
    return {
      query: params.q || '',
      items: [],
      pagination: {
        limit: params.limit || 20,
        offset: params.offset || 0,
        total: 0,
        has_more: false,
      },
    };
  }

  const matchedItems: SearchResultItem[] = [];

  for (const notice of mockNotices) {
    // Check audience filter
    if (
      audienceFilter &&
      !notice.audiences.includes('all') &&
      !notice.audiences.includes(audienceFilter)
    ) {
      continue;
    }
    // Check category filter
    if (categoryFilter && (notice.category || '').toLowerCase() !== categoryFilter.toLowerCase()) {
      continue;
    }

    const detail = mockNoticeDetails[notice.id];
    const noticeSummary = notice.summary || '';
    const fullText = `${notice.title || ''} ${noticeSummary} ${detail ? detail.summary : ''}`.toLowerCase();

    // Check if any query term matches
    const hasMatch = queryTerms.some((term) => fullText.includes(term));
    if (hasMatch) {
      // Find the best snippet
      let matchedText = noticeSummary;
      if (detail && detail.summary) {
        const sentences = detail.summary.split(/\. |\.\n/);
        const matchSentence = sentences.find((s) =>
          queryTerms.some((term) => s.toLowerCase().includes(term))
        );
        if (matchSentence) {
          matchedText = matchSentence.trim() + '.';
        }
      }

      matchedItems.push({
        notice: {
          id: notice.id,
          title: notice.title || 'Untitled Notice',
          summary: noticeSummary,
          relationship_status: 'current',
        },
        matched_text: matchedText,
        source_page: 1,
        match_type: 'keyword',
      });
    }
  }

  return {
    query: params.q,
    items: matchedItems,
    pagination: {
      limit: params.limit || 20,
      offset: params.offset || 0,
      total: matchedItems.length,
      has_more: false,
    },
  };
}

/**
 * Mock Q&A handler adhering to docs/API_CONTRACTS.md §7.7
 */
export function askMockQuestion(payload: AskRequest): AskResponse {
  const q = (payload.question || '').toLowerCase();

  if (q.includes('exam') || q.includes('fee') || q.includes('portal') || q.includes('hall ticket')) {
    return {
      answer:
        'All regular students appearing for odd semester examinations (Semesters III and V) must clear outstanding fee dues via the college online payment portal by 18 November 2026 to generate their hall tickets.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-exam-2026-002',
          notice_title:
            'Urgent: Submission of Examination Fees & Portal Clearance for Semesters III and V',
          page: 1,
          excerpt:
            'All regular students appearing for odd semester examinations must clear outstanding fee dues via the college online payment gateway to generate their hall tickets. Deadline for clearance is 18 November 2026.',
        },
      ],
    };
  }

  if (
    q.includes('pg') ||
    q.includes('postgraduate') ||
    q.includes('admission') ||
    q.includes('round 2') ||
    q.includes('verification') ||
    q.includes('room 102')
  ) {
    return {
      answer:
        'Shortlisted candidates for Postgraduate (MA, M.Sc, M.Com) admissions must report for physical document verification in Room 102 (Administrative Wing) between 10:00 AM and 4:00 PM on working days before 20 November 2026.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-adm-2026-001',
          notice_title:
            'Postgraduate Admissions 2026-27: Round 2 Seat Allocation & Physical Document Verification',
          page: 1,
          excerpt:
            'Shortlisted candidates for PG courses must report to Room 102 with original mark sheets, CUET scorecards, and fee receipts before the closing hour. Verification deadline: 20 November 2026.',
        },
      ],
    };
  }

  if (q.includes('scholarship') || q.includes('income') || q.includes('merit')) {
    return {
      answer:
        'Eligible undergraduate students with annual family income below INR 2.5 Lakhs can submit the Merit-Cum-Means Scholarship application form with self-attested income certificate and fee receipts at Counter 4 by 25 November 2026.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-sch-2026-004',
          notice_title:
            'Merit-Cum-Means Scholarship 2026: Application Guidelines & Family Income Certificate Verification',
          page: 1,
          excerpt:
            'Eligible undergraduate students with annual family income below INR 2.5 Lakhs can submit the prescribed application form along with self-attested supporting documents at Counter 4 by 25 November 2026.',
        },
      ],
    };
  }

  if (
    q.includes('sport') ||
    q.includes('athletic') ||
    q.includes('trial') ||
    q.includes('badminton') ||
    q.includes('football')
  ) {
    return {
      answer:
        'Selection trials for athletics, football, and badminton are being organized by the Department of Physical Education at the college sports ground for the Annual Inter-College Sports Meet 2026.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-gen-2026-003',
          notice_title:
            'Annual Inter-College Sports & Athletics Meet 2026: Team Trials and Registration',
          page: 1,
          excerpt:
            'The Department of Physical Education invites interested students to participate in selection trials for athletics, football, and badminton at the college sports ground.',
        },
      ],
    };
  }

  if (q.includes('fdp') || q.includes('faculty') || q.includes('workshop') || q.includes('pedagogy')) {
    return {
      answer:
        'The Centre for Artificial Intelligence is conducting a one-week Faculty Development Programme on AI and Digital Pedagogy from 12 November to 30 November 2026 for college faculty members.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-fac-2026-005',
          notice_title:
            'One-Week Faculty Development Programme (FDP) on Artificial Intelligence and Digital Pedagogy',
          page: 1,
          excerpt:
            'Organised by the Centre for Artificial Intelligence, this workshop equips faculty members with generative AI research workflows and modern syllabus design methods.',
        },
      ],
    };
  }

  if (
    q.includes('power') ||
    q.includes('electricity') ||
    q.includes('maintenance') ||
    q.includes('shutdown')
  ) {
    return {
      answer:
        'A scheduled electrical substation maintenance will cause power interruption in the administrative and laboratory blocks on Saturday between 10:00 AM and 2:00 PM.',
      status: 'answered',
      citations: [
        {
          notice_id: 'notif-stf-2026-006',
          notice_title:
            'Campus Electrical Substation Maintenance and Scheduled Power Interruption Circular',
          page: 1,
          excerpt:
            'Essential electrical servicing will take place on Saturday between 10:00 AM and 2:00 PM affecting the administrative block and laboratory wings.',
        },
      ],
    };
  }

  if (q.includes('conflict') || q.includes('uncertain') || q.includes('fest') || q.includes('holiday')) {
    return {
      answer:
        'The available notices do not give a consistent answer to this question, as multiple conflicting circulars or provisional dates were issued.',
      status: 'uncertain',
      citations: [
        {
          notice_id: 'notif-gen-2026-003',
          notice_title: 'Annual Inter-College Sports & Athletics Meet 2026: Team Trials and Registration',
          page: 1,
          excerpt: 'Provisional dates are subject to University sports council confirmation.',
        },
      ],
    };
  }

  return {
    answer: 'I could not find this information in the available published notices.',
    status: 'not_found',
    citations: [],
  };
}
