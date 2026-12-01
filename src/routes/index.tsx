import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, CalendarDays, Check, HeartPulse, LockKeyhole, Smartphone, Sparkles, WalletCards } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Personal OS — Tu vida, en un solo lugar" },
      { name: "description", content: "Hábitos, bienestar, organización, aprendizaje y finanzas en un solo espacio personal." },
      { property: "og:title", content: "Personal OS — Tu vida, en un solo lugar" },
      { property: "og:description", content: "Tu espacio personal para organizar el día, cuidar de ti y avanzar con intención." },
    ],
  }),
  component: Landing,
});

const features = [
  { icon: HeartPulse, title: "Bienestar y hábitos", text: "Cuida tus rutinas, registra avances y conserva tu historial." },
  { icon: CalendarDays, title: "Organización diaria", text: "Agenda, pendientes, objetivos y experiencias conectados." },
  { icon: WalletCards, title: "Finanzas personales", text: "Tus cuentas y movimientos en un mismo espacio." },
];

function Landing() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();
  useEffect(() => {
    if (!loading && session) void navigate({ to: "/inicio", replace: true });
  }, [loading, session, navigate]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#080d18] text-[#f4f7ff]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 75% 12%,rgba(19,105,157,.28),transparent 38%),radial-gradient(ellipse at 14% 52%,rgba(194,143,48,.13),transparent 35%)" }} />
      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-10">
        <Link to="/" className="flex items-center gap-3" aria-label="Personal OS">
          <img src="/pos-logo.svg" alt="Logo de POS" className="h-12 w-12 object-contain" />
          <span className="text-lg font-semibold tracking-tight">Personal <span className="text-[#efbd58]">OS</span></span>
        </Link>
        <nav className="hidden items-center gap-8 text-sm text-slate-300 md:flex">
          <a href="#funciones" className="hover:text-white">Funciones</a>
          <a href="#filosofia" className="hover:text-white">Nuestra idea</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/auth" className="hidden rounded-full px-4 py-2.5 text-sm text-slate-200 hover:bg-white/10 sm:inline-flex">Iniciar sesión</Link>
          <Link to="/descargar" className="inline-flex items-center gap-2 rounded-full bg-[#edbd59] px-4 py-2.5 text-sm font-bold text-[#111827] shadow-lg shadow-amber-500/10 hover:bg-[#f5cf7c]"><Smartphone className="h-4 w-4" /> Descargar</Link>
        </div>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[1.05fr_.95fr] lg:gap-10 lg:px-10 lg:pb-28 lg:pt-20">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.045] px-3.5 py-2 text-xs tracking-wide text-slate-300"><Sparkles className="h-4 w-4 text-[#efbd58]" /> TU ESPACIO PERSONAL, CONECTADO</div>
          <h1 className="mt-7 text-4xl font-semibold leading-[1.08] tracking-[-.045em] sm:text-5xl lg:text-[4.25rem]">Tu vida merece <span className="block bg-gradient-to-r from-[#f5d27c] via-[#e7b34c] to-[#63d7d0] bg-clip-text text-transparent">un lugar propio.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-8 text-slate-300 sm:text-lg">Hábitos, bienestar, organización, aprendizaje y finanzas. Todo en un solo espacio, pensado para acompañarte sin añadir más ruido a tu día.</p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link to="/descargar" className="group inline-flex items-center justify-center gap-3 rounded-full bg-[#edbd59] px-6 py-4 text-sm font-bold text-[#111827] shadow-xl shadow-amber-500/15 transition hover:-translate-y-0.5 hover:bg-[#f5cf7c]"><Smartphone className="h-5 w-5" /> Descargar POS para Android <ArrowUpRight className="h-4 w-4" /></Link>
            <Link to="/auth" className="inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[.04] px-6 py-4 text-sm font-semibold text-white hover:bg-white/10">Entrar a mi espacio <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-xs text-slate-400"><span className="inline-flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-[#6fd3c9]" /> Acceso personal</span><span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-[#6fd3c9]" /> Web y Android conectados</span></div>
        </div>

        <div className="relative mx-auto w-full max-w-[510px]">
          <div className="absolute -inset-8 rounded-[3rem] bg-gradient-to-br from-sky-700/25 via-transparent to-amber-500/20 blur-3xl" />
          <div className="relative rounded-[2.2rem] border border-white/15 bg-[#111b2b]/90 p-3 shadow-[0_34px_110px_rgba(0,0,0,.5)] backdrop-blur-xl">
            <div className="rounded-[1.65rem] border border-white/10 bg-[#0b1321] p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3"><img src="/pos-logo.svg" alt="" className="h-11 w-11 object-contain" /><div><p className="text-sm font-semibold">Tu espacio</p><p className="text-xs text-slate-400">Un día a la vez</p></div></div>
                <span className="rounded-full border border-[#5fd0c7]/20 bg-[#5fd0c7]/10 px-3 py-1 text-[10px] font-semibold tracking-wide text-[#7fe0d7]">A TU RITMO</span>
              </div>
              <div className="mt-6 rounded-2xl border border-white/10 bg-gradient-to-br from-[#152b43] to-[#101a2a] p-5"><p className="text-xs text-slate-400">RESUMEN DE HOY</p><p className="mt-2 text-2xl font-semibold">Avanza a tu ritmo.</p><div className="mt-5 grid grid-cols-3 gap-2"><div className="rounded-xl bg-white/[.055] p-3"><HeartPulse className="h-4 w-4 text-[#62d3ca]" /><p className="mt-3 text-xs text-slate-300">Bienestar</p></div><div className="rounded-xl bg-white/[.055] p-3"><CalendarDays className="h-4 w-4 text-[#edbd59]" /><p className="mt-3 text-xs text-slate-300">Agenda</p></div><div className="rounded-xl bg-white/[.055] p-3"><Sparkles className="h-4 w-4 text-[#9da9ff]" /><p className="mt-3 text-xs text-slate-300">Metas</p></div></div></div>
              <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-2xl border border-white/10 bg-white/[.035] p-4"><p className="text-xs text-slate-400">Hábitos</p><p className="mt-3 text-2xl font-semibold">Tu ritmo</p><div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#38b9bd] to-[#79e0cf]" /></div></div><div className="rounded-2xl border border-white/10 bg-white/[.035] p-4"><p className="text-xs text-slate-400">Organización</p><p className="mt-3 text-2xl font-semibold">A tu manera</p><p className="mt-2 text-xs text-slate-400">Ideas, tareas y proyectos</p></div></div>
              <p className="mt-4 text-center text-[10px] tracking-wide text-slate-500">VISTA ILUSTRATIVA DE PERSONAL OS</p>
            </div>
          </div>
        </div>
      </section>

      <section id="funciones" className="relative z-10 border-y border-white/[.08] bg-white/[.025]"><div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:px-10 lg:py-20"><p className="text-xs font-semibold tracking-[.2em] text-[#edbd59]">TODO EN SU LUGAR</p><h2 className="mt-4 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Menos fragmentación. Más claridad.</h2><p className="mt-4 max-w-2xl leading-7 text-slate-400">Las áreas de tu vida se conectan en una experiencia coherente, con información que puedes consultar y actualizar cuando la necesites.</p><div className="mt-10 grid gap-4 md:grid-cols-3">{features.map(({icon:Icon,title,text})=><article key={title} className="rounded-3xl border border-white/10 bg-[#101a29]/75 p-6 transition hover:-translate-y-1 hover:border-[#edbd59]/35"><div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[.045]"><Icon className="h-5 w-5 text-[#edbd59]" /></div><h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-400">{text}</p></article>)}</div></div></section>

      <section id="filosofia" className="relative z-10 mx-auto flex max-w-7xl flex-col justify-between gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-center lg:px-10 lg:py-20"><div className="max-w-2xl"><p className="text-xs font-semibold tracking-[.2em] text-[#65d2c8]">PERSONAL OS</p><h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Tu sistema. Tu ritmo. Tu historia.</h2><p className="mt-4 leading-7 text-slate-400">Entra desde la web o lleva POS contigo en Android. Tu cuenta mantiene el acceso a tu espacio personal.</p></div><div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row"><Link to="/descargar" className="inline-flex items-center justify-center gap-2 rounded-full bg-[#edbd59] px-6 py-3.5 text-sm font-bold text-[#111827] hover:bg-[#f5cf7c]">Obtener la app <ArrowUpRight className="h-4 w-4" /></Link><Link to="/auth" className="inline-flex items-center justify-center rounded-full border border-white/15 px-6 py-3.5 text-sm font-semibold text-white hover:bg-white/10">Iniciar sesión</Link></div></section>
      <footer className="relative z-10 border-t border-white/[.08] px-5 py-7 text-center text-xs text-slate-500">© {new Date().getFullYear()} Personal OS · Tu espacio personal.</footer>
    </main>
  );
}
