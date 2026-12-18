import { ThemeButton } from "./Theme";
import {
  GraduationCap,
  Users,
  School,
  BusFront,
  ArrowLeft,
} from "lucide-react";
import {offline, setSchoolToken, warmDemo, type Role} from "./dispatch";
import { Family, demoPortal } from "./Portals";
import { initial, validate, type Admin, type Records } from "./records";
import { Dashboard } from "./Dashboard";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Leaf,
  PlayCircle,
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./style.css";
import "./skin.css";
import { TrackerDemo } from "./Tracker";
import "./tracker.css";
import { Scene } from "./Scene";

async function api(path: string, token?: string) {
  const response = await fetch("/api/v1/" + path, {
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!response.ok)
    throw Error(
      response.status === 403
        ? "Your college must activate this account first."
        : "Unable to reach the school service.",
    );
  return response.json();
}
const roles = [
  ["student", "Student", GraduationCap, "#a9baff"],
  ["parent", "Parent", Users, "#ffb489"],
  ["admin", "Admin", School, "#a7edbc"],
  ["driver", "Driver", BusFront, "#f9d76a"],
] as const;
function App() {
  const [track, showTracker] = useState(location.hash === "#track");
  useEffect(() => {
    const change = () => showTracker(location.hash === "#track");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const [secure, setSecure] = useState<boolean | null>(offline ? false : null);
  useEffect(()=>{
    if (!offline) api("config").then(c=>setSecure(!!c.url)).catch(()=>{
      setSecure(true);
      warn("Unable to verify server configuration.");
    });
  },[]);
  const [role, choose] = useState<Role>();
  // A demo portal opened here keeps its link in the address, so a refresh
  // reopens the same portal. Other #portal links are private invitations.
  const opened = sessionStorage.getItem("ecopath.portal") ?? "";
  const [token, visit] = useState(() =>
    !offline && opened && location.hash === "#portal/" + opened ? opened : "",
  );
  const logout = useRef<() => void>(()=>{});
  function reset() {
    logout.current();
    logout.current=()=>{};
    choose(undefined);
    visit("");
    warn("");
    toggle(false);
  }

  const [demo, openDemo] = useState(
    location.hash === "#demo" || location.hash === "#admin",
  );
  const [school, set] = useState<Admin>();
  useEffect(() => {
    if (offline || location.hash === "#track") return;
    const ours = sessionStorage.getItem("ecopath.portal");
    if (token) {
      sessionStorage.setItem("ecopath.portal", token);
      if (location.hash !== "#portal/" + token)
        history.replaceState(null, "", "#portal/" + token);
    } else if (demo && !school) {
      if (location.hash !== "#demo" && location.hash !== "#admin")
        history.replaceState(null, "", "#demo");
    } else if (
      location.hash === "#demo" ||
      location.hash === "#admin" ||
      (ours && location.hash === "#portal/" + ours)
    ) {
      // Back on the account chooser: a refresh should stay here too.
      history.replaceState(null, "", location.pathname);
    }
  }, [token, demo, school]);
  const [show, toggle] = useState(false);
  const [error, warn] = useState("");
  const [busy, loading] = useState(false);
  // While the demo account chooser shows, open today's session and portal
  // links in the background so a click opens the portal straight away.
  useEffect(() => {
    if (secure === false && !offline && !role && !token && !demo)
      warmDemo().catch(() => {});
  }, [secure, role, token, demo]);
  // Demo role switcher in the top bar: jump between the four portals.
  async function switchRole(next: Role) {
    warn("");
    if (next === "admin") {
      visit("");
      openDemo(true);
      return;
    }
    loading(true);
    try {
      const portal = await demoPortal(next);
      openDemo(false);
      visit(portal);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to open demo.");
      openDemo(false);
      visit("");
    } finally {
      loading(false);
    }
  }
  async function enter(form?: FormData) {
    loading(true);
    warn("");
    try {
      if (!form) {
        openDemo(true);
        return;
      }
      if (offline)
        throw Error("Offline mode supports Explore demo only.");
      const { url, publishableKey } = await api("config");
      if (!url)
        throw Error(
          "School sign-in needs Supabase configuration. Explore the demo below.",
        );
      const { createClient } = await import("@supabase/supabase-js");
      const client = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: true },
      });
      const { data, error } = await client.auth.signInWithPassword({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (error) throw Error(error.message);
      const { school: name, id, active, role: actual } = await api("auth/me", data.session.access_token);
      if (actual !== role) {
        await client.auth.signOut({scope:"local"});
        throw Error("Choose the account type assigned by your college.");
      }
      if (actual!=="admin") {
        if (!active) throw Error("No active dispatch. Ask the college to start attendance.");
        setSchoolToken(async()=> (await client.auth.getSession()).data.session?.access_token ?? "");
        logout.current=()=>{
          setSchoolToken();
          void client.auth.signOut({scope:"local"});
        };
        visit("school");
        return;
      }
      const { data: snapshot, error: readError } =
        await client.rpc("transport_snapshot");
      if (readError) throw Error(readError.message);
      let revision = snapshot.revision;
      const records: Records = snapshot.buses
        ? {
            buses: initial.buses.map((b, i) => ({
              ...b,
              ...snapshot.buses[i],
            })),
            pupils: snapshot.pupils,
            stops: snapshot.stops,
          }
        : {
          pupils: [],
          stops: structuredClone(initial.stops),
          buses: initial.buses.map(b=>({...b,driver:"Unassigned "+b.id,phone:"",service:"",notes:"",active:false,riders:0})),
        };
      if (
        (snapshot.buses && snapshot.buses.length !== 10) || validate(records) ||
        initial.stops.some((s) => !records.stops?.some((o) => o.id === s.id))
      )
        throw Error("Check the 10 bus slots and all 38 mapped Kalyan stops before sign-in.");
      const storage = "ecopath.kalyan.dispatch.v3.school."+id;
      if (active) sessionStorage.setItem(storage,"school");
      else sessionStorage.removeItem(storage);
      setSchoolToken(async()=> (await client.auth.getSession()).data.session?.access_token ?? "");
      set({
        id, name,
        logout: () => {
          setSchoolToken();
          sessionStorage.removeItem(storage);
          void client.auth.signOut({scope:"local"});
        },
        records,
        persist: async (payload) => {
          const { data: saved, error } = await client.rpc(
            "transport_snapshot",
            { expected: revision, payload },
          );
          if (error) throw Error(error.message);
          revision = saved.revision;
        },
      });
    } catch (e) {
      warn(e instanceof Error ? e.message : "Connection failed");
    } finally {
      loading(false);
    }
  }
  if (track) return <TrackerDemo />;
  if (
    secure === false &&
    !token &&
    !demo &&
    /^#portal\/[A-Za-z0-9_-]+$/.test(location.hash) &&
    location.hash.slice(8) !== sessionStorage.getItem("ecopath.portal")
  )
    return <Family token={location.hash.slice(8)} />;
  if (secure===null) return <main className="chooser">Connecting to EcoPath…</main>;
  if ((demo && !secure) || school)
    return (
      <Dashboard
        admin={school}
        onRole={school ? undefined : switchRole}
        exit={() => {
          if (!offline)
            history.replaceState(null, "", location.pathname);
          school?.logout();
          reset();
          set(undefined);
          openDemo(false);
        }}
      />
    );
  if (token)
    return (
      <Family key={token} token={token} back={reset} onRole={secure ? undefined : switchRole} />
    );
  if (!role)
    return (
      <main className="chooser">
        <ThemeButton />
        <section>
          <div className="brand">
            <Leaf />
            EcoPath
          </div>
          <h1>B. K. Birla College</h1><p className="mb-5">Kalyan, Maharashtra · Choose your account type</p>
          <div className="accounts">
            {roles.map(([id, name, Icon, tint]) => (
              <button
                key={id}
                disabled={busy}
                style={{ "--accent": tint } as React.CSSProperties}
                onClick={async () => {
                  if (secure) return choose(id);
                  if (id === "admin") return openDemo(true);
                  loading(true);
                  warn("");
                  try {
                    visit(await demoPortal(id));
                  } catch (e) {
                    warn(
                      e instanceof Error ? e.message : "Unable to open demo.",
                    );
                  } finally {
                    loading(false);
                  }
                }}
              >
                <span>
                  <Icon size={33} strokeWidth={1.8} />
                </span>
                {name}
              </button>
            ))}
          </div>
          <p className="mt-6" role="status">
            {busy ? "Opening portal…" : secure ? "School access · Sign in with your college account" : "Demo · Synthetic school data"}
          </p>
          {!secure && <button
            className="demoLink"
            onClick={() => {
              location.hash = "track";
            }}
          >
            <PlayCircle size={18} />
            Preview bus tracking
          </button>}
          {error && <p role="alert">{error}</p>}
          <button
            className="mt-4 underline"
            disabled={busy}
            onClick={() => choose("admin")}
          >
            School admin sign-in
          </button>
        </section>
      </main>
    );
  return (
    <main className="min-h-dvh grid lg:grid-cols-2 p-4 bg-[#fcfdf9]">
      <section className="flex flex-col p-5 sm:p-10">
        <div className="flex items-center gap-3 font-extrabold text-2xl tracking-tight">
          <span className="bg-emerald-700 p-2 rounded-xl text-white">
            <Leaf />
          </span>
          EcoPath
          <ThemeButton />
        </div>
        <div className="my-auto py-14 mx-auto w-full max-w-[390px]" key="login">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              enter(new FormData(e.currentTarget));
            }}
          >
            <button type="button" className="flex gap-2 mb-4" onClick={reset}>
              <ArrowLeft size={18} />
              Change account type
            </button>
            <small>{role} portal</small>
            <h1>Welcome back</h1>
            <p className="mb-9 text-gray-500">
              Sign in with your assigned school account.
            </p>
            <label htmlFor="email">Email address</label>
            <div className="field">
              <Mail />
              <input
                id="email"
                name="email"
                autoComplete="username"
                required
                type="email"
                placeholder="name@college.edu"
              />
            </div>
            <label htmlFor="password">Password</label>
            <div className="field">
              <LockKeyhole />
              <input
                id="password"
                name="password"
                autoComplete="current-password"
                required
                type={show ? "text" : "password"}
                placeholder="Enter your password"
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => toggle(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {error && (
              <p role="alert" className="text-red-700 mb-4 text-sm">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              Sign in <ArrowRight size={19} />
            </button>
            {!secure && <><div className="flex items-center gap-4 text-gray-400 text-xs my-6">
              <hr className="grow" />
              or
              <hr className="grow" />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => enter()}
              className="primary secondary"
            >
              <PlayCircle size={20} />
              Explore demo
            </button>
            <p className="text-xs text-center mt-4 text-gray-500">
              Synthetic data · No account required
            </p></>}
          </form>
        </div>
      </section>
      <aside className="relative overflow-hidden rounded-[28px] hidden lg:block">
        <Scene />
        <div className="absolute bottom-[5%] left-[8%] text-white text-4xl font-extrabold tracking-tight">
          Smarter routes.
          <br />
          <span className="text-emerald-200">Greener journeys.</span>
        </div>
      </aside>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
