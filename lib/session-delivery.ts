"use client"

type Media = { name: string; url: string; type: string }
type Job = { name: string; kind: "media" | "gif"; prepare: (signal: AbortSignal) => Promise<Blob>; type?: string; file?: File; uploaded?: Media; status: "queued" | "active" | "done" | "failed"; error?: string }
export type DeliverySnapshot = { total: number; done: number; pending: number; failed: number; error: string | null; shareUrl: string | null; publishing: boolean }
export const EMPTY_DELIVERY: DeliverySnapshot = {total:0,done:0,pending:0,failed:0,error:null,shareUrl:null,publishing:false}
type StorageResult = { grant?: string; shareUrl?: string; success?: boolean; error?: string }

export class SessionDelivery {
  readonly id = crypto.randomUUID()
  private readonly controller = new AbortController()
  private readonly jobs = new Map<string, Job>()
  private grant?: string
  private initializing?: Promise<string>
  private shareUrl: string | null = null
  private publishing = false
  private publishError: string | null = null
  private shouldPublish = false

  constructor(private readonly onChange: (snapshot: DeliverySnapshot) => void) {}

  private get cancelled() { return this.controller.signal.aborted }
  private assertActive() { if (this.cancelled) throw new Error("Sesi sudah ditutup.") }
  private notify() {
    if (this.cancelled) return
    const all = Array.from(this.jobs.values())
    const failed = all.filter(job => job.status === "failed")
    this.onChange({
      total:all.length, done:all.filter(job=>job.status==="done").length,
      pending:all.filter(job=>job.status==="queued"||job.status==="active").length,
      failed:failed.length+(this.publishError?1:0),
      error:this.publishError || failed[0]?.error || null,
      shareUrl:this.shareUrl, publishing:this.publishing,
    })
  }

  private async request(body: Record<string, unknown>): Promise<StorageResult> {
    this.assertActive()
    const controller = new AbortController()
    const abort = () => controller.abort()
    this.controller.signal.addEventListener("abort",abort,{once:true})
    const timeout = window.setTimeout(abort,57000)
    try {
      const response = await fetch("/api/sessions", {
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId:this.id,...body}),signal:controller.signal,
      })
      const data: StorageResult = await response.json().catch(()=>({error:"Server penyimpanan gagal (HTTP "+response.status+")."}))
      if (!response.ok) throw new Error(data.error || "Gagal menyimpan hasil sesi.")
      this.assertActive()
      return data
    } catch(error) {
      if (controller.signal.aborted && !this.cancelled) throw new Error("Transfer melebihi batas waktu. Coba lagi.")
      throw error
    } finally {
      window.clearTimeout(timeout)
      this.controller.signal.removeEventListener("abort",abort)
    }
  }

  private folder(): Promise<string> {
    this.assertActive()
    if (this.grant) return Promise.resolve(this.grant)
    if (!this.initializing) {
      this.initializing = this.request({action:"init"}).then(data=>{
        if (!data.grant) throw new Error("Folder sesi gagal disiapkan.")
        this.grant=data.grant
        return data.grant
      }).finally(()=>{this.initializing=undefined})
    }
    return this.initializing
  }

  enqueue(name: string, prepare: Job["prepare"], kind: Job["kind"]="media", type?: string) {
    if (this.cancelled || this.jobs.has(name)) return
    this.jobs.set(name,{name,kind,prepare,type,status:"queued"})
    this.notify()
    this.pump()
  }

  private pump() {
    if (this.cancelled) return
    const all=Array.from(this.jobs.values())
    let active=all.filter(job=>job.status==="active").length
    let gifActive=all.some(job=>job.kind==="gif"&&job.status==="active")
    // Prioritize images and video over encoding a second GIF.
    const waiting=all.filter(job=>job.status==="queued").sort((a,b)=>Number(a.kind==="gif")-Number(b.kind==="gif"))
    for(const job of waiting) {
      if(active>=3) break
      if(job.kind==="gif"&&gifActive) continue
      job.status="active";active++
      if(job.kind==="gif")gifActive=true
      void this.run(job)
    }
    this.notify()
  }

  private async run(job: Job) {
    try {
      // Start folder creation while decoding/encoding, but do not leave a rejected promise unhandled.
      const folderPromise=this.folder()
      void folderPromise.catch(()=>{})
      if(!job.file) {
        const blob=await job.prepare(this.controller.signal)
        this.assertActive()
        if(!blob.size) throw new Error("File kosong.")
        job.file=new File([blob],job.name,{type:job.type||blob.type})
      }
      if(!job.uploaded) {
        const {upload}=await import("@vercel/blob/client")
        this.assertActive()
        const uploaded=await upload("sessions/"+this.id+"/"+job.name,job.file,{
          access:"public",handleUploadUrl:"/api/sessions/upload",
          contentType:job.file.type,multipart:job.file.size>8*1024*1024,
          abortSignal:this.controller.signal,
        })
        this.assertActive()
        job.uploaded={name:job.name,url:uploaded.url,type:job.file.type}
      }
      const grant=await folderPromise
      await this.request({action:"transfer",grant,media:job.uploaded})
      job.status="done";job.error=undefined
      // Release media references after successful storage.
      job.file=undefined
      job.prepare=async()=>{throw new Error("File sudah tersimpan.")}
    } catch(error) {
      job.status="failed"
      job.error=job.name+": "+(error instanceof Error?error.message:"Gagal menyimpan file.")
    } finally {
      this.notify()
      this.pump()
    }
  }

  publish() {
    this.shouldPublish=true
    if(this.cancelled||this.shareUrl||this.publishing||this.publishError) return
    this.publishing=true
    this.notify()
    void (async()=>{
      try {
        const grant=await this.folder()
        const result=await this.request({action:"finish",grant})
        if(!result.shareUrl)throw new Error("Tautan sesi belum tersedia.")
        this.shareUrl=result.shareUrl
      } catch(error) {
        this.publishError=error instanceof Error?error.message:"Gagal membuat tautan QR."
      } finally {
        this.publishing=false
        this.notify()
      }
    })()
  }

  retry() {
    if(this.cancelled)return
    for(const job of this.jobs.values())if(job.status==="failed"){job.status="queued";job.error=undefined}
    this.publishError=null
    this.pump()
    if(this.shouldPublish)this.publish()
  }

  cancel() { this.controller.abort() }
}
