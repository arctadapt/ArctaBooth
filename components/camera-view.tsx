"use client"

import { useRef, useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Camera, RefreshCw, FlipVerticalIcon as Flip } from "lucide-react"

interface CameraViewProps {
  onCapture: (photoDataUrl: string) => void
  autoCapture?: boolean
  remainingPhotos?: number
  onVideoCapture?: (video: Blob) => void
  onTakeFrames?: (frames: string[]) => void
  onRecordingPendingChange?: (delta: 1 | -1) => void
  capturedPhoto?: string | null
  onSavePhoto?: () => void
  onRetakePhoto?: () => void
  onPhotoDragEnd?: () => void
}

export default function CameraView({ onCapture, autoCapture = false, remainingPhotos = 1, onVideoCapture, onTakeFrames, onRecordingPendingChange, capturedPhoto, onSavePhoto, onRetakePhoto, onPhotoDragEnd }: CameraViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recentFramesRef = useRef<string[]>([])
  const onTakeFramesRef = useRef(onTakeFrames)
  onTakeFramesRef.current = onTakeFrames
  const onRecordingPendingChangeRef = useRef(onRecordingPendingChange)
  onRecordingPendingChangeRef.current = onRecordingPendingChange
  const onVideoCaptureRef = useRef(onVideoCapture)
  onVideoCaptureRef.current = onVideoCapture
  const [recordingError, setRecordingError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [isCameraReady, setIsCameraReady] = useState(false)
  const [debugInfo, setDebugInfo] = useState<string>("")
  const [cameraFacingMode, setCameraFacingMode] = useState<"user" | "environment">("user")
  const [isMirrored, setIsMirrored] = useState(true)
  const [sessionStarted, setSessionStarted] = useState(false)
  const captureRef = useRef<() => void>(() => {})
  const onCaptureRef = useRef(onCapture)
  onCaptureRef.current = onCapture

  // Deteksi apakah perangkat adalah iOS
  const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent)

  // Gunakan useRef untuk menyimpan fungsi startCamera
  const startCameraRef = useRef<() => Promise<void>>()

  // Inisialisasi kamera saat komponen dimuat
  useEffect(() => {
    let disposed = false
    const startCamera = async () => {
      try {
        setDebugInfo("Memulai akses kamera...")

        if (recorderRef.current?.state === "recording") recorderRef.current.stop()
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop())
          streamRef.current = null
        }

        setError(null)
        setIsCameraReady(false)

        // Konfigurasi khusus untuk iOS
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode: cameraFacingMode,
            width: { ideal: isIOS ? 640 : 1280 }, // Kurangi resolusi untuk iOS
            height: { ideal: isIOS ? 480 : 720 },
          },
          audio: false,
        }

        setDebugInfo("Meminta izin kamera...")

        const mediaStream = await navigator.mediaDevices.getUserMedia(constraints)

        if (disposed) { mediaStream.getTracks().forEach(track=>track.stop()); return }
        if (!mediaStream || mediaStream.getVideoTracks().length === 0) {
          throw new Error("Tidak ada track video yang tersedia")
        }

        streamRef.current = mediaStream

        if (videoRef.current) {
          // Reset video element
          videoRef.current.srcObject = null
          videoRef.current.load()

          // Set new stream
          videoRef.current.srcObject = mediaStream
          videoRef.current.setAttribute("playsinline", "true")
          videoRef.current.setAttribute("webkit-playsinline", "true")

          // Tambahkan event listener untuk memastikan video dimuat
          const playPromise = videoRef.current.play()
          if (playPromise !== undefined) {
            playPromise
              .then(() => {
                setDebugInfo("Video berhasil diputar")
                setIsCameraReady(true)
              })
              .catch((err) => {
                console.error("Error playing video:", err)
                setDebugInfo(`Error saat memutar video: ${err.message}`)
                // Untuk iOS, coba play lagi setelah user interaction
                if (isIOS) {
                  const retryPlay = () => {
                    if (videoRef.current) {
                      videoRef.current
                        .play()
                        .then(() => {
                          setIsCameraReady(true)
                          document.removeEventListener("touchend", retryPlay)
                        })
                        .catch(console.error)
                    }
                  }
                  document.addEventListener("touchend", retryPlay)
                }
              })
          }
        }
      } catch (err: any) {
        console.error("Error accessing camera:", err)
        setDebugInfo(`Error akses kamera: ${err.message || err}`)

        // Pesan error yang lebih spesifik untuk iOS
        if (isIOS) {
          setError(
            `Tidak dapat mengakses kamera di iOS. Pastikan Anda: \n
            1. Menggunakan Safari browser\n
            2. Memberikan izin kamera\n
            3. Tidak ada aplikasi lain yang menggunakan kamera`,
          )
        } else {
          setError(
            `Tidak dapat mengakses kamera. Pastikan Anda telah memberikan izin dan tidak ada aplikasi lain yang menggunakan kamera. Detail: ${err.message || err}`,
          )
        }
        setIsCameraReady(false)
      }
    }

    startCameraRef.current = startCamera

    // Tambahkan delay untuk iOS
    const timer = setTimeout(
      () => {
        startCamera()
      },
      isIOS ? 1000 : 500,
    )

    return () => {
      disposed = true
      clearTimeout(timer)
      if (recorderRef.current?.state === "recording") recorderRef.current.stop()
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
        streamRef.current = null
      }
    }
  }, [cameraFacingMode, isIOS])

  useEffect(() => { setIsMirrored(cameraFacingMode === "user") }, [cameraFacingMode])

  const switchCamera = useCallback(() => {
    setCameraFacingMode((prev) => (prev === "user" ? "environment" : "user"))
  }, [])

  const toggleMirror = useCallback(() => {
    setIsMirrored((prev) => !prev)
  }, [])

  // Modifikasi fungsi capturePhoto untuk menerapkan filter
  const capturePhoto = useCallback(() => {
    if (videoRef.current && canvasRef.current && isCameraReady) {
      const video = videoRef.current
      const canvas = canvasRef.current

      // Tentukan ukuran foto persegi
      const size = Math.min(video.videoWidth, video.videoHeight)

      // Hitung offset untuk cropping tengah
      const xOffset = (video.videoWidth - size) / 2
      const yOffset = (video.videoHeight - size) / 2

      // Set canvas dimensions menjadi persegi
      canvas.width = size
      canvas.height = size

      const context = canvas.getContext("2d")
      if (context) {
        // Terapkan efek mirror jika diaktifkan
        if (isMirrored) {
          context.translate(size, 0)
          context.scale(-1, 1)
        }

        // Gambar hanya bagian tengah video (crop menjadi persegi)
        context.drawImage(
          video,
          xOffset,
          yOffset,
          size,
          size, // Source: crop bagian tengah
          0,
          0,
          size,
          size, // Destination: seluruh canvas
        )

        // Reset transformasi
        if (isMirrored) {
          context.setTransform(1, 0, 0, 1, 0, 0)
        }

        const photo = canvas.toDataURL("image/jpeg", 0.9)
        onTakeFramesRef.current?.([...recentFramesRef.current, photo])
        onCaptureRef.current(photo)
      }
    }
  }, [isCameraReady, isMirrored])
  captureRef.current = capturePhoto

  const startCountdown = useCallback(() => {
    if (!isCameraReady || countdown !== null || capturedPhoto) return
    setSessionStarted(true)
    setCountdown(3)
  }, [isCameraReady, countdown, capturedPhoto])

  useEffect(() => {
    if (!autoCapture || !sessionStarted || !isCameraReady || remainingPhotos <= 0 || countdown !== null) return
    const timer = window.setTimeout(() => setCountdown(3), 500)
    return () => window.clearTimeout(timer)
  }, [autoCapture, sessionStarted, isCameraReady, remainingPhotos, countdown])

  useEffect(() => {
    if (countdown === null) return
    if (countdown === 0) {
      const timer = window.setTimeout(() => {
        captureRef.current()
        setCountdown(null)
      }, 180)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => setCountdown((value) => value === null ? null : value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  const startRecording = useCallback(() => {
    try {
      const stream = streamRef.current
      if (recorderRef.current?.state === "recording") return
      if (!stream || !isCameraReady || typeof MediaRecorder === "undefined") throw new Error("Kamera belum siap atau browser tidak mendukung rekaman.")
      const mime = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find(type => MediaRecorder.isTypeSupported(type))
      if (!mime) throw new Error("Format rekaman tidak didukung browser ini.")
      const chunks: Blob[] = []
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1200000 })
      let settled = false
      const settle = () => {
        if (settled) return
        settled = true
        const blob = new Blob(chunks, { type: mime.split(";")[0] })
        if (blob.size) onVideoCaptureRef.current?.(blob)
        onRecordingPendingChangeRef.current?.(-1)
      }
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = settle
      recorder.onerror = () => { setRecordingError("Rekaman gagal. Silakan coba lagi."); if (recorder.state==="inactive") settle() }
      recorderRef.current = recorder
      recorder.start(1000)
      onRecordingPendingChangeRef.current?.(1)
      setRecordingError(null)
    } catch (cause) { setRecordingError(cause instanceof Error ? cause.message : "Tidak dapat merekam.") }
  }, [isCameraReady])

  useEffect(() => {
    if (!isCameraReady) return
    startRecording()
  }, [isCameraReady, startRecording])

  useEffect(() => {
    if (!isCameraReady) return
    const timer = window.setInterval(() => {
      const video = videoRef.current
      if (!video || !video.videoWidth) return
      const canvas = document.createElement("canvas")
      canvas.width = 320; canvas.height = 320
      const ctx = canvas.getContext("2d")
      if (!ctx) return
      const side = Math.min(video.videoWidth, video.videoHeight)
      if (isMirrored) { ctx.translate(320, 0); ctx.scale(-1, 1) }
      ctx.drawImage(video, (video.videoWidth-side)/2, (video.videoHeight-side)/2, side, side, 0, 0, 320, 320)
      recentFramesRef.current = [...recentFramesRef.current.slice(-7), canvas.toDataURL("image/jpeg", .65)]
    }, 220)
    return () => window.clearInterval(timer)
  }, [isCameraReady, isMirrored])

  return (
    <div className="camera-studio">
      <div className="camera-viewport" data-state={capturedPhoto ? "captured" : countdown !== null ? "countdown" : "live"}>
        {error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-muted">
            <div className="text-center p-4">
              <p className="text-red-500 mb-4 whitespace-pre-line">{error}</p>
              <p className="text-xs text-gray-500 mb-4">{debugInfo}</p>
              <Button onClick={() => startCameraRef.current && startCameraRef.current()}>Coba Lagi</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                webkit-playsinline="true"
                muted
                className={`absolute inset-0 h-full w-full object-cover ${isMirrored ? "scale-x-[-1]" : ""}`}
                
              />
            </div>

            {countdown !== null && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                <span className="text-white text-7xl font-bold">{countdown}</span>
              </div>
            )}

            {!isCameraReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-black">
                <div className="flex flex-col items-center">
                  <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-white mb-4"></div>
                  <p className="text-white text-sm">{debugInfo || "Menyiapkan kamera..."}</p>
                </div>
              </div>
            )}
          </>
        )}
        {capturedPhoto && <div className="camera-captured-photo" draggable onDragStart={event=>{event.dataTransfer.effectAllowed="copy";event.dataTransfer.setData("application/x-arctabooth-pending","true")}} onDragEnd={onPhotoDragEnd}><img src={capturedPhoto} alt="Foto baru, tarik ke template" draggable={false} /></div>}
      </div>

      <canvas ref={canvasRef} className="hidden" />
      {recordingError && <p role="alert" className="mt-2 text-sm text-red-600">{recordingError}</p>}

      <div className="camera-studio-controls mt-3" aria-label={capturedPhoto ? "Kontrol hasil foto" : "Kontrol kamera"}>
        <div className="camera-studio-options">
          {capturedPhoto ? <>
            <button type="button" className="camera-tool" onClick={onRetakePhoto}><RefreshCw className="h-4 w-4" /><span>Foto Ulang</span></button>
            <p className="camera-drag-hint">Tarik foto ke template atau pilih slot.</p>
          </> : <>
            <button type="button" onClick={switchCamera} disabled={!isCameraReady || countdown !== null || (autoCapture && sessionStarted)} className="camera-tool" title="Ganti kamera"><RefreshCw className="h-4 w-4" /><span>Ganti Kamera</span></button>
            <button type="button" onClick={toggleMirror} disabled={!isCameraReady || countdown !== null} className={"camera-tool " + (isMirrored ? "camera-tool-active" : "")} title={isMirrored ? "Matikan mirror" : "Aktifkan mirror"} aria-pressed={isMirrored}><Flip className="h-4 w-4" /><span>{isMirrored ? "Mirror On" : "Mirror Off"}</span></button>
          </>}
        </div>
        <button type="button" onClick={capturedPhoto ? onSavePhoto : startCountdown} disabled={!capturedPhoto && (!isCameraReady || countdown !== null)} className="camera-shutter">
          <span className="camera-shutter-icon"><Camera className="h-5 w-5" /></span>
          <span>{capturedPhoto ? "Simpan ke Galeri" : countdown !== null ? "Bersiap..." : autoCapture ? (sessionStarted ? "Sesi Berjalan" : "Mulai Sesi Foto") : "Ambil Foto"}</span>
        </button>
      </div>
    </div>
  )
}

