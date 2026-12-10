import { chatSeed } from "./seed-chat";
import { ticketSeed } from "./seed-tickets";
import { peopleSeed } from "./seed-people";
import { meetingSeed } from "./seed-meetings";
import { ALLOWANCE } from "../lib/leave";
import { SLA } from "../lib/tickets";
import { DEFAULT_HOURS } from "../lib/hours";
import { articleSeed, formSeed, historySeed } from "./seed-desk";
import type { Settings } from "./types";

export function defaultSettings(): Settings {
  return { workspaceName: "CricSynthesis", allowance: { ...ALLOWANCE }, sla: structuredClone(SLA), hours: structuredClone(DEFAULT_HOURS) };
}
import type { Person, Snapshot, Team } from "./types";

// Sample organisation used until the Workers API is connected. All people are fictional.

export const SEED_VERSION = 9;

export const teams: Team[] = [
  { id: "lead", name: "Leadership", leadId: "arjun" },
  { id: "data", name: "Data and Models", leadId: "ananya" },
  { id: "eng", name: "Engineering", leadId: "vikram" },
  { id: "support", name: "Support", leadId: "meera" },
  { id: "growth", name: "Growth", leadId: "sneha" },
  { id: "people", name: "People and Operations", leadId: "meera" },
];

const p = (x: Omit<Person, "email" | "location" | "presence"> & Partial<Pick<Person, "location" | "presence">>): Person => ({
  location: "Bengaluru",
  presence: "offline",
  ...x,
  email: `${x.id}@cricsynthesis.in`,
});

export const people: Person[] = [
  p({ id: "arjun", name: "Arjun Rao", first: "Arjun", title: "Founder and CEO", teamId: "lead", roles: ["admin", "manager"], joined: "2024-01-15", presence: "online" }),
  p({ id: "meera", name: "Meera Shah", first: "Meera", title: "HR and Support lead", teamId: "support", managerId: "arjun", roles: ["hr", "manager"], joined: "2024-04-01", presence: "online" }),
  p({ id: "vikram", name: "Vikram Singh", first: "Vikram", title: "Engineering lead", teamId: "eng", managerId: "arjun", roles: ["manager", "admin"], joined: "2024-03-11", presence: "online" }),
  p({ id: "ananya", name: "Ananya Das", first: "Ananya", title: "Head of data science", teamId: "data", managerId: "arjun", roles: ["manager"], joined: "2024-02-19", presence: "away", status: "In a review until 3 pm" }),
  p({ id: "sneha", name: "Sneha Pillai", first: "Sneha", title: "Growth lead", teamId: "growth", managerId: "arjun", roles: ["manager"], joined: "2024-06-03", location: "Mumbai", presence: "online" }),
  p({ id: "rohan", name: "Rohan Kulkarni", first: "Rohan", title: "Data engineer", teamId: "data", managerId: "ananya", roles: ["employee"], joined: "2024-07-22", location: "Pune", presence: "online" }),
  p({ id: "aditya", name: "Aditya Joshi", first: "Aditya", title: "Machine learning engineer", teamId: "data", managerId: "ananya", roles: ["employee"], joined: "2024-09-02", presence: "offline" }),
  p({ id: "sameer", name: "Sameer Patil", first: "Sameer", title: "Cricket analyst", teamId: "data", managerId: "ananya", roles: ["employee"], joined: "2025-01-06", location: "Mumbai", presence: "online" }),
  p({ id: "ishaan", name: "Ishaan Verma", first: "Ishaan", title: "Backend engineer", teamId: "eng", managerId: "vikram", roles: ["employee"], joined: "2024-08-12", location: "Delhi", presence: "online" }),
  p({ id: "neha", name: "Neha Gupta", first: "Neha", title: "Frontend engineer", teamId: "eng", managerId: "vikram", roles: ["employee"], joined: "2024-10-14", presence: "away", status: "Lunch" }),
  p({ id: "karthik", name: "Karthik Reddy", first: "Karthik", title: "Platform engineer", teamId: "eng", managerId: "vikram", roles: ["employee"], joined: "2025-02-17", location: "Hyderabad", presence: "online" }),
  p({ id: "divya", name: "Divya Iyer", first: "Divya", title: "Quality engineer", teamId: "eng", managerId: "vikram", roles: ["employee"], joined: "2025-04-07", location: "Chennai", presence: "offline" }),
  p({ id: "kavya", name: "Kavya Nair", first: "Kavya", title: "Product designer", teamId: "eng", managerId: "vikram", roles: ["employee"], joined: "2024-11-04", location: "Kochi", presence: "online", status: "Working from home" }),
  p({ id: "priya", name: "Priya Menon", first: "Priya", title: "Support specialist", teamId: "support", managerId: "meera", roles: ["employee"], joined: "2025-03-03", presence: "online" }),
  p({ id: "farhan", name: "Farhan Qureshi", first: "Farhan", title: "Support specialist", teamId: "support", managerId: "meera", roles: ["employee"], joined: "2025-05-12", location: "Lucknow", presence: "offline" }),
  p({ id: "zoya", name: "Zoya Khan", first: "Zoya", title: "Content editor", teamId: "growth", managerId: "sneha", roles: ["employee"], joined: "2025-06-09", location: "Mumbai", presence: "online" }),
  p({ id: "rahul", name: "Rahul Bose", first: "Rahul", title: "Finance and operations", teamId: "people", managerId: "meera", roles: ["hr"], joined: "2024-05-20", location: "Kolkata", presence: "offline" }),
  p({ id: "tanvi", name: "Tanvi Shetty", first: "Tanvi", title: "Recruiter", teamId: "people", managerId: "meera", roles: ["hr"], joined: "2026-12-01", location: "Mangaluru", presence: "online", status: "New joiner" }),
];

export function seedSnapshot(now = Date.now()): Snapshot {
  const desk = ticketSeed(now);
  return {
    ...chatSeed(now),
    tickets: [...desk.tickets, ...historySeed(now)],
    nextTicket: desk.nextTicket,
    articles: articleSeed(now),
    forms: structuredClone(formSeed),
    ...peopleSeed(now),
    meetings: meetingSeed(now),
    settings: defaultSettings(),
    audit: [],
    saved: {},
    reminders: [],
    scheduled: [],
    version: SEED_VERSION,
    people: structuredClone(people),
    teams: structuredClone(teams),
    session: null,
    notifSeen: {},
    prefs: { theme: "system" },
  };
}
