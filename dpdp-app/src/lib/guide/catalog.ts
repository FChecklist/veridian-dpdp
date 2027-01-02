// Guided errors for VERIDIAN DPDP (the signed-in app under /app/).
//
// The rule (owner, 2026-10-22): a person is never left with a bare error. Every mistake or
// failure gets (1) a polite title in plain words, (2) a short explanation, (3) numbered steps,
// (4) a button that takes them to the exact box or heading, and (5) a way back to where they were.
// Nothing here changes a rule, a price or a permission: the database and the functions still decide;
// this file only explains. No technical word is ever shown (src/lib/guide/guide.test.ts lints it).
//
// How each kind is shown (src/components/GuidedError.tsx):
//   "field"       a slip in something typed or chosen        -> in place, the box is outlined and focused
//   "blocked"     the person cannot go on from here          -> in place, with the way forward
//   "wait"        nothing is wrong, it needs a little time   -> a pop-up that says nothing is lost, Try again
//   "unexpected"  something failed on our side               -> a pop-up that apologises, Try again, e-mail us
//
// Adding a message: add an entry below (m = a fragment of the message, numbers inside are ignored),
// or add the message to API_ONLY if no person ever sees it (AI links, our own tools). Then run
// `bun test src/lib/guide` - it fails when a message the database or a function can send has no guide.

export type GuideKind = "field" | "blocked" | "wait" | "unexpected"

/** Where "Take me there" goes. field/section are the visible words of a label or heading; "|" separates alternatives. */
export interface GuideGo {
  field?: string
  section?: string
  label?: string
  retry?: boolean
  mail?: boolean
  signIn?: boolean
  none?: boolean
}

export interface GuideEntry {
  m: string[]
  k: GuideKind
  t: string
  w: string
  d: string[]
  g: GuideGo
  /** Only for these HTTP statuses (omitted = any). */
  s?: number[]
}

const signIn: GuideGo = { signIn: true, label: "Sign in again" }
const retry: GuideGo = { retry: true }
const none: GuideGo = { none: true }
const mail: GuideGo = { mail: true }

export const CATALOG: GuideEntry[] = [
  { m: ["Only a CA / CS / auditor / lawyer firm account can add a client"], k: "blocked", t: "A firm account adds clients", w: "Clients are added from a CA, CS, auditor or lawyer firm account.", d: ["Sign in with the firm account and add the client there."], g: none },
  { m: ["Ask your CA / CS / auditor / lawyer to open your account"], k: "blocked", t: "Your firm opens this account", w: "An organisation does not sign up by itself. A CA, CS, auditor or lawyer firm opens its account.", d: ["Ask your CA / CS / auditor / lawyer to open your account."], g: none },
  { m: ["This organisation has no firm to change"], k: "blocked", t: "There is no firm to change here", w: "Only an organisation that a firm looks after can move to another firm.", d: ["Ask your firm if you are not sure."], g: none },
  { m: ["Cancel the ending first"], k: "blocked", t: "An ending is still under way", w: "A move and an ending cannot run at the same time.", d: ["Cancel the ending, then ask to move."], g: none },
  { m: ["That request is not open"], k: "blocked", t: "That request is no longer open", w: "It may have been withdrawn or already accepted.", d: ["Reload the page to see the latest."], g: none },
  { m: ["Your plan has no room for another client"], k: "blocked", t: "Your plan has no room for this client", w: "The present plan covers a set number of clients.", d: ["Change your plan, then accept."], g: none },
  { m: ["while a legal hold is in place"], k: "blocked", t: "A legal hold is in place", w: "While a hold is in place nothing of this organisation is removed.", d: ["Write to us if you want to know more about the hold."], g: mail },
  { m: ["There is no deletion of yours to cancel"], k: "blocked", t: "There is nothing to cancel here", w: "Only an ending that you started can be cancelled on this page.", d: ["Write to us if a deletion should be stopped."], g: mail },
  { m: ["This is not available in the offline demo"], k: "blocked", t: "Not part of the offline demo", w: "The demo keeps everything on this device, so this step is switched off here.", d: ["Sign in to your own account to use it."], g: none },
  // ---------- consent requests and notice reading (migration 0799) ----------
  { m: ["Only the published page can send this"], k: "blocked", t: "Please use the published page", w: "Requests are taken only through the organisation's own published page.", d: ["Open the published page and send the request there."], g: none },
  { m: ["The key must be 32 characters or more"], k: "field", t: "The key is too short", w: "The website key has to be long so that it cannot be guessed.", d: ["Use a long random key of 32 characters or more."], g: none },
  { m: ["The notice wording must be 20 to 5000 characters"], k: "field", t: "The notice wording needs a small change", w: "The wording has a shortest and a longest length.", d: ["Write between 20 and 5000 characters."], g: none },
  { m: ["Say who it is for in 2 to 80 characters"], k: "field", t: "Say who the request is for", w: "A short name for the group of people is needed.", d: ["Write it in 2 to 80 characters."], g: none },
  { m: ["List 1 to 8 purposes"], k: "field", t: "List the purposes", w: "Each person answers Yes or No to every purpose.", d: ["Write one purpose on each line, up to eight."], g: none },
  { m: ["Each purpose must be 2 to 160 characters"], k: "field", t: "One purpose needs a small change", w: "Every purpose is a short line.", d: ["Keep each line between 2 and 160 characters."], g: none },
  { m: ["That consent request was not found"], k: "blocked", t: "That consent request is not available", w: "It may already be approved, or the list has changed.", d: ["Reload the page and look at the list again."], g: none },
  { m: ["The owner has to approve the wording"], k: "blocked", t: "The wording needs the owner's yes first", w: "Links are made only for wording the owner has approved.", d: ["Ask the owner to open the request and approve it."], g: none },
  { m: ["Give 1 to 200 people at a time"], k: "field", t: "Add the people in smaller groups", w: "Links can be made for up to 200 people at once.", d: ["Enter one person on each line, up to 200 lines."], g: none },
  { m: ["Each person needs an e-mail address or phone number"], k: "field", t: "One line needs a contact", w: "Every line is one person's e-mail address or phone number.", d: ["Check the lines and try again."], g: none },
  { m: ["The notice has changed"], k: "blocked", t: "There is a newer notice", w: "The notice was saved again while the page was open.", d: ["Reload the page and read the new one."], g: none },
  // ---------- follow-ups on records, internal review, client exit (migration 0798) ----------
  { m: ["Record the date the recipients were told or confirmed"], k: "blocked", t: "Tell the recipients first", w: "This deletion covers data that others also receive, so the date they were told is needed.", d: ["Under Follow-ups, enter the date they were told or confirmed.", "Then mark the deletion done."], g: none },
  { m: ["Pick inside India, outside India or not sure"], k: "field", t: "Choose where the data is kept", w: "One of the three choices is needed for this line.", d: ["Choose inside India, outside India or not sure."], g: none },
  { m: ["Give the reason in 3 to 200 characters"], k: "field", t: "The reason needs a few words", w: "The exemption reason is kept on the register line without any contact details.", d: ["Write the reason in 3 to 200 characters.", "Leave out e-mail addresses and phone numbers."], g: none },
  { m: ["already has a first reply on record"], k: "blocked", t: "This reply is already on record", w: "The first reply is recorded once, or the request is no longer in the list.", d: ["Reload the page and check the request."], g: none },
  { m: ["Each part can be 1000 characters at most"], k: "field", t: "One part of the notice is too long", w: "Each of the four parts has a length limit.", d: ["Shorten the part to 1000 characters or fewer."], g: none },
  { m: ["Give the date sent and the number of people"], k: "field", t: "The date and the number go together", w: "A sent notice is recorded with both the date and how many people got it.", d: ["Enter the date it was sent.", "Enter the number of people."], g: none },
  { m: ["Fill all four parts of the notice"], k: "field", t: "The notice is not complete yet", w: "All four parts are needed before it can be recorded as sent.", d: ["Fill in every part of the notice.", "Then enter the date and number."], g: none },
  { m: ["Only a reviewer from the firm can sign off a review"], k: "blocked", t: "The firm signs this review", w: "An internal review is signed by a person from the firm that looks after this file.", d: ["Ask the firm to sign off the review."], g: none },
  { m: ["Choose the period"], k: "field", t: "Choose the review period", w: "A review covers a period with a first day and a last day.", d: ["Choose the two dates, the first one not after the second."], g: none },
  { m: ["Type the reviewer's name"], k: "field", t: "The reviewer's name is needed", w: "A review is signed by a named person.", d: ["Type the name, without an e-mail address."], g: none },
  { m: ["Keep the remarks to 500 characters"], k: "field", t: "The remarks need a small change", w: "Remarks are short and carry no contact details.", d: ["Use 500 characters or fewer.", "Leave out e-mail addresses and phone numbers."], g: none },
  { m: ["A signed review cannot be changed"], k: "blocked", t: "A signed review stays as it is", w: "The copy kept at sign-off is a record of that day.", d: ["Sign off a new review if something has changed."], g: none },
  { m: ["Only the owner of this organisation can do this"], k: "blocked", t: "The owner does this step", w: "This step belongs to the owner of the organisation.", d: ["Ask the owner to sign in and do it."], g: none },
  { m: ["Type the organisation's name exactly to confirm"], k: "field", t: "The name does not match yet", w: "Typing the name confirms that you mean to end the engagement.", d: ["Type the organisation's name as it is shown on your page."], g: none },
  { m: ["There is no open export period"], k: "blocked", t: "There is nothing to download here", w: "The download is open for a set period after the engagement ends.", d: ["Write to us if you still need your records."], g: none },
  // ---------- policy text and Grievance Officer (drizzle 0776, 0777) ----------
  { m: ["Public pages are not switched on yet"], k: "blocked", t: "Public pages are not available yet",
    w: "Publishing a page is not switched on yet, so nothing has been published.", d: ["Please try again after VERIDIAN has switched it on."], g: { none: true } },
  { m: ["The policy text must be"], k: "field", t: "The policy text needs a look",
    w: "The policy text must be 20 to 50,000 characters.", d: ["Write or paste your organisation\u2019s own policy, then save it again."], g: { field: "Policy text" } },
  { m: ["Type the officer's name", "The designation must be"], k: "field", t: "The officer details need a look",
    w: "The name or designation is too short or too long. Each needs 2 to 120 characters.", d: ["Type the name in full, then save it again."], g: { field: "Officer name" } },
  { m: ["Choose how the officer was appointed"], k: "field", t: "Choose how the officer was appointed",
    w: "Choose how this officer was appointed. This is needed before saving.", d: ["Pick one answer in the list, then save again."], g: { field: "How was the officer appointed?" } },
  { m: ["That e-mail address does not look right"], k: "field", t: "That e-mail address needs a look",
    w: "The e-mail address is incomplete or has a symbol that cannot be used.", d: ["Type the full address, with the part before and after the @ sign."], g: { field: "Officer e-mail" } },
  { m: ["Only the firm that set this client up can do this", "The owner has already accepted, so they cannot be changed here", "The owner was changed too many times today", "That person is already in this organisation in another role"], k: "blocked", t: "The owner cannot be changed this way",
    w: "A firm can name a client’s owner only for a client it set up, and only until someone accepts.", d: ["Check the e-mail address and who has accepted.", "If it still needs changing, write to us."], g: mail },
  { m: ["The colleague’s email is the same as the owner’s", "Type your colleague’s email too"], k: "field", t: "Your colleague’s e-mail needs a look",
    w: "A colleague needs their own e-mail address, different from the client owner’s.", d: ["Type your colleague’s own address, or leave both the name and the address empty."], g: none },
  // ---------- signing in, e-mail, links ----------
  { m: ["Unable to validate email address", "Email address is invalid", "That does not look like an email address", "These do not look like email addresses", "That does not look like an e-mail address", "Enter a full email address", "Enter the full e-mail address", "Email address \"", "That e-mail address looks wrong", "The billing contact e-mail looks wrong", "Enter a valid email"], k: "field", t: "Please check the e-mail address",
    w: "The e-mail address is incomplete or has a symbol that cannot be used.", d: ["Type the full address: the part before the @ sign, the @ sign, and the part after it.", "Check there is an @ sign and no spaces.", "Then press the button again."], g: { field: "Your email|Owner’s email|Their email address|Who should get payment notes|Email", label: "the e-mail box" } },
  { m: ["An email address is required", "A recipient address is required", "The owner’s email is required"], k: "field", t: "Please type an e-mail address",
    w: "This step needs an e-mail address, and the box is empty.", d: ["Type the full address: the part before the @ sign, the @ sign, and the part after it.", "Then press the button again."], g: { field: "Their email address|Your email", label: "the e-mail box" } },
  { m: ["That passcode did not work", "That code did not work", "Type the passcode from the email", "Token has expired or is invalid", "The code was accepted but is not recent enough"], k: "field", t: "That code did not work",
    w: "The code was typed differently from the one we e-mailed, or it is more than a few minutes old.", d: ["Open the newest e-mail from us and type its digits again.", "If it is old, press Send me a new link and use only the newest e-mail."], g: { field: "Passcode|Code from your e-mail", label: "the code box" } },
  { m: ["email rate limit exceeded", "For security purposes, you can only request this", "Too many requests", "over_email_send_rate_limit", "rate limit exceeded"], k: "wait", t: "Please give it a little time",
    w: "Several e-mails were asked for in a short time, so we paused new ones to keep your account safe. Nothing is lost.", d: ["Open the newest e-mail we sent you and use that link.", "If nothing has arrived, look in the spam folder.", "Otherwise try again in a few minutes."], g: retry },
  { m: ["Signups not allowed", "Email link is invalid or has expired", "otp_expired", "Error sending magic link email", "Error sending confirmation email", "Error sending"], k: "unexpected", t: "We could not send your sign-in e-mail",
    w: "This is not your doing. The e-mail could not be sent just now, and nothing you typed is lost.", d: ["Wait a minute and press Try again.", "If it happens again, e-mail us and we will help."], g: { retry: true, mail: true } },
  { m: ["Sign in first", "Not signed in", "Sign in again, then upload", "JWT expired", "Auth session missing", "invalid JWT", "not authenticated"], k: "blocked", t: "Please sign in to continue",
    w: "We need to know it is you before we go on. Your work on this screen is kept.", d: ["Press Sign in again and ask for a new link.", "Open the newest e-mail we send you."], g: signIn },
  { m: ["You are not a member of any organisation here", "You are not a member of that organisation", "^Not a member of this organisation", "^Not a member of that firm", "No active membership", "Membership is not active"], k: "blocked", t: "This e-mail address is not part of that organisation",
    w: "The address you signed in with has not been added to this organisation, or it was removed.", d: ["Sign in with the e-mail address the invitation was sent to.", "If you are not sure which one it was, ask the owner of the organisation to name your address on a control and send the link again."], g: signIn },
  { m: ["That invite link is not valid", "An invite link is required", "Could not generate an invite link"], k: "blocked", t: "This invitation link does not work",
    w: "The link may have been cut short when it was copied, or it is old and was replaced by a newer one.", d: ["Ask the person who invited you to send the link again.", "Open the new link on this device."], g: none },
  // P07 0764: the two refusals the owner-approval calls can give. They are shown as guided text, not raw.
  { m: ["No pending join request with that id"], k: "blocked", t: "That request has already been decided",
    w: "Someone may have approved or turned it down already, or it was removed.", d: ["Press Try again to see the latest list."], g: retry },
  { m: ["There is no owner invitation for you"], k: "blocked", t: "There is no owner invitation for you here",
    w: "The invitation may have been withdrawn, or it was sent to another e-mail address.", d: ["Sign in with the e-mail address the invitation was sent to."], g: none },
  { m: ["This link has expired or was revoked", "Link not found", "Not your link", "This draft link is not valid", "This undo link is not valid"], k: "blocked", t: "This link has been used up or has expired",
    w: "For your safety each link works for a limited time, or was switched off by the person who made it.", d: ["Ask for a fresh link from the place you first got it.", "If it was an AI link, the owner can make a new one from the AI work link section."], g: none },
  // ---------- jobs ----------
  { m: ["Job not found", "That job does not exist, or is not one this link can see"], k: "blocked", t: "That control is no longer on your list",
    w: "The control may have been finished, moved or removed while you were looking at it.", d: ["Press Try again to see the latest list.", "If you still need it, ask the owner of your organisation."], g: retry },
  { m: ["An organisation joins through a Firm or an Accountant Partner"], k: "blocked", t: "An organisation joins through a Firm",
    w: "Opening an organisation account directly is switched off. A Firm or an Accountant Partner adds the organisation as a client.", d: ["Ask the Firm or the Accountant Partner to add your organisation as a client."], g: none },
  { m: ["Not your job", "Only the owner or the person it is assigned to can mark it not applicable"], k: "blocked", t: "That control belongs to someone else",
    w: "Only the person a control is given to, or the owner of the organisation, can change it.", d: ["Ask the owner to give you the control, or to change it for you."], g: none },
  { m: ["Waiting — the step before this one isn't done yet", "Waiting - the step before this one"], k: "blocked", t: "This control is waiting for an earlier step",
    w: "The law asks for the steps to be done in order, so this one opens as soon as the one before it is finished.", d: ["Look at the control just above this one.", "When it is done, this one opens by itself."], g: none },
  { m: ["Only the owner can do this", "Only the owner can give a job to someone", "Only the owner can change when a job is due", "Only the owner can mark a job as not applicable", "Owner only", "Only the owner can see billing", "Only the owner can declare a payment", "Only the owner can record a payment", "Only the owner can pay for the organisation", "Only the owner can answer a grievance", "Only the owner can download the organisation", "Only the owner can give the firm", "Only the owner can choose the plan", "Only the owner can fill in the account details", "Only the owner can record a test payment", "Only the owner, a CA partner or a CA manager can share", "Only the organisation's owner or a head of department", "Only an owner of this organisation", "Only an owner, or the person who set up this organisation", "Only the platform owner can do this"], k: "blocked", t: "Only the owner can do this",
    w: "To keep the organisation’s records safe, this step is limited to the owner.", d: ["Please ask the owner of your organisation to do it.", "If you are the owner, sign in with the e-mail address the organisation was opened with."], g: none },
  { m: ["Marking something not applicable needs a written reason", "A reason can be", "Say in a few words why it doesn't apply"], k: "field", t: "Please say why this does not apply",
    w: "A control can be marked as not applying only with a short reason, so the record is complete.", d: ["Write a short reason in the box, up to 1,000 characters.", "Then press the button again."], g: { field: "Why doesn’t this apply|Why doesn't this apply", label: "the reason box" } },
  { m: ["^Already closed", "^Doesn't apply", "That job is already", "That job is marked not applicable", "That job is already marked not applicable"], k: "blocked", t: "That control is already settled",
    w: "This control was finished or marked as not applying, so it cannot be changed this way.", d: ["Nothing more to do for this control.", "If it was settled by mistake, ask the owner to look at its history."], g: none },
  { m: ["That is not an answer this job can record", "This job isn't assigned to a group", "You aren't a member of the group this job is assigned to"], k: "blocked", t: "That answer cannot be recorded here",
    w: "This control is answered by a group or by a different person.", d: ["Press Try again to see the control as it is now.", "If you think you should be in the group, ask the owner."], g: retry },
  { m: ["A note needs some words", "A note can be 1000 characters at most", "Write a few words first"], k: "field", t: "Please check your note",
    w: "A note is empty, or it is longer than 1,000 characters.", d: ["Write a few words, up to 1,000 characters.", "Then press the button again."], g: { field: "Your note", label: "the note box" } },
  { m: ["A date is required", "Pick a date from", "Pick a date", "A link sent by email can only move a due date"], k: "field", t: "Please choose a date that is allowed",
    w: "A due date can move to a day between 30 days ago and 400 days ahead.", d: ["Choose the new date in the date box.", "Then press the button again."], g: { field: "New due date", label: "the date box" } },
  { m: ["This job is required by today's law", "needs the person's own confirmation"], k: "blocked", t: "You need to confirm this one yourself",
    w: "Because this control is required by law, marking it as not applying must be confirmed by a person, not by a link.", d: ["Open the app and sign in.", "Open the control and choose Doesn't apply, with your reason."], g: signIn },
  // ---------- drafts and AI links (what a person sees on the confirm / undo screens) ----------
  { m: ["This draft was made from someone else's AI link", "This draft has already been confirmed", "This draft has expired", "A draft cannot be confirmed here yet"], k: "blocked", t: "This draft cannot be confirmed now",
    w: "A draft can be confirmed once, by the person whose AI link made it, and only for a limited time. Nothing has been changed.", d: ["Ask the AI assistant for a fresh draft.", "Then open the new link and confirm it."], g: none },
  { m: ["This change was already undone", "This has already been undone"], k: "blocked", t: "That change was already undone",
    w: "It was undone earlier, so the control is back as it was before the AI assistant touched it.", d: ["Nothing more is needed from you.", "You can see what happened in the control’s History."], g: none },
  { m: ["Only the person whose AI assistant made this change", "This change can no longer be undone"], k: "blocked", t: "This change cannot be undone now",
    w: "A change can be undone once, within 24 hours, by the owner or the person whose AI assistant made it.", d: ["If it is within 24 hours, sign in as the owner and open the link again.", "Otherwise the change stays; you can edit the control by hand."], g: none },
  { m: ["Your browser did not allow the automatic copy", "Could not copy"], k: "blocked", t: "Your browser would not copy it for you",
    w: "Some browsers stop a page from copying on its own. The link is still safe on this screen.", d: ["Press and hold the link, or select it with the mouse.", "Choose Copy from the menu."], g: { section: "Your AI work link, ready to paste|AI work link", label: "the link" } },
  { m: ["Pick a key from the list"], k: "field", t: "Please check the link settings",
    w: "One of the choices for the AI link needs another look.", d: ["Choose how long the link lasts: 1, 7 or 30 days.", "Then press the button again."], g: { field: "Link lasts", label: "how long the link lasts" } },
  // ---------- opening an organisation, plans, firms ----------
  { m: ["An organisation name is required", "The organisation name is too long"], k: "field", t: "Please give the organisation’s name",
    w: "We need a name for the organisation, up to 120 characters.", d: ["Type the name in the box.", "Then press the button again."], g: { field: "Organisation name|Client name", label: "the name box" } },
  { m: ["That is enough new organisations for one day"], k: "wait", t: "That is enough new organisations for one day",
    w: "To keep the service safe, only a few organisations can be opened from one account in a day. Nothing is lost.", d: ["Please try again tomorrow.", "If you need more today, e-mail us."], g: { mail: true } },
  { m: ["Please tick the box to continue", "Tick the box to confirm"], k: "field", t: "One box needs ticking first",
    w: "We need your agreement to the terms before we can go on, as the law asks.", d: ["Tick the box next to the line that explains it.", "Then press the button again."], g: { field: "This control really doesn't apply|I have read and agree|I agree|I accept", label: "the tick box" } },
  { m: ["Choose what kind of firm it is", "Choose whether this is a CA, CS or ICMAI firm, or a company or institution", "product must be 'firm' or 'institution'", "plan must be 'firm' or 'institution'", "This organisation has no edition set yet", "has not chosen an edition"], k: "field", t: "Please choose what kind of organisation this is",
    w: "We need to know whether this is a firm doing the work for clients, or a company or institution doing it for itself.", d: ["Choose one of the two options.", "Then press the button again."], g: { field: "Type of organisation", label: "the type of organisation" } },
  { m: ["Professional body must be ICAI, ICSI, ICMAI or other", "Give both the professional body and the membership"], k: "field", t: "Please check the professional body",
    w: "Give both the professional body and the membership or firm registration number, or leave both for now.", d: ["Choose the body from the list.", "Type the registration number next to it."], g: { field: "Professional body", label: "the professional body" } },
  { m: ["The registration number looks wrong"], k: "field", t: "Please check the registration number",
    w: "The number can have 3 to 40 letters, digits, slashes, dots or dashes.", d: ["Type the number exactly as on your certificate.", "Then press the button again."], g: { field: "Membership or firm registration number", label: "the registration number" } },
  { m: ["A professional body number is only for a firm", "Professional details are for a firm account", "This firm is already verified", "The free plan is for verified firms", "The free plan is for practising", "This firm has not given its professional details"], k: "blocked", t: "That is not available for this account",
    w: "The professional details and the free plan are for firms, and a verified firm’s details can be changed only by us.", d: ["If you are a firm, give your professional details and we will check them.", "If you need a detail changed, e-mail us."], g: { mail: true } },
  { m: ["That plan is not available for this kind of account", "No such plan", "There is nothing to pay on this plan", "No price is set for this plan", "Could not read the price"], k: "blocked", t: "That plan cannot be chosen here",
    w: "The plan chosen is not available for this kind of organisation, or it has nothing to pay.", d: ["Choose one of the plans shown on this screen.", "If none fits, e-mail us."], g: { section: "Plan|Billing", label: "the plans" } },
  { m: ["client organisations, and this plan covers", "Your trial pack covers up to", "Your plan covers up to", "Your plan is for your own firm's file"], k: "blocked", t: "The trial pack covers a set number of clients",
    w: "The trial pack allows a set number of client organisations, and that number has been reached. A monthly or yearly plan has no limit: each client beyond the included ones simply adds a small amount.", d: ["Open Plan and start a month or a year.", "Then add the client again."], g: { section: "Plan|Billing", label: "Plan" } },
  { m: ["The trial pack is only for an account that has not paid yet", "Choose the trial pack, a month or a year"], k: "blocked", t: "The trial pack is not available here",
    w: "The trial pack can be bought once, by an account that has not paid anything yet. After that, a month or a year is the way to pay.", d: ["Choose a month or a year.", "If you think a mistake was made, e-mail us."], g: { section: "Plan|Billing", label: "Plan" } },
  { m: ["Choose which firm this client belongs to", "No such firm account", "No such account", "No such commission", "No such person", "This organisation has no account", "This organisation has no account to change", "No such organisation", "No such sales partner", "No such partner"], k: "blocked", t: "We could not find that account",
    w: "The account may have been closed, or the list changed while you were looking at it.", d: ["Press Try again to see the latest list.", "If it is still missing, e-mail us."], g: { retry: true, mail: true } },
  { m: ["This organisation is covered by its firm", "This account is on the free plan; nothing is due", "A test payment can only be recorded on a test account"], k: "blocked", t: "Nothing to pay here",
    w: "This organisation is covered by its firm or by a free plan, so there is nothing for it to pay.", d: ["No action is needed."], g: none },
  { m: ["Tick the declaration on your account page"], k: "field", t: "Please tick the declaration first",
    w: "The free plan is for practising CA, CS and cost accountants, and we ask you to confirm that.", d: ["Open your account page.", "Tick the declaration, then choose the free plan."], g: { field: "declaration|practising", label: "the declaration" } },
  // ---------- payment ----------
  { m: ["Payment is due for this account, so this screen is paused", "payment for this account is due"], k: "blocked", t: "This screen is paused until payment is made",
    w: "Payment for this account is due. Your data is safe, and you can still pay, download your data, record a breach or answer a grievance.", d: ["Open the Payment due screen.", "Pay, or download your data."], g: { section: "Payment due|Payment", label: "Payment due" } },
  { m: ["Online payment is for the yearly plan", "Online payment for this organisation is for the yearly plan"], k: "blocked", t: "Online payment is for the yearly plan here",
    w: "For an organisation set up before billing began, payment on this screen is offered for the yearly plan. To pay for a month, write to us and we will help.", d: ["Choose the yearly plan to pay online.", "Or write to dpdp@veridian-aios.com and we will help."], g: { section: "Plan|Billing", label: "Plan" } },
  { m: ["Too many payment attempts"], k: "wait", t: "Please try the payment a little later",
    w: "Several payment attempts were made in the last hour, so we paused new ones to keep your money safe. Nothing was charged twice.", d: ["Wait a little while, then try again.", "Or write to dpdp@veridian-aios.com and we will help."], g: retry },
  { m: ["No open payment attempt with that id", "A payment id is required", "No such payment", "This organisation has no payment awaiting confirmation"], k: "blocked", t: "We could not find that payment",
    w: "The payment may already be confirmed, or the list changed while you were looking at it.", d: ["Press Try again to see the latest payments.", "If money left your account and nothing shows, e-mail us the payment reference."], g: { retry: true, mail: true } },
  { m: ["Razorpay did not accept the request", "Could not start the payment", "We could not reach the payment service", "Temporary problem, please retry", "Could not reach the payment service", "Could not open the payment window"], k: "wait", t: "We could not reach the payment service",
    w: "The payment did not start, so nothing was charged. Your connection may have dropped for a moment.", d: ["Check your internet connection.", "Press Try again, or write to dpdp@veridian-aios.com and we will help."], g: retry },
  { m: ["We could not match this payment", "The payment could not be verified", "The payment details did not match the order", "The payment is", "We are still waiting for Razorpay", "Payment not recorded"], k: "unexpected", t: "We could not confirm this payment yet",
    w: "If any money left your account, it is safe and will be confirmed or returned by your bank. Nothing is charged to your organisation until we confirm it.", d: ["Wait about five minutes and look again.", "If money was taken and nothing changes, e-mail us with the payment ID shown."], g: { retry: true, mail: true } },
  { m: ["Test payments are only available while the platform is in Test mode", "Type PURGE TEST DATA", "mode must be", "action must be list, add or remove", "Keep at least one address on the list", "The end date is before the offer starts", "extra percent off", "A code is 4 to 16 letters or digits"], k: "field", t: "Please check that setting",
    w: "A setting on this screen is missing or outside what is allowed.", d: ["Look at the highlighted box.", "Correct it and press the button again."], g: { field: "Organisation id|Reference|Paid for", label: "the setting" } },
  // ---------- sales partner and payouts ----------
  { m: ["You are not a Sales Partner yet", "Your personal link appears when your partner set-up", "Your partnership has ended"], k: "blocked", t: "This is for active Sales Partners",
    w: "You are not an active Sales Partner yet, or the partnership has ended.", d: ["Open Become a Sales Partner and finish the steps.", "If the partnership ended and you want to join again, e-mail us."], g: { mail: true } },
  { m: ["Accept the partner terms first", "These are not the current partner terms"], k: "blocked", t: "Please read and accept the partner terms first",
    w: "The payout details can be added only after the current partner terms are accepted.", d: ["Reload this page.", "Read the terms and tick the box, then add your payout details."], g: { field: "terms|I agree|I accept", label: "the terms" } },
  { m: ["Choose how you want to be paid"], k: "field", t: "Please choose how you want to be paid",
    w: "We pay by UPI or by bank transfer, so we need to know which you prefer.", d: ["Choose UPI or bank transfer.", "Then fill in the details that appear."], g: { field: "UPI id|Name on the bank account", label: "how you want to be paid" } },
  { m: ["The name must use letters only", "The name is too long"], k: "field", t: "Please check the name",
    w: "A name can use letters only, 2 to 80 of them.", d: ["Type the name using letters and spaces.", "Then press the button again."], g: { field: "Your name|Name on the bank account|Your name (optional", label: "the name box" } },
  { m: ["That PAN does not look right"], k: "field", t: "Please check the PAN",
    w: "A PAN has 5 letters, 4 digits and 1 letter, like ABCDE1234F. It is optional.", d: ["Type the PAN again, or leave the box empty."], g: { field: "PAN", label: "the PAN box" } },
  { m: ["That UPI id does not look right"], k: "field", t: "Please check the UPI id",
    w: "A UPI id looks like name@bank.", d: ["Type the UPI id exactly as shown in your UPI app.", "Then press the button again."], g: { field: "UPI id", label: "the UPI box" } },
  { m: ["Enter the name on the bank account"], k: "field", t: "Please give the name on the bank account",
    w: "We need the name exactly as the bank has it, so the payment reaches you.", d: ["Type the name as on your passbook or cheque.", "Then press the button again."], g: { field: "Name on the bank account", label: "the bank name box" } },
  { m: ["The account number must be 9 to 18 digits"], k: "field", t: "Please check the account number",
    w: "A bank account number has 9 to 18 digits.", d: ["Type the digits only, with no spaces.", "Then press the button again."], g: { field: "Account number", label: "the account number box" } },
  { m: ["That IFSC code does not look right"], k: "field", t: "Please check the IFSC code",
    w: "An IFSC code has 11 characters, for example HDFC0001234.", d: ["Type the IFSC code from your passbook or cheque.", "Then press the button again."], g: { field: "IFSC code", label: "the IFSC box" } },
  { m: ["Choose a month like", "That month has not finished yet"], k: "field", t: "Please choose a finished month",
    w: "A statement or a payout is for a month that has already ended.", d: ["Choose last month or an earlier one.", "Then press the button again."], g: { field: "Statement for|Pay for month", label: "the month" } },
  { m: ["Days before a commission is payable", "The payout day must be", "The minimum payout cannot be negative", "TDS percentage must be", "The status must be active, paused or ended", "Set the TDS percentage first", "Enter the UTR or transaction reference"], k: "field", t: "Please check that figure",
    w: "A figure on the partner screen is outside what is allowed, or still empty.", d: ["Look at the box that was just changed.", "Type a figure in the allowed range, then press the button again."], g: { field: "TDS % (0 if none)|Minimum payout (₹)|Pay for month", label: "the figure" } },
  { m: ["This partner has not finished set-up", "This partner cannot be paid yet", "Nothing is payable to this partner for that month", "The net amount is below the minimum payout"], k: "blocked", t: "This partner cannot be paid for that month",
    w: "Either the partner has not finished set-up, or the amount for the month is below the minimum and carries forward.", d: ["Nothing is lost: the amount is kept for the next month.", "Check the partner’s set-up on this screen."], g: none },
  { m: ["Could not generate a referral code", "Could not make a code"], k: "wait", t: "We could not make your link just now",
    w: "Nothing is lost. The code could not be made on this try, and nothing was charged.", d: ["Press Try again."], g: retry },
  // ---------- rights, grievances, breach ----------
  { m: ["Describe what happened in a few sentences", "Write the answer in a few sentences"], k: "field", t: "Please write a few sentences",
    w: "This record needs a short description in your own words, up to 4,000 characters.", d: ["Write what happened, or your answer, in the box.", "Then press the button again."], g: { field: "Your answer|Record a personal data breach|Answer a grievance", label: "the box" } },
  { m: ["No open grievance with that id"], k: "blocked", t: "That grievance is already answered",
    w: "It may have been answered a moment ago, or the list changed.", d: ["Press Try again to see the latest list."], g: retry },
  { m: ["We could not load your data", "That did not work"], k: "wait", t: "We could not load that just now",
    w: "Nothing is lost. The page could not be loaded on this try.", d: ["Check your internet connection.", "Press Try again."], g: retry },
  { m: ["Please give the name of the person you nominate", "Please shorten the relationship"], k: "field", t: "Please check the nominee’s details",
    w: "A nominee needs a name. The e-mail address and relationship are optional.", d: ["Type the nominee’s name.", "Then press Save."], g: { field: "Nominee name", label: "the nominee’s name" } },
  { m: ["Please answer Yes or No for each item"], k: "field", t: "Please answer every question",
    w: "Each item needs a Yes or a No before your answer can be saved.", d: ["Look for the item with no answer chosen.", "Choose Yes or No, then press the button again."], g: { field: "Yes|No", label: "the first unanswered item" } },
  { m: ["Please give the name of the parent or legal guardian", "Please say whether you are the parent or the legal guardian"], k: "field", t: "Please tell us who is answering",
    w: "For a child’s data we need the name of the parent or legal guardian, and which of the two they are.", d: ["Type your name in Your name.", "Choose whether you are the parent or the legal guardian."], g: { field: "Your name|You are the", label: "your details" } },
  // ---------- audit log ----------
  { m: ["We could not send a code"], k: "wait", t: "We could not send the code just now",
    w: "Nothing is lost. The code e-mail could not be sent on this try.", d: ["Wait a minute.", "Press Send me a code again."], g: retry },
  { m: ["Confirm a new code first", "Confirm a fresh code first"], k: "blocked", t: "Please confirm a fresh code first",
    w: "To protect your audit log, a download needs a code confirmed in the last few minutes.", d: ["Press Send me a code and open the e-mail.", "Type the code in Code from your e-mail, then download."], g: { field: "Code from your e-mail", label: "the code box" } },
  { m: ["You can download up to", "files an hour"], k: "wait", t: "That is enough downloads for this hour",
    w: "To keep the log safe, only a few downloads are allowed in an hour. Nothing is lost.", d: ["Try again a little later."], g: none },
  { m: ["The download could not be recorded"], k: "wait", t: "The download could not start",
    w: "Every download is written to the log first, and that did not work on this try. No file was given out.", d: ["Wait a minute.", "Press Try again."], g: retry },
  { m: ["Only the platform owner may", "Only the platform operator", "A legal hold needs a reason", "A reason of at least 10 characters", "Start the offboarding first"], k: "blocked", t: "That step is kept for the platform team",
    w: "This step can be taken only by the VERIDIAN platform team.", d: ["If you need it done, e-mail us and tell us which organisation."], g: mail },
  // ---------- uploads ----------
  { m: ["That file is over 5 MB"], k: "field", t: "That file is too large",
    w: "A screenshot or PDF can be up to 5 MB.", d: ["Choose a smaller file, or take a smaller screenshot.", "Then upload it again."], g: { field: "screenshot|Upload|file", label: "the file box" } },
  { m: ["Please upload a PNG, JPEG, WebP or PDF file"], k: "field", t: "Please choose a different kind of file",
    w: "We can take a picture (PNG, JPEG or WebP) or a PDF.", d: ["Choose a picture or PDF file.", "Then upload it again."], g: { field: "screenshot|Upload|file", label: "the file box" } },
  // ---------- one-time links (act, parent, consent pages) ----------
  { m: ["This link is not valid", "This link has expired", "This link no longer works", "This link does not match that answer", "That is not an answer this link can record", "That is not one of the items on this link"], k: "blocked", t: "This link cannot be used",
    w: "The link may be old, mistyped, switched off or for a different answer. Nothing has changed.", d: ["Open the newest e-mail we sent you and use the link in it.", "If you cannot find it, ask the person who sent you this one for a fresh link."], g: none },
  { m: ["This link has already been used", "This job is already marked done"], k: "blocked", t: "That has already been done",
    w: "Each link works once, and this one has been used. Nothing has changed.", d: ["No more is needed from you.", "If you think this is a mistake, ask the owner of the organisation to look at the control’s history."], g: none },
  { m: ["There is nothing to withdraw", "That answer is only for group jobs"], k: "blocked", t: "There is nothing to change here",
    w: "This answer was not given, or this kind of answer does not apply to this item.", d: ["Look at the items on this page.", "Choose one that you answered earlier."], g: none },
  { m: ["Choose what you are asking for", "Please say what is wrong and what it should be"], k: "field", t: "Please tell us what you would like",
    w: "We need to know whether you want to see your data, correct it or delete it, and for a correction, what should change.", d: ["Choose one of the options.", "If you are correcting something, write what should change."], g: { field: "Ask us|Details|What", label: "your request" } },
  { m: ["You already have several open requests"], k: "wait", t: "We are still answering your earlier requests",
    w: "You already have several open requests, so we will answer those first. Nothing is lost.", d: ["Please wait for our answers.", "You can see them under Your requests."], g: { section: "Your requests", label: "Your requests" } },
  { m: ["A platform administrator cannot be erased"], k: "blocked", t: "That account cannot be deleted from here",
    w: "This account has extra duties on the platform, so we handle its deletion ourselves.", d: ["E-mail us and we will arrange it."], g: mail },
  { m: ["nothing is due, or the organisation is on legal hold"], k: "blocked", t: "There is nothing to pay or to remove right now",
    w: "Either nothing is due on this account, or the records are on a legal hold and cannot be changed.", d: ["No action is needed.", "If you expected something to be due, e-mail us."], g: mail },
  { m: ["Enter numbers only"], k: "field", t: "Please type numbers only",
    w: "That box takes a figure, such as 10 or 2.5.", d: ["Remove any letters or symbols.", "Then press the button again."], g: { field: "TDS % (0 if none)|Minimum payout (₹)", label: "the figure" } },
  { m: ["Could not complete the request", "Your answer could not be saved"], k: "wait", t: "That did not go through",
    w: "Something stopped it just now. Nothing you did is lost.", d: ["Please wait a moment.", "Then press the button again."], g: retry },
  // ---------- network, timing, our side ----------
  { m: ["Failed to fetch", "NetworkError", "Load failed", "Network request failed", "network error", "No connection", "fetch failed"], k: "wait", t: "We could not reach the service",
    w: "Your internet connection may have dropped for a moment. Nothing you typed is lost on this screen.", d: ["Check your internet connection.", "Then press Try again."], g: retry },
  { m: ["statement timeout", "canceling statement", "timed out", "Gateway Time-out", "Service Unavailable", "PGRST002", "schema cache", "temporarily unavailable", "is busy right now"], k: "wait", t: "It is very busy right now",
    w: "Many people are using the service at this moment. Nothing you did is lost.", d: ["Please wait a minute or two.", "Then press Try again."], g: retry },
  // ---------- the weekly routine: register, classify, prove (drizzle/0761, 0762) ----------
  { m: ["looks like a person's e-mail address or phone number", "Leave out e-mail addresses and phone numbers", "Name the kind of data or the system, not a person", "Describe the record without it", "without any person's e-mail address or phone number", "Leave out any person's e-mail address", "Leave out the person's e-mail address and phone number", "Name the data set, not a person"], k: "field", t: "Please leave a person's details out",
    w: "This record is about things and dates, not about people, so an e-mail address or a phone number cannot go in it.", d: ["Take the e-mail address or phone number out of the box.", "Describe the thing instead, for example 'admission forms' or 'staff payroll file'.", "Then press the button again."], g: { field: "Name of the line|Title|What happened?|What is to be deleted?|What is it about?", label: "the box you were typing in" } },
  { m: ["Only the people who see the whole organisation can change this"], k: "blocked", t: "This part is for the people who see everything",
    w: "The weekly routine lists where children's data sits, so it is kept to the owner and the people who see the whole organisation.", d: ["Ask the owner of your organisation to open this part.", "Or ask the owner to give you the role that sees the whole organisation."], g: none },
  { m: ["The weekly record is append-only", "Evidence is kept as recorded; withdraw it instead"], k: "blocked", t: "A saved record cannot be changed",
    w: "Records are kept exactly as they were saved, so there is always a true dated line. A mistake is put right by adding a new line, or by withdrawing the old one.", d: ["If a record has a mistake, press Withdraw next to it and say why in a few words.", "Then add the correct record."], g: { section: "Records you hold", label: "the list of records" } },
  { m: ["Pick one of the choices offered", "One of the answers is not allowed", "Say whether this is a data set", "That is not something the register can record", "Pick what kind of record this is", "Pick the kind of request", "Pick how it arrived", "Pick how it was answered", "Say whether it was done or is not needed", "Pick why this erasure is needed", "Say what to update", "Tick a box or leave it", "Unknown stage", "Unknown outcome"], k: "field", t: "Please pick one of the choices",
    w: "One of the answers is not among the choices offered, or is missing.", d: ["Open the box and choose one of the options shown.", "Then press the button again."], g: { field: "What kind of line|What is it?|How did it arrive?|Why?", label: "the choice box" } },
  { m: ["Keep for a whole number of days", "Check the date and the numbers", "Check the date and the size", "Check the size", "Check the number of people", "Check the date and the number of people", "Check the date it arrived", "Check the due date", "Check the date", "Check the note"], k: "field", t: "Please check the date or the number",
    w: "A date or a number is not in the form we can read, or is outside what makes sense.", d: ["Check the date and the numbers you typed.", "Use whole numbers, and a date that really happened or is really due.", "Then press the button again."], g: { field: "How long do you keep it?|Date of the record|The day it arrived|About how many people|By when", label: "the date or number box" } },
  { m: ["The date of the record looks wrong", "The date it arrived looks wrong", "The date you became aware looks wrong", "The due date looks wrong", "The date looks wrong"], k: "field", t: "That date does not look right",
    w: "The date is too far in the past or in the future to be a real one for this record.", d: ["Check the day, the month and the year.", "Pick the day it really happened or is really due.", "Then press the button again."], g: { field: "Date of the record|The day it arrived|The day you came to know|By when", label: "the date box" } },
  { m: ["Give it a name", "Say in a few words why it is no longer held", "Say in a few words why (3 to 200 characters)", "Say in a few words what it is about", "Say what is to be erased", "Say how in 160 characters at most", "Say why it is not needed", "Give it a short title", "Describe what happened in a few words"], k: "field", t: "A few words are needed here",
    w: "This step needs a short sentence, and the box is empty or too long.", d: ["Write a few plain words, with no names, e-mail addresses or phone numbers.", "Keep within the length the message shows.", "Then press the button again."], g: { field: "Name of the line|Why is it no longer held?|Title|What is it about?|What is to be deleted?", label: "the box that needs words" } },
  { m: ["Add the file's fingerprint, or say where the original is kept", "The fingerprint must be 64 letters and digits", "A file name can be 200 characters at most", "Where it is kept can be 200 characters at most", "Each of nature, extent, place and likely impact can be 500 characters at most", "A note is too long"], k: "field", t: "Please say where the original is kept",
    w: "A record needs either the file, so its fingerprint can be worked out on your device, or a line saying where the original is kept. The words must also fit the space.", d: ["Choose the file on your device, or say where the original is kept: pick 'Admin office, cabinet 3' or 'Other (write it)' and write the place.", "Keep each box short.", "Then press Record it."], g: { field: "Where the original is kept", label: "the box for where the original is kept" } },
  { m: ["Record the detailed report to the Board before closing this breach"], k: "blocked", t: "Record the detailed report first",
    w: "A breach record is closed only after the detailed report to the Board has been recorded, so that closing can never hide a report that is late.", d: ["Press The detailed report was sent once it has been sent.", "Then close the record."], g: { section: "Breaches", label: "the breach record" } },
  { m: ["This can no longer be undone"], k: "blocked", t: "This can no longer be undone",
    w: "A decision can be undone only for 24 hours, and only while it is the latest one.", d: ["Record a new decision if it needs to change."], g: { retry: true } },
  { m: ["That answer cannot be saved"], k: "blocked", t: "That answer could not be saved",
    w: "The answer was not one that can be stored.", d: ["Reload the page and try again."], g: { retry: true } },
  { m: ["No owner invitation is waiting"], k: "blocked", t: "No invitation is waiting",
    w: "It may have been accepted or expired.", d: ["Reload this screen to see the latest list."], g: { retry: true } },
  { m: ["Choose Delete or Move to link"], k: "field", t: "Choose what to do",
    w: "A decision is either Delete or Move to link.", d: ["Press one of the two buttons."], g: { none: true } },
  { m: ["This public page is not approved yet"], k: "blocked", t: "This public page is not approved yet",
    w: "It cannot be published until it is approved. Nothing has been published.", d: ["Ask VERIDIAN to approve the public page."], g: { none: true } },
  { m: ["That record was not found or is already withdrawn", "This breach record is closed"], k: "blocked", t: "That record is already finished",
    w: "A withdrawn or closed record stays on the list as it was and cannot be changed again.", d: ["Reload this screen to see the latest list.", "If something still needs recording, add a new record."], g: { retry: true } },
  { m: ["That is already in your register", "That register line was not found", "That job was not found", "That record was not found", "That request was not found or is already answered", "That erasure was not found or is already closed"], k: "blocked", t: "We could not use that line",
    w: "The line is already there, or it was changed or removed since this screen was opened.", d: ["Reload this screen to see the latest list.", "If it is already listed, open that line instead of adding it again."], g: { retry: true } },
  { m: ["Something failed on our side", "Something went wrong", "Could not complete", "permission denied", "violates check constraint", "violates foreign key", "violates not-null", "row-level security", "duplicate key value", "Could not find the function", "Internal Server", "Request failed", "This service is not configured", "The payout encryption key", "are not set", "http", "no rows", "not undoable"], k: "unexpected", t: "Something did not work on our side",
    w: "This is not your doing. Your work on this screen is kept.", d: ["Please wait a minute and press Try again.", "If it happens again, e-mail us with the reference shown."], g: { retry: true, mail: true } },
]

/**
 * Messages that are never put in front of a person: AI links and drafts speaking to an AI assistant,
 * our own tools and checks, the payment service calling us, and record-keeping safeguards that a
 * person cannot reach through the screens. Matching is by the start of the message, ignoring case
 * and numbers. If one of these ever did reach a screen, the general "Something did not work on our
 * side" guide is shown, so no one is left with a bare message.
 */
export const API_ONLY: string[] = [
  // append-only safeguards, set-up checks, internal rules
  "dpdp.", "% is append-only", "The platform audit trail is append-only", "can_sign cannot", "Create the Vault secret", "No dpdp.library_version", "assignments must be a list",
  "*is not something an AI link may draft", "*cannot be given to one person from an AI link", "*is not an action. Level", "*The link can last", "*is not a member of this organisation. An AI link", "Unknown RPC", "interval must be", "amount_paise must be", "unknown job", "Unknown email kind", "record_email_send accepts", "Unknown email status", "email_send", "Job % does not belong", "Unknown verb", "Unknown mail class", "Invalid mail ref", "Mail ref", "p_due_days",
  "Unknown reminder key", "status must be sent", "An event id is required", "Unknown acceptance kind", "A recorded acceptance cannot be changed", "decision must be", "A Razorpay payment id is required",
  "status must be authorized", "A refund id", "status must be pending", "a commission id", "status must be", "month must be", "sid is required", "unknown status", "no such suggestion", "Unknown register",
  // AI-link language (spoken to an AI assistant, not to a person)
  "payload", "obligationId is required", "ASSIGN needs", "SET_DUE needs", "NOTE needs", "NOTE text is too long", "MARK_NA reason", "DRAFT payload", "level must be 0", "filters must be", "part must be",
  "status must be one of", "A law code looks like", "report must be one of", "has legal weight", "is not an action", "This link is read-only", "value must be", "value is too long", "job_id is required",
  "% needs value", "is not something an AI link may draft", "An e-mailed link can last", "This part of the organisation is for the owner", "No such suggestion", "kind must be one of",
  "title must be", "body must be", "A suggestion is about the product", "Daily limit reached", "Level", "Nothing to confirm",
  // functions called by machines
  "Body too large", "Body must be", "Request body is too large", "Request too large", "Invalid JSON", "Invalid signature", "Unreadable event", "Invalid event", "Send a JSON body", "Unauthorized", "unauthorised", "unauthorized",
  "Not allowed", "No such route", "No such path", "No such register", "Use ", "_method", "?_method", "No token in the address", "Over the rate limit", "A browser may only report", "Too large", "This is internal",
  "org_id is required", "POST only", "paymentId is required", "Unknown job", "unknown job", "bad now", "missing amount", "central ledger", "Give ?", "hours must be", "limit must be", "SUPABASE_URL", "DPDP_", "RESEND_",
  "not configured", "payload too large", "unreadable body", "empty or malformed", "the message is recorded", "dry run", "could not record", "raw forward", "could not read", "send failed", "sent but not marked",
  "amount_mismatch", "attempt_already_paid", "currency_mismatch", "unknown_order", "=rate", "=sid", "Resend ", "could not fetch", "the event carries", "could not process", "org ", "Body too", "Give the", "Not found", "Bad ", "Webhook", "The payment service said", "Create the", "Online payment is for the yearly plan:",
]

/** What to show for a message nothing above matches, by HTTP-style status. The unexpected guide is the last resort. */
export const BY_STATUS: Record<number, Omit<GuideEntry, "m" | "s">> = {
  0: { k: "wait", t: "We could not reach the service", w: "Your internet connection may have dropped for a moment. Nothing you typed is lost on this screen.", d: ["Check your internet connection.", "Then press Try again."], g: retry },
  400: { k: "field", t: "One detail needs a look", w: "Something you entered is missing or is not in the form we expect.", d: ["Look at the boxes on this screen for one that is empty or has a slip.", "Correct it and press the button again."], g: none },
  401: { k: "blocked", t: "Please sign in to continue", w: "We need to know it is you before we go on. Your work on this screen is kept.", d: ["Press Sign in again and ask for a new link."], g: signIn },
  403: { k: "blocked", t: "This is not available from here", w: "Your sign-in does not allow this step.", d: ["Sign in with the e-mail address the organisation knows you by.", "If you think you should be allowed, ask the owner of your organisation."], g: signIn },
  404: { k: "blocked", t: "We could not find that", w: "The link may be old or mistyped, or the item was removed.", d: ["Open the link from your latest e-mail.", "Or ask the person who sent it for a new link."], g: none },
  429: { k: "wait", t: "Please give it a moment", w: "There were many tries in a short time, so we paused for your safety. Nothing is lost.", d: ["Wait a few minutes.", "Then press Try again."], g: retry },
  500: { k: "unexpected", t: "Something did not work on our side", w: "This is not your doing. Your work on this screen is kept.", d: ["Please wait a minute and press Try again.", "If it happens again, e-mail us with the reference shown."], g: { retry: true, mail: true } },
}
BY_STATUS[502] = BY_STATUS[503] = BY_STATUS[504] = BY_STATUS[500]
