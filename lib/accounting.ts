export type ProposedJournalLine = {
  accountCode: string;
  debit: number;
  credit: number;
  description?: string;
};

export type ProposedJournalEntry = {
  entryDate: string;
  narration: string;
  lines: ProposedJournalLine[];
};

export function validateBalancedEntry(entry: ProposedJournalEntry) {
  const debit = entry.lines.reduce((sum, line) => sum + line.debit, 0);
  const credit = entry.lines.reduce((sum, line) => sum + line.credit, 0);

  return {
    isBalanced: Math.abs(debit - credit) < 0.005,
    debit,
    credit
  };
}
