// Shared shapes for the Workspace. The local backend stores these in the browser for now;
// the Workers API will return the same shapes later.

export type Role = "employee" | "manager" | "hr" | "admin";
export type Presence = "online" | "away" | "offline";

export interface Team {
  id: string;
  name: string;
  leadId: string;
}

export interface Person {
  id: string;
  name: string;
  /** Short name used in greetings and lists. */
  first: string;
  title: string;
  teamId: string;
  managerId?: string;
  roles: Role[];
  email: string;
  phone?: string;
  location: string;
  /** ISO date, yyyy-mm-dd. */
  joined: string;
  presence: Presence;
  /** Free-text status, such as "Working from home". */
  status?: string;
  /** Deactivated accounts can't sign in. Missing means active. */
  deactivated?: boolean;
  /** Do not disturb until this ISO time: no alerts, shown to others. */
  dndUntil?: string;
}

export interface Session {
  personId: string;
  /** ISO timestamp. */
  since: string;
}

export type ThemePref = "system" | "light" | "dark";

export interface Prefs {
  theme: ThemePref;
}

export interface Channel {
  id: string;
  kind: "channel" | "dm";
  /** Channel name without the #. Direct messages have no name. */
  name?: string;
  topic?: string;
  memberIds: string[];
  /** Private channels are visible to members only. */
  private?: boolean;
  /** Archived channels are read-only and listed separately. */
  archived?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface Attachment {
  name: string;
  size: number;
  type: string;
  /** Where the file's bytes are kept. Locally that's the browser's file store; later, the file server. */
  blobId?: string;
}

export interface Poll {
  question: string;
  options: { text: string; votes: string[] }[];
  /** People may pick more than one option. */
  multi?: boolean;
  closed?: boolean;
}

export interface Reminder {
  id: string;
  personId: string;
  messageId: string;
  at: string;
  done?: boolean;
}

export interface ScheduledMessage {
  id: string;
  authorId: string;
  channelId: string;
  text: string;
  mentions: string[];
  sendAt: string;
}

export interface Message {
  id: string;
  channelId: string;
  authorId: string;
  text: string;
  /** ISO timestamp. */
  at: string;
  /** Set on thread replies: the id of the message that started the thread. */
  threadOf?: string;
  mentions: string[];
  reactions: Record<string, string[]>;
  attachments?: Attachment[];
  editedAt?: string;
  /** System messages (someone joined, a bot alert) have no author actions. */
  system?: boolean;
  pinnedBy?: string;
  poll?: Poll;
}

export interface Announcement {
  id: string;
  authorId: string;
  title: string;
  body: string;
  at: string;
  /** "all" or a team id. */
  audience: string;
  pinned?: boolean;
  /** personId to ISO timestamp of first read. */
  readBy: Record<string, string>;
}

export type TicketStatus = "new" | "open" | "pending" | "on-hold" | "resolved" | "closed";
export type Priority = "P1" | "P2" | "P3" | "P4";
export type Queue = "support" | "billing" | "data" | "it" | "people";

export interface Requester {
  name: string;
  email: string;
  company?: string;
  /** Set when the requester is a member of staff (internal IT or HR requests). */
  personId?: string;
}

export type TicketEventKind = "customer" | "reply" | "note" | "status" | "assign" | "priority" | "queue" | "created" | "merge" | "rating";

export interface TicketEvent {
  id: string;
  kind: TicketEventKind;
  at: string;
  /** Staff member who acted. Missing for customer messages. */
  authorId?: string;
  text?: string;
  from?: string;
  to?: string;
}

export interface Ticket {
  id: string;
  subject: string;
  requester: Requester;
  queue: Queue;
  priority: Priority;
  status: TicketStatus;
  assigneeId?: string;
  tags: string[];
  source: "email" | "web" | "internal";
  createdAt: string;
  updatedAt: string;
  /** When the first public reply is due. */
  firstResponseDue: string;
  firstRespondedAt?: string;
  /** When the ticket should be resolved. Moves later while the ticket waits on the customer. */
  resolveDue: string;
  /** Set while the ticket is pending (waiting on the customer); the SLA clock is paused. */
  pausedAt?: string;
  resolvedAt?: string;
  events: TicketEvent[];
  /** The request form it was raised from, with the answers given. */
  formId?: string;
  fields?: { label: string; value: string }[];
  /** Set on a duplicate that was merged into another ticket. */
  mergedInto?: string;
  /** The customer's rating after it was resolved. */
  rating?: { score: "good" | "bad"; comment?: string; at: string };
  /** Staff who get notified about updates without owning it. */
  followers?: string[];
}

export type ArticleAudience = "public" | "internal";

/** A help article: public ones can be sent to customers, internal ones are for staff only. */
export interface Article {
  id: string;
  title: string;
  /** Message formatting (bold, lists, links) as in chat. */
  body: string;
  tags: string[];
  queue?: Queue;
  audience: ArticleAudience;
  authorId: string;
  updatedAt: string;
  /** Times it was inserted into a reply or opened from a suggestion. */
  uses: number;
  helpful: { up: number; down: number };
  /** Published articles appear in suggestions; drafts only to editors. */
  draft?: boolean;
}

export type FormFieldType = "text" | "textarea" | "select" | "date";

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  options?: string[];
  required?: boolean;
  help?: string;
}

/** A request type in the catalogue, such as "New laptop". It decides the queue, priority and questions asked. */
export interface RequestForm {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** Who it is for: staff raising their own request, or staff logging one for a customer. */
  audience: "staff" | "customer";
  queue: Queue;
  priority: Priority;
  /** Subject template; {field-id} is replaced with the answer. */
  subject: string;
  fields: FormField[];
  /** Hidden from the catalogue but kept for old tickets. */
  retired?: boolean;
}

export type SlaClock = "business" | "24x7";

export type LeaveType = "casual" | "sick" | "earned" | "unpaid";
export type LeaveStatus = "pending" | "approved" | "declined" | "cancelled";

export interface LeaveRequest {
  id: string;
  personId: string;
  type: LeaveType;
  /** yyyy-mm-dd, inclusive. */
  from: string;
  to: string;
  /** Half a day; only for single-day requests. */
  half?: "morning" | "afternoon";
  /** Working days taken, excluding weekends and holidays. */
  days: number;
  reason: string;
  status: LeaveStatus;
  approverId?: string;
  decidedAt?: string;
  decisionNote?: string;
  createdAt: string;
}

export interface Holiday {
  date: string;
  name: string;
}

export interface OnboardingTask {
  id: string;
  personId: string;
  title: string;
  /** Who does the task: HR, IT, the manager or the new joiner. */
  ownerId: string;
  due: string;
  doneAt?: string;
}

export interface Meeting {
  id: string;
  title: string;
  hostId: string;
  inviteeIds: string[];
  /** Conversation the meeting belongs to, if started from one. */
  channelId?: string;
  /** ISO start time. */
  start: string;
  minutes: number;
  agenda?: string;
  createdAt: string;
  cancelled?: boolean;
}

export interface Settings {
  workspaceName: string;
  /** Days a year for each paid leave type. */
  allowance: Record<"casual" | "sick" | "earned", number>;
  /** Minutes to first reply and to resolve, by priority, counted in working hours or round the clock. */
  sla: Record<Priority, { firstResponse: number; resolve: number; clock: SlaClock }>;
  /** Working hours for ticket deadlines. */
  hours: { start: string; end: string; days: number[] };
}

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  action: string;
  detail: string;
}

export interface Snapshot {
  version: number;
  people: Person[];
  teams: Team[];
  session: Session | null;
  prefs: Prefs;
  channels: Channel[];
  messages: Message[];
  /** personId to channelId to ISO timestamp of the last message they read. */
  reads: Record<string, Record<string, string>>;
  announcements: Announcement[];
  tickets: Ticket[];
  /** Next number for new ticket ids (T-1048 and so on). */
  nextTicket: number;
  leave: LeaveRequest[];
  holidays: Holiday[];
  onboarding: OnboardingTask[];
  /** personId to the ISO time they last opened notifications. */
  notifSeen: Record<string, string>;
  meetings: Meeting[];
  settings: Settings;
  audit: AuditEntry[];
  /** personId to saved message ids. */
  saved: Record<string, string[]>;
  reminders: Reminder[];
  scheduled: ScheduledMessage[];
  articles: Article[];
  forms: RequestForm[];
}
