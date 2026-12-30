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
