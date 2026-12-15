"use client"

function assertActive(signal: AbortSignal) { if(signal.aborted)throw new Error("Sesi sudah ditutup.") }

async function encodeOnMain(frames: string[], delay: number, signal: AbortSignal): Promise<Blob> {
  const {GIFEncoder,quantize,applyPalette}=await import("gifenc")
  const size=320
  const canvas=document.createElement("canvas")
  canvas.width=size;canvas.height=size
  const ctx=canvas.getContext("2d",{willReadFrequently:true})
  if(!ctx)throw new Error("Canvas tidak tersedia.")
  const encoder=GIFEncoder()
  for(const src of frames.slice(0,24)) {
    assertActive(signal)
    const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error("Frame GIF tidak dapat dibaca."));img.src=src
    })
    const scale=Math.max(size/img.naturalWidth,size/img.naturalHeight)
    const w=img.naturalWidth*scale,h=img.naturalHeight*scale
    ctx.fillStyle="#fff";ctx.fillRect(0,0,size,size)
    ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h)
    const pixels=ctx.getImageData(0,0,size,size).data
    const palette=quantize(pixels,96)
    encoder.writeFrame(applyPalette(pixels,palette),size,size,{palette,delay})
    await new Promise(resolve=>window.setTimeout(resolve,0))
  }
  encoder.finish()
  return new Blob([encoder.bytes()],{type:"image/gif"})
}

function encodeInWorker(frames:string[],delay:number,signal:AbortSignal):Promise<Blob> {
  return new Promise((resolve,reject)=>{
    assertActive(signal)
    const worker=new Worker(new URL("./gif.worker.ts",import.meta.url),{type:"module"})
    let timeout:number
    function cleanup(){window.clearTimeout(timeout);signal.removeEventListener("abort",abort);worker.terminate()}
    function abort(){cleanup();reject(new Error("Sesi sudah ditutup."))}
    timeout=window.setTimeout(()=>{cleanup();reject(new Error("Worker GIF timeout."))},45000)
    signal.addEventListener("abort",abort,{once:true})
    worker.onmessage=event=>{cleanup();if(event.data?.blob instanceof Blob)resolve(event.data.blob);else reject(new Error(event.data?.error||"Worker GIF gagal."))}
    worker.onerror=()=>{cleanup();reject(new Error("Worker GIF tidak tersedia."))}
    try{worker.postMessage({frames:frames.slice(0,24),delay})}catch(error){cleanup();reject(error)}
  })
}

export async function encodeSessionGif(frames:string[],delay:number,signal:AbortSignal):Promise<Blob>{
  if(!frames.length)throw new Error("Tidak ada frame GIF.")
  assertActive(signal)
  if(typeof Worker!=="undefined"&&typeof OffscreenCanvas!=="undefined"&&typeof createImageBitmap!=="undefined"){
    try{return await encodeInWorker(frames,delay,signal)}catch{assertActive(signal)}
  }
  return encodeOnMain(frames,delay,signal)
}
