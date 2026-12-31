// Project DPDP, DP-02 (30 Dec 2026): the words a firm sends its new client by hand (copy or WhatsApp).
export function signInLink(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/app/`
}

export function clientMessage(clientName: string, link: string): string {
  return `Hello, ${clientName} has been added on VERIDIAN AI DPDP. Please sign in with the e-mail address we used for you: ${link}`
}

export function whatsappUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}

// DP-28: a short progress note the firm copies and sends itself. It carries counts and the organisation's name only, never a person's name or e-mail.
export function weeklySummary(c: { name: string; done: number; total: number; signedOff: boolean }, link: string): string {
  const state = c.signedOff ? "The file is signed off." : c.total - c.done > 0 ? `${c.total - c.done} still to do.` : "All jobs are done; sign-off is next."
  return `Hello, here is this week's DPDP update for ${c.name}: ${c.done} of ${c.total} jobs done. ${state} See the list: ${link}`
}
