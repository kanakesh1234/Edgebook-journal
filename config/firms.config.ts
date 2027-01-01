/**
 * Firm execution & data-reading gate configuration — Phase T + Decisions 10 & 11.
 *
 * SAFETY GATES:
 * - Decision 10: No firm is execution-eligible. Phases 5 and 6 are CANCELLED for
 *   DOM-driven order entry on all three firms. Only firm-native multi-account features
 *   are compliant, and none works across firms.
 * - Decision 11: Data-reading gate. Because firm terms contain scraping clauses
 *   (MFP Sec 8, Tradeify Terms 11.2, Vest Sec 5 & 9), `dataReadApproved` defaults
 *   to `false` for every firm. A DOM read adapter may be built/enabled for a firm
 *   ONLY after the user sets `dataReadApproved: true` in writing. Until then,
 *   every firm uses MANUAL INPUT.
 * - Tradeify Perps is PERMANENTLY read-only and manual-input only: no execution
 *   code and no DOM read adapter may exist in the build.
 */

export type FirmId = 'my-funded-perps' | 'vest-markets' | 'tradeify-perps';

export type TermsVerdict =
  | 'EXECUTION-ELIGIBLE'
  | 'READ-ONLY'
  | 'UNCLEAR-ASK-SUPPORT';

export type DataSourceMode = 'manual' | 'official-api' | 'dom-adapter';

export interface FirmTermsEvidence {
  readonly termsReportPath: string;
  readonly auditedAt: string;
  readonly verdict: TermsVerdict;
  readonly urls: readonly string[];
  readonly pageLastUpdated: Record<string, string | null>;
  readonly notes: string;
}

export interface FirmConfig {
  readonly id: FirmId;
  readonly name: string;
  readonly executionEligible: boolean;
  readonly readOnly: boolean;
  readonly permanentlyReadOnly: boolean;
  /** Decision 11: DOM read adapter gate. Default false (manual input only). */
  readonly dataReadApproved: boolean;
  /** ISO-8601 timestamp set ONLY by explicit user written approval for DOM reading. */
  readonly dataReadApprovedAt: string | null;
  readonly defaultDataMode: DataSourceMode;
  readonly evidence: FirmTermsEvidence;
  /** ISO-8601 timestamp set ONLY by explicit user written approval for execution. */
  readonly approvedByUserAt: string | null;
}

export const FIRMS_CONFIG: Record<FirmId, FirmConfig> = {
  'my-funded-perps': {
    id: 'my-funded-perps',
    name: 'My Funded Perps',
    executionEligible: false,
    readOnly: true,
    permanentlyReadOnly: false,
    dataReadApproved: false,
    dataReadApprovedAt: null,
    defaultDataMode: 'manual',
    evidence: {
      termsReportPath: 'docs/copytrader/FIRM_TERMS.md',
      auditedAt: '2026-12-10',
      verdict: 'UNCLEAR-ASK-SUPPORT',
      urls: [
        'https://myfundedperpetuals.com/terms',
        'https://docs.myfundedperpetuals.com/guides/copy-trading-guide',
        'https://docs.myfundedperpetuals.com/trading-policy',
        'https://docs.myfundedperpetuals.com/guides/challenges-and-rules',
      ],
      pageLastUpdated: {
        'https://myfundedperpetuals.com/terms': '2026-12-08',
        'https://docs.myfundedperpetuals.com/guides/copy-trading-guide': null,
        'https://docs.myfundedperpetuals.com/trading-policy': null,
        'https://docs.myfundedperpetuals.com/guides/challenges-and-rules': null,
      },
      notes:
        'Browser-extension DOM scraping/execution is prohibited (Sec 8). Phase 2 uses manual input; official Developer API read-only endpoints are research-only until support confirms personal API key use in writing.',
    },
    approvedByUserAt: null,
  },

  'vest-markets': {
    id: 'vest-markets',
    name: 'Vest Markets',
    executionEligible: false,
    readOnly: true,
    permanentlyReadOnly: false,
    dataReadApproved: false,
    dataReadApprovedAt: null,
    defaultDataMode: 'manual',
    evidence: {
      termsReportPath: 'docs/copytrader/FIRM_TERMS.md',
      auditedAt: '2026-12-10',
      verdict: 'UNCLEAR-ASK-SUPPORT',
      urls: [
        'https://next.vestmarkets.com/prop-terms-of-service',
        'https://next.vestmarkets.com/faq',
        'https://docs.vestmarkets.com/vest-capital/overview',
        'https://docs.vestmarkets.com/trading/multi-account-trading',
        'https://docs.vestmarkets.com/trading/temporary-leverage-limits-tll',
      ],
      pageLastUpdated: {
        'https://next.vestmarkets.com/prop-terms-of-service': '2026-12-08',
        'https://next.vestmarkets.com/faq': null,
        'https://docs.vestmarkets.com/vest-capital/overview': null,
        'https://docs.vestmarkets.com/trading/multi-account-trading': null,
        'https://docs.vestmarkets.com/trading/temporary-leverage-limits-tll': null,
      },
      notes:
        'API trading is unavailable on Funded Accounts. Prop Terms Sec 5 & 9 cover Program Abuse and Third-Party Tools at own risk. Phase 2 uses manual input; fixture-based DOM read adapter stays gated behind dataReadApproved: false until user approves in writing.',
    },
    approvedByUserAt: null,
  },

  'tradeify-perps': {
    id: 'tradeify-perps',
    name: 'Tradeify Perps',
    executionEligible: false,
    readOnly: true,
    permanentlyReadOnly: true,
    dataReadApproved: false,
    dataReadApprovedAt: null,
    defaultDataMode: 'manual',
    evidence: {
      termsReportPath: 'docs/copytrader/FIRM_TERMS.md',
      auditedAt: '2026-12-10',
      verdict: 'READ-ONLY',
      urls: [
        'https://www.tradeifyperps.co/terms',
        'https://www.tradeifyperps.co/funded-trader-agreement',
      ],
      pageLastUpdated: {
        'https://www.tradeifyperps.co/terms': '2026-11-20',
        'https://www.tradeifyperps.co/funded-trader-agreement': '2026-12-04',
      },
      notes:
        'PERMANENTLY READ-ONLY & MANUAL INPUT ONLY (Decisions 3, 10, 11). FTA Annex A Sec A.17.1 prohibits bots/scripts/automated tools; Sec 6.2(d) bans undocumented APIs; Terms Sec 11.2 bans scraping/reverse engineering. No execution code and no DOM read adapter.',
    },
    approvedByUserAt: null,
  },
} as const;

export function canFirmExecute(firmId: FirmId): boolean {
  const firm = FIRMS_CONFIG[firmId];
  return (
    !firm.permanentlyReadOnly &&
    !firm.readOnly &&
    firm.executionEligible &&
    firm.approvedByUserAt !== null
  );
}

export function canFirmReadDom(firmId: FirmId): boolean {
  if (firmId === 'tradeify-perps') return false;
  const firm = FIRMS_CONFIG[firmId];
  return firm.dataReadApproved && firm.dataReadApprovedAt !== null;
}
