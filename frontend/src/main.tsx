import { Family } from "./Portals";
import { initial, validate, type Admin, type Records } from "./records";
import { Rides } from "./Sharing";
import { Dashboard } from "./Dashboard";
import { useState } from "react";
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
import { Scene } from "./Scene";

async function api(path: string, token?: string) {
  const response = await fetch("/api/v1/" + path, {
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!response.ok)
    throw Error(
      response.status === 403
        ? "School admin access required."
        : "Unable to reach the school service.",
    );
  return response.json();
}
function App() {
  const [demo, openDemo] = useState(
    location.protocol === "file:" ||
      location.hash === "#demo" ||
      location.hash === "#admin",
  );
  const [school, set] = useState<Admin>();
  const [show, toggle] = useState(false);
  const [error, warn] = useState("");
  const [busy, loading] = useState(false);
  async function enter(form?: FormData) {
    loading(true);
    warn("");
    try {
      if (!form) {
        openDemo(true);
        return;
      }
      if (location.protocol === "file:")
        throw Error("Offline mode supports Explore demo only.");
      const { url, publishableKey } = await api("config");
      if (!url)
        throw Error(
          "School sign-in needs Supabase configuration. Explore the demo below.",
        );
      const { createClient } = await import("@supabase/supabase-js");
      const client = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await client.auth.signInWithPassword({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (error) throw Error(error.message);
      const { school: name } = await api("auth/me", data.session.access_token);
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
        : initial;
      if (
        validate(records) ||
        initial.stops.some((s) => !records.stops?.some((o) => o.id === s.id))
      )
        throw Error("School needs the Noida demo stop dataset.");
      set({
        name,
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
  if (/^#portal\/[A-Za-z0-9_-]+$/.test(location.hash))
    return <Family token={location.hash.slice(8)} />;
  if (/^#ride\/[A-Za-z0-9_-]+$/.test(location.hash))
    return (
      <main className="dash max-w-xl p-5 mx-auto">
        <h1>EcoRoute</h1>
        <Rides guest={location.hash.slice(6)} />
      </main>
    );
  if (demo || school)
    return (
      <Dashboard
        admin={school}
        exit={() => {
          if (location.protocol !== "file:")
            history.replaceState(null, "", location.pathname);
          set(undefined);
          openDemo(false);
        }}
      />
    );
  return (
    <main className="min-h-dvh grid lg:grid-cols-2 p-4 bg-[#fcfdf9]">
      <section className="flex flex-col p-5 sm:p-10">
        <div className="flex items-center gap-3 font-extrabold text-2xl tracking-tight">
          <span className="bg-emerald-700 p-2 rounded-xl text-white">
            <Leaf />
          </span>
          EcoRoute
        </div>
        <div className="my-auto py-14 mx-auto w-full max-w-[390px]" key="login">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              enter(new FormData(e.currentTarget));
            }}
          >
            <small>School transport portal</small>
            <h1>Welcome back</h1>
            <p className="mb-9 text-gray-500">
              Sign in to manage your school transport.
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
                placeholder="admin@school.edu"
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
            <div className="flex items-center gap-4 text-gray-400 text-xs my-6">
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
            </p>
          </form>
          <details className="p-4 text-sm">
            <summary className="cursor-pointer font-bold">
              Student, parent or driver invitation
            </summary>
            <form
              className="grid gap-3 mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                const text = String(
                  new FormData(e.currentTarget).get("invitation"),
                )
                  .trim()
                  .split("#portal/")
                  .pop()!;
                if (!/^[A-Za-z0-9_-]{43}$/.test(text)) {
                  warn("Enter the private link from your school.");
                  return;
                }
                location.hash = "portal/" + text;
                location.reload();
              }}
            >
              <input
                name="invitation"
                type="password"
                autoComplete="off"
                placeholder="Paste private link"
                required
              />
              <button className="action">Open my portal</button>
            </form>
          </details>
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
