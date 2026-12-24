// Phase 93: wording shared by the provider register screen and the server.
export const AGREEMENT = { NOT_ON_FILE: 'Not on file', IN_DISCUSSION: 'Being agreed', SIGNED: 'Signed', ENDED: 'Ended' } as const;
export const ASSESSMENT_QUESTIONS = [
  { key: 'serviceAsAgreed', text: 'Has the service been delivered as agreed?' },
  { key: 'dataProtected', text: 'Is customer data shared only as needed, and protected?' },
  { key: 'dataInIndia', text: 'Is customer data held in India?' },
  { key: 'auditAccess', text: 'Can Bankscart and the RBI inspect the provider’s records?' },
  { key: 'exitPlan', text: 'Could Bankscart carry on if this provider stopped?' },
] as const;
