// Phase 95: where each kind of record opens in the staff console. One place, so a list, the customer page and the
// global search always agree. Each link is offered only to roles that can open the screen (canOpenAdminPage).

export const recordLinks = {
  borrower: (id: string) => `/admin/borrowers/${encodeURIComponent(id)}`,
  lender: (id: string) => `/admin/lenders/${encodeURIComponent(id)}`,
  loanRequest: (id: string) => `/admin/underwriting/${encodeURIComponent(id)}`,
  listing: (id: string) => `/admin/marketplace?search=${encodeURIComponent(id)}`,
  agreement: (number: string) => `/admin/loans?search=${encodeURIComponent(number)}`,
  complaint: (id: string) => `/admin/grievances?complaint=${encodeURIComponent(id)}`,
};
