# CricSynthesis Workspace (web)

The team's internal app: chat, tickets, leave, people and meetings. This folder is the web
front end only. It runs on sample data saved in the browser; the Workers API, real sign-in,
live chat, file storage and calls are connected later.

```bash
cd workspace
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build      # type check + production build into dist/
```

## How it is put together

- `src/data/backend.ts`: everything the screens need from a server, as one interface.
- `src/data/local.ts`: that interface implemented in the browser with sample data
  (`src/data/seed.ts`, all fictional). A Workers backend will implement the same interface.
- `src/data/store.ts`: the React-side store and actions the screens use.
- `src/lib/permissions.ts`: what each role (employee, manager, HR, admin) may do.
- `src/components/Shell.tsx`: sidebar on desktop, tab bar with a More sheet on phones.
- `src/styles/`: design tokens (light and dark) and base styles.

Use the account menu to switch sample accounts, change status or theme, or reset the sample data.

## Build stages

1. Base: shell, navigation, sample sign-in, theme, data layer. (done)
2. Chat and announcements (done)
3. Tickets (done)
4. People and leave (done)
5. Home, approvals inbox, notifications, search (done)
6. Meetings screens (lobby and call layout) (done)
7. Admin (done)
