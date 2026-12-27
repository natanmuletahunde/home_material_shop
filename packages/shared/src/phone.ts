export const ETHIOPIAN_MOBILE = /^\+251[79]\d{8}$/;

/** Accepts 09…, 07…, 9…, 7…, 251… and +251…, with spaces, dashes or brackets. Returns null if not a mobile. */
export function normaliseMobile(input: string): string | null {
  const compact = input.replace(/[\s\-().]/g, '');
  const match = /^(?:\+251|00251|251|0)?([79]\d{8})$/.exec(compact);
  return match ? `+251${match[1]}` : null;
}

/** +251911234567 becomes +251 9•• ••• 567, for screens and support staff. */
export function maskMobile(phone: string): string {
  return ETHIOPIAN_MOBILE.test(phone) ? `+251 ${phone[4]}•• ••• ${phone.slice(-3)}` : '•••';
}
