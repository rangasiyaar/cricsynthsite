import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { useData, useMe, useStore } from "./data/store";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { SignIn } from "./pages/SignIn";
import { can } from "./lib/permissions";
import { Announcements } from "./pages/chat/Announcements";
import { ChatIndex, ChatLayout } from "./pages/chat/ChatLayout";
import { Conversation } from "./pages/chat/Conversation";
import { Saved } from "./pages/chat/Saved";
import { TicketList } from "./pages/tickets/TicketList";
import { TicketView } from "./pages/tickets/TicketView";
import { HelpArticle, HelpEdit, HelpList } from "./pages/tickets/Help";
import { Reports } from "./pages/tickets/Reports";
import { Forms } from "./pages/tickets/Forms";
import { Directory } from "./pages/people/Directory";
import { Profile } from "./pages/people/Profile";
import { Leave } from "./pages/leave/Leave";
import { MeetHome } from "./pages/meet/MeetHome";
import { Lobby } from "./pages/meet/Lobby";
import { Call } from "./pages/meet/Call";
import { Admin } from "./pages/admin/Admin";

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
      <p>This page is for HR and Workspace admins. Ask an admin if you need it.</p>
    </div>
  );
}

function Signed() {
  const me = useMe();
  if (!me) return <SignIn />;
  return (
    <Routes>
      <Route path="meet/:roomId/live" element={<Call />} />
      <Route element={<Shell me={me} />}>
        <Route index element={<Home />} />
        <Route path="chat" element={<ChatLayout />}>
          <Route index element={<ChatIndex />} />
          <Route path="saved" element={<Saved />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="announcements/:id" element={<Announcements />} />
          <Route path=":channelId" element={<Conversation />} />
          <Route path=":channelId/:threadId" element={<Conversation />} />
        </Route>
        <Route path="tickets" element={<TicketList />} />
        <Route path="tickets/help" element={<HelpList />} />
        <Route path="tickets/help/new" element={<HelpEdit />} />
        <Route path="tickets/help/:articleId" element={<HelpArticle />} />
        <Route path="tickets/help/:articleId/edit" element={<HelpEdit />} />
        <Route path="tickets/reports" element={<Reports />} />
        <Route path="tickets/forms" element={<Forms />} />
        <Route path="tickets/:id" element={<TicketView />} />
        <Route path="people" element={<Directory />} />
        <Route path="people/:id" element={<Profile />} />
        <Route path="leave" element={<Leave />} />
        <Route path="meet" element={<MeetHome />} />
        <Route path="meet/:roomId" element={<Lobby />} />
        <Route path="admin" element={can(me, "admin.area") ? <Admin /> : <NoAccess />} />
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
