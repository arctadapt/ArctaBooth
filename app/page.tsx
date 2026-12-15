"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import type { CustomFrame } from "@/lib/custom-frame"
import PhotoStrip from "@/components/photo-strip"
import BrowserCheck from "@/components/browser-check"
import { Button } from "@/components/ui/button"
import { templates, photoFilters } from "@/lib/templates"
import { Mail, ArrowRight, Camera, Download, RotateCcw, Sparkles, Image as ImageIcon, ShieldCheck, Heart, Aperture } from "lucide-react"

const CameraView = dynamic(() => import("@/components/camera-view"), {
  ssr: false,
  loading: () => <p role="status" className="py-10 text-center text-sm text-slate-600">Menyiapkan kamera...</p>,
})
const SessionMedia = dynamic(() => import("@/components/session-media"), { ssr: false })
const QRCodeSVG = dynamic(() => import("qrcode.react").then(module => module.QRCodeSVG), {
  ssr: false,
  loading: () => <div role="status" className="grid h-[205px] w-[205px] place-items-center text-sm text-slate-600">Menyiapkan QR Code...</div>,
})

type Step = "welcome" | "template" | "capture" | "finishing" | "download"
type Phase = "template" | "capture" | "finishing"
const phaseDuration: Record<Phase, number> = { template: 120, capture: 300, finishing: 120 }

export default function Home() {
  const [step, setStep] = useState<Step>("welcome")
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }) }, [step])
  const [phase, setPhase] = useState<Phase | null>(null)
  const [deadline, setDeadline] = useState<number | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [template, setTemplate] = useState(templates[0])
  const [builtinTemplates, setBuiltinTemplates] = useState<{ name: string; url: string }[]>([])
  const [selectedBuiltin, setSelectedBuiltin] = useState<string | null>(null)
  const [mode, setMode] = useState<"builtin" | "upload">("builtin")
  const [customFrame, setCustomFrame] = useState<CustomFrame | null>(null)
  const [gallery, setGallery] = useState<string[]>([])
  const [assignments, setAssignments] = useState<Record<number, number>>({})
  const [pending, setPending] = useState<string | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const [draggingPhoto, setDraggingPhoto] = useState<number | null>(null)
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null)
  const [finalImage, setFinalImage] = useState<string | null>(null)
  const [sessionGif, setSessionGif] = useState<Blob | null>(null)
  const [takeGifs, setTakeGifs] = useState<Blob[]>([])
  const [takeFrames, setTakeFrames] = useState<string[][]>([])
  const [mediaReady, setMediaReady] = useState(false)
  const [sessionVideo, setSessionVideo] = useState<Blob | null>(null)
  const [cameraVideo, setCameraVideo] = useState<Blob | null>(null)
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [emailSending, setEmailSending] = useState(false)
  const [emailStatus, setEmailStatus] = useState<string | null>(null)
  const uploadStartedRef = useRef(false)
  const deliveryRef = useRef<{ id: string; grant?: string; uploaded: Map<string, { name: string; url: string; type: string }>; transferred: Set<string> } | null>(null)
  const deliveryBusyRef = useRef(false)
  const [deliveryProgress, setDeliveryProgress] = useState("")
  const [selectedFilter, setSelectedFilter] = useState(photoFilters[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const phaseRef = useRef<Phase | null>(null)
  const finishingRef = useRef<() => void>(() => {})
  const slotCount = customFrame ? customFrame.slots.length : 3
  const sessionActive = step !== "welcome"
  useEffect(() => {
    if (!sessionActive) return
    const controller = new AbortController()
    let cancelled = false
    setBusy(true)
    async function loadTemplates() {
      try {
        const response = await fetch("/api/templates", { signal: controller.signal })
        if (!response.ok) throw new Error("Gagal memuat template bawaan.")
        const data: { templates: { name: string; url: string }[] } = await response.json()
        if (cancelled) return
        setBuiltinTemplates(data.templates)
        if (data.templates.length) {
          const url = data.templates[0].url
          setSelectedBuiltin(url)
          const { analyzeFrame } = await import("@/lib/custom-frame")
          if (cancelled) return
          const frame = await analyzeFrame(url)
          if (!cancelled) setCustomFrame(frame)
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Gagal memuat template bawaan.")
      } finally {
        if (!cancelled) setBusy(false)
      }
    }
    void loadTemplates()
    return () => { cancelled = true; controller.abort() }
  }, [sessionActive])

  async function chooseBuiltin(url: string) {
    setBusy(true); setError(null); setSelectedBuiltin(url); setAssignments({})
    try {
      const { analyzeFrame } = await import("@/lib/custom-frame")
      setCustomFrame(await analyzeFrame(url))
    }
    catch (cause) { setCustomFrame(null); setError(cause instanceof Error ? cause.message : "Template tidak dapat dibaca.") }
    finally { setBusy(false) }
  }

  const assigned = Array.from({ length: slotCount }, (_, index) => gallery[assignments[index] ?? -1] ?? "")
  const remaining = Object.keys(assignments).length
  const timeText = String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0")

  const transition = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
    setStep(next)
    setSeconds(phaseDuration[next])
    setDeadline(Date.now() + phaseDuration[next] * 1000)
    setError(null)
    if (next === "finishing") setPending(null)
  }, [])

  useEffect(() => {
    if (deadline === null) return
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSeconds(left)
      if (left > 0) return
      if (phaseRef.current === "template") transition("capture")
      else if (phaseRef.current === "capture") transition("finishing")
      else if (phaseRef.current === "finishing") {
        phaseRef.current = null
        setPhase(null)
        setDeadline(null)
        finishingRef.current()
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [deadline, transition])

  function reset() {
    phaseRef.current = null
    setPhase(null); setDeadline(null); setStep("welcome")
    setGallery([]); setAssignments({}); setPending(null); setSelectedSlot(null)
    setBuiltinTemplates([]); setSelectedBuiltin(null); setCustomFrame(null); setBusy(false)
    setFinalImage(null); setSessionGif(null); setTakeGifs([]); setTakeFrames([]); setMediaReady(false); setSessionVideo(null); setCameraVideo(null); setShareUrl(null); setShareError(null); setEmail(""); setEmailStatus(null); uploadStartedRef.current = false; deliveryRef.current = null; setDeliveryProgress(""); setMode("builtin"); setSelectedFilter(photoFilters[0]); setError(null)
  }

  function placePhoto(slot: number, photoIndex: number) {
    if (photoIndex < 0 || photoIndex >= gallery.length) return
    setAssignments(previous => ({ ...previous, [slot]: photoIndex }))
    setSelectedSlot(slot)
    setHoveredSlot(null)
  }

  function dropPhoto(event: React.DragEvent<HTMLElement>, slot: number) {
    if (event.dataTransfer.getData("application/x-arctabooth-pending") === "true") {
      event.preventDefault(); savePending(slot); setHoveredSlot(null); return
    }
    event.preventDefault()
    const raw = event.dataTransfer.getData("text/plain")
    const index = raw === "" ? draggingPhoto : Number(raw)
    if (index !== null && index !== undefined && Number.isInteger(index)) placePhoto(slot, index)
    setDraggingPhoto(null)
  }

  function slotBoard() {
    const slot = (index: number, custom = false) => (
      <button
        key={index}
        type="button"
        aria-label={"Tempat foto " + (index + 1) + ". Tarik foto ke sini atau pilih slot lalu ketuk foto."}
        onClick={() => { if (pending) savePending(index); else setSelectedSlot(index) }}
        onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setHoveredSlot(index) }}
        onDragLeave={() => setHoveredSlot(previous => previous === index ? null : previous)}
        onDrop={event => dropPhoto(event, index)}
        className={"relative flex h-full w-full items-center justify-center overflow-hidden rounded border-2 transition-all " +
          (hoveredSlot === index ? "border-blue-500 bg-blue-200/60 ring-4 ring-blue-400/40" :
            selectedSlot === index ? "border-blue-500 ring-2 ring-blue-400" : "border-dashed border-slate-400/70 bg-slate-200/40") +
          (custom ? " bg-transparent" : "")}
      >
        {assigned[index] ? <img src={assigned[index]} alt={"Foto slot " + (index + 1)} className="h-full w-full object-cover" style={{ filter: selectedFilter.filter }} draggable={false} /> :
          <span className="rounded bg-white/85 px-2 py-1 text-xs font-semibold text-slate-700">Slot {index + 1}</span>}
        {hoveredSlot === index && <span className="absolute inset-0 flex items-center justify-center bg-blue-500/25 text-sm font-bold text-white">Lepas di sini</span>}
      </button>
    )
    if (customFrame) {
      return <div className="relative mx-auto w-full max-w-[440px]">
        <img src={customFrame.source} alt="Template dengan area drop foto" className="block h-auto w-full" draggable={false} />
        {customFrame.slots.map((area, index) => <div key={index} className="absolute" style={{
          left: (area.x / customFrame.width * 100) + "%",
          top: (area.y / customFrame.height * 100) + "%",
          width: (area.width / customFrame.width * 100) + "%",
          height: (area.height / customFrame.height * 100) + "%"
        }}>{slot(index, true)}</div>)}
      </div>
    }
    return <div className="mx-auto grid w-full max-w-[300px] grid-cols-1 gap-3 rounded-xl border-8 p-4" style={{ background: template.backgroundColor.startsWith("#") ? template.backgroundColor : "#f4f4f4" }}>
      {Array.from({ length: slotCount }, (_, index) => <div key={index} className="aspect-square">{slot(index)}</div>)}
    </div>
  }

  function galleryBoard() {
    return <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {gallery.map((photo, index) => <button key={index} type="button" draggable
        onDragStart={event => { setDraggingPhoto(index); event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData("text/plain", String(index)) }}
        onDragEnd={() => { setDraggingPhoto(null); setHoveredSlot(null) }}
        onClick={() => { if (selectedSlot !== null) placePhoto(selectedSlot, index); else setDraggingPhoto(index) }}
        className={"relative overflow-hidden rounded-lg border-2 transition-all focus:border-blue-600 " +
          (draggingPhoto === index ? "border-blue-500 ring-2 ring-blue-400" : "border-transparent hover:border-blue-400")}>
        <img src={photo} alt={"Foto galeri " + (index + 1)} className="aspect-square w-full object-cover" draggable={false} />
        <span className="absolute bottom-0 left-0 right-0 bg-black/60 py-1 text-center text-xs text-white">Foto {index + 1}</span>
      </button>)}
    </div>
  }

  function savePending(slot: number | null) {
    if (!pending) return
    const index = gallery.length
    setGallery(previous => [...previous, pending])
    if (slot !== null) setAssignments(previous => ({ ...previous, [slot]: index }))
    setPending(null)
    setSelectedSlot(null)
  }

  async function uploadTemplate(file?: File) {
    if (!file) return
    setBusy(true); setError(null)
    try {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Gunakan PNG, JPG, atau WebP.")
      if (file.size > 12 * 1024 * 1024) throw new Error("Ukuran template maksimal 12 MB.")
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error("File tidak dapat dibaca."))
        reader.readAsDataURL(file)
      })
      const { analyzeFrame } = await import("@/lib/custom-frame")
      const result = await analyzeFrame(source)
      setCustomFrame(result)
      setAssignments({})
      setSelectedSlot(null)
    } catch (cause) {
      setCustomFrame(null)
      setError(cause instanceof Error ? cause.message : "Gagal membaca template.")
    } finally { setBusy(false) }
  }

  async function generate() {
    setBusy(true); setError(null)
    try {
      if (!assigned.some(Boolean)) throw new Error("Pilih setidaknya satu foto untuk template.")
      let image: string
      if (customFrame) {
        const { renderCustomFrame } = await import("@/lib/custom-frame")
        image = await renderCustomFrame(customFrame, assigned, selectedFilter.filter)
      } else {
        const element = document.getElementById("photo-strip")
        if (!element) throw new Error("Preview template belum tersedia.")
        const html2canvas = (await import("html2canvas")).default
        const canvas = await html2canvas(element, { useCORS: true, backgroundColor: null, scale: 3, onclone: document => { const strip = document.getElementById("photo-strip"); if (strip) strip.style.filter = selectedFilter.filter } })
        image = canvas.toDataURL("image/png")
      }
      phaseRef.current = null; setPhase(null); setDeadline(null)
      setFinalImage(image); setSessionGif(null); setTakeGifs([]); setMediaReady(false); uploadStartedRef.current = false; deliveryRef.current = null; setDeliveryProgress(""); setSessionVideo(cameraVideo); setShareUrl(null); setStep("download")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal membuat hasil foto.")
    } finally { setBusy(false) }
  }
  finishingRef.current = () => { void generate() }

  async function createShareLink() {
    if (!finalImage || deliveryBusyRef.current) return
    deliveryBusyRef.current = true
    setSharing(true); setShareError(null); setDeliveryProgress("Menyiapkan file…")
    try {
      const files: File[] = []
      const imageBlob = await (await fetch(finalImage)).blob()
      files.push(new File([imageBlob], "hasil-photobooth.png", { type: "image/png" }))
      for (let i = 0; i < gallery.length; i++) {
        const photoBlob = await (await fetch(gallery[i])).blob()
        files.push(new File([photoBlob], "foto-" + (i + 1) + ".png", { type: "image/png" }))
      }
      if (sessionGif) files.push(new File([sessionGif], "gif-semua-foto.gif", { type: "image/gif" }))
      takeGifs.forEach((blob, index) => files.push(new File([blob], "gif-take-" + (index + 1) + ".gif", { type: "image/gif" })))
      if (sessionVideo) files.push(new File([sessionVideo], sessionVideo.type === "video/mp4" ? "video-sesi.mp4" : "video-sesi.webm", { type: sessionVideo.type || "video/webm" }))
      if (!mediaReady) throw new Error("GIF masih diproses. Tunggu sebentar.")
      const { upload } = await import("@vercel/blob/client")
      const delivery = deliveryRef.current ?? { id: crypto.randomUUID(), uploaded: new Map<string, { name: string; url: string; type: string }>(), transferred: new Set<string>() }
      deliveryRef.current = delivery
      const sessionId = delivery.id
      async function storageRequest(body: Record<string, unknown>) {
        const response = await fetch("/api/sessions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, ...body }), signal: AbortSignal.timeout(57000),
        })
        const data = await response.json().catch(() => ({error:"Server penyimpanan gagal (HTTP " + response.status + ")."}))
        if (!response.ok) throw new Error(data.error || "Gagal menyimpan hasil sesi.")
        return data as { grant?: string; shareUrl?: string; success?: boolean }
      }
      for (let offset = 0; offset < files.length; offset += 3) {
        const results = await Promise.allSettled(files.slice(offset, offset + 3).map(async file => {
          if (delivery.uploaded.has(file.name)) return
          const uploaded = await upload("sessions/" + sessionId + "/" + file.name, file, {
            access: "public", handleUploadUrl: "/api/sessions/upload",
            contentType: file.type, multipart: file.size > 8 * 1024 * 1024,
          })
          delivery.uploaded.set(file.name, {name:file.name,url:uploaded.url,type:file.type})
          setDeliveryProgress("Upload file " + delivery.uploaded.size + "/" + files.length)
        }))
        const failed = results.find(result => result.status === "rejected")
        if (failed?.status === "rejected") throw failed.reason
      }
      if (!delivery.grant) {
        setDeliveryProgress("Membuat folder Google Drive…")
        const initialized = await storageRequest({action:"init"})
        if (!initialized.grant) throw new Error("Folder sesi gagal disiapkan.")
        delivery.grant = initialized.grant
      }
      const media = Array.from(delivery.uploaded.values())
      for (let offset = 0; offset < media.length; offset += 3) {
        const results = await Promise.allSettled(media.slice(offset, offset + 3).map(async item => {
          if (delivery.transferred.has(item.name)) return
          setDeliveryProgress("Menyimpan ke Google Drive " + delivery.transferred.size + "/" + media.length)
          await storageRequest({action:"transfer",grant:delivery.grant,media:item})
          delivery.transferred.add(item.name)
          setDeliveryProgress("Menyimpan ke Google Drive " + delivery.transferred.size + "/" + media.length)
        }))
        const failed = results.find(result => result.status === "rejected")
        if (failed?.status === "rejected") throw failed.reason
      }
      setDeliveryProgress("Membuat tautan QR…")
      const data = await storageRequest({action:"finish",grant:delivery.grant})
      if (!data.shareUrl) throw new Error("Gagal membuat tautan.")
      setShareUrl(data.shareUrl)
    } catch (cause) { setShareError(cause instanceof Error ? cause.message : "Gagal mengunggah hasil sesi.") }
    finally { deliveryBusyRef.current = false; setSharing(false) }
  }

  useEffect(() => {
    if (step !== "download" || !finalImage || !mediaReady || uploadStartedRef.current) return
    uploadStartedRef.current = true
    void createShareLink()
  }, [step, finalImage, mediaReady])

  async function sendSessionEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!shareUrl || emailSending) return
    setEmailSending(true); setEmailStatus(null)
    try {
      const response = await fetch("/api/sessions/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), shareUrl }), signal: AbortSignal.timeout(25000) })
      const result = await response.json().catch(() => ({ error: "Layanan email tidak merespons (HTTP " + response.status + ")." }))
      if (!response.ok) throw new Error(result.error || "Gagal mengirim email.")
      setEmailStatus("Tautan hasil sesi berhasil dikirim ke email.")
    } catch (cause) { setEmailStatus(cause instanceof Error ? cause.message : "Gagal mengirim email.") }
    finally { setEmailSending(false) }
  }

  const handleMediaChange = useCallback((media: { compilation: Blob | null; takes: Blob[] }) => {
    setSessionGif(media.compilation); setTakeGifs(media.takes); setMediaReady(true)
  }, [])

  function download() {
    if (!finalImage) return
    const link = document.createElement("a")
    link.href = finalImage; link.download = "arctabooth-" + Date.now() + ".png"; link.click()
  }

  function preview() {
    if (customFrame) {
      return <div className="space-y-2"><img src={customFrame.source} alt="Template upload" className="mx-auto max-h-[440px] max-w-full object-contain" /><p className="text-center text-xs text-muted-foreground">{slotCount} slot terdeteksi. Dekorasi template dipertahankan pada hasil akhir.</p></div>
    }
    return <div style={{ filter: selectedFilter.filter }}><PhotoStrip photos={assigned.map(photo => photo || "/placeholder.svg")} template={template} /></div>
  }

  return (
    <main className={"booth-app min-h-screen px-3 py-3 sm:px-5 sm:py-4 " + (step === "welcome" ? "" : step === "template" ? "booth-in-session booth-template-screen" : "booth-in-session")}>
      <div className="booth-shell mx-auto max-w-[1440px]">
        <header className="booth-nav mb-3 flex items-center justify-between gap-3">
          <button onClick={reset} className="flex items-center gap-2.5 text-left" aria-label="ArctaBooth. Capture the moment — Home"><span className="brand-symbol"><Aperture className="h-5 w-5" /></span><span className="leading-tight"><strong className="block text-lg tracking-tight">ArctaBooth<span className="text-blue-600">.</span></strong><small className="block text-[10px] tracking-wide text-slate-500">Capture the moment</small></span></button>
          <div className="hidden items-center gap-9 text-sm font-medium text-slate-600 md:flex"><button onClick={reset} className="hover:text-blue-600">Home</button><button onClick={() => transition("template")} className="hover:text-blue-600">Photobooth</button><span className="text-slate-400">Made for memories</span></div>
          
        </header>
        {step !== "welcome" && <div className="session-progress mx-auto mb-5 w-full max-w-none">
          <div className="session-progress-top">
            <div className="session-progress-label"><Sparkles className="h-4 w-4" /><span>YOUR PHOTO JOURNEY</span></div>
            {phase && <div className="session-timer" role="timer" aria-label={"Sisa waktu " + timeText}><span className="session-timer-dot" /><span className="session-timer-caption">Time left</span><strong>{timeText}</strong></div>}
          </div>
          <nav aria-label="Tahap sesi" className="session-progress-track">
            {(["template", "capture", "finishing", "download"] as Step[]).map((item, index) => {
              const currentIndex = (["template", "capture", "finishing", "download"] as Step[]).indexOf(step)
              const completed = index < currentIndex
              const active = item === step
              const title = ({template:"Template",capture:"Foto",finishing:"Finishing",download:"Hasil"} as Record<string,string>)[item]
              return <div key={item} className={"session-progress-step " + (active ? "is-active " : "") + (completed ? "is-complete" : "")} aria-current={active ? "step" : undefined}>
                <span className="session-progress-number">{completed ? "✓" : String(index + 1).padStart(2,"0")}</span>
                <span className="session-progress-name">{title}</span>
                {index < 3 && <span className="session-progress-line" aria-hidden="true"><span className={completed ? "is-filled" : ""} /></span>}
              </div>
            })}
          </nav>
        </div>}

        {step === "welcome" && <>
          <section className="booth-hero booth-welcome-hero relative overflow-hidden"><div className="hero-orbit hero-orbit-one" /><div className="hero-orbit hero-orbit-two" /><div className="relative z-10 grid min-h-[350px] items-center gap-5 px-6 py-8 md:grid-cols-[.94fr_1.06fr] md:px-10 md:py-10"><div className="max-w-lg booth-welcome-copy"><div className="hero-eyebrow"><span className="h-1.5 w-1.5 rounded-full bg-blue-500" /> YOUR OWN LITTLE PHOTO STUDIO <Sparkles className="h-4 w-4" /></div><h1 className="hero-heading mt-4"><span className="booth-headline-mask"><span>Every moment</span></span><span className="booth-headline-mask"><em>is yours.</em></span></h1><p className="mt-5 max-w-sm text-sm leading-7 text-slate-600 md:text-base">Choose a template, capture freely, and make the memories yours.</p><button onClick={() => transition("template")} className="hero-cta mt-5">Start Photobooth <span className="cta-arrow"><ArrowRight className="h-4 w-4" /></span></button><p className="mt-5 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 text-blue-600" /> No sign up. No installation. Just memories.</p></div><div className="hero-art relative mx-auto h-[240px] w-full max-w-[450px] md:h-[290px]" aria-label="Ilustrasi photo strip" onPointerMove={event => { if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; const rect = event.currentTarget.getBoundingClientRect(); event.currentTarget.style.setProperty("--booth-x", ((event.clientX - rect.left) / rect.width - .5).toFixed(3)); event.currentTarget.style.setProperty("--booth-y", ((event.clientY - rect.top) / rect.height - .5).toFixed(3)); }} onPointerLeave={event => { event.currentTarget.style.removeProperty("--booth-x"); event.currentTarget.style.removeProperty("--booth-y"); }}><div className="hero-glow" /><div className="hero-strip hero-strip-back"><div className="mock-photo mock-photo-a"><Heart /></div><div className="mock-photo mock-photo-b"><Sparkles /></div><div className="mock-photo mock-photo-c"><Camera /></div><span>sweet memories ♡</span></div><div className="hero-strip hero-strip-front"><div className="mock-photo mock-photo-d"><Sparkles /></div><div className="mock-photo mock-photo-e"><Heart /></div><div className="mock-photo mock-photo-f"><Aperture /></div><span>arctabooth · 2026</span></div><div className="hero-sticker hero-sticker-one">✦</div><div className="hero-sticker hero-sticker-two">♡</div></div></div></section>
          <div className="booth-feature-bar relative z-20 mx-auto -mt-7 grid max-w-4xl gap-0 sm:grid-cols-3"><div className="feature-unit"><span className="feature-icon"><Camera className="h-5 w-5" /></span><span><strong>Snap your photos</strong><small>One shot at a time</small></span></div><div className="feature-unit"><span className="feature-icon"><ImageIcon className="h-5 w-5" /></span><span><strong>Choose your template</strong><small>Built-in or upload yours</small></span></div><div className="feature-unit"><span className="feature-icon"><Download className="h-5 w-5" /></span><span><strong>Save your memories</strong><small>Download your photo strip</small></span></div></div>
          <footer className="booth-legal-footer" aria-label="Legal information"><span>© 2026 ArctaBooth</span><nav aria-label="Legal"><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a></nav></footer>
        </>}

        {step === "template" && <section className="booth-workspace booth-stage booth-stage-template mx-auto max-w-7xl "><div className="stage-heading text-center"><span className="stage-kicker">✦ MAKE IT YOURS</span><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Pilih <em>Template</em></h1><p className="mt-1 text-sm text-muted-foreground">Pilih desain favoritmu, lalu mulai sesi foto.</p></div><div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(260px,0.7fr)] template-content"><div className="template-library min-w-0"><div className="template-mode-tabs flex flex-wrap gap-2"><Button disabled={busy} variant={mode === "builtin" ? "default" : "outline"} onClick={() => { setMode("builtin"); setAssignments({}); setError(null); if (selectedBuiltin) void chooseBuiltin(selectedBuiltin) }}>Template Bawaan</Button><Button disabled={busy} variant={mode === "upload" ? "default" : "outline"} onClick={() => { setMode("upload"); setCustomFrame(null); setAssignments({}); setError(null) }}>Upload Template</Button></div>{mode === "builtin" ? <div className="template-library-content space-y-3"><p className="text-sm font-semibold">Koleksi Template · {builtinTemplates.length} desain</p><div className="template-library-scroll" tabIndex={0} aria-label="Daftar template, dapat digulir"><div className="grid grid-cols-3 gap-3">{builtinTemplates.map(item => <button type="button" key={item.url} disabled={busy} onClick={() => void chooseBuiltin(item.url)} aria-pressed={selectedBuiltin === item.url} className={"rounded-xl border-2 p-2 transition-all hover:-translate-y-0.5 hover:shadow-md " + (selectedBuiltin === item.url ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white")}><img src={item.url} alt={item.name} className="mx-auto h-24 w-full rounded-lg object-contain lg:h-28" /><p className="mt-2 truncate text-xs font-semibold capitalize">{item.name}</p></button>)}</div>{!builtinTemplates.length && <p role="status" className="text-sm text-muted-foreground">{busy ? "Memuat template..." : "Belum ada gambar di public/templates."}</p>}</div></div> : <div className="space-y-3 rounded-xl border border-dashed p-5"><h2 className="font-semibold">Upload template sendiri</h2><p className="text-sm text-muted-foreground">PNG, JPG, atau WebP. Kotak hijau menandai area foto; jumlah slot dibaca otomatis.</p><input aria-label="Pilih file template" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void uploadTemplate(event.target.files?.[0])} className="block w-full text-sm" />{customFrame && <p className="text-sm font-semibold">{customFrame.slots.length} slot foto terdeteksi</p>}</div>}<div className="template-action-bar"><div className="template-action-copy"><span className="template-action-icon"><Camera className="h-4 w-4" /></span><span><strong>Siap mengabadikan momen?</strong><small>{customFrame ? `${slotCount} slot foto siap diisi` : "Pilih template terlebih dahulu"}</small></span></div><Button className="template-action-button" disabled={busy || !customFrame} onClick={() => transition("capture")}>Mulai Sesi Foto <ArrowRight className="ml-2 h-4 w-4" /></Button></div></div><div className="template-choice-panel space-y-3 rounded-2xl border bg-slate-50/70 p-4"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Preview template</h2><span className="rounded-full bg-white px-2 py-1 text-[10px] text-slate-500">Live preview</span></div><div className="mx-auto max-w-[155px] sm:max-w-[180px]">{preview()}</div><p className="text-center text-xs text-muted-foreground">{customFrame ? customFrame.slots.length + " slot foto" : "Pilih template"}</p></div></div>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}</section>}

        {step === "capture" && <BrowserCheck><section className="booth-workspace booth-stage booth-stage-capture">
          <div className="capture-heading flex flex-wrap items-center justify-between gap-3"><div><span className="stage-kicker">✦ LIGHTS, CAMERA, YOU</span><h1 className="text-2xl font-bold tracking-tight text-slate-900">Sesi <em className="font-serif font-normal text-blue-600">Foto</em></h1><p className="mt-1 text-xs text-slate-500">Ambil foto, lalu isi template pilihanmu.</p></div><Button size="sm" variant="outline" onClick={() => transition("finishing")}>Lanjut ke Finishing <ArrowRight className="ml-2 h-4 w-4" /></Button></div>
          <div className="capture-layout mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="capture-camera-panel min-w-0 rounded-2xl border border-blue-100 bg-white/90 p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold text-slate-800">{pending ? "Foto Baru" : "Live Camera"}</h2><span className="rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold text-blue-600">{pending ? "Pilih slot foto" : "Ready to capture"}</span></div>
              {pending && <div className="capture-pending space-y-3"><div draggable onDragStart={event => {event.dataTransfer.effectAllowed="copy";event.dataTransfer.setData("application/x-arctabooth-pending","true")}} onDragEnd={() => setHoveredSlot(null)} className="mx-auto max-w-[320px] cursor-grab overflow-hidden rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 p-2"><img src={pending} alt="Foto baru, tarik ke template" className="mx-auto max-h-[230px] w-auto rounded-xl object-contain" draggable={false}/><p className="pt-2 text-center text-xs font-semibold text-blue-600">Tarik ke template atau ketuk slot untuk langsung memasukkan</p></div><div className="flex flex-wrap justify-center gap-2"><Button size="sm" variant="outline" onClick={()=>savePending(null)}>Simpan ke Galeri</Button><Button size="sm" variant="outline" onClick={()=>{setPending(null);setSelectedSlot(null)}}>Foto Ulang</Button></div></div>}
              <div className={pending?"hidden":""}><CameraView onCapture={setPending} onVideoCapture={blob=>{setCameraVideo(blob);setSessionVideo(blob)}} onTakeFrames={frames=>setTakeFrames(previous=>[...previous,frames])} autoCapture={false} remainingPhotos={1}/></div>
            </div>
            <div className="capture-side min-w-0 space-y-3">
              <div className="capture-template-preview rounded-2xl border border-blue-100 bg-white/90 p-3 sm:p-4"><div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-sm font-bold text-slate-800">Template Kamu</h2><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-600">{remaining}/{slotCount} terisi</span></div><div className="capture-strip mx-auto">{slotBoard()}</div><p className="mt-2 text-center text-[11px] text-slate-500">{pending ? "Ketuk slot untuk langsung memasukkan foto, atau tarik foto ke slot" : "Ambil foto terlebih dahulu, lalu isi slot template"}</p></div>
            </div>
          </div>
        </section></BrowserCheck>}

        {step === "finishing" && <section className="booth-workspace booth-stage booth-stage-finishing space-y-3 ">
          <div className="stage-heading text-center"><span className="stage-kicker">✦ THE FINAL TOUCH</span><h1 className="text-3xl font-bold">Finishing <em>Studio</em></h1><p className="mt-2 text-muted-foreground">Tarik foto dari galeri ke slot template. Di HP, ketuk slot lalu ketuk foto yang diinginkan.</p></div>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="space-y-3 rounded-xl border bg-muted/30 p-5"><h2 className="font-semibold">Template · {slotCount} slot</h2><p className="text-xs text-muted-foreground">Filter langsung terlihat pada foto di setiap slot.</p>{slotBoard()}<p className="text-xs text-muted-foreground">Foto yang sama bisa digunakan di beberapa slot. Tarik foto lain untuk mengganti.</p></div>
            <div className="finishing-controls min-w-0 space-y-3"><div className="finishing-filter-panel"><div className="finishing-panel-heading"><div><span className="stage-kicker">✦ FIND YOUR MOOD</span><h2 className="text-sm font-bold text-slate-800">Pilih Nuansa Foto</h2><p className="text-[11px] text-slate-500">Ketuk filter untuk melihat hasilnya langsung di template.</p></div><span className="finishing-current-filter">{selectedFilter.name}</span></div><div className="finishing-filter-grid" role="group" aria-label="Pilihan filter foto">{photoFilters.map(filter => <button key={filter.id} type="button" onClick={() => setSelectedFilter(filter)} aria-pressed={selectedFilter.id === filter.id} className={"finishing-filter-option " + (selectedFilter.id === filter.id ? "is-selected" : "")}><span className="finishing-filter-thumb">{(assigned.find(Boolean) || gallery[0]) ? <img src={assigned.find(Boolean) || gallery[0]} alt="" style={{filter:filter.filter}} /> : <span className="finishing-filter-fallback" style={{filter:filter.filter}} />}</span><span className="finishing-filter-name">{filter.name}</span>{selectedFilter.id === filter.id && <span className="finishing-filter-check" aria-hidden="true">✓</span>}</button>)}</div></div><h2 className="font-semibold">Galeri hasil foto ({gallery.length})</h2>{galleryBoard()}
              {gallery.length === 0 && <p className="text-sm text-muted-foreground">Belum ada foto di galeri.</p>}
              <p className="text-xs text-muted-foreground">Slot terpilih: {selectedSlot === null ? "belum ada" : selectedSlot + 1}. Klik slot, lalu klik foto sebagai alternatif drag & drop.</p>
              <Button onClick={() => void generate()} disabled={busy || !assigned.some(Boolean)}>{busy ? "Memproses..." : "Selesaikan & Lihat Hasil"}</Button>
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </div>
          </div>
          <div className="absolute -left-[9999px] top-0 pointer-events-none" aria-hidden="true">{mode === "builtin" && <div style={{ filter: selectedFilter.filter }}><PhotoStrip photos={assigned.map(photo => photo || "/placeholder.svg")} template={template} /></div>}</div>
        </section>}

        {step === "download" && finalImage && <section className="booth-workspace booth-stage booth-stage-download mx-auto flex w-full max-w-5xl flex-col items-center justify-center gap-3 text-center lg:min-h-[420px]">
          <div className="stage-heading space-y-2"><span className="stage-kicker">✦ MADE WITH MEMORIES</span><h1 className="text-3xl font-bold">Your memories <em>are ready!</em></h1><p className="text-muted-foreground">Scan QR Code atau kirim tautan ke email untuk mengakses semua foto, GIF, dan video.</p></div>
          <div className="hidden" aria-hidden="true"><SessionMedia photos={gallery} takeFrames={takeFrames} cameraVideo={cameraVideo} onMediaChange={handleMediaChange} /></div>
          <div className="grid w-full items-stretch gap-5 rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-sm sm:grid-cols-[minmax(240px,0.85fr)_minmax(0,1.15fr)] lg:p-7">
            <div className="flex min-h-[275px] flex-col items-center justify-center gap-3 rounded-2xl bg-slate-50 p-5 text-center">
              {shareUrl ? <>
                <QRCodeSVG value={shareUrl} size={205} level="M" marginSize={2} />
                <p className="text-xs font-medium text-slate-600">Scan QR untuk membuka Google Drive</p>
              </> : <>
                <div className="flex h-[205px] w-[205px] flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-slate-300 bg-white">
                  <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
                  <span className="text-xs text-slate-500">Menyiapkan QR Code...</span>
                </div>
                <p className="text-xs text-slate-500">{sharing ? deliveryProgress || "Mengunggah hasil sesi ke Google Drive" : mediaReady ? "Menyiapkan tautan sesi" : "Memproses foto, GIF, dan video"}</p>
                {shareError && <p role="alert" className="text-sm text-red-600">{shareError}</p>}
                {shareError && <Button size="sm" variant="outline" onClick={() => void createShareLink()}>Coba Lagi</Button>}
              </>}
            </div>
            <form onSubmit={event => void sendSessionEmail(event)} className="flex w-full flex-col justify-center gap-4 rounded-2xl border border-slate-100 bg-white p-2 sm:p-4">
              <div className="space-y-1"><div className="flex items-center gap-2 text-blue-600"><Mail className="h-5 w-5" /><span className="text-xs font-semibold uppercase tracking-widest">ArctaBooth Delivery</span></div><h2 className="text-xl font-bold tracking-tight text-slate-900">Kirim kenanganmu</h2><p className="text-sm leading-6 text-slate-500">Masukkan email sekarang. Kamu bisa menyiapkannya sambil menunggu QR Code.</p></div>
              <div className="space-y-2"><label htmlFor="session-email" className="block text-sm font-semibold text-slate-700">Alamat email penerima</label><input id="session-email" type="email" required autoComplete="email" placeholder="contoh@email.com" value={email} onChange={event => setEmail(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100" /></div>
              <Button type="submit" disabled={emailSending || !shareUrl} className="w-full">{emailSending ? "Mengirim email..." : shareUrl ? "Kirim Hasil ke Email" : "Menunggu QR Code Siap..."}</Button>
              {emailStatus && <p role="status" className="text-sm text-slate-600">{emailStatus}</p>}
              <Button type="button" variant="outline" disabled={!shareUrl} className="w-full" onClick={() => { if (shareUrl) void navigator.clipboard.writeText(shareUrl) }}>Salin Tautan Google Drive</Button>
              <p className="text-center text-xs text-slate-400">Foto, GIF, dan video tersedia dalam satu folder sesi.</p>
            </form>
          </div>
          <Button variant="ghost" disabled={sharing || emailSending} onClick={reset}><RotateCcw className="mr-2 h-4 w-4" /> Sesi Baru</Button>
        </section>}
      </div>
    </main>
  )
}
