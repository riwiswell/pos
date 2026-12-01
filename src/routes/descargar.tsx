import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, CheckCircle2, Download, FolderDown, ShieldCheck, Smartphone } from "lucide-react";

const APK_URL = "https://github.com/riwiswell/pos/releases/download/android-latest/PersonalOS.apk";

export const Route = createFileRoute("/descargar")({
  head: () => ({ meta: [
    { title: "Descargar Personal OS para Android" },
    { name: "description", content: "Descarga e instala Personal OS en tu teléfono Android." },
  ] }),
  component: DownloadPage,
});

function DownloadPage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#080d18] px-5 py-8 text-[#f4f7ff] sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{background:"radial-gradient(ellipse at 50% 6%,rgba(19,105,157,.25),transparent 45%),radial-gradient(ellipse at 10% 60%,rgba(194,143,48,.10),transparent 35%)"}} />
      <div className="relative z-10 mx-auto max-w-5xl">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Volver a Personal OS</Link>
        <section className="mx-auto mt-10 max-w-3xl text-center sm:mt-14">
          <img src="/pos-logo.svg" alt="Logo de Personal OS" className="mx-auto h-28 w-28 object-contain drop-shadow-[0_12px_35px_rgba(237,189,89,.12)] sm:h-36 sm:w-36" />
          <p className="mt-6 text-xs font-semibold tracking-[.24em] text-[#edbd59]">PERSONAL OS PARA ANDROID</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-.04em] sm:text-5xl">Lleva tu espacio contigo.</h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-slate-300">Instala POS en tu Android y entra con la misma cuenta que utilizas en la web. La descarga es pública: no necesitas iniciar sesión para obtener el instalador.</p>
          <div className="mx-auto mt-9 max-w-xl rounded-[2rem] border border-white/10 bg-[#111b2b]/90 p-6 shadow-[0_24px_80px_rgba(0,0,0,.38)] sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#edbd59]/25 bg-[#edbd59]/10"><Smartphone className="h-7 w-7 text-[#edbd59]" /></div>
            <h2 className="mt-5 text-xl font-semibold">Aplicación para Android</h2><p className="mt-2 text-sm text-slate-400">Instalador APK · Descarga directa</p>
            <a href={APK_URL} download="PersonalOS.apk" className="mt-7 inline-flex w-full items-center justify-center gap-3 rounded-full bg-[#edbd59] px-6 py-4 text-sm font-bold text-[#111827] shadow-[0_12px_34px_rgba(237,189,89,.18)] transition hover:-translate-y-0.5 hover:bg-[#f5cf7c]"><Download className="h-5 w-5" /> Descargar APK <ArrowUpRight className="h-4 w-4" /></a>
            <p className="mt-4 text-xs leading-5 text-slate-500">El archivo se descarga en tu teléfono. Android te pedirá confirmar la instalación.</p>
            <a href="https://github.com/riwiswell/pos/releases/tag/android-latest" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white">Ver detalles de la versión en GitHub <ArrowUpRight className="h-3 w-3" /></a>
          </div>
        </section>
        <section className="mx-auto mt-14 grid max-w-4xl gap-4 md:grid-cols-3">
          {[{icon:Download,title:"1. Descarga",text:"Pulsa el botón y espera a que Android termine de descargar el APK."},{icon:FolderDown,title:"2. Abre el archivo",text:"Entra en Descargas y toca PersonalOS.apk."},{icon:CheckCircle2,title:"3. Instala y entra",text:"Confirma la instalación y abre POS con tu cuenta habitual."}].map(({icon:Icon,title,text})=><article key={title} className="rounded-2xl border border-white/10 bg-white/[.035] p-5"><Icon className="h-5 w-5 text-[#67d3ca]" /><h3 className="mt-4 font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-400">{text}</p></article>)}
        </section>
        <div className="mx-auto mt-8 flex max-w-4xl items-start gap-3 rounded-2xl border border-[#edbd59]/20 bg-[#edbd59]/[.06] p-5 text-sm leading-6 text-slate-300"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#edbd59]" /><p>Android puede pedir permiso para instalar aplicaciones descargadas desde Brave. Actívalo solo para ese navegador cuando el sistema lo solicite y, al terminar, puedes volver a desactivarlo.</p></div>
        <p className="mt-12 text-center text-xs text-slate-500">¿Ya tienes POS? <Link to="/auth" className="font-semibold text-[#edbd59] hover:text-[#f5cf7c]">Inicia sesión aquí</Link>.</p>
        <footer className="mt-10 border-t border-white/[.08] py-6 text-center text-xs text-slate-600">© {new Date().getFullYear()} Personal OS</footer>
      </div>
    </main>
  );
}
