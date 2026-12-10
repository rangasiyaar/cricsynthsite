import type { Announcement, Attachment, Channel, Message, Poll, Reminder, ScheduledMessage, Person, Prefs, Priority, Queue, Requester, Session, Snapshot, Ticket, TicketStatus, LeaveRequest, OnboardingTask, Meeting, Role, Settings, Team, Holiday, Article, RequestForm } from "./types";

export interface TicketPatch {
  status?: TicketStatus;
  priority?: Priority;
  queue?: Queue;
  /** null unassigns. */
  assigneeId?: string | null;
  tags?: string[];
}

/**
 * Everything the screens need from a server. The local backend implements it in the browser;
 * a Workers backend will implement the same methods with fetch calls.
 */
export interface Backend {
  load(): Promise<Snapshot>;
  signIn(personId: string): Promise<Session>;
  signOut(): Promise<void>;
  /** People edit their own contact details and status; HR (people.edit) can also change title, team and manager. */
  updatePerson(id: string, patch: Partial<Pick<Person, "presence" | "status" | "phone" | "location" | "title" | "teamId" | "managerId">>): Promise<Person>;
  savePrefs(prefs: Prefs): Promise<Prefs>;
  sendMessage(input: { channelId: string; text: string; threadOf?: string; mentions: string[]; attachments?: Attachment[] }): Promise<Message>;
  editMessage(id: string, text: string): Promise<Message>;
  deleteMessage(id: string): Promise<void>;
  toggleReaction(messageId: string, emoji: string): Promise<Message>;
  markRead(channelId: string, at: string): Promise<void>;
  createChannel(input: { name: string; topic?: string; private?: boolean; memberIds: string[] }): Promise<Channel>;
  /** A direct message with one person, or a group DM with several. Reuses an existing one with the same people. */
  openDm(personIds: string | string[]): Promise<Channel>;
  updateChannel(id: string, patch: { name?: string; topic?: string; archived?: boolean; addMembers?: string[]; removeMembers?: string[] }): Promise<Channel>;
  leaveChannel(id: string): Promise<void>;
  pinMessage(id: string, pinned: boolean): Promise<Message>;
  toggleSaved(messageId: string): Promise<string[]>;
  addReminder(messageId: string, at: string): Promise<Reminder>;
  completeReminder(id: string): Promise<void>;
  createPoll(channelId: string, poll: Pick<Poll, "question" | "multi"> & { options: string[] }): Promise<Message>;
  votePoll(messageId: string, option: number): Promise<Message>;
  closePoll(messageId: string): Promise<Message>;
  scheduleMessage(input: Omit<ScheduledMessage, "id" | "authorId">): Promise<ScheduledMessage>;
  cancelScheduled(id: string): Promise<void>;
  /** Posts scheduled messages that are due. The server does this on a timer; locally the app calls it. */
  deliverScheduled(): Promise<Message[]>;
  setDnd(until: string | null): Promise<Person>;
  joinChannel(channelId: string): Promise<Channel>;
  postAnnouncement(input: { title: string; body: string; audience: string; pinned?: boolean }): Promise<Announcement>;
  markAnnouncementRead(id: string): Promise<Announcement>;
  createTicket(input: { subject: string; body: string; queue: Queue; priority: Priority; requester?: Requester; assigneeId?: string; formId?: string; fields?: { label: string; value: string }[] }): Promise<Ticket>;
  /** The same change to several tickets; returns the ones that changed. Stops at the first one not allowed. */
  bulkUpdateTickets(ids: string[], patch: TicketPatch): Promise<Ticket[]>;
  followTicket(id: string, on: boolean): Promise<Ticket>;
  /** Closes the duplicate and copies its conversation into the ticket it duplicates. */
  mergeTicket(sourceId: string, targetId: string): Promise<Ticket>;
  /** The customer's rating on a resolved ticket. Arrives by email once that's connected. */
  rateTicket(id: string, score: "good" | "bad", comment?: string): Promise<Ticket>;
  saveArticle(input: Omit<Article, "id" | "authorId" | "updatedAt" | "uses" | "helpful"> & { id?: string }): Promise<Article>;
  deleteArticle(id: string): Promise<void>;
  /** Counts an article being sent to a customer or opened from a suggestion. */
  useArticle(id: string): Promise<void>;
  rateArticle(id: string, helpful: boolean): Promise<Article>;
  saveForm(form: Omit<RequestForm, "id"> & { id?: string }): Promise<RequestForm>;
  updateTicket(id: string, patch: TicketPatch): Promise<Ticket>;
  addTicketMessage(id: string, input: { kind: "reply" | "note"; text: string; thenStatus?: TicketStatus }): Promise<Ticket>;
  /** Stands in for an email from the customer until email is connected. Local backend only. */
  simulateCustomerReply(id: string, text: string): Promise<Ticket>;
  applyLeave(input: Pick<LeaveRequest, "type" | "from" | "to" | "half" | "reason">): Promise<LeaveRequest>;
  cancelLeave(id: string): Promise<LeaveRequest>;
  decideLeave(id: string, decision: "approved" | "declined", note?: string): Promise<LeaveRequest>;
  setOnboardingDone(taskId: string, done: boolean): Promise<OnboardingTask>;
  markNotificationsSeen(at: string): Promise<void>;
  scheduleMeeting(input: Pick<Meeting, "title" | "inviteeIds" | "start" | "minutes" | "agenda" | "channelId">): Promise<Meeting>;
  cancelMeeting(id: string): Promise<Meeting>;
  setRoles(personId: string, roles: Role[]): Promise<Person>;
  setActive(personId: string, active: boolean): Promise<Person>;
  invitePerson(input: Pick<Person, "name" | "email" | "title" | "teamId" | "managerId" | "roles" | "location" | "joined">): Promise<Person>;
  saveTeam(input: { id?: string; name: string; leadId: string }): Promise<Team>;
  saveSettings(settings: Settings): Promise<Settings>;
  addHoliday(h: Holiday): Promise<Holiday[]>;
  removeHoliday(date: string): Promise<Holiday[]>;
  /** Wipes local sample data and starts again. Local backend only. */
  reset(): Promise<Snapshot>;
}
