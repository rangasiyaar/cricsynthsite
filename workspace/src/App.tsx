import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { useData, useMe, useStore } from "./data/store";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { Placeholder } from "./pages/Placeholder";
import { SignIn } from "./pages/SignIn";
import { can } from "./lib/permissions";
import { Announcements } from "./pages/chat/Announcements";
import { ChatIndex, ChatLayout } from "./pages/chat/ChatLayout";
import { Conversation } from "./pages/chat/Conversation";
import { TicketList } from "./pages/tickets/TicketList";
import { TicketView } from "./pages/tickets/TicketView";

function Theme() {
  const { prefs } = useData();
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", prefs.theme);
  }, [prefs.theme]);
  return null;
}

function NoAccess() {
  return (
    <div className="card empty">
      <h2>No access</h2>
      <p>This page is for Workspace admins. Ask an admin if you need it.</p>
    </div>
  );
}

function Signed() {
  const me = useMe();
  if (!me) return <SignIn />;
  return (
    <Routes>
      <Route element={<Shell me={me} />}>
        <Route index element={<Home />} />
        <Route path="chat" element={<ChatLayout />}>
          <Route index element={<ChatIndex />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="announcements/:id" element={<Announcements />} />
          <Route path=":channelId" element={<Conversation />} />
          <Route path=":channelId/:threadId" element={<Conversation />} />
        </Route>
        <Route path="tickets" element={<TicketList />} />
        <Route path="tickets/:id" element={<TicketView />} />
        <Route path="people/*" element={<Placeholder title="People" stage={4} what="The staff directory, profiles and onboarding checklists." />} />
        <Route path="leave/*" element={<Placeholder title="Leave" stage={4} what="Balances, applying for leave, approvals and the team calendar with holidays." />} />
        <Route path="meet/*" element={<Placeholder title="Meetings" stage={6} what="A lobby with your camera and microphone, and the call screen." />} />
        <Route path="admin/*" element={can(me, "admin.view") ? <Placeholder title="Admin" stage={7} what="Roles and Workspace settings." /> : <NoAccess />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const s = useStore();
  if (s.status === "loading") return <div className="loading-screen">Loading the Workspace…</div>;
  if (s.status === "error") return <div className="loading-screen">Couldn't load the Workspace: {s.message}</div>;
  return (
    <BrowserRouter>
      <Theme />
      <Signed />
    </BrowserRouter>
  );
}
